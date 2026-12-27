import { promises as fs } from "node:fs";
import path from "node:path";
import express from "express";
import { config } from "../config.js";
import { CREDIT_PLANS } from "../credits/rates.js";

/**
 * The pages that search engines read: the landing page at "/", robots.txt and sitemap.xml.
 * The app and the editor have a noindex tag, so search results show only the landing page.
 */
export const publicPages = express.Router();

const SITE_NAME = "Edos";

/** A local run with no BETTER_AUTH_URL uses the local server. The address never comes from a request header. */
const SITE_URL = config.site.url || `http://localhost:${config.port}`;

const LANDING_FILE = path.join(config.publicDir, "landing.html");

/** The paths that sitemap.xml lists. The landing page is the only public page. */
const INDEXED_PATHS = ["/"] as const;

/** The paths that crawlers do not read. They answer only to a signed-in workspace. */
const PRIVATE_PATHS = ["/api/", "/storage/"] as const;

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

/** Fills the placeholders of public/landing.html: {siteUrl} and {structuredData}. */
function fillLandingPage(html: string, siteUrl: string): string {
  // "<" in the JSON could close the script element, so the JSON writes it as an escape.
  const json = JSON.stringify(structuredData(siteUrl)).replace(/</g, "\\u003c");
  // A function as the replacement stops String.replace from reading "$" patterns in the text.
  return html.replaceAll("{siteUrl}", () => siteUrl).replace("{structuredData}", () => json);
}

function robotsTxt(siteUrl: string): string {
  const disallowed = PRIVATE_PATHS.map((privatePath) => `Disallow: ${privatePath}`);
  return ["User-agent: *", ...disallowed, "", `Sitemap: ${siteUrl}/sitemap.xml`, ""].join("\n");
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

// The server reads the file for each request, so an edit to the landing page shows with no restart.
publicPages.get("/", async (_req, res, next) => {
  try {
    const html = await fs.readFile(LANDING_FILE, "utf8");
    res.type("html").send(fillLandingPage(html, SITE_URL));
  } catch (err) {
    next(err);
  }
});

// express.static can send the landing page at a second address. One address keeps one page in search results.
publicPages.get("/landing.html", (_req, res) => res.redirect(301, "/"));

publicPages.get("/robots.txt", (_req, res) => {
  res.type("text/plain").send(robotsTxt(SITE_URL));
});

publicPages.get("/sitemap.xml", (_req, res) => {
  res.type("application/xml").send(sitemapXml(SITE_URL));
});
