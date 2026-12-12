import path from "node:path";
import { fileURLToPath } from "node:url";
import { appConfig } from "./app.config.js";
import { VISION_MAX_OUTPUT_TOKENS } from "./behaviour/limits.js";
import {
  CHECK_SLIDE_TEMPERATURE,
  DEEPSEEK_MODEL,
  FIND_IDEAS_TEMPERATURE,
  REFINE_IDEA_TEMPERATURE,
  REWRITE_SLOT_TEMPERATURE,
  VISION_DETAIL,
  VISION_MODEL,
  WRITE_SLIDES_TEMPERATURE,
} from "./behaviour/models.js";
import { ENABLE_RETRY, VISION_SAMPLE_RATE } from "./behaviour/switches.js";

// Node 22 loads .env natively; no dotenv dependency is needed.
try {
  process.loadEnvFile(path.resolve(process.cwd(), ".env"));
} catch {
  // No .env is present. The variables can still come from the shell.
}

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The merge layer.
 *
 * Defaults come from `app.config.ts` and, for what shapes how the AI behaves,
 * from `src/behaviour/`. Both are committed. An environment
 * variable overrides one of them for a single run or for one deployment. The
 * two API keys are the exception: they come from the environment only, because
 * they are secret.
 *
 * There is one source for each default. Do not repeat a default here.
 */

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    console.warn(`[config] ${name}="${raw}" is not a number. Using ${fallback}.`);
    return fallback;
  }
  return parsed;
}

function optionalNum(name: string, fallback: number | null): number | null {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    console.warn(`[config] ${name}="${raw}" is not a number. Using ${String(fallback)}.`);
    return fallback;
  }
  return parsed;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  return raw === "1" || raw.toLowerCase() === "true";
}

function str(name: string, fallback: string): string {
  const raw = process.env[name];
  return raw === undefined || raw.trim() === "" ? fallback : raw.trim();
}

// src/config.ts -> project root (and dist/config.js -> project root after build).
export const ROOT = path.resolve(here, "..");

export const config = {
  root: ROOT,
  templatesDir: path.join(ROOT, "templates"),
  publicDir: path.join(ROOT, "public"),
  storageDir: path.join(ROOT, "storage"),
  // DB_PATH lets a test use its own database.
  dbPath: process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(ROOT, "storage", "carousel.db"),

  port: num("PORT", appConfig.pipeline.port),
  jobConcurrency: Math.max(1, num("JOB_CONCURRENCY", appConfig.pipeline.jobConcurrency)),
  renderConcurrency: Math.max(1, num("RENDER_CONCURRENCY", appConfig.pipeline.renderConcurrency)),
  deviceScaleFactor: Math.max(1, num("DEVICE_SCALE_FACTOR", appConfig.render.deviceScaleFactor)),
  enableRetry: bool("ENABLE_RETRY", ENABLE_RETRY),

  deepseek: {
    // Secret. The environment is the only source.
    apiKey: process.env.DEEPSEEK_API_KEY?.trim() ?? "",
    baseUrl: str("DEEPSEEK_BASE_URL", appConfig.content.baseUrl).replace(/\/+$/, ""),
    model: str("DEEPSEEK_MODEL", DEEPSEEK_MODEL),
  },

  temperatures: {
    find_ideas: num("FIND_IDEAS_TEMPERATURE", FIND_IDEAS_TEMPERATURE),
    refine_idea: num("REFINE_IDEA_TEMPERATURE", REFINE_IDEA_TEMPERATURE),
    write_slides: num("WRITE_SLIDES_TEMPERATURE", WRITE_SLIDES_TEMPERATURE),
    rewrite_slot: num("REWRITE_SLOT_TEMPERATURE", REWRITE_SLOT_TEMPERATURE),
    check_slide: optionalNum("CHECK_SLIDE_TEMPERATURE", CHECK_SLIDE_TEMPERATURE),
  },

  youtube: {
    /** "library" uses the youtube-transcript package. "apify" uses the karamelo actor. */
    captionsBackend: str("YT_CAPTIONS_BACKEND", appConfig.youtube.captionsBackend) as "library" | "apify",
    retryWaitSeconds: appConfig.youtube.retryWaitSeconds,
    apifyTimeoutSeconds: appConfig.youtube.apifyTimeoutSeconds,
  },

  vision: {
    // Secret. The environment is the only source.
    apiKey: process.env.OPENAI_API_KEY?.trim() ?? "",
    model: str("VISION_MODEL", VISION_MODEL),
    sampleRate: Math.min(1, Math.max(0, num("VISION_SAMPLE_RATE", VISION_SAMPLE_RATE))),
    detail: VISION_DETAIL,
    maxOutputTokens: VISION_MAX_OUTPUT_TOKENS,
  },
} as const;

/** Mock mode keeps render, validation, and zip testable with no API key. */
export const usingMockLLM = config.deepseek.apiKey === "";

/** The vision pass needs a key and a non-zero sample rate. */
export const visionEnabled = config.vision.apiKey !== "" && config.vision.sampleRate > 0;
