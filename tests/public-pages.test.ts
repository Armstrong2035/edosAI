/**
 * The public routes of the app's own address. The landing page is a separate site (tests/site.test.ts),
 * so "/" sends a visitor there, and search results show only the landing page.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, test } from "node:test";
import express from "express";

// The "/" at the end proves that the address of the landing page never gets two slashes.
process.env.SITE_URL = "https://edos.example/";
const SITE = "https://edos.example";

const { config } = await import("../src/config.js");
const { publicPages } = await import("../src/server/publicRoutes.js");

const app = express();
app.use(publicPages);
const server = app.listen(0);
let base = "";

before(() => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

function get(route: string): Promise<Response> {
  return fetch(`${base}${route}`, { redirect: "manual" });
}

test("/ sends a visitor to the landing page for good", async () => {
  const res = await get("/");
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), `${SITE}/`);
});

test("robots.txt keeps crawlers out of the private paths only, and names no sitemap", async () => {
  const res = await get("/robots.txt");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /text\/plain/);
  const robots = await res.text();

  assert.match(robots, /^Disallow: \/api\/$/m);
  assert.match(robots, /^Disallow: \/storage\/$/m);
  // A crawler must read the app page to see its noindex tag, so robots.txt does not block it.
  assert.doesNotMatch(robots, /^Disallow: \/(app)?$/m);
  // The sitemap belongs to the landing page, on its own address.
  assert.doesNotMatch(robots, /^Sitemap:/m);
});

test("/api/wake answers with no account, and no cache keeps the answer", async () => {
  const res = await get("/api/wake");
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("every page in public/ has a noindex tag", () => {
  const pages = fs.readdirSync(config.publicDir).filter((name) => name.endsWith(".html"));
  assert.ok(pages.includes("index.html"), "the app page is not in public/");
  for (const page of pages) {
    const html = fs.readFileSync(path.join(config.publicDir, page), "utf8");
    assert.match(html, /<meta name="robots" content="noindex">/, `${page} has no noindex tag`);
  }
});
