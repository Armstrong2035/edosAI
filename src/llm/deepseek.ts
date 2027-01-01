import { config } from "../config.js";
import { LONG_MODEL_CALL_SECONDS, MODEL_ATTEMPTS, MODEL_CALL_SECONDS } from "../behaviour/limits.js";
import { messageOf } from "../tools/contract.js";
import { promptFingerprint, reportModelCall, type ModelToolName, type TokenUsage } from "./gateway.js";
import { SchemaViolation, parseJsonLoose } from "./json.js";
import { imageMimeOf } from "./imageType.js";

/**
 * The DeepSeek gateway client. Tools call DeepSeek through this file only, so
 * the address, the key, the timeouts, the retries and the call reports have
 * one place.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatOptions {
  tool: ModelToolName;
  temperature: number;
  maxTokens?: number;
}

/** The options of a call that shows the model images. */
export interface VisionChatOptions extends ChatOptions {
  /** A DeepSeek model that takes images, such as config.deepseek.visionModel. */
  model: string;
  /** False turns the reasoning of the model off. */
  thinking: boolean;
}

/** A part of a message with images: a text, or one image as a data URL. */
type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

/** A message as it goes to DeepSeek. Only a vision call sends parts. */
type WireMessage = ChatMessage | { role: "user"; content: ContentPart[] };

/** The options of one call, after the defaults. */
type CallOptions = ChatOptions & { model?: string; thinking?: boolean };

const modelOf = (options: CallOptions): string => options.model ?? config.deepseek.model;

interface DeepSeekUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
}

interface DeepSeekResponse {
  model?: string;
  system_fingerprint?: string;
  choices?: Array<{ message?: { content?: string } }>;
  usage?: DeepSeekUsage;
  error?: { message?: string };
}

interface RawReply {
  content: string;
  responseModel: string | null;
  systemFingerprint: string | null;
  usage: TokenUsage;
  durationMs: number;
}

const NO_USAGE: TokenUsage = { inputTokens: null, cachedTokens: null, outputTokens: null };

function readUsage(usage?: DeepSeekUsage): TokenUsage {
  if (!usage || typeof usage.prompt_tokens !== "number" || typeof usage.completion_tokens !== "number") {
    return NO_USAGE;
  }
  const hit = usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    inputTokens: usage.prompt_tokens,
    cachedTokens: typeof hit === "number" ? hit : 0,
    outputTokens: usage.completion_tokens,
  };
}

class EmptyReplyError extends Error {
  constructor(
    message: string,
    readonly meta: Omit<RawReply, "content">,
  ) {
    super(message);
  }
}

async function sendChat(
  messages: WireMessage[],
  jsonMode: boolean,
  options: CallOptions,
): Promise<RawReply> {
  const seconds = options.maxTokens ? LONG_MODEL_CALL_SECONDS : MODEL_CALL_SECONDS;
  const started = performance.now();
  const res = await fetch(`${config.deepseek.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${config.deepseek.apiKey}`,
    },
    body: JSON.stringify({
      model: modelOf(options),
      messages,
      temperature: options.temperature,
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
      ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
      ...(options.thinking === false ? { thinking: { type: "disabled" } } : {}),
    }),
    signal: AbortSignal.timeout(seconds * 1000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`DeepSeek ${res.status} ${res.statusText}: ${detail.slice(0, 400)}`);
  }

  const body = (await res.json()) as DeepSeekResponse;
  const durationMs = Math.max(0, Math.round(performance.now() - started));
  const responseModel = typeof body.model === "string" && body.model ? body.model : null;
  const systemFingerprint =
    typeof body.system_fingerprint === "string" && body.system_fingerprint ? body.system_fingerprint : null;
  const usage = readUsage(body.usage);
  const content = body.choices?.[0]?.message?.content;

  if (typeof content !== "string" || content.trim() === "") {
    throw new EmptyReplyError(`DeepSeek returned no content: ${JSON.stringify(body).slice(0, 400)}`, {
      responseModel,
      systemFingerprint,
      usage,
      durationMs,
    });
  }

  return { content, responseModel, systemFingerprint, usage, durationMs };
}

