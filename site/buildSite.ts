/**
 * Builds the landing page as plain files, for the static host (a Cloudflare Worker, site/cloudflare.config.ts).
 *
 * The landing page and the app have different addresses. The build fills in the
 * two addresses and the structured data, writes robots.txt and sitemap.xml, and
 * copies the files that the page uses. Some of these files come from public/,
 * because the app uses them too: one copy of each file stays in the repo.
 *
 * site/build.ts (npm run site:build) and site/serve.ts (npm run site) use this module.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CREDIT_PLANS } from "../src/credits/rates.js";

const SITE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.dirname(SITE_DIR);
const PUBLIC_DIR = path.join(REPO_ROOT, "public");

/** The folder that the static host serves. */
export const SITE_OUT_DIR = path.join(REPO_ROOT, "dist", "site");

const SITE_NAME = "Edos";

/** The page that gets the addresses and the structured data. */
const PAGE_FILE = "index.html";

/** The files of site/ that the page uses with no change. */
const SITE_FILES = ["try.js", "social-card.jpg"] as const;

/** The files and folders of public/ that the landing page shares with the app. */
const SHARED_FROM_PUBLIC = ["landingHandoff.js", "youtubeLink.js", "fonts", "themes"] as const;

/** The paths that sitemap.xml lists. The landing page is the only page for now. */
const INDEXED_PATHS = ["/"] as const;

export type SiteAddresses = {
  /** The address of the landing page, for example https://edosapp.com. */
  siteUrl: string;
  /** The address of the app, for example https://app.edosapp.com. */
  appUrl: string;
};

/**
 * Returns the origin of an http or https address, with no "/" at the end.
 * A missing or wrong value stops the build, because the page must not link to a wrong address.
 */
export function siteAddress(name: string, value: string | undefined): string {
  const text = value?.trim() ?? "";
  if (text === "") throw new Error(`${name} is not set. Give the full address, for example https://edosapp.com.`);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`${name} is not an address: "${text}". Give the full address, for example https://edosapp.com.`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`${name} must start with https:// or http://, not "${url.protocol}".`);
  }
  return url.origin;
}

/**
 * The schema.org data of the landing page. The WebSite entry lets search results show the name "Edos".
 * The prices come from CREDIT_PLANS, so they always agree with the plans.
 */
function structuredData(siteUrl: string): object {
  const prices = CREDIT_PLANS.map((plan) => plan.priceMonthlyUsd);
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": `${siteUrl}/#website`, name: SITE_NAME, url: `${siteUrl}/` },
      {
        "@type": "SoftwareApplication",
        name: SITE_NAME,
        url: `${siteUrl}/`,
        applicationCategory: "DesignApplication",
        operatingSystem: "Web",
        offers: {
          "@type": "AggregateOffer",
          priceCurrency: "USD",
          lowPrice: Math.min(...prices),
          highPrice: Math.max(...prices),
          offerCount: prices.length,
        },
      },
    ],
  };
}

/** Fills the placeholders of site/index.html: {siteUrl}, {appUrl} and {structuredData}. */
export function fillPage(html: string, addresses: SiteAddresses): string {
  // "<" in the JSON could close the script element, so the JSON writes it as an escape.
  const json = JSON.stringify(structuredData(addresses.siteUrl)).replace(/</g, "\\u003c");
  // A function as the replacement stops String.replace from reading "$" patterns in the text.
  return html
    .replaceAll("{siteUrl}", () => addresses.siteUrl)
    .replaceAll("{appUrl}", () => addresses.appUrl)
    .replace("{structuredData}", () => json);
}

function robotsTxt(siteUrl: string): string {
  return ["User-agent: *", "Allow: /", "", `Sitemap: ${siteUrl}/sitemap.xml`, ""].join("\n");
}

function sitemapXml(siteUrl: string): string {
  const entries = INDEXED_PATHS.map((indexedPath) => `  <url><loc>${siteUrl}${indexedPath}</loc></url>`);
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    ...entries,
    `</urlset>`,
    "",
  ].join("\n");
}

/**
 * Writes the landing page and its files to outDir.
 * The build first deletes outDir, so that no file from an earlier build stays on the site.
 */
export function buildSite(addresses: SiteAddresses, outDir: string = SITE_OUT_DIR): void {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const page = fs.readFileSync(path.join(SITE_DIR, PAGE_FILE), "utf8");
  fs.writeFileSync(path.join(outDir, PAGE_FILE), fillPage(page, addresses));
  for (const file of SITE_FILES) fs.copyFileSync(path.join(SITE_DIR, file), path.join(outDir, file));
  for (const entry of SHARED_FROM_PUBLIC) {
    fs.cpSync(path.join(PUBLIC_DIR, entry), path.join(outDir, entry), { recursive: true });
  }
  fs.writeFileSync(path.join(outDir, "robots.txt"), robotsTxt(addresses.siteUrl));
  fs.writeFileSync(path.join(outDir, "sitemap.xml"), sitemapXml(addresses.siteUrl));
}
