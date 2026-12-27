import express from "express";
import { config } from "../config.js";
import { TOOLS } from "../tools/registry.js";
import { authHandler, requireWorkspace, sessionRoute } from "./auth.js";
import { billingApi, billingWebhook } from "./billingRoutes.js";
import { boardApi } from "./boardRoutes.js";
import { brandApi } from "./brandRoutes.js";
import { directionApi } from "./directionRoutes.js";
import { intelApi } from "./intelRoutes.js";
import { publicPages } from "./publicRoutes.js";
import { api } from "./routes.js";
import { storageApi } from "./storageRoutes.js";
import { templateApi } from "./templateRoutes.js";
import { toneApi } from "./toneRoutes.js";
import { createTryApi } from "./tryRoutes.js";

/**
 * Builds the Express application with Better Auth, workspace-scoped API routes,
 * workspace-checked `/storage` serving, the try on the landing page (`/api/try`), the public pages (the landing page at `/`, robots.txt
 * and sitemap.xml), the app at `/app`, and static dashboard files.
 */
export function createApp(): express.Express {
  const app = express();

  // Better Auth reads its own request body stream, so mount it before express.json().
  app.all("/api/auth/*", authHandler);
  app.get("/api/me", sessionRoute);

  // The Bachs signature covers the exact bytes of the body, so the webhook reads the body before express.json().
  app.post("/api/billing/webhook", ...billingWebhook);

  // Design exports arrive as base64 JSON, so the limit has to clear a large PNG.
  app.use(express.json({ limit: "30mb" }));

  app.use("/api/billing", requireWorkspace, billingApi);
  app.use("/api/templates", requireWorkspace, templateApi);
  app.use("/api/directions", requireWorkspace, directionApi);
  app.use("/api/brands", requireWorkspace, brandApi);
  app.use("/api/tones", requireWorkspace, toneApi);
  app.use("/api/intel", requireWorkspace, intelApi);
  app.use("/api/board", requireWorkspace, boardApi);
  // The try on the landing page works with no account. Only its claim needs one, so it checks the session itself.
  app.use("/api/try", createTryApi(TOOLS));
  app.use("/api", requireWorkspace, api);
  app.use("/storage", requireWorkspace, storageApi);

  // A visitor at "/" sees the public landing page. The app is at "/app", with hash routes after it.
  app.use(publicPages);
  app.get("/app", (_req, res) => res.sendFile("index.html", { root: config.publicDir }));

  app.use(express.static(config.publicDir));

  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("[server]", err);
    res.status(500).json({ error: err.message });
  });

  return app;
}
