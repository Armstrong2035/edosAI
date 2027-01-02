import path from "node:path";
import { fileURLToPath } from "node:url";
import { appConfig } from "./app.config.js";
import {
  ANALYZE_CAROUSEL_MAX_OUTPUT_TOKENS,
  STUDY_MAX_OUTPUT_TOKENS,
  VISION_MAX_OUTPUT_TOKENS,
} from "./behaviour/limits.js";
import {
  ANALYZE_CAROUSEL_TEMPERATURE,
  ANALYZE_CAROUSEL_TEXT_TEMPERATURE,
  CHECK_SLIDE_TEMPERATURE,
  DEEPSEEK_MODEL,
  DEEPSEEK_VISION_MODEL,
  FIND_ARCS_TEMPERATURE,
  FIND_IDEAS_TEMPERATURE,
  FIND_WRITING_STYLE_TEMPERATURE,
  IMAGE_MODEL,
  IMAGE_QUALITY,
  MATCH_POST_DEEPSEEK_TEMPERATURE,
  MATCH_POST_TEMPERATURE,
  MATCH_POST_THINKING,
  MATCH_POST_VISION,
  PHOTO_IMAGE_QUALITY,
  READ_PICTURE_STYLE_TEMPERATURE,
  REFINE_IDEA_TEMPERATURE,
  REWRITE_SLOT_TEMPERATURE,
  SLIDE_WRITER_MODEL,
  SLIDE_WRITER_PROVIDER,
  VISION_DETAIL,
  VISION_MODEL,
  WRITE_COVER_OPTIONS_TEMPERATURE,
  WRITE_SLIDES_TEMPERATURE,
  WRITE_STUDY_TEMPERATURE,
} from "./behaviour/models.js";
import { ENABLE_RESEARCH, ENABLE_RETRY, ENABLE_TRY, VISION_SAMPLE_RATE } from "./behaviour/switches.js";
import { loadEnvFile } from "./envFile.js";

