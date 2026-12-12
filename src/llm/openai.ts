import OpenAI from "openai";
import { config } from "../config.js";
import { messageOf } from "../tools/contract.js";
import { promptFingerprint, reportModelCall, type ModelCallStatus, type ModelToolName, type TokenUsage } from "./gateway.js";

/**
 * The OpenAI vision gateway client. DeepSeek has no vision model, so visual
 * checks go through OpenAI here and report to the same gateway recorder.
 */

export interface VisionJsonOptions {
  tool: ModelToolName;
  imageBase64: string;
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
  const fingerprint = promptFingerprint({
    detail: options.detail,
    prompt: options.prompt,
    schemaName: options.schemaName,
    schema: options.schema,
    image: promptFingerprint(options.imageBase64),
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
            {
              type: "image_url",
              image_url: { url: `data:image/png;base64,${options.imageBase64}`, detail: options.detail },
            },
            { type: "text", text: options.prompt },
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
