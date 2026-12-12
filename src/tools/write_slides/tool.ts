import { config, usingMockLLM } from "../../config.js";
import { SLIDES_SYSTEM_PROMPT } from "../../behaviour/prompts/slides.js";
import { chatJson } from "../../llm/deepseek.js";
import { SchemaViolation } from "../../llm/json.js";
import { buildSlidesPrompt } from "../../llm/slidePrompt.js";
import { failure, messageOf, type Failure } from "../contract.js";
import { generateMockContent } from "./mock.js";
import { validateResponse } from "../../llm/validate.js";
import type { Archetype, LLMSlideResponse, SlotSchema } from "../../types.js";

/**
 * write_slides: the content of one variant, for one style.
 *
 * One call per variant, so each variant is an independent sample and the
 * batch shows real spread rather than near-duplicates. The reply must pass
 * the slot schema of the style. Per spec section 9, a reply that fails is
 * asked for again once. Without a DeepSeek key, the offline mock writes it.
 */

export interface Input {
  /** The text that the slides tell. */
  inputText: string;
  schema: SlotSchema;
  /** 0 for the first variant. A higher index asks for another angle. */
  variantIndex: number;
  /** The archetype that the person picked, or null to let the model choose. */
  archetype: Archetype | null;
}

export type Output =
  | {
      ok: true;
      content: LLMSlideResponse;
      /** The reply as the model gave it, for the record of the variant. */
      raw: unknown;
    }
  /** bad_reply: the reply broke the schema on each call. failed: the call itself failed. */
  | Failure<"bad_reply" | "failed">;

export async function run(input: Input): Promise<Output> {
  if (usingMockLLM) {
    const mock = generateMockContent(input.inputText, input.schema, input.variantIndex, input.archetype);
    return { ok: true, content: mock.validated, raw: mock.raw };
  }

  const messages = [
    { role: "system" as const, content: SLIDES_SYSTEM_PROMPT },
    {
      role: "user" as const,
      content: buildSlidesPrompt(input.inputText, input.schema, input.variantIndex, input.archetype),
    },
  ];
  try {
    const reply = await chatJson(
      messages,
      (raw) => ({ content: validateResponse(raw, input.schema, input.archetype), raw }),
      { tool: "write_slides", temperature: config.temperatures.write_slides },
    );
    return { ok: true, ...reply };
  } catch (err) {
    return failure(err instanceof SchemaViolation ? "bad_reply" : "failed", messageOf(err));
  }
}
