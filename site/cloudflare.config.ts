/**
 * The Cloudflare settings of the landing page. The landing page is an assets-only Worker: it has no
 * server code. Run cf from site/, because cf reads this file from the folder where it runs:
 *
 *   npm run site:build          (at the root of the repo, with SITE_URL and APP_URL)
 *   cd site
 *   cf deploy ../dist/site
 */
import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "edos-site",
    compatibilityDate: "2026-12-30",
    // The zone edosapp.com is in Cloudflare. The canonical tag of the page names the root domain.
    domains: ["edosapp.com", "www.edosapp.com"],
    // The workers.dev address contains the name of the account, so the site uses only its own domain.
    workersDev: false,
    previewUrls: false,
  },
});
