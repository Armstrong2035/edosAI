/**
 * The MCP server (/mcp), end to end: an MCP client finds the OAuth server, registers itself, sends
 * the person through the connect pages, gets a token, and uses the tools. The tools call the real
 * /api routes with a scratch database, the mock model and the real renderer.
 *
 * It also checks the borders: the token works only at /mcp, one account cannot read the talks of
 * another, and a request from outside cannot use the internal headers of the MCP route.
 */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

/** A free port. The OAuth tokens name the address of the app, so the test must know the port first. */
async function freePort(): Promise<number> {
  const probe = net.createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

const port = await freePort();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-mcp-"));
const templatesDir = path.join(tmpDir, "templates");
process.env.PORT = String(port);
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.TEMPLATES_DIR = templatesDir;
process.env.DB_PATH = path.join(tmpDir, "storage", "carousel.db");
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";
process.env.SITE_URL = "";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-with-at-least-32-chars";
// Ada is staff, so the AI steps work with no plan. She signs up before the list is recorded.
process.env.STAFF_EMAILS = "ada@example.com";
fs.mkdirSync(process.env.STORAGE_DIR, { recursive: true });
const realTemplates = fileURLToPath(new URL("../templates", import.meta.url));
fs.cpSync(path.join(realTemplates, "_fonts"), path.join(templatesDir, "_fonts"), { recursive: true });
fs.cpSync(path.join(realTemplates, "bold-quote-v1"), path.join(templatesDir, "bold-quote-v1"), { recursive: true });

const { closeDb } = await import("../src/db/index.js");
const { recordStaffEmails } = await import("../src/accounts/staff.js");
const { workspaceForUser } = await import("../src/accounts/workspaces.js");
const { assignUnownedTemplates } = await import("../src/db/repo.js");
const { shutdownBrowser } = await import("../src/render/browser.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const { createApp } = await import("../src/server/app.js");
const { ensureAuth } = await import("../src/server/auth.js");

await ensureAuth();
syncTemplates();
const server = createApp().listen(port);
// The local address of the app (src/mcp/address.ts). A local client must use localhost.
const base = `http://localhost:${port}`;
const resource = `${base}/mcp`;

after(async () => {
  server.close();
  await shutdownBrowser();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/** A browser: it keeps cookies and does not follow redirects, so the test can read each one. */
class Browser {
  private cookies = new Map<string, string>();

  async fetch(url: string, init: { method?: string; json?: unknown; form?: Record<string, string>; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { origin: base, ...init.headers };
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    let body: string | undefined;
    if (init.json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(init.json);
    } else if (init.form) {
      headers["content-type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(init.form).toString();
    }
    const res = await fetch(url.startsWith("http") ? url : `${base}${url}`, { method: init.method ?? "GET", headers, body, redirect: "manual" });
    for (const raw of res.headers.getSetCookie()) {
      const pair = raw.split(";")[0] ?? "";
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const value = pair.slice(eq + 1).trim();
      if (value === "" || /Max-Age=0/i.test(raw)) this.cookies.delete(pair.slice(0, eq).trim());
      else this.cookies.set(pair.slice(0, eq).trim(), value);
    }
    return res;
  }

  /**
   * A page load, with the headers of a browser. Node's fetch always sends "sec-fetch-mode: cors",
   * and Better Auth answers such a request with JSON, not with a redirect. So this uses node:http.
   */
  navigate(url: string): Promise<{ status: number; location: string | undefined }> {
    const headers: Record<string, string> = { accept: "text/html", "sec-fetch-mode": "navigate" };
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    return new Promise((resolve, reject) => {
      http
        .get(url, { headers }, (res) => {
          res.resume();
          resolve({ status: res.statusCode ?? 0, location: res.headers.location });
        })
        .on("error", reject);
    });
  }

  async json<T>(url: string, init: Parameters<Browser["fetch"]>[1] = {}): Promise<{ status: number; data: T }> {
    const res = await this.fetch(url, init);
    return { status: res.status, data: (await res.json().catch(() => ({}))) as T };
  }
}

const base64url = (bytes: Buffer) => bytes.toString("base64url");
const queryOf = (url: string) => new URL(url, base).search.slice(1);

interface Tokens {
  access_token: string;
  refresh_token?: string;
  token_type: string;
}

interface Connection {
  clientId: string;
  redirectUri: string;
  tokens: Tokens;
}

/** The discovery, the registration, the connect pages and the token, as an MCP client does them. */
async function connect(person: Browser, email: string, password: string): Promise<Connection> {
  const unauthorized = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(unauthorized.status, 401);
  const challenge = unauthorized.headers.get("www-authenticate") ?? "";
  const metadataUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
  assert.ok(metadataUrl, `the 401 names the resource metadata: ${challenge}`);

  const protectedResource = (await (await fetch(metadataUrl)).json()) as { resource: string; authorization_servers: string[] };
  assert.equal(protectedResource.resource, resource);
  const issuer = protectedResource.authorization_servers[0]!;
  const issuerPath = new URL(issuer).pathname;
  const authServer = (await (await fetch(`${base}/.well-known/oauth-authorization-server${issuerPath}`)).json()) as {
    authorization_endpoint: string;
    token_endpoint: string;
    registration_endpoint: string;
  };
  assert.ok(authServer.registration_endpoint, "the OAuth server accepts dynamic client registration");

  const redirectUri = "http://127.0.0.1:43210/callback";
  const registered = await fetch(authServer.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Test assistant",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  assert.equal(registered.status, 201, await registered.clone().text());
  const clientId = ((await registered.json()) as { client_id: string }).client_id;

  const verifier = base64url(randomBytes(32));
  const authorize = new URL(authServer.authorization_endpoint);
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: "openid offline_access",
    state: "state-1",
    code_challenge: base64url(createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
    resource,
  }).toString();

  // With no session, Better Auth sends the person to the sign-in page, with a signed query.
  // The assistant opens the authorize address in the browser of the person.
  const toSignIn = await person.navigate(authorize.toString());
  assert.equal(toSignIn.status, 302);
  const signInUrl = toSignIn.location!;
  assert.equal(new URL(signInUrl, base).pathname, "/connect/sign-in");
  const page = await person.fetch(signInUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /connect\.js/);

  // The page signs in with the signed query, and Better Auth answers with the allow page.
  const signedIn = await person.json<{ url?: string }>("/api/auth/sign-in/email", {
    method: "POST",
    json: { email, password, oauth_query: queryOf(signInUrl) },
  });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.data));
  assert.ok(signedIn.data.url, `the sign-in answer names the next page: ${JSON.stringify(signedIn.data)}`);
  assert.equal(new URL(signedIn.data.url, base).pathname, "/connect/allow");

  const client = await person.json<{ client_name?: string }>(
    `/api/auth/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`,
  );
  assert.equal(client.data.client_name, "Test assistant");

  const allowed = await person.json<{ url: string }>("/api/auth/oauth2/consent", {
    method: "POST",
    json: { accept: true, oauth_query: queryOf(signedIn.data.url) },
  });
  assert.equal(allowed.status, 200, JSON.stringify(allowed.data));
  const back = new URL(allowed.data.url);
  assert.equal(`${back.origin}${back.pathname}`, redirectUri);
  assert.equal(back.searchParams.get("state"), "state-1");
  const code = back.searchParams.get("code");
  assert.ok(code, "the assistant gets a code");

  const token = await fetch(authServer.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: verifier,
      resource,
    }).toString(),
  });
  assert.equal(token.status, 200, await token.clone().text());
  return { clientId, redirectUri, tokens: (await token.json()) as Tokens };
}

/** One JSON-RPC call to /mcp, as a client of the 2025 protocol sends it. The answer can be JSON or a stream. */
async function rpc<T>(accessToken: string, method: string, params: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  const json = res.headers.get("content-type")?.includes("text/event-stream")
    ? text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => JSON.parse(line.slice(5)) as { result?: T; error?: unknown })
        .find((message) => "result" in message || "error" in message)!
    : (JSON.parse(text) as { result?: T; error?: unknown });
  assert.equal(json.error, undefined, JSON.stringify(json.error));
  return json.result!;
}

