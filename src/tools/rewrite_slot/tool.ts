import { config, slideWriter } from "../../config.js";
import { REWRITE_SLOT_PROMPT, SLIDES_SYSTEM_PROMPT } from "../../behaviour/prompts/slides.js";
import { fillPrompt } from "../../llm/fill.js";
import { buildSlidesPrompt } from "../../llm/slidePrompt.js";
import { clampToLimit } from "../../llm/text.js";
import { writeChat } from "../../llm/writer.js";
import { failure, messageOf, type Failure } from "../contract.js";
import type { Archetype, SlotSchema } from "../../types.js";

/**
 * rewrite_slot: a shorter text for one slot that overflows its box at the
 * smallest font size (spec section 9).
 *
 * The model sees the first prompt of the variant, its own text for the slot,
 * and the target length. It answers with plain text, no JSON wrapper. Without
 * a DeepSeek key, the offline mock cuts the text to the target.
 */

export interface Input {
  /** The text that the slides tell. */
  inputText: string;
  schema: SlotSchema;
  archetype: Archetype | null;
  /** 1-based. */
  slideIndex: number;
  slotName: string;
  /** The text that overflows. */
  currentText: string;
  /** The length that fits the box, in characters. */
  targetChars: number;
  /** The writing style of the brand, as the first prompt of the variant had it. "" for none. */
  writingStyle?: string;
}

export type Output = { ok: true; text: string } | Failure<"failed">;

/** The offline mock never cuts below this many characters. */
const MOCK_MIN_CHARS = 12;

export async function run(input: Input): Promise<Output> {
  if (slideWriter.provider === "mock") {
    return { ok: true, text: clampToLimit(input.currentText, Math.max(MOCK_MIN_CHARS, input.targetChars)) };
  }

  try {
    const reply = await writeChat(
      [
        { role: "system", content: SLIDES_SYSTEM_PROMPT },
        {
          role: "user",
          content: buildSlidesPrompt(input.inputText, input.schema, 0, input.archetype, {
            writingStyle: input.writingStyle,
          }),
        },
        {
          role: "assistant",
          content: JSON.stringify({ slide_index: input.slideIndex, [input.slotName]: input.currentText }),
        },
        {
          role: "user",
          content: fillPrompt(REWRITE_SLOT_PROMPT, {
            slide_index: input.slideIndex,
            target_chars: input.targetChars,
            slot_name: input.slotName,
          }),
        },
      ],
      { tool: "rewrite_slot", temperature: config.temperatures.rewrite_slot },
    );
    return { ok: true, text: reply.trim().replace(/^["']|["']$/g, "") };
  } catch (err) {
    return failure("failed", messageOf(err));
  }
}
