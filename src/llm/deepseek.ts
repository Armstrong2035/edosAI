import { config } from "../config.js";
import { LONG_MODEL_CALL_SECONDS, MODEL_ATTEMPTS, MODEL_CALL_SECONDS } from "../behaviour/limits.js";
import { SchemaViolation, parseJsonLoose } from "./json.js";

/**
 * The DeepSeek client. The tools call DeepSeek through this file only, so the
 * address, the key, the model and the time limits have one place.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface DeepSeekChoice {
  message?: { content?: string };
}

interface DeepSeekResponse {
  choices?: DeepSeekChoice[];
  error?: { message?: string };
}

/** One chat call. `maxTokens` raises the output limit for a long reply. */
export async function chat(messages: ChatMessage[], jsonMode: boolean, maxTokens?: number): Promise<string> {
  const seconds = maxTokens ? LONG_MODEL_CALL_SECONDS : MODEL_CALL_SECONDS;
  const res = await fetch(`${config.deepseek.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${config.deepseek.apiKey}`,
    },
    body: JSON.stringify({
      model: config.deepseek.model,
      messages,
      temperature: config.deepseek.temperature,
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
      ...(maxTokens ? { max_tokens: maxTokens } : {}),
    }),
    signal: AbortSignal.timeout(seconds * 1000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`DeepSeek ${res.status} ${res.statusText}: ${detail.slice(0, 400)}`);
  }

  const body = (await res.json()) as DeepSeekResponse;
  const content = body.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim() === "") {
    throw new Error(`DeepSeek returned no content: ${JSON.stringify(body).slice(0, 400)}`);
  }
  return content;
}

/**
 * One JSON call, read by `parse`. Spec section 9: when `parse` throws a
 * SchemaViolation, the full call is made again, up to MODEL_ATTEMPTS calls.
 * Any other error, or the last violation, goes to the caller.
 */
export async function chatJson<T>(
  messages: ChatMessage[],
  parse: (raw: unknown) => T,
  options: { tag: string; maxTokens?: number },
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return parse(parseJsonLoose(await chat(messages, true, options.maxTokens)));
    } catch (err) {
      if (!(err instanceof SchemaViolation) || attempt >= MODEL_ATTEMPTS) throw err;
      console.warn(`[${options.tag}] unusable reply on attempt ${attempt}, calling again: ${err.message}`);
    }
  }
}
