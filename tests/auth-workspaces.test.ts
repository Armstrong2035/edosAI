/**
 * End-to-end Better Auth accounts, legacy database migration + claim,
 * workspace-scoped database operations, style slug collision handling, and
 * `/storage` file protection.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { PNG } from "pngjs";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-auth-ws-"));
const storageDir = path.join(tmpDir, "storage");
const templatesDir = path.join(tmpDir, "templates");
const dbPath = path.join(storageDir, "carousel.db");

fs.mkdirSync(storageDir, { recursive: true });
fs.mkdirSync(templatesDir, { recursive: true });

process.env.STORAGE_DIR = storageDir;
process.env.TEMPLATES_DIR = templatesDir;
process.env.DB_PATH = dbPath;
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";
process.env.APIFY_TOKEN = "";
// A local run: no landing page address, so "/" opens the app.
process.env.SITE_URL = "";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-with-at-least-32-chars";
// The claim moves the creators that a workspace follows, and the test reads them through the Research API.
process.env.ENABLE_RESEARCH = "1";
// Alice has an account before the list is recorded. Dave signs up after, as an attacker could.
process.env.STAFF_EMAILS = "Alice@Example.com, dave@example.com";

const realTemplates = fileURLToPath(new URL("../templates", import.meta.url));
fs.cpSync(path.join(realTemplates, "_fonts"), path.join(templatesDir, "_fonts"), { recursive: true });
fs.cpSync(path.join(realTemplates, "bold-quote-v1"), path.join(templatesDir, "bold-quote-v1"), { recursive: true });

// Build a pre-workspace SQLite database inside storageDir (matching real deployments)
// to prove migrateToWorkspaces + claimUnownedData + /storage/carousel.db blocking.
const legacy = new Database(dbPath);
legacy.exec(`
  CREATE TABLE brands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    handle TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    brief TEXT NOT NULL DEFAULT '',
    colors TEXT NOT NULL DEFAULT '[]',
    logo TEXT,
    direction_id TEXT,
    direction_settings TEXT NOT NULL DEFAULT '{}',
    writing_style TEXT NOT NULL DEFAULT '',
    writing_style_source TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE archetypes (
    key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    instruction TEXT NOT NULL,
    min_slides INTEGER,
    max_slides INTEGER,
    steps TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE intel_watchlist (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform TEXT NOT NULL,
    handle TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (platform, handle)
  );
  INSERT INTO brands (name, handle) VALUES ('Legacy Brand', '@legacy');
  INSERT INTO archetypes (key, name, description, instruction, position)
    VALUES ('custom_legacy', 'Custom legacy', 'Old custom format', 'Tell it in three beats.', 1);
  INSERT INTO intel_watchlist (platform, handle, label) VALUES ('instagram', 'legacycreator', 'Legacy');
`);
legacy.close();

const { closeDb } = await import("../src/db/index.js");
const { claimUnownedData, ownerWorkspaceId } = await import("../src/accounts/workspaces.js");
const { recordStaffEmails } = await import("../src/accounts/staff.js");
const { shutdownBrowser } = await import("../src/render/browser.js");
const { brandMascotPath } = await import("../src/storage/paths.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const { createApp } = await import("../src/server/app.js");
const { ensureAuth } = await import("../src/server/auth.js");

await ensureAuth();
syncTemplates();

const app = createApp();
const server = app.listen(0);
let base = "";

before(() => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await shutdownBrowser();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function pngDataUri(width = 320, height = 320): string {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) {
    png.data.set([240, 240, 240, 255], i * 4);
  }
  return `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;
}

function recreatePayload(slug: string, brandId: number | null = null) {
  const img = pngDataUri();
  return {
    slug,
    name: `Style ${slug}`,
    width: 320,
    height: 320,
    images: [{ role: "every", clean: img, original: img }],
    slots: [
      {
        name: "body",
        role: "every",
        kind: "paragraph",
        limit: 160,
        guidance: "",
        box: { x: 24, y: 24, w: 272, h: 272 },
        style: { family: "Segoe UI", size: 28, weight: 400, color: "#111111" },
      },
    ],
    brand_id: brandId,
  };
}

/** Minimal cookie-jar HTTP client for exercising real Better Auth sessions. */
class TestClient {
  private cookies = new Map<string, string>();

