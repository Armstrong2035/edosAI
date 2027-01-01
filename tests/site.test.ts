/**
 * The landing page is a separate static site (site/). npm run site:build fills in the address of
 * the landing page, the address of the app and the structured data, and copies the files that
 * the page uses. Search results show the landing page with one address and a share picture.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { buildSite, siteAddress } from "../site/buildSite.js";
import { CREDIT_PLANS } from "../src/credits/rates.js";

const SITE = "https://edos.example";
const APP = "https://app.edos.example";

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-site-"));
// The "/" at the end proves that the addresses never get two slashes.
buildSite({ siteUrl: siteAddress("SITE_URL", `${SITE}/`), appUrl: siteAddress("APP_URL", `${APP}/`) }, outDir);
const html = fs.readFileSync(path.join(outDir, "index.html"), "utf8");

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

function tagContent(pattern: RegExp): string {
  const match = html.match(pattern);
  assert.ok(match, `the landing page has no tag that matches ${String(pattern)}`);
  return match[1];
}

/** The files that a page or a script names with a relative address: src, href, url() and module imports. */
function relativeFilesIn(text: string): string[] {
  const patterns = [/(?:src|href)="([^"]+)"/g, /url\("([^"]+)"\)/g, /from "([^"]+)"/g];
  const addresses = patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1]));
  return addresses.filter((address) => !/^(?:[a-z]+:|#|\/\/)/i.test(address)).map((address) => address.replace(/^\.?\//, ""));
}

test("the landing page names one address and a share picture, and keeps no placeholder", () => {
  assert.equal(tagContent(/<link rel="canonical" href="([^"]*)">/), `${SITE}/`);
  assert.equal(tagContent(/<meta property="og:url" content="([^"]*)">/), `${SITE}/`);
  assert.equal(tagContent(/<meta name="twitter:card" content="([^"]*)">/), "summary_large_image");
  assert.doesNotMatch(html, /\{siteUrl\}|\{appUrl\}|\{structuredData\}/);

  const image = tagContent(/<meta property="og:image" content="([^"]*)">/);
  assert.ok(image.startsWith(`${SITE}/`), `the share picture ${image} is not on the site`);
  const imageFile = path.join(outDir, image.slice(SITE.length));
  assert.ok(fs.existsSync(imageFile), `the share picture ${imageFile} is not in the build. Run npm run social-card.`);
});

test("the structured data names the site and gives the price range of the plans", () => {
  const json = tagContent(/<script type="application\/ld\+json">(.*?)<\/script>/s);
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

test("each link and form into the app goes to the address of the app", () => {
  assert.equal(tagContent(/<meta name="edos-app" content="([^"]*)">/), APP);
  const targets = [...html.matchAll(/(?:href|action)="([^"]*\/app\b[^"]*)"/g)].map((match) => match[1]);
  assert.ok(targets.length > 0, "the landing page has no link into the app");
  for (const target of targets) assert.ok(target.startsWith(`${APP}/app`), `${target} does not go to the app at ${APP}`);
});

test("every file that the page and its scripts name is in the build", () => {
  const scripts = ["try.js", "landingHandoff.js"].map((file) => fs.readFileSync(path.join(outDir, file), "utf8"));
  const files = new Set([html, ...scripts].flatMap(relativeFilesIn));
  assert.ok(files.has("try.js"), "the landing page does not load try.js");
  for (const file of files) assert.ok(fs.existsSync(path.join(outDir, file)), `${file} is not in the build`);
});

test("robots.txt lets crawlers read the site and names the sitemap", () => {
  const robots = fs.readFileSync(path.join(outDir, "robots.txt"), "utf8");
  assert.match(robots, new RegExp(`^Sitemap: ${SITE}/sitemap\\.xml$`, "m"));
  assert.doesNotMatch(robots, /^Disallow: \/\S*$/m);
});

test("sitemap.xml lists the landing page", () => {
  const sitemap = fs.readFileSync(path.join(outDir, "sitemap.xml"), "utf8");
  assert.match(sitemap, new RegExp(`<loc>${SITE}/</loc>`));
});

test("a missing or wrong address stops the build", () => {
  assert.throws(() => siteAddress("SITE_URL", undefined), /SITE_URL is not set/);
  assert.throws(() => siteAddress("SITE_URL", "  "), /SITE_URL is not set/);
  assert.throws(() => siteAddress("APP_URL", "app.edosapp.com"), /APP_URL is not an address/);
  assert.throws(() => siteAddress("SITE_URL", "ftp://edosapp.com"), /must start with https:\/\//);
  assert.equal(siteAddress("SITE_URL", " https://edosapp.com/ "), "https://edosapp.com");
});
