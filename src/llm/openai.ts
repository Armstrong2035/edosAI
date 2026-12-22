import OpenAI, { toFile } from "openai";
import { LONG_MODEL_CALL_SECONDS, MODEL_ATTEMPTS, MODEL_CALL_SECONDS } from "../behaviour/limits.js";
import { PHOTO_IMAGE_SIZE } from "../behaviour/models.js";
import { config } from "../config.js";
import { messageOf } from "../tools/contract.js";
import { stripChromaBackground, trimToSubject } from "./cutout.js";
import { imageMimeOf } from "./imageType.js";
import type { ChatMessage, ChatOptions } from "./deepseek.js";
import { promptFingerprint, reportModelCall, type ModelCallStatus, type ModelToolName, type TokenUsage } from "./gateway.js";
import { parseJsonLoose, SchemaViolation } from "./json.js";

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
    client = new OpenAI({
      apiKey: clientKey,
      fetch: (...args) => globalThis.fetch(...args),
    });
  }
  return client;
}

/** Detects PNG, JPEG, WEBP or GIF from base64 magic bytes so OpenAI accepts scraped images. */
export function toImageDataUrl(rawBase64OrDataUrl: string): string {
  const trimmed = rawBase64OrDataUrl.trim();
  if (trimmed.startsWith("data:image/")) return trimmed;
  return `data:${imageMimeOf(Buffer.from(trimmed.slice(0, 24), "base64"))};base64,${trimmed}`;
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

type ImageSize = "1024x1024" | "1024x1536" | "1536x1024";
type ImageQuality = "low" | "medium" | "high";

export interface GenerateTransparentImageOptions {
  tool: ModelToolName;
  prompt: string;
  /** Optional 3D character sheet PNG buffer to preserve mascot consistency across slides. */
  referencePng?: Buffer | null;
  size?: ImageSize;
}

export type ImageGenResult =
  | { ok: true; imageBuffer: Buffer }
  | { ok: false; code: "refused" | "empty" | "failed"; message: string };

/**
 * One call to the image model, with the record of the call. `send` makes the
 * request. `finish` changes the returned bytes: a cutout loses its screen, and
 * a photo stays as it is.
 */
async function callImageModel(call: {
  tool: ModelToolName;
  prompt: string;
  quality: ImageQuality;
  size: ImageSize;
  reference: Buffer | null;
  send: () => Promise<OpenAI.ImagesResponse>;
  finish: (raw: Buffer) => Buffer;
}): Promise<ImageGenResult> {
  const fingerprint = promptFingerprint({
    model: config.images.model,
    quality: call.quality,
    size: call.size,
    prompt: call.prompt,
    ref: call.reference ? promptFingerprint(call.reference.toString("base64").slice(0, 512)) : null,
  });
  const started = performance.now();

  const report = (status: ModelCallStatus, durationMs: number, usage: TokenUsage, error: string | null) => {
    reportModelCall({
      tool: call.tool,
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
    const response = await call.send();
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

    const imageBuffer = call.finish(Buffer.from(b64, "base64"));
    report("ok", durationMs, usage, null);
    return { ok: true, imageBuffer };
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

/** A cutout PNG: the model paints the subject on a chroma screen, and the screen is cut out. */
export async function generateTransparentImage(
  options: GenerateTransparentImageOptions,
): Promise<ImageGenResult> {
  const size = options.size ?? "1024x1024";
  const quality = config.images.quality;
  const reference = options.referencePng ?? null;
  const supportsNativeAlpha = /^gpt-image-1(\b|-)/.test(config.images.model);
  const background = supportsNativeAlpha ? ("transparent" as const) : ("opaque" as const);

  return callImageModel({
    tool: options.tool,
    prompt: options.prompt,
    quality,
    size,
    reference,
    send: async () =>
      reference
        ? getClient().images.edit({
            model: config.images.model,
            image: await toFile(reference, "character-sheet.png", { type: "image/png" }),
            prompt: options.prompt,
            size,
            quality,
            background,
            output_format: "png",
          })
        : getClient().images.generate({
            model: config.images.model,
            prompt: options.prompt,
            size,
            quality,
            background,
            output_format: "png",
          }),
    finish: (raw) => trimToSubject(stripChromaBackground(raw)),
  });
}

/** The JPEG quality of a photo. A photo PNG is about ten times larger and looks the same in a slide. */
const PHOTO_JPEG_COMPRESSION = 90;

/**
 * A full photo for Revibe Photo or a film still for Cinematic: opaque, at the photo quality, as a
 * JPEG. The size is portrait unless the caller names another one.
 */
export async function generatePhotoImage(options: {
  tool: ModelToolName;
  prompt: string;
  size?: ImageSize;
}): Promise<ImageGenResult> {
  const quality = config.images.photoQuality;
  const size = options.size ?? PHOTO_IMAGE_SIZE;
  return callImageModel({
    tool: options.tool,
    prompt: options.prompt,
    quality,
    size,
    reference: null,
    send: () =>
      getClient().images.generate({
        model: config.images.model,
        prompt: options.prompt,
        size,
        quality,
        background: "opaque",
        output_format: "jpeg",
        output_compression: PHOTO_JPEG_COMPRESSION,
      }),
    finish: (raw) => raw,
  });
}

/**
 * True for OpenAI reasoning-family models that reject a custom `temperature`.
 * Every model from gpt-5 on reasons (gpt-6.1-terra too), so the match covers gpt-5 to gpt-9.
 */
function isOpenAIReasoningModel(model: string): boolean {
  return /^(gpt-[5-9]|o[134])(\b|-)/i.test(model.trim());
}

interface OpenAIRawReply {
  content: string;
  responseModel: string | null;
  systemFingerprint: string | null;
  usage: TokenUsage;
  durationMs: number;
}

class OpenAIEmptyReplyError extends Error {
  constructor(
    message: string,
    readonly meta: Omit<OpenAIRawReply, "content">,
  ) {
    super(message);
  }
}

const NO_USAGE: TokenUsage = { inputTokens: null, cachedTokens: null, outputTokens: null };

async function sendOpenAIChat(
  messages: ChatMessage[],
  jsonMode: boolean,
  model: string,
  options: ChatOptions,
): Promise<OpenAIRawReply> {
  const seconds = options.maxTokens ? LONG_MODEL_CALL_SECONDS : MODEL_CALL_SECONDS;
  const sendTemp = !isOpenAIReasoningModel(model);
  const started = performance.now();

  const response = await getClient().chat.completions.create(
    {
      model,
      messages,
      ...(sendTemp ? { temperature: options.temperature } : {}),
      ...(jsonMode ? { response_format: { type: "json_object" as const } } : {}),
      ...(options.maxTokens ? { max_completion_tokens: options.maxTokens } : {}),
    },
    { timeout: seconds * 1000 },
  );

  const durationMs = Math.max(0, Math.round(performance.now() - started));
  const responseModel = typeof response.model === "string" && response.model ? response.model : null;
  const systemFingerprint =
    typeof response.system_fingerprint === "string" && response.system_fingerprint
      ? response.system_fingerprint
      : null;
  const usage = readUsage(response.usage);
  const content = response.choices[0]?.message?.content;

  if (typeof content !== "string" || content.trim() === "") {
    throw new OpenAIEmptyReplyError("OpenAI returned no content.", {
      responseModel,
      systemFingerprint,
      usage,
      durationMs,
    });
  }

  return { content, responseModel, systemFingerprint, usage, durationMs };
}

function recordOpenAIFailure(
  model: string,
  options: ChatOptions,
  fingerprint: string,
  attempt: number,
  started: number,
  err: unknown,
): void {
  const recordedTemp = isOpenAIReasoningModel(model) ? null : options.temperature;
  if (err instanceof OpenAIEmptyReplyError) {
    reportModelCall({
      tool: options.tool,
      provider: "openai",
      requestedModel: model,
      responseModel: err.meta.responseModel,
      systemFingerprint: err.meta.systemFingerprint,
      temperature: recordedTemp,
      promptFingerprint: fingerprint,
      attempt,
      durationMs: err.meta.durationMs,
      ...err.meta.usage,
      status: "empty",
      error: err.message,
    });
    return;
  }
  reportModelCall({
    tool: options.tool,
    provider: "openai",
    requestedModel: model,
    responseModel: null,
    systemFingerprint: null,
    temperature: recordedTemp,
    promptFingerprint: fingerprint,
    attempt,
    durationMs: Math.max(0, Math.round(performance.now() - started)),
    ...NO_USAGE,
    status: "failed",
    error: messageOf(err),
  });
}

/** Sends a plain-text chat completion to OpenAI and records it through the gateway. */
export async function openaiChat(messages: ChatMessage[], options: ChatOptions, model = config.writer.openaiModel): Promise<string> {
  const fingerprint = promptFingerprint(messages);
  const recordedTemp = isOpenAIReasoningModel(model) ? null : options.temperature;
  const started = performance.now();
  try {
    const reply = await sendOpenAIChat(messages, false, model, options);
    reportModelCall({
      tool: options.tool,
      provider: "openai",
      requestedModel: model,
      responseModel: reply.responseModel,
      systemFingerprint: reply.systemFingerprint,
      temperature: recordedTemp,
      promptFingerprint: fingerprint,
      attempt: 1,
      durationMs: reply.durationMs,
      ...reply.usage,
      status: "ok",
      error: null,
    });
    return reply.content;
  } catch (err) {
    recordOpenAIFailure(model, options, fingerprint, 1, started, err);
    throw err;
  }
}

/**
 * Sends a JSON-mode chat completion to OpenAI, validates the parsed payload,
 * and retries up to `MODEL_ATTEMPTS` times on malformed JSON or schema errors.
 */
export async function openaiChatJson<T>(
  messages: ChatMessage[],
  validate: (raw: unknown) => T,
  options: ChatOptions,
  model = config.writer.openaiModel,
): Promise<T> {
  const fingerprint = promptFingerprint(messages);
  const recordedTemp = isOpenAIReasoningModel(model) ? null : options.temperature;
  let lastError: unknown;

  for (let attempt = 1; attempt <= MODEL_ATTEMPTS; attempt++) {
    const started = performance.now();
    let reply: OpenAIRawReply;
    try {
      reply = await sendOpenAIChat(messages, true, model, options);
    } catch (err) {
      recordOpenAIFailure(model, options, fingerprint, attempt, started, err);
      throw err;
    }

    try {
      const parsed = parseJsonLoose(reply.content);
      const checked = validate(parsed);
      reportModelCall({
        tool: options.tool,
        provider: "openai",
        requestedModel: model,
        responseModel: reply.responseModel,
        systemFingerprint: reply.systemFingerprint,
        temperature: recordedTemp,
        promptFingerprint: fingerprint,
        attempt,
        durationMs: reply.durationMs,
        ...reply.usage,
        status: "ok",
        error: null,
      });
      return checked;
    } catch (err) {
      lastError = err;
      const bad = err instanceof SchemaViolation || err instanceof SyntaxError;
      reportModelCall({
        tool: options.tool,
        provider: "openai",
        requestedModel: model,
        responseModel: reply.responseModel,
        systemFingerprint: reply.systemFingerprint,
        temperature: recordedTemp,
        promptFingerprint: fingerprint,
        attempt,
        durationMs: reply.durationMs,
        ...reply.usage,
        status: bad ? "bad_reply" : "failed",
        error: messageOf(err),
      });
      if (!bad || attempt >= MODEL_ATTEMPTS) throw err;
      console.warn(`[${options.tool}] unusable reply on attempt ${attempt}, calling again: ${messageOf(err)}`);
    }
  }

  throw lastError;
}