interface ToolResult {
  isError?: boolean;
  content: Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }>;
}

async function callTool(accessToken: string, name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  return rpc<ToolResult>(accessToken, "tools/call", { name, arguments: args });
}

/** The JSON of the first text of a tool answer. */
function firstJson<T>(result: ToolResult): T {
  const first = result.content[0];
  assert.ok(first && first.type === "text", "the answer starts with a text");
  assert.ok(!result.isError, first.text);
  return JSON.parse(first.text) as T;
}

const talkText = Array.from(
  { length: 24 },
  (_, k) =>
    `[${Math.floor((k * 5) / 60)}:${String((k * 5) % 60).padStart(2, "0")}] Line ${k + 1} of the talk says one clear thing about posting less and saying more.`,
).join("\n");

const ada = new Browser();
const bob = new Browser();
let adaToken = "";
let adaRefresh = "";
let adaClientId = "";
let adaTalkId = 0;

test("an MCP client registers, the person signs in and allows it, and the client gets a token for /mcp", async () => {
  const signUp = await ada.json<{ user: { id: string; name: string; email: string } }>("/api/auth/sign-up/email", {
    method: "POST",
    json: { name: "Ada", email: "ada@example.com", password: "correct-horse-battery" },
  });
  assert.equal(signUp.status, 200, JSON.stringify(signUp.data));
  recordStaffEmails();
  // The built-in style goes to the workspace of Ada, as it goes to the owner workspace at start-up.
  assignUnownedTemplates(workspaceForUser(signUp.data.user));
  // Sign out, so the connect pages start with no session, as in a new browser.
  await ada.fetch("/api/auth/sign-out", { method: "POST", json: {} });

  const connection = await connect(ada, "ada@example.com", "correct-horse-battery");
  assert.equal(connection.tokens.token_type.toLowerCase(), "bearer");
  assert.ok(connection.tokens.refresh_token, "offline_access gives a refresh token, so the assistant stays connected");
  adaToken = connection.tokens.access_token;
  adaRefresh = connection.tokens.refresh_token;
  adaClientId = connection.clientId;
});