// With no .env, the variables can still come from the shell.
loadEnvFile(path.resolve(process.cwd(), ".env"));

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
  // TEMPLATES_DIR, STORAGE_DIR and DB_PATH let tests use scratch directories and a scratch database.
  templatesDir: process.env.TEMPLATES_DIR ? path.resolve(process.env.TEMPLATES_DIR) : path.join(ROOT, "templates"),
  publicDir: path.join(ROOT, "public"),
  storageDir: process.env.STORAGE_DIR ? path.resolve(process.env.STORAGE_DIR) : path.join(ROOT, "storage"),
  dbPath: process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(ROOT, "storage", "carousel.db"),

  port: num("PORT", appConfig.pipeline.port),
  jobConcurrency: Math.max(1, num("JOB_CONCURRENCY", appConfig.pipeline.jobConcurrency)),
  renderConcurrency: Math.max(1, num("RENDER_CONCURRENCY", appConfig.pipeline.renderConcurrency)),
  deviceScaleFactor: Math.max(1, num("DEVICE_SCALE_FACTOR", appConfig.render.deviceScaleFactor)),
  enableRetry: bool("ENABLE_RETRY", ENABLE_RETRY),
  enableResearch: bool("ENABLE_RESEARCH", ENABLE_RESEARCH),

  // The try on the landing page. See tryIt in src/app.config.ts.
  tryIt: {
    enabled: bool("ENABLE_TRY", ENABLE_TRY),
    perVisitorPerDay: Math.max(0, num("TRY_PER_VISITOR_PER_DAY", appConfig.tryIt.perVisitorPerDay)),
    modelCallsPerDay: Math.max(0, num("TRY_MODEL_CALLS_PER_DAY", appConfig.tryIt.modelCallsPerDay)),
    keepDays: Math.max(1, num("TRY_KEEP_DAYS", appConfig.tryIt.keepDays)),
  },

  deepseek: {
    // Secret. The environment is the only source.
    apiKey: process.env.DEEPSEEK_API_KEY?.trim() ?? "",
    baseUrl: str("DEEPSEEK_BASE_URL", appConfig.content.baseUrl).replace(/\/+$/, ""),
    model: str("DEEPSEEK_MODEL", DEEPSEEK_MODEL),
    visionModel: str("DEEPSEEK_VISION_MODEL", DEEPSEEK_VISION_MODEL),
  },

  writer: {
    provider: str("SLIDE_WRITER_PROVIDER", SLIDE_WRITER_PROVIDER) as "auto" | "openai" | "deepseek",
    openaiModel: str("SLIDE_WRITER_MODEL", SLIDE_WRITER_MODEL),
  },

  temperatures: {
    find_ideas: num("FIND_IDEAS_TEMPERATURE", FIND_IDEAS_TEMPERATURE),
    find_arcs: num("FIND_ARCS_TEMPERATURE", FIND_ARCS_TEMPERATURE),
    refine_idea: num("REFINE_IDEA_TEMPERATURE", REFINE_IDEA_TEMPERATURE),
    write_slides: num("WRITE_SLIDES_TEMPERATURE", WRITE_SLIDES_TEMPERATURE),
    rewrite_slot: num("REWRITE_SLOT_TEMPERATURE", REWRITE_SLOT_TEMPERATURE),
    write_cover_options: num("WRITE_COVER_OPTIONS_TEMPERATURE", WRITE_COVER_OPTIONS_TEMPERATURE),
    check_slide: optionalNum("CHECK_SLIDE_TEMPERATURE", CHECK_SLIDE_TEMPERATURE),
    analyze_carousel: optionalNum("ANALYZE_CAROUSEL_TEMPERATURE", ANALYZE_CAROUSEL_TEMPERATURE),
    read_picture_style: optionalNum("READ_PICTURE_STYLE_TEMPERATURE", READ_PICTURE_STYLE_TEMPERATURE),
    analyze_carousel_text: num("ANALYZE_CAROUSEL_TEXT_TEMPERATURE", ANALYZE_CAROUSEL_TEXT_TEMPERATURE),
    write_carousel_study: num("WRITE_STUDY_TEMPERATURE", WRITE_STUDY_TEMPERATURE),
    find_writing_style: num("FIND_WRITING_STYLE_TEMPERATURE", FIND_WRITING_STYLE_TEMPERATURE),
    match_post: optionalNum("MATCH_POST_TEMPERATURE", MATCH_POST_TEMPERATURE),
    match_post_deepseek: num("MATCH_POST_DEEPSEEK_TEMPERATURE", MATCH_POST_DEEPSEEK_TEMPERATURE),
  },

  youtube: {
    /** "library" uses the youtube-transcript package. "apify" uses the karamelo actor. */
    captionsBackend: str("YT_CAPTIONS_BACKEND", appConfig.youtube.captionsBackend) as "library" | "apify",
    retryWaitSeconds: appConfig.youtube.retryWaitSeconds,
    captionLanguage: str("YT_CAPTION_LANGUAGE", appConfig.youtube.captionLanguage),
    fetchLimitSeconds: num("YT_FETCH_LIMIT_SECONDS", appConfig.youtube.fetchLimitSeconds),
  },

  intel: {
    // Secret. Shared with YT_CAPTIONS_BACKEND=apify.
    apifyToken: process.env.APIFY_TOKEN?.trim() ?? "",
    tiktokActor: str("INTEL_TIKTOK_ACTOR", appConfig.intel.tiktokActor),
    instagramActor: str("INTEL_INSTAGRAM_ACTOR", appConfig.intel.instagramActor),
    youtubeCommunityActor: str("INTEL_YT_COMMUNITY_ACTOR", appConfig.intel.youtubeCommunityActor),
    youtubeActor: str("INTEL_YOUTUBE_ACTOR", appConfig.intel.youtubeActor),
    apifyTimeoutSeconds: num("INTEL_APIFY_TIMEOUT_SECONDS", appConfig.intel.apifyTimeoutSeconds),
    imageTimeoutSeconds: appConfig.intel.imageTimeoutSeconds,
    maxImageBytes: appConfig.intel.maxImageBytes,
    analyzeMaxOutputTokens: ANALYZE_CAROUSEL_MAX_OUTPUT_TOKENS,
    studyMaxOutputTokens: STUDY_MAX_OUTPUT_TOKENS,
    /** The provider that reads the slides of a post for match_post. */
    matchVision: str("MATCH_POST_VISION", MATCH_POST_VISION) as "openai" | "deepseek",
    matchThinking: bool("MATCH_POST_THINKING", MATCH_POST_THINKING),
  },

  vision: {
    // Secret. The environment is the only source.
    apiKey: process.env.OPENAI_API_KEY?.trim() ?? "",
    model: str("VISION_MODEL", VISION_MODEL),
    sampleRate: Math.min(1, Math.max(0, num("VISION_SAMPLE_RATE", VISION_SAMPLE_RATE))),
    detail: VISION_DETAIL,
    maxOutputTokens: VISION_MAX_OUTPUT_TOKENS,
  },

  images: {
    // Uses the same OpenAI API key as the vision pass unless OPENAI_API_KEY is absent.
    apiKey: process.env.OPENAI_API_KEY?.trim() ?? "",
    model: str("IMAGE_MODEL", IMAGE_MODEL),
    quality: str("IMAGE_QUALITY", IMAGE_QUALITY) as "low" | "medium" | "high",
    photoQuality: str("IMAGE_PHOTO_QUALITY", PHOTO_IMAGE_QUALITY) as "low" | "medium" | "high",
  },

  site: {
    // The address of the landing page, with no "/" at the end. The landing page is a separate static site
    // (site/, npm run site:build). The app sends "/" there, and /api/wake and the try accept calls from it.
    // Empty on a local run: then "/" opens the app.
    url: (process.env.SITE_URL?.trim() ?? "").replace(/\/+$/, ""),
    // npm run site serves the landing page on this port, for a preview on this computer.
    previewPort: num("SITE_PORT", 3001),
  },

  auth: {
    // The secret that signs the session cookies. resolveAuthSecret in src/server/auth.ts says when it is required.
    secret: process.env.BETTER_AUTH_SECRET?.trim() ?? "",
    baseUrl: process.env.BETTER_AUTH_URL?.trim() ?? "",
    // The address that Render gives the service. When BETTER_AUTH_URL names the domain of the app,
    // the app sends visitors from this address to the domain (src/server/appAddress.ts).
    renderUrl: process.env.RENDER_EXTERNAL_URL?.trim() ?? "",
    // The key of the Better Auth dashboard (the dash plugin of @better-auth/infra).
    // dashboardEnabled in src/server/auth.ts says when the plugin runs.
    dashboardApiKey: process.env.BETTER_AUTH_API_KEY?.trim() ?? "",
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID?.trim() ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
    },
    // Accounts with these emails use every AI step with no plan, and no credits are taken.
    // src/accounts/staff.ts says which accounts qualify.
    staffEmails: (process.env.STAFF_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  },

  billing: {
    // Bachs payment gateway (https://docs.bachs.io/). Leave API key blank to keep billing off.
    apiKey: process.env.BACHS_API_KEY?.trim() ?? "",
    webhookSecret: process.env.BACHS_WEBHOOK_SECRET?.trim() ?? "",
    baseUrl: (process.env.BACHS_BASE_URL?.trim() ?? "").replace(/\/+$/, ""),
    currency: str("BACHS_CURRENCY", "USD").toUpperCase(),
    products: {
      solo: process.env.BACHS_PRODUCT_SOLO?.trim() ?? "",
      creator: process.env.BACHS_PRODUCT_CREATOR?.trim() ?? "",
      pro: process.env.BACHS_PRODUCT_PRO?.trim() ?? "",
      topup_50: process.env.BACHS_PRODUCT_TOPUP_50?.trim() ?? "",
      topup_150: process.env.BACHS_PRODUCT_TOPUP_150?.trim() ?? "",
    },
  },
} as const;

