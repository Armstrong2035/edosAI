import OpenAI, { toFile } from "openai";
import { config } from "../config.js";
import { messageOf } from "../tools/contract.js";
import { stripChromaBackground } from "./cutout.js";
import { promptFingerprint, reportModelCall, type ModelCallStatus, type ModelToolName, type TokenUsage } from "./gateway.js";

/**
 * The OpenAI vision gateway client. DeepSeek has no vision model, so visual
 * checks and multi-slide carousel deconstructions go through OpenAI here and
 * report to the same gateway recorder.
 */

export interface VisionJsonOptions {
  tool: ModelToolName;
  /** Single base64 image (or data URL), for single-slide callers. */
  imageBase64?: string;
  /** Ordered list of base64 images (or data URLs), for multi-slide callers. */
  imagesBase64?: string[];
  detail: "auto" | "low" | "high";
  prompt: string;
  schemaName: string;
  schema: Record<string, unknown>;
  maxOutputTokens: number;
  temperature: number | null;
}

export type VisionErrorCode = "refused" | "too_long" | "empty" | "failed";

export type VisionJsonResult<T> = { ok: true; data: T } | { ok: false; code: VisionErrorCode; message: string };

let client: OpenAI | null = null;
let clientKey = "";

function getClient(): OpenAI {
  if (!client || clientKey !== config.vision.apiKey) {
    clientKey = config.vision.apiKey;
    client = new OpenAI({ apiKey: clientKey });
  }
  return client;
}

/** Detects PNG, JPEG, WEBP or GIF from base64 magic bytes so OpenAI accepts scraped images. */
export function toImageDataUrl(rawBase64OrDataUrl: string): string {
  const trimmed = rawBase64OrDataUrl.trim();
  if (trimmed.startsWith("data:image/")) return trimmed;
  const head = Buffer.from(trimmed.slice(0, 24), "base64");
  let mime = "image/png";
  if (head[0] === 0xff && head[1] === 0xd8) mime = "image/jpeg";
  else if (
    head.length >= 12 &&
    head.subarray(0, 4).toString("ascii") === "RIFF" &&
    head.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    mime = "image/webp";
  } else if (head.subarray(0, 3).toString("ascii") === "GIF") {
    mime = "image/gif";
  }
  return `data:${mime};base64,${trimmed}`;
}

function readUsage(usage?: OpenAI.Completions.CompletionUsage): TokenUsage {
  if (!usage || typeof usage.prompt_tokens !== "number" || typeof usage.completion_tokens !== "number") {
    return { inputTokens: null, cachedTokens: null, outputTokens: null };
  }
  const cached = usage.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    inputTokens: usage.prompt_tokens,
    cachedTokens: typeof cached === "number" ? cached : 0,
    outputTokens: usage.completion_tokens,
  };
}

export async function visionJson<T>(options: VisionJsonOptions): Promise<VisionJsonResult<T>> {
  const images = options.imagesBase64 ?? (options.imageBase64 !== undefined ? [options.imageBase64] : []);
  const fingerprint = promptFingerprint({
    detail: options.detail,
    prompt: options.prompt,
    schemaName: options.schemaName,
    schema: options.schema,
    images: images.map((img) => promptFingerprint(img)),
  });
  const started = performance.now();

  const report = (
    status: ModelCallStatus,
    durationMs: number,
    usage: TokenUsage,
    responseModel: string | null,
    systemFingerprint: string | null,
    error: string | null,
  ) => {
    reportModelCall({
      tool: options.tool,
      provider: "openai",
      requestedModel: config.vision.model,
      responseModel,
      systemFingerprint,
      temperature: options.temperature,
      promptFingerprint: fingerprint,
      attempt: 1,
      durationMs,
      ...usage,
      status,
      error,
    });
  };

  try {
    const response = await getClient().chat.completions.create({
      model: config.vision.model,
      // `max_tokens` is deprecated and the newer models reject it.
      max_completion_tokens: options.maxOutputTokens,
      ...(options.temperature !== null ? { temperature: options.temperature } : {}),
      response_format: {
        type: "json_schema",
        json_schema: { name: options.schemaName, strict: true, schema: options.schema },
      },
      messages: [
        {
          role: "user",
          content: [
            ...images.map((img) => ({
              type: "image_url" as const,
              image_url: { url: toImageDataUrl(img), detail: options.detail },
            })),
            { type: "text" as const, text: options.prompt },
          ],
        },
      ],
    });

    const durationMs = Math.max(0, Math.round(performance.now() - started));
    const responseModel = typeof response.model === "string" && response.model ? response.model : null;
    const systemFingerprint =
      typeof response.system_fingerprint === "string" && response.system_fingerprint
        ? response.system_fingerprint
        : null;
    const usage = readUsage(response.usage);
    const choice = response.choices[0];
    const message = choice?.message;

    if (message?.refusal) {
      const text = `the model declined — ${message.refusal}`;
      report("refused", durationMs, usage, responseModel, systemFingerprint, text);
      return { ok: false, code: "refused", message: text };
    }
    if (choice?.finish_reason === "length") {
      const text = "the response hit the token limit";
      report("too_long", durationMs, usage, responseModel, systemFingerprint, text);
      return { ok: false, code: "too_long", message: text };
    }
    if (!message?.content) {
      const text = "the reply had no content";
      report("empty", durationMs, usage, responseModel, systemFingerprint, text);
      return { ok: false, code: "empty", message: text };
    }

    const parsed = JSON.parse(message.content) as T;
    report("ok", durationMs, usage, responseModel, systemFingerprint, null);
    return { ok: true, data: parsed };
  } catch (err) {
    const text = messageOf(err);
    report(
      "failed",
      Math.max(0, Math.round(performance.now() - started)),
      { inputTokens: null, cachedTokens: null, outputTokens: null },
      null,
      null,
      text,
    );
    return { ok: false, code: "failed", message: text };
  }
}

