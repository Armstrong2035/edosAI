import { recordStaffEmails } from "../accounts/staff.js";
import { config, googleAuthEnabled, usingMockLLM, visionEnabled } from "../config.js";
import { closeDb } from "../db/index.js";
import { installModelCallRecorder } from "../db/repo.js";
import { failInterruptedVariants } from "../pipeline/runner.js";
import { shutdownBrowser } from "../render/browser.js";
import { createApp } from "./app.js";
import { ensureAuth } from "./auth.js";
import { bootstrap } from "./bootstrap.js";

installModelCallRecorder();
// The job queue lives in memory. Jobs that the last stop cut off fail now, and their credits come back.
const interrupted = failInterruptedVariants();
if (interrupted) console.log(`[startup] ${interrupted} version(s) that the last stop cut off failed. Their credits came back.`);
for (const email of recordStaffEmails()) {
  console.warn(
    `[startup] STAFF_EMAILS lists ${email}, but no account with that email existed before it was listed, so it has no staff access. Remove the email, let the person sign up, then add the email again.`,
  );
}
const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`\n  Carousel generator  →  http://localhost:${config.port}`);
  console.log(`  app     : http://localhost:${config.port}/app`);
  console.log(`  auth    : Better Auth (email/password${googleAuthEnabled ? " + Google" : ""})`);
  console.log(`  content : ${usingMockLLM ? "MOCK (no DEEPSEEK_API_KEY set)" : "DeepSeek"}`);
  console.log(
    `  vision  : ${visionEnabled ? `${config.vision.model} @ ${config.vision.sampleRate * 100}% of slides` : "off"}`,
  );
  console.log(`  workers : ${config.jobConcurrency} jobs / ${config.renderConcurrency} pages\n`);
});

// Auth migrations and thumbnails run immediately in the background so the port opens fast.
void Promise.all([ensureAuth(), bootstrap()]).catch((err) => console.error("[startup]", err));

async function shutdown(signal: string): Promise<void> {
  console.log(`\n[server] ${signal} — shutting down`);
  server.close();
  await shutdownBrowser();
  closeDb();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