/** Mock mode keeps render, validation, and zip testable with no API key. */
export const usingMockLLM = config.deepseek.apiKey === "";

/** Resolved backend for slide copywriting (`write_slides`, `rewrite_slot` and `write_cover_options`). */
export const slideWriter: { provider: "openai" | "deepseek" | "mock"; model: string } = (() => {
  const want = config.writer.provider;
  if (want === "openai") {
    return config.vision.apiKey
      ? { provider: "openai", model: config.writer.openaiModel }
      : { provider: "mock", model: "mock" };
  }
  if (want === "deepseek") {
    return config.deepseek.apiKey
      ? { provider: "deepseek", model: config.deepseek.model }
      : { provider: "mock", model: "mock" };
  }
  if (config.vision.apiKey) return { provider: "openai", model: config.writer.openaiModel };
  if (config.deepseek.apiKey) return { provider: "deepseek", model: config.deepseek.model };
  return { provider: "mock", model: "mock" };
})();

/** The vision pass needs a key and a non-zero sample rate. */
export const visionEnabled = config.vision.apiKey !== "" && config.vision.sampleRate > 0;

/** 3D visual generation runs on OpenAI GPT Image when OPENAI_API_KEY is set. */
export const imagesEnabled = config.images.apiKey !== "";

/** Google OAuth sign-in is available when both OAuth client credentials are set. */
export const googleAuthEnabled =
  config.auth.google.clientId !== "" && config.auth.google.clientSecret !== "";

/** Bachs checkout & subscriptions are live when BACHS_API_KEY is set. */
export const billingEnabled = config.billing.apiKey !== "";