export interface GenerateTransparentImageOptions {
  tool: ModelToolName;
  prompt: string;
  /** Optional 3D character sheet PNG buffer to preserve mascot consistency across slides. */
  referencePng?: Buffer | null;
  size?: "1024x1024" | "1024x1536" | "1536x1024";
}

export type ImageGenResult =
  | { ok: true; pngBuffer: Buffer }
  | { ok: false; code: "refused" | "empty" | "failed"; message: string };

export async function generateTransparentImage(
  options: GenerateTransparentImageOptions,
): Promise<ImageGenResult> {
  const size = options.size ?? "1024x1024";
  const fingerprint = promptFingerprint({
    model: config.images.model,
    quality: config.images.quality,
    size,
    prompt: options.prompt,
    ref: options.referencePng ? promptFingerprint(options.referencePng.toString("base64").slice(0, 512)) : null,
  });
  const started = performance.now();

  const report = (status: ModelCallStatus, durationMs: number, usage: TokenUsage, error: string | null) => {
    reportModelCall({
      tool: options.tool,
      provider: "openai",
      requestedModel: config.images.model,
      responseModel: config.images.model,
      systemFingerprint: null,
      temperature: null,
      promptFingerprint: fingerprint,
      attempt: 1,
      durationMs,
      ...usage,
      status,
      error,
    });
  };

  try {
    const supportsNativeAlpha = /^gpt-image-1(\b|-)/.test(config.images.model);
    const background = supportsNativeAlpha ? ("transparent" as const) : ("opaque" as const);

    const response = options.referencePng
      ? await getClient().images.edit({
          model: config.images.model,
          image: await toFile(options.referencePng, "character-sheet.png", { type: "image/png" }),
          prompt: options.prompt,
          size,
          quality: config.images.quality,
          background,
          output_format: "png",
        })
      : await getClient().images.generate({
          model: config.images.model,
          prompt: options.prompt,
          size,
          quality: config.images.quality,
          background,
          output_format: "png",
        });

    const durationMs = Math.max(0, Math.round(performance.now() - started));
    const usage: TokenUsage = response.usage
      ? {
          inputTokens: response.usage.input_tokens,
          cachedTokens: 0,
          outputTokens: response.usage.output_tokens,
        }
      : { inputTokens: null, cachedTokens: null, outputTokens: null };

    const b64 = response.data?.[0]?.b64_json;
    if (!b64) {
      const text = "the image model returned no image bytes";
      report("empty", durationMs, usage, text);
      return { ok: false, code: "empty", message: text };
    }

    const rawPng = Buffer.from(b64, "base64");
    const cleanPng = stripChromaBackground(rawPng);
    report("ok", durationMs, usage, null);
    return { ok: true, pngBuffer: cleanPng };
  } catch (err) {
    const text = messageOf(err);
    const code = /safety|policy|moderation|refus/i.test(text) ? "refused" : "failed";
    report(
      code,
      Math.max(0, Math.round(performance.now() - started)),
      { inputTokens: null, cachedTokens: null, outputTokens: null },
      text,
    );
    return { ok: false, code, message: text };
  }
}