test("the server names itself, gives its instructions, and lists every tool", async () => {
  const init = await rpc<{ serverInfo: { name: string }; instructions?: string }>(adaToken, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  });
  assert.equal(init.serverInfo.name, "edos");
  assert.match(init.instructions ?? "", /add_talk/);

  const { tools } = await rpc<{ tools: Array<{ name: string; description: string; annotations?: { readOnlyHint?: boolean } }> }>(
    adaToken,
    "tools/list",
  );
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    "add_talk",
    "approve_idea",
    "edit_idea",
    "edit_slide",
    "get_account",
    "get_board",
    "get_carousel",
    "get_talk",
    "list_formats",
    "list_styles",
    "list_talks",
    "make_carousel",
    "mark_posted",
    "redo_version",
    "rewrite_idea",
    "show_slides",
    "skip_idea",
  ]);
  for (const tool of tools) assert.ok(tool.description.length > 20, `${tool.name} has a description`);
  assert.equal(tools.find((t) => t.name === "get_board")?.annotations?.readOnlyHint, true);
  assert.equal(tools.find((t) => t.name === "approve_idea")?.annotations?.readOnlyHint, false);
});

test("the person adds a talk, changes an idea, approves it, and posts the carousel, all through MCP", async () => {
  const account = firstJson<{ access: string }>(await callTool(adaToken, "get_account"));
  assert.equal(account.access, "staff");

  const styles = firstJson<Array<{ id: number; name: string }>>(await callTool(adaToken, "list_styles"));
  assert.ok(styles.length >= 1, "the owner workspace sees the built-in style");
  const styleId = styles[0]!.id;

  const neither = await callTool(adaToken, "add_talk", { style_ids: [styleId] });
  assert.equal(neither.isError, true);

  const talk = firstJson<{ id: number; link: string; ideas: Array<{ id: number; status: string; title: string }> }>(
    await callTool(adaToken, "add_talk", { text: talkText, title: "Post less", style_ids: [styleId] }),
  );
  adaTalkId = talk.id;
  assert.equal(talk.link, `${base}/app#/t/${talk.id}`);
  assert.ok(talk.ideas.length >= 1, "the talk has ideas");
  const idea = talk.ideas[0]!;
  assert.equal(idea.status, "to_review");

  const edited = firstJson<{ title: string }>(await callTool(adaToken, "edit_idea", { idea_id: idea.id, title: "Say one thing" }));
  assert.equal(edited.title, "Say one thing");
  const noChange = await callTool(adaToken, "edit_idea", { idea_id: idea.id });
  assert.equal(noChange.isError, true);

  assert.equal(firstJson<{ status: string }>(await callTool(adaToken, "skip_idea", { idea_id: idea.id, skip: true })).status, "skipped");
  assert.equal(firstJson<{ status: string }>(await callTool(adaToken, "skip_idea", { idea_id: idea.id, skip: false })).status, "to_review");

  const approved = firstJson<{ status: string; carousel: { id: number; link: string } | null }>(
    await callTool(adaToken, "approve_idea", { idea_id: idea.id }),
  );
  assert.equal(approved.status, "approved");
  assert.ok(approved.carousel, "the approved idea has its carousel");
  const carouselId = approved.carousel.id;

  // An approved idea cannot change, and the route says why.
  const late = await callTool(adaToken, "edit_idea", { idea_id: idea.id, title: "Too late" });
  assert.equal(late.isError, true);
  assert.match((late.content[0] as { text: string }).text, /approved/);

  type Carousel = { status: string; styles: Array<{ versions: Array<{ id: number; status: string; slides: Array<{ slide: number; texts: Record<string, string> }> }> }> };
  let carousel = firstJson<Carousel>(await callTool(adaToken, "get_carousel", { carousel_id: carouselId }));
  for (let wait = 0; carousel.status !== "complete" && carousel.status !== "failed" && wait < 240; wait++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    carousel = firstJson<Carousel>(await callTool(adaToken, "get_carousel", { carousel_id: carouselId }));
  }
  assert.equal(carousel.status, "complete");
  const version = carousel.styles[0]!.versions[0]!;
  assert.equal(version.status, "ready");
  assert.ok(version.slides.length >= 2);

  const shown = await callTool(adaToken, "show_slides", { carousel_id: carouselId, version_id: version.id });
  const images = shown.content.filter((c) => c.type === "image");
  assert.equal(images.length, version.slides.length);
  assert.equal(images[0]!.mimeType, "image/png");
  const wrongVersion = await callTool(adaToken, "show_slides", { carousel_id: carouselId, version_id: version.id + 1000 });
  assert.equal(wrongVersion.isError, true);

  const firstSlide = version.slides[0]!;
  const [box] = Object.keys(firstSlide.texts);
  assert.ok(box, "the first slide has a text box");
  const changed = firstJson<{ slides: Array<{ slide: number; texts: Record<string, string> }> }>(
    await callTool(adaToken, "edit_slide", { version_id: version.id, slide: firstSlide.slide, texts: { [box]: "Post less, say more" } }),
  );
  assert.equal(changed.slides.find((s) => s.slide === firstSlide.slide)?.texts[box], "Post less, say more");

  const posted = firstJson<{ posted_at: string | null }>(await callTool(adaToken, "mark_posted", { carousel_id: carouselId }));
  assert.ok(posted.posted_at);
  const board = firstJson<{ posted: { total: number; items: Array<{ carousel_id: number }> } }>(await callTool(adaToken, "get_board"));
  assert.equal(board.posted.total, 1);
  assert.equal(board.posted.items[0]!.carousel_id, carouselId);

  const talks = firstJson<{ total: number }>(await callTool(adaToken, "list_talks"));
  assert.equal(talks.total, 1);
});

