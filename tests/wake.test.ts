/**
 * The Worker in front of the app (wake/). While Render wakes the free app, a person who opens a page
 * sees the page of Edos, not the page of Render. Every other request reaches the app unchanged. The
 * page gets the fonts of the landing page through the Worker, because the app is asleep.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { WAKE_FONTS, WAKE_FONTS_PATH } from "../wake/fonts.js";
import { handle, type Network } from "../wake/handle.js";
import { wakePage } from "../wake/wakePage.js";

const APP = "https://app.edos.example";
const SITE = "https://edos.example";

/** The answer of Render while the app wakes up, as Render sent it on 2027-01-01. */
function renderWaking(): Response {
  return new Response("<title>Render - Application loading</title>", {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "retry-after": "5", "x-render-routing": "hibernate-pending-wake" },
  });
}

function pageRequest(path = "/app?try=abc"): Request {
  return new Request(`${APP}${path}`, {
    headers: { accept: "text/html,application/xhtml+xml", "sec-fetch-mode": "navigate" },
  });
}

/** A network that answers every request with this response, and keeps the URLs that it got. */
function network(response: () => Response): Network & { urls: string[] } {
  const urls: string[] = [];
  const send = async (request: Request) => {
    urls.push(request.url);
    return response();
  };
  return Object.assign(send, { urls });
}

test("while Render wakes the app, a person who opens a page sees the page of Edos", async () => {
  const res = await handle(pageRequest(), { network: network(renderWaking), siteUrl: SITE });
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("retry-after"), "5");
  assert.match(res.headers.get("content-type") ?? "", /text\/html/);
  const page = await res.text();
  assert.match(page, /<title>Edos is waking up<\/title>/);
  assert.doesNotMatch(page, /Render - Application loading/);
});

test("a browser with no Sec-Fetch headers also gets the page of Edos when it asks for HTML", async () => {
  const request = new Request(`${APP}/app`, { headers: { accept: "text/html" } });
  const res = await handle(request, { network: network(renderWaking), siteUrl: SITE });
  assert.match(await res.text(), /Edos is waking up/);
});

test("a fetch from a script gets the answer of Render unchanged, so the page can ask again", async () => {
  const request = new Request(`${APP}/api/wake`, { headers: { accept: "*/*", "sec-fetch-mode": "cors" } });
  const res = await handle(request, { network: network(renderWaking), siteUrl: SITE });
  assert.equal(res.headers.get("x-render-routing"), "hibernate-pending-wake");
  assert.match(await res.text(), /Render - Application loading/);
});

test("a POST gets the answer of Render unchanged", async () => {
  const request = new Request(`${APP}/api/try`, { method: "POST", headers: { accept: "text/html" }, body: "{}" });
  const res = await handle(request, { network: network(renderWaking), siteUrl: SITE });
  assert.equal(res.headers.get("x-render-routing"), "hibernate-pending-wake");
});

test("when the app runs, every answer of the app passes unchanged, a 503 of the app too", async () => {
  const ok = await handle(pageRequest(), { network: network(() => new Response("the app")), siteUrl: SITE });
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), "the app");

  // The page that the old instance shows during a deploy (scripts/render/restarting.mjs) has no Render header.
  const restartPage = network(() => new Response("Edos is restarting", { status: 503 }));
  const restarting = await handle(pageRequest(), { network: restartPage, siteUrl: SITE });
  assert.equal(await restarting.text(), "Edos is restarting");
});

test("the app gets the request as the visitor sent it", async () => {
  let received: Request | undefined;
  const app: Network = async (request) => {
    received = request;
    return new Response(null, { status: 204 });
  };
  const sent = new Request(`${APP}/api/try`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: SITE },
    body: JSON.stringify({ url: "https://youtu.be/x" }),
  });
  await handle(sent, { network: app, siteUrl: SITE });
  assert.equal(received?.url, `${APP}/api/try`);
  assert.equal(received?.method, "POST");
  assert.equal(received?.headers.get("origin"), SITE);
  assert.deepEqual(await received?.json(), { url: "https://youtu.be/x" });
});

test("the page gets its fonts from the landing page, not from the sleeping app", async () => {
  const net = network(() => new Response("woff2 bytes", { headers: { "content-type": "application/octet-stream" } }));
  const res = await handle(new Request(`${APP}${WAKE_FONTS_PATH}${WAKE_FONTS.display}`), { network: net, siteUrl: SITE });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "font/woff2");
  assert.match(res.headers.get("cache-control") ?? "", /max-age=\d+/);
  assert.equal(await res.text(), "woff2 bytes");
  assert.deepEqual(net.urls, [`${SITE}/fonts/${WAKE_FONTS.display}`]);
});

test("the font path gives only the two fonts of the page, so it cannot fetch other files", async () => {
  // A plain "../" leaves the font path when the URL is parsed, so these paths stay inside it.
  const paths = ["index.html", "%2e%2e%2fapp", `${WAKE_FONTS.body}/x`, ""].map((name) => `${WAKE_FONTS_PATH}${name}`);
  for (const path of paths) {
    const net = network(() => new Response("never"));
    const res = await handle(new Request(`${APP}${path}`), { network: net, siteUrl: SITE });
    assert.equal(res.status, 404, path);
    assert.deepEqual(net.urls, [], path);
  }
});

test("the page loads its fonts from its own address, and nothing from the sleeping app", () => {
  const page = wakePage(SITE);
  const loads = page.match(/url\("[^"]*"\)|<link[^>]*href="[^"]*"|src="[^"]*"/g) ?? [];
  assert.ok(loads.length > 0);
  for (const load of loads) assert.ok(load.includes(WAKE_FONTS_PATH), `the page loads ${load}`);
  // The wordmark links to the landing page, and the script asks the app itself.
  assert.match(page, new RegExp(`<a class="wordmark" href="${SITE}/"`));
  assert.match(page, /fetch\("\/api\/wake"/);
});
