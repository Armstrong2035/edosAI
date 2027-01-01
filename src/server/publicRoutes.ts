import express from "express";
import { config } from "../config.js";

/**
 * The public routes of the app's own address. The landing page is a separate static site
 * (site/, npm run site:build). That site has its own robots.txt and sitemap.xml.
 *
 * - "/" sends a visitor to the landing page. With no SITE_URL (a local run), "/" opens the app.
 * - robots.txt keeps crawlers out of the private paths. The app pages have a noindex tag.
 * - /api/wake starts the server. The landing page calls it when it opens, because the free
 *   server sleeps when nobody uses it.
 */
export const publicPages = express.Router();

/** The paths that crawlers do not read. They answer only to a signed-in workspace. */
const PRIVATE_PATHS = ["/api/", "/storage/"] as const;

function robotsTxt(): string {
  // A crawler must read the app page to see its noindex tag, so robots.txt does not block it.
  const disallowed = PRIVATE_PATHS.map((privatePath) => `Disallow: ${privatePath}`);
  return ["User-agent: *", ...disallowed, ""].join("\n");
}

// Render checks the health of the server with GET /. Render counts a redirect as healthy.
publicPages.get("/", (_req, res) => {
  if (config.site.url) res.redirect(301, `${config.site.url}/`);
  else res.redirect(302, "/app");
});

publicPages.get("/robots.txt", (_req, res) => {
  res.type("text/plain").send(robotsTxt());
});

publicPages.get("/api/wake", (_req, res) => {
  res.set("cache-control", "no-store").status(204).end();
});
