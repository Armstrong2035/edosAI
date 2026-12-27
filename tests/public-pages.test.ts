/**
 * The pages that search engines read: the landing page, robots.txt and sitemap.xml.
 * Search results show only the landing page, with one address and a share picture.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, test } from "node:test";
import express from "express";

// The "/" at the end proves that the site address never gets two slashes.
process.env.BETTER_AUTH_URL = "https://edos.example/";
const SITE = "https://edos.example";

const { config } = await import("../src/config.js");
const { CREDIT_PLANS } = await import("../src/credits/rates.js");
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

function tagContent(html: string, pattern: RegExp): string {
  const match = html.match(pattern);
  assert.ok(match, `the landing page has no tag that matches ${String(pattern)}`);
  return match[1];
}

test("the landing page names one address and a share picture, and keeps no placeholder", async () => {
  const res = await get("/");
  assert.equal(res.status, 200);
  const html = await res.text();

  assert.equal(tagContent(html, /<link rel="canonical" href="([^"]*)">/), `${SITE}/`);
  assert.equal(tagContent(html, /<meta property="og:url" content="([^"]*)">/), `${SITE}/`);
  assert.equal(tagContent(html, /<meta name="twitter:card" content="([^"]*)">/), "summary_large_image");
  assert.doesNotMatch(html, /\{siteUrl\}|\{structuredData\}/);

  const image = tagContent(html, /<meta property="og:image" content="([^"]*)">/);
  assert.ok(image.startsWith(`${SITE}/`), `the share picture ${image} is not on the site`);
  const imageFile = path.join(config.publicDir, image.slice(SITE.length));
  assert.ok(fs.existsSync(imageFile), `the share picture ${imageFile} does not exist. Run npm run social-card.`);
});

test("the structured data names the site and gives the price range of the plans", async () => {
  const html = await (await get("/")).text();
  const json = tagContent(html, /<script type="application\/ld\+json">(.*?)<\/script>/s);
  const graph = (JSON.parse(json) as { "@graph": Array<Record<string, unknown>> })["@graph"];

  const website = graph.find((entry) => entry["@type"] === "WebSite");
  assert.equal(website?.name, "Edos");
  assert.equal(website?.url, `${SITE}/`);

  const offers = graph.find((entry) => entry["@type"] === "SoftwareApplication")?.offers as Record<string, unknown>;
  const prices = CREDIT_PLANS.map((plan) => plan.priceMonthlyUsd);
  assert.equal(offers.lowPrice, Math.min(...prices));
  assert.equal(offers.highPrice, Math.max(...prices));
  assert.equal(offers.offerCount, CREDIT_PLANS.length);
});

test("the landing page has one address: /landing.html moves to /", async () => {
  const res = await get("/landing.html");
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), "/");
});

test("robots.txt names the sitemap and keeps crawlers out of the private paths only", async () => {
  const res = await get("/robots.txt");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /text\/plain/);
  const robots = await res.text();

  assert.match(robots, new RegExp(`^Sitemap: ${SITE}/sitemap\\.xml$`, "m"));
  assert.match(robots, /^Disallow: \/api\/$/m);
  assert.match(robots, /^Disallow: \/storage\/$/m);
  // A crawler must read the app page to see its noindex tag, so robots.txt does not block it.
  assert.doesNotMatch(robots, /^Disallow: \/(app)?$/m);
});

test("sitemap.xml lists the landing page", async () => {
  const res = await get("/sitemap.xml");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /application\/xml/);
  assert.match(await res.text(), new RegExp(`<loc>${SITE}/</loc>`));
});

test("every page in public/ except the landing page has a noindex tag", () => {
  const pages = fs.readdirSync(config.publicDir).filter((name) => name.endsWith(".html") && name !== "landing.html");
  assert.ok(pages.includes("index.html"), "the app page is not in public/");
  for (const page of pages) {
    const html = fs.readFileSync(path.join(config.publicDir, page), "utf8");
    assert.match(html, /<meta name="robots" content="noindex">/, `${page} has no noindex tag`);
  }
});
