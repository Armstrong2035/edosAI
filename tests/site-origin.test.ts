/**
 * The try of the landing page calls POST /api/try from the address of the landing page.
 * The browser asks the server first (CORS). The server says yes to that address only, and on a
 * local run also to a preview of the landing page on localhost.
 */
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { allowSiteOrigin, isSiteOrigin } from "../src/server/siteOrigin.js";

const SITE = "https://edos.example";
const deployed = { siteUrl: `${SITE}/`, local: false };

const app = express();
app.use(express.json());
app.use(
  "/api/try",
  allowSiteOrigin(deployed),
  express.Router().post("/", (_req, res) => {
    res.json({ ok: true });
  }),
);
const server = app.listen(0);
let base = "";

before(() => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

/** The question that a browser asks before it sends the POST of the try. */
function preflight(origin: string): Promise<Response> {
  return fetch(`${base}/api/try`, {
    method: "OPTIONS",
    headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "content-type" },
  });
}

test("the address of the landing page may call the try", () => {
  assert.equal(isSiteOrigin(SITE, deployed), true);
  assert.equal(isSiteOrigin("https://other.example", deployed), false);
  assert.equal(isSiteOrigin("http://edos.example", deployed), false);
  assert.equal(isSiteOrigin("", deployed), false);
});

test("a preview on localhost may call the try only on a local run", () => {
  assert.equal(isSiteOrigin("http://localhost:3001", deployed), false);
  assert.equal(isSiteOrigin("http://localhost:3001", { siteUrl: "", local: true }), true);
  assert.equal(isSiteOrigin("http://127.0.0.1:3001", { siteUrl: "", local: true }), true);
  assert.equal(isSiteOrigin("http://evil.example", { siteUrl: "", local: true }), false);
});

test("the server says yes to the question from the landing page", async () => {
  const res = await preflight(SITE);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), SITE);
  assert.equal(res.headers.get("access-control-allow-methods"), "GET, POST");
  assert.equal(res.headers.get("access-control-allow-headers"), "content-type");
  assert.equal(res.headers.get("access-control-allow-credentials"), null);
  assert.match(res.headers.get("vary") ?? "", /Origin/);
});

test("the server does not say yes to another address", async () => {
  const res = await preflight("https://other.example");
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  assert.equal(res.headers.get("access-control-allow-methods"), null);
});

test("the POST of the try from the landing page gets the allow header", async () => {
  const res = await fetch(`${base}/api/try`, {
    method: "POST",
    headers: { origin: SITE, "content-type": "application/json" },
    body: JSON.stringify({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), SITE);
});

test("a call with no Origin, from the app itself, works as before", async () => {
  const res = await fetch(`${base}/api/try`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), null);
});
