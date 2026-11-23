import { config } from "../config.js";
import { SYSTEM_PROMPT, buildRetryPrompt, buildUserPrompt } from "./prompts.js";
import { SchemaViolation, parseJsonLoose, validateResponse } from "./validate.js";
import type { Archetype, LLMSlideResponse, SlotSchema } from "../types.js";

interface ChatMessage {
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
    signal: AbortSignal.timeout(maxTokens ? 300_000 : 120_000),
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
 * One call per variant, so each variant is an independent sample and the
 * batch shows real spread rather than near-duplicates.
 *
 * Per spec section 9: if the response fails schema validation, the full call
 * is retried once before the variant is given up on.
 */
export async function generateContent(
  inputText: string,
  schema: SlotSchema,
  variantIndex: number,
  archetype?: Archetype | null,
): Promise<{ validated: LLMSlideResponse; raw: unknown }> {
  const userPrompt = buildUserPrompt(inputText, schema, variantIndex, archetype);
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: unknown;
    try {
      const text = await chat(
        [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
        true,
      );
      raw = parseJsonLoose(text);
      return { validated: validateResponse(raw, schema, archetype), raw };
    } catch (err) {
      lastError = err;
      const retryable = err instanceof SchemaViolation;
      if (!retryable || attempt === 1) break;
      console.warn(
        `[deepseek] schema violation on attempt ${attempt + 1}, retrying full call: ${
          (err as Error).message
        }`,
      );
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/** Rewrites a single overflowing slot. Returns plain text, no JSON wrapper. */
export async function rewriteSlot(
  inputText: string,
  schema: SlotSchema,
  slideIndex: number,
  slotName: string,
  currentText: string,
  targetCharCount: number,
  archetype?: Archetype | null,
): Promise<string> {
  const text = await chat(
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(inputText, schema, 0, archetype) },
      {
        role: "assistant",
        content: JSON.stringify({ slide_index: slideIndex, [slotName]: currentText }),
      },
      { role: "user", content: buildRetryPrompt(slideIndex, slotName, targetCharCount) },
    ],
    false,
  );

  return text.trim().replace(/^["']|["']$/g, "");
}
