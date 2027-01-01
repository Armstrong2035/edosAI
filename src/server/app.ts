import express from "express";
import { config } from "../config.js";
import { TOOLS } from "../tools/registry.js";
import { redirectToAppAddress } from "./appAddress.js";
import { authHandler, isDeployed, requireWorkspace, sessionRoute } from "./auth.js";
import { billingApi, billingWebhook } from "./billingRoutes.js";
import { boardApi } from "./boardRoutes.js";
import { brandApi } from "./brandRoutes.js";
import { directionApi } from "./directionRoutes.js";
import { intelApi } from "./intelRoutes.js";
import { createMcpRouter } from "./mcpRoutes.js";
import { publicPages } from "./publicRoutes.js";
import { api } from "./routes.js";
import { allowSiteOrigin } from "./siteOrigin.js";
import { storageApi } from "./storageRoutes.js";
import { templateApi } from "./templateRoutes.js";
import { toneApi } from "./toneRoutes.js";
import { createTryApi } from "./tryRoutes.js";

/**
 * Builds the Express application with the move from the Render address to the domain of the app,
 * Better Auth, workspace-scoped API routes,
 * workspace-checked `/storage` serving, the try of the landing page (`/api/try`), the public
 * routes (`/`, robots.txt and `/api/wake`), the MCP server at `/mcp` with its OAuth discovery
 * documents and its connect pages, the app at `/app`, and static dashboard files.
 * The landing page itself is a separate static site (site/).
 */
export function createApp(): express.Express {
  const app = express();

  // Sign-in works only at the address of the app, so a visitor at the Render address goes there.
  app.use(redirectToAppAddress({ appUrl: config.auth.baseUrl, renderUrl: config.auth.renderUrl }));

  // Better Auth reads its own request body stream, so mount it before express.json().
  app.all("/api/auth/*", authHandler);
  app.get("/api/me", sessionRoute);

  // The landing page has another address. Its wake request and its try call this server, so these
  // two paths answer the CORS questions of the browser.
  const local = !isDeployed(config.auth.baseUrl, process.env.NODE_ENV);
  app.use(["/api/wake", "/api/try"], allowSiteOrigin({ siteUrl: config.site.url, local }));

  // "/" sends a visitor to the landing page, and /api/wake needs no account, so these come before the workspace routes.
  app.use(publicPages);

  // The Bachs signature covers the exact bytes of the body, so the webhook reads the body before express.json().
  app.post("/api/billing/webhook", ...billingWebhook);

  // The MCP server and its sign-in pages. The MCP handler reads its own body, so it comes before express.json().
  app.use(createMcpRouter());

  // Design exports arrive as base64 JSON, so the limit has to clear a large PNG.
  app.use(express.json({ limit: "30mb" }));

  app.use("/api/billing", requireWorkspace, billingApi);
  app.use("/api/templates", requireWorkspace, templateApi);
  app.use("/api/directions", requireWorkspace, directionApi);
  app.use("/api/brands", requireWorkspace, brandApi);
  app.use("/api/tones", requireWorkspace, toneApi);
  app.use("/api/intel", requireWorkspace, intelApi);
  app.use("/api/board", requireWorkspace, boardApi);
  // The try of the landing page works with no account. Only its claim needs one, so it checks the session itself.
  app.use("/api/try", createTryApi(TOOLS));
  app.use("/api", requireWorkspace, api);
  app.use("/storage", requireWorkspace, storageApi);

  // The app is at "/app", with hash routes after it.
  app.get("/app", (_req, res) => res.sendFile("index.html", { root: config.publicDir }));

  app.use(express.static(config.publicDir));

  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("[server]", err);
    res.status(500).json({ error: err.message });
  });

  return app;
}