function recordFailure(
  options: CallOptions,
  fingerprint: string,
  attempt: number,
  started: number,
  err: unknown,
): void {
  if (err instanceof EmptyReplyError) {
    reportModelCall({
      tool: options.tool,
      provider: "deepseek",
      requestedModel: modelOf(options),
      responseModel: err.meta.responseModel,
      systemFingerprint: err.meta.systemFingerprint,
      temperature: options.temperature,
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
    provider: "deepseek",
    requestedModel: modelOf(options),
    responseModel: null,
    systemFingerprint: null,
    temperature: options.temperature,
    promptFingerprint: fingerprint,
    attempt,
    durationMs: Math.max(0, Math.round(performance.now() - started)),
    ...NO_USAGE,
    status: "failed",
    error: messageOf(err),
  });
}

/** One plain-text chat call. */
export async function chat(messages: ChatMessage[], options: ChatOptions): Promise<string> {
  const fingerprint = promptFingerprint(messages);
  const started = performance.now();
  let reply: RawReply;
  try {
    reply = await sendChat(messages, false, options);
  } catch (err) {
    recordFailure(options, fingerprint, 1, started, err);
    throw err;
  }
  reportModelCall({
    tool: options.tool,
    provider: "deepseek",
    requestedModel: modelOf(options),
    responseModel: reply.responseModel,
    systemFingerprint: reply.systemFingerprint,
    temperature: options.temperature,
    promptFingerprint: fingerprint,
    attempt: 1,
    durationMs: reply.durationMs,
    ...reply.usage,
    status: "ok",
    error: null,
  });
  return reply.content;
}

/**
 * One JSON call, read by `parse`. Spec section 9: when `parse` throws a
 * SchemaViolation, the full call is made again, up to MODEL_ATTEMPTS calls.
 * Each attempt is reported separately so retry tokens and costs are kept.
 *
 * `lastAttempt` tells `parse` that no call comes after this one. So a step
 * can ask again for a reply that is usable but weak, and keep it at the end.
 */
export function chatJson<T>(
  messages: ChatMessage[],
  parse: (raw: unknown, lastAttempt: boolean) => T,
  options: ChatOptions,
): Promise<T> {
  return jsonCall(messages, parse, options);
}

/**
 * One JSON call that shows the model images, in slide order, before the
 * prompt. It reads the reply, calls again and reports like chatJson.
 */
export function visionChatJson<T>(
  imagesBase64: string[],
  prompt: string,
  parse: (raw: unknown, lastAttempt: boolean) => T,
  options: VisionChatOptions,
): Promise<T> {
  const content: ContentPart[] = [
    ...imagesBase64.map((image) => ({
      type: "image_url" as const,
      image_url: { url: `data:${imageMimeOf(Buffer.from(image, "base64"))};base64,${image}` },
    })),
    { type: "text", text: prompt },
  ];
  return jsonCall([{ role: "user", content }], parse, options);
}

async function jsonCall<T>(
  messages: WireMessage[],
  parse: (raw: unknown, lastAttempt: boolean) => T,
  options: CallOptions,
): Promise<T> {
  const fingerprint = promptFingerprint(messages);
  for (let attempt = 1; ; attempt++) {
    const started = performance.now();
    let reply: RawReply;
    try {
      reply = await sendChat(messages, true, options);
    } catch (err) {
      recordFailure(options, fingerprint, attempt, started, err);
      throw err;
    }

    try {
      const parsed = parse(parseJsonLoose(reply.content), attempt >= MODEL_ATTEMPTS);
      reportModelCall({
        tool: options.tool,
        provider: "deepseek",
        requestedModel: modelOf(options),
        responseModel: reply.responseModel,
        systemFingerprint: reply.systemFingerprint,
        temperature: options.temperature,
        promptFingerprint: fingerprint,
        attempt,
        durationMs: reply.durationMs,
        ...reply.usage,
        status: "ok",
        error: null,
      });
      return parsed;
    } catch (err) {
      const retryable = err instanceof SchemaViolation;
      reportModelCall({
        tool: options.tool,
        provider: "deepseek",
        requestedModel: modelOf(options),
        responseModel: reply.responseModel,
        systemFingerprint: reply.systemFingerprint,
        temperature: options.temperature,
        promptFingerprint: fingerprint,
        attempt,
        durationMs: reply.durationMs,
        ...reply.usage,
        status: retryable ? "bad_reply" : "failed",
        error: messageOf(err),
      });
      if (!retryable || attempt >= MODEL_ATTEMPTS) throw err;
      console.warn(`[${options.tool}] unusable reply on attempt ${attempt}, calling again: ${err.message}`);
    }
  }
}
