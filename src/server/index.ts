import express from "express";
import { config, usingMockLLM, visionEnabled } from "../config.js";
import { closeDb } from "../db/index.js";
import { installModelCallRecorder } from "../db/repo.js";
import { shutdownBrowser } from "../render/browser.js";
import { api } from "./routes.js";
import { brandApi } from "./brandRoutes.js";
import { directionApi } from "./directionRoutes.js";
import { intelApi } from "./intelRoutes.js";
import { templateApi } from "./templateRoutes.js";
import { bootstrap } from "./bootstrap.js";

const app = express();
installModelCallRecorder();

// Design exports arrive as base64 JSON, so the limit has to clear a large PNG.
app.use(express.json({ limit: "30mb" }));
app.use("/api/templates", templateApi);
app.use("/api/directions", directionApi);
app.use("/api/brands", brandApi);
app.use("/api/intel", intelApi);
app.use("/api", api);
app.use("/storage", express.static(config.storageDir, { maxAge: "1h" }));
app.use(express.static(config.publicDir));

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[server]", err);
  res.status(500).json({ error: err.message });
});

const server = app.listen(config.port, () => {
  console.log(`\n  Carousel generator  →  http://localhost:${config.port}`);
  console.log(`  content : ${usingMockLLM ? "MOCK (no DEEPSEEK_API_KEY set)" : "DeepSeek"}`);
  console.log(
    `  vision  : ${visionEnabled ? `${config.vision.model} @ ${config.vision.sampleRate * 100}% of slides` : "off"}`,
  );
  console.log(`  workers : ${config.jobConcurrency} jobs / ${config.renderConcurrency} pages\n`);
});

// Thumbnails render in the background so the server is reachable immediately.
void bootstrap().catch((err) => console.error("[bootstrap]", err));

async function shutdown(signal: string): Promise<void> {
  console.log(`\n[server] ${signal} — shutting down`);
  server.close();
  await shutdownBrowser();
  closeDb();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
