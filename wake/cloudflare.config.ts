/**
 * The Worker in front of the app: while Render wakes the free app, visitors see the page of Edos
 * (wakePage.ts), not the page of Render. handle.ts has the rules.
 *
 * Run cf from wake/ only (AGENTS.md): cd wake; cf deploy
 */
import { defineConfig, triggers } from "cf/config";

export default defineConfig({
  worker: {
    name: "edos-wake",
    entrypoint: "./worker.ts",
    compatibilityDate: "2026-12-30",
    // A route, not a custom domain: a fetch from the Worker to the same address then goes to Render.
    // The DNS record "app" must have the proxy on, or Cloudflare sends no request to the Worker.
    triggers: [triggers.fetch({ pattern: "app.edosapp.com/*", zone: "edosapp.com" })],
    // The workers.dev address contains the name of the account, so the Worker uses only its route.
    workersDev: false,
    previewUrls: false,
  },
});