  private applySetCookies(res: Response): void {
    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : res.headers.get("set-cookie")
          ? [res.headers.get("set-cookie")!]
          : [];
    for (const raw of setCookies) {
      const pair = raw.split(";")[0];
      if (!pair) continue;
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value === "" || /Max-Age=0/i.test(raw)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  private cookieHeader(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  async request(method: string, route: string, body?: unknown): Promise<Response> {
    const headers: Record<string, string> = {
      origin: base,
    };
    const cookie = this.cookieHeader();
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers["content-type"] = "application/json";

    const res = await fetch(`${base}${route}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.applySetCookies(res);
    return res;
  }

  async json<T = Record<string, unknown>>(method: string, route: string, body?: unknown): Promise<{ status: number; data: T }> {
    const res = await this.request(method, route, body);
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, data };
  }
}

const anon = new TestClient();
const alice = new TestClient();
const bob = new TestClient();

let aliceWorkspaceId = 0;
let bobWorkspaceId = 0;

test("unauthenticated API and storage requests return 401 while /api/me reports signedIn: false", async () => {
  const me = await anon.json<{ signedIn: boolean; providers: { emailPassword: boolean; google: boolean } }>("GET", "/api/me");
  assert.equal(me.status, 200);
  assert.equal(me.data.signedIn, false);
  assert.equal(me.data.providers.emailPassword, true);

  for (const route of ["/api/templates", "/api/brands", "/api/runs", "/api/transcripts", "/api/intel/studies", "/api/health"]) {
    const res = await anon.request("GET", route);
    assert.equal(res.status, 401, `expected 401 on ${route}`);
  }

  const dbLeak = await anon.request("GET", "/storage/carousel.db");
  assert.equal(dbLeak.status, 401);
});

test("with no SITE_URL (a local run), / opens the app, and the app is at /app", async () => {
  // The landing page is a separate site. With no address for it, "/" sends the visitor to the app.
  const home = await fetch(`${base}/`, { redirect: "manual" });
  assert.equal(home.status, 302);
  assert.equal(home.headers.get("location"), "/app");

  const appShell = await anon.request("GET", "/app");
  assert.equal(appShell.status, 200);
  assert.match(await appShell.text(), /<script src="\/app\.js"/);
});

test("Better Auth sign-up, sign-out and sign-in provision isolated workspaces with starter formats and no styles", async () => {
  const upAlice = await alice.json("POST", "/api/auth/sign-up/email", {
    name: "Alice Creator",
    email: "alice@example.com",
    password: "alice-password-123",
  });
  assert.equal(upAlice.status, 200);

  const meAlice = await alice.json<{
    signedIn: boolean;
    user: { email: string };
    workspace: { id: number; name: string };
    credits: { balance: number };
  }>("GET", "/api/me");
  assert.equal(meAlice.status, 200);
  assert.equal(meAlice.data.signedIn, true);
  assert.equal(meAlice.data.user.email, "alice@example.com");
  aliceWorkspaceId = meAlice.data.workspace.id;
  assert.ok(aliceWorkspaceId > 0);
  // There is no free trial: a new account has no AI art credits.
  assert.equal(meAlice.data.credits.balance, 0);

  // Sign out clears access; wrong password fails; sign in restores access to the same workspace.
  await alice.json("POST", "/api/auth/sign-out", {});
  assert.equal((await alice.request("GET", "/api/brands")).status, 401);

  const badLogin = await alice.request("POST", "/api/auth/sign-in/email", {
    email: "alice@example.com",
    password: "wrong-password",
  });
  assert.equal(badLogin.status, 401);

  const inAlice = await alice.json("POST", "/api/auth/sign-in/email", {
    email: "alice@example.com",
    password: "alice-password-123",
  });
  assert.equal(inAlice.status, 200);
  const againAlice = await alice.json<{ workspace: { id: number } }>("GET", "/api/me");
  assert.equal(againAlice.data.workspace.id, aliceWorkspaceId);

  // Before claiming, Alice starts with no built-in repo styles and gets seeded starter formats.
  const aliceTemplatesBefore = await alice.json<unknown[]>("GET", "/api/templates");
  assert.deepEqual(aliceTemplatesBefore.data, []);
  const aliceArchetypesBefore = await alice.json<Array<{ key: string }>>("GET", "/api/archetypes");
  assert.ok(aliceArchetypesBefore.data.length >= 4);

  // Sign up Bob in a separate workspace.
  const upBob = await bob.json("POST", "/api/auth/sign-up/email", {
    name: "Bob Maker",
    email: "bob@example.com",
    password: "bob-password-123",
  });
  assert.equal(upBob.status, 200);
  const meBob = await bob.json<{ workspace: { id: number } }>("GET", "/api/me");
  bobWorkspaceId = meBob.data.workspace.id;
  assert.notEqual(bobWorkspaceId, aliceWorkspaceId);
});

test("with no plan every AI step is refused, and staff access needs an account from before the email was listed", async () => {
  const meBefore = await alice.json<{ credits: { access: string } }>("GET", "/api/me");
  assert.equal(meBefore.data.credits.access, "none", "the list is not recorded yet");

  // The server records the list at start-up. Alice has an account already. Dave has none yet.
  assert.deepEqual(recordStaffEmails(), ["dave@example.com"]);

  const dave = new TestClient();
  const upDave = await dave.json("POST", "/api/auth/sign-up/email", {
    name: "Dave Late",
    email: "dave@example.com",
    password: "dave-password-123",
  });
  assert.equal(upDave.status, 200);
  const meDave = await dave.json<{ credits: { access: string } }>("GET", "/api/me");
  assert.equal(meDave.data.credits.access, "none", "a sign-up after the listing gets no staff access");

  const talk = Array.from({ length: 24 }, (_, i) => `[${i}:00] Line ${i} of a talk on focus.`).join("\n");
  const daveIdeas = await dave.json<{ code: string }>("POST", "/api/transcripts", { input_text: talk, variants: 1 });
  assert.equal(daveIdeas.status, 402);
  assert.equal(daveIdeas.data.code, "plan_required");
  const daveStudy = await dave.json<{ code: string }>("POST", "/api/intel/studies", { queries: ["focus"] });
  assert.equal(daveStudy.status, 402);
  assert.equal(daveStudy.data.code, "plan_required");

  const meAlice = await alice.json<{ credits: { access: string; balance: number } }>("GET", "/api/me");
  assert.equal(meAlice.data.credits.access, "staff");
  assert.equal(meAlice.data.credits.balance, 0, "staff use no credits, so they need none");
  const meBob = await bob.json<{ credits: { access: string } }>("GET", "/api/me");
  assert.equal(meBob.data.credits.access, "none");
});

test("claimUnownedData moves legacy rows and built-in templates into Alice's workspace only", async () => {
  // Before a claim, no workspace is the owner, so no one sees the service details.
  assert.equal((await alice.json<{ admin: boolean }>("GET", "/api/health")).data.admin, false);
  const report = claimUnownedData(aliceWorkspaceId);
  assert.equal(ownerWorkspaceId(), aliceWorkspaceId);
  assert.equal(report.brands, 1);
  assert.equal(report.templates, 1);
  assert.equal(report.intel_watchlist, 1);

  const aliceTemplates = await alice.json<Array<{ slug: string }>>("GET", "/api/templates");
  assert.deepEqual(aliceTemplates.data.map((t) => t.slug), ["bold-quote-v1"]);

  const aliceBrands = await alice.json<{ brands: Array<{ name: string }> }>("GET", "/api/brands");
  assert.deepEqual(aliceBrands.data.brands.map((b) => b.name), ["Legacy Brand"]);

  const aliceFormats = await alice.json<Array<{ key: string }>>("GET", "/api/archetypes");
  assert.ok(aliceFormats.data.some((a) => a.key === "custom_legacy"));

  const aliceWatchlist = await alice.json<Array<{ handle: string }>>("GET", "/api/intel/watchlist");
  assert.deepEqual(aliceWatchlist.data.map((w) => w.handle), ["legacycreator"]);

  // The claim makes Alice the owner. Only the owner sees the service details.
  assert.equal((await alice.json<{ admin: boolean }>("GET", "/api/health")).data.admin, true);
  assert.equal((await bob.json<{ admin: boolean }>("GET", "/api/health")).data.admin, false);

  // Bob sees none of Alice's claimed data.
  assert.deepEqual((await bob.json<unknown[]>("GET", "/api/templates")).data, []);
  assert.deepEqual((await bob.json<{ brands: unknown[] }>("GET", "/api/brands")).data.brands, []);
  assert.deepEqual((await bob.json<unknown[]>("GET", "/api/intel/watchlist")).data, []);
  assert.equal(
    (await bob.json<Array<{ key: string }>>("GET", "/api/archetypes")).data.some((a) => a.key === "custom_legacy"),
    false,
  );
});

test("workspaces isolate brands, style slug collisions, transcripts, runs, studies and /storage files", async () => {
  // Both workspaces can create a brand with the exact same name.
  const aliceBrandRes = await alice.json<{ id: number; name: string }>("POST", "/api/brands", {
    name: "Morning Bread",
    handle: "@alicebread",
  });
  assert.equal(aliceBrandRes.status, 201);
  const bobBrandRes = await bob.json<{ id: number; name: string }>("POST", "/api/brands", {
    name: "Morning Bread",
    handle: "@bobbread",
  });
  assert.equal(bobBrandRes.status, 201);
  assert.notEqual(aliceBrandRes.data.id, bobBrandRes.data.id);

  // Bob cannot edit or delete Alice's brand.
  assert.equal((await bob.request("PUT", `/api/brands/${aliceBrandRes.data.id}`, { name: "Hijack" })).status, 404);
  assert.equal((await bob.request("DELETE", `/api/brands/${aliceBrandRes.data.id}`)).status, 404);

  // Alice creates style "bread-card". Creating "bread-card" again in Alice's own workspace fails with 400.
  const aliceStyle = await alice.json<{ slug: string; id: number }>(
    "POST",
    "/api/templates/recreate",
    recreatePayload("bread-card", aliceBrandRes.data.id),
  );
  assert.equal(aliceStyle.status, 201);
  assert.equal(aliceStyle.data.slug, "bread-card");

  const aliceDup = await alice.json("POST", "/api/templates/recreate", recreatePayload("bread-card"));
  assert.equal(aliceDup.status, 400);

  // Bob requests the same short name "bread-card": Edos assigns "bread-card-2" without revealing Alice's style.
  const bobStyle = await bob.json<{ slug: string; id: number }>(
    "POST",
    "/api/templates/recreate",
    recreatePayload("bread-card", bobBrandRes.data.id),
  );
  assert.equal(bobStyle.status, 201);
  assert.equal(bobStyle.data.slug, "bread-card-2");

  // Neither workspace can read, edit or delete the other workspace's style.
  assert.equal((await bob.request("GET", "/api/templates/bread-card/edit")).status, 404);
  assert.equal((await bob.request("DELETE", "/api/templates/bread-card")).status, 404);
  assert.equal((await alice.request("GET", "/api/templates/bread-card-2/edit")).status, 404);
  assert.equal((await alice.request("DELETE", "/api/templates/bread-card-2")).status, 404);

  // Alice creates a transcript and a run; Bob gets 404 for both and cannot start a run with Alice's style id.
  const talk = Array.from({ length: 24 }, (_, i) => `[${i}:00] Line ${i} of Alice's talk on discipline and craft.`).join("\n");
  const aliceTranscript = await alice.json<{ id: number }>("POST", "/api/transcripts", {
    input_text: talk,
    template_ids: [aliceStyle.data.id],
    variants: 1,
    feel: "  calm and   hopeful ",
  });
  assert.equal(aliceTranscript.status, 201);
  // The feel of a transcript goes to the runs of its ideas, so the transcript keeps it.
  const keptFeel = await alice.json<{ feel: string | null }>("GET", `/api/transcripts/${aliceTranscript.data.id}`);
  assert.equal(keptFeel.data.feel, "calm and hopeful");
  const longFeel = await alice.request("POST", "/api/runs", {
    input_text: "A run with a feel that is longer than the limit of one line allows.",
    template_ids: [aliceStyle.data.id],
    variants_per_template: 1,
    feel: "x".repeat(161),
  });
  assert.equal(longFeel.status, 400);
  assert.equal((await bob.request("GET", `/api/transcripts/${aliceTranscript.data.id}`)).status, 404);
  assert.equal((await bob.request("DELETE", `/api/transcripts/${aliceTranscript.data.id}`)).status, 404);

  const bobCrossStyleRun = await bob.request("POST", "/api/runs", {
    input_text: "Trying to start a carousel run using Alice's private style id across workspaces.",
    template_ids: [aliceStyle.data.id],
    variants_per_template: 1,
  });
  assert.equal(bobCrossStyleRun.status, 400);

  // /storage protection: carousel.db is never served even to authenticated users,
  // and brand/thumbnail images are served only to their owning workspace.
  assert.equal((await alice.request("GET", "/storage/carousel.db")).status, 404);
  assert.equal((await bob.request("GET", "/storage/carousel.db")).status, 404);

  const mascotFile = brandMascotPath(aliceBrandRes.data.id);
  fs.mkdirSync(path.dirname(mascotFile), { recursive: true });
  fs.writeFileSync(mascotFile, Buffer.from(pngDataUri(16, 16).replace(/^data:image\/png;base64,/, ""), "base64"));

  assert.equal(
    (await alice.request("GET", `/storage/brands/${aliceBrandRes.data.id}/character-sheet.png`)).status,
    200,
  );
  assert.equal(
    (await bob.request("GET", `/storage/brands/${aliceBrandRes.data.id}/character-sheet.png`)).status,
    404,
  );
  assert.equal((await alice.request("GET", "/storage/thumbnails/bread-card.png")).status, 200);
  assert.equal((await bob.request("GET", "/storage/thumbnails/bread-card.png")).status, 404);
});