test("the refresh token gives a new access token that works", async () => {
  const res = await fetch(`${base}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: adaRefresh, client_id: adaClientId, resource }).toString(),
  });
  assert.equal(res.status, 200, await res.clone().text());
  const fresh = ((await res.json()) as Tokens).access_token;
  const account = firstJson<{ access: string }>(await callTool(fresh, "get_account"));
  assert.equal(account.access, "staff");
});

test("another account cannot read the talks of Ada through MCP", async () => {
  const signUp = await bob.json("/api/auth/sign-up/email", {
    method: "POST",
    json: { name: "Bob", email: "bob@example.com", password: "another-good-password" },
  });
  assert.equal(signUp.status, 200);
  await bob.fetch("/api/auth/sign-out", { method: "POST", json: {} });
  const bobToken = (await connect(bob, "bob@example.com", "another-good-password")).tokens.access_token;

  const stolen = await callTool(bobToken, "get_talk", { talk_id: adaTalkId });
  assert.equal(stolen.isError, true);
  assert.match((stolen.content[0] as { text: string }).text, /not found/);
  assert.equal(firstJson<{ total: number }>(await callTool(bobToken, "list_talks")).total, 0);
});

test("the MCP token works only at /mcp, and the internal headers do not work from outside", async () => {
  const withToken = await fetch(`${base}/api/transcripts`, { headers: { authorization: `Bearer ${adaToken}` } });
  assert.equal(withToken.status, 401);

  const forged = await fetch(`${base}/api/transcripts`, {
    headers: { "x-edos-internal-key": base64url(randomBytes(32)), "x-edos-internal-user": "any-user-id" },
  });
  assert.equal(forged.status, 401);

  const badToken = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { authorization: "Bearer not-a-token", "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
  assert.equal(badToken.status, 401);
  assert.match(badToken.headers.get("www-authenticate") ?? "", /invalid_token/);
});
