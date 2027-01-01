/**
 * npm run site
 *
 * Builds the landing page for this computer and serves it at http://localhost:3001 (SITE_PORT).
 * The links and the try go to the app at http://localhost:3000 (PORT). Start the app with npm run dev.
 */
import express from "express";
import { config } from "../src/config.js";
import { buildSite, SITE_OUT_DIR } from "./buildSite.js";

const addresses = {
  siteUrl: `http://localhost:${config.site.previewPort}`,
  appUrl: `http://localhost:${config.port}`,
};
buildSite(addresses);

const app = express();
app.use(express.static(SITE_OUT_DIR));
app.listen(config.site.previewPort, () => {
  console.log(`[site] The landing page is at ${addresses.siteUrl}. The app must run at ${addresses.appUrl} (npm run dev).`);
});
