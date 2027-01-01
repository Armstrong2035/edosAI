/**
 * npm run site:build
 *
 * Builds the landing page in dist/site/ for Cloudflare (cf deploy, see cloudflare.config.ts). Set two addresses:
 *   SITE_URL  the address of the landing page, for example https://edosapp.com
 *   APP_URL   the address of the app, for example https://app.edosapp.com
 *
 * For a preview on this computer, use npm run site.
 */
import path from "node:path";
import { buildSite, REPO_ROOT, SITE_OUT_DIR, siteAddress } from "./buildSite.js";

try {
  const addresses = {
    siteUrl: siteAddress("SITE_URL", process.env.SITE_URL),
    appUrl: siteAddress("APP_URL", process.env.APP_URL),
  };
  buildSite(addresses);
  console.log(`[site] Built ${path.relative(REPO_ROOT, SITE_OUT_DIR)} for ${addresses.siteUrl}. The app is at ${addresses.appUrl}.`);
} catch (err) {
  // A wrong address is the usual cause, so the message is enough. The static host shows it in the build log.
  console.error(`[site] The build stopped. ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
