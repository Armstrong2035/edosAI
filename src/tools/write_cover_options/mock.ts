import { COVER_OPTION_COUNT } from "../../behaviour/limits.js";
import { clampToLimit } from "../../llm/text.js";
import { slotsForSlide, softLimitFor } from "../../templates/inject.js";
import type { LLMSlideResponse, SlideContent } from "../../types.js";
import type { Input } from "./tool.js";

/**
 * Offline stand-in for the writer of the cover options. Option k starts at
 * sentence k + 1 of the input text, so the options differ when the text has
 * more sentences than options. Each text is cut to the soft limit of its slot.
 * An image slot keeps the brief of the cover. The reply goes through the same
 * check as a real reply.
 */
export function mockCoverReply(input: Input, carousel: LLMSlideResponse): unknown {
  const cover = carousel.slides[0]!;
  const type = typeof cover.type === "string" ? cover.type : undefined;
  const slots = slotsForSlide(input.schema, 1, carousel.slide_count, type);
  const pool = input.inputText
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const sentences = pool.length ? pool : ["Untitled"];

  const options = Array.from({ length: COVER_OPTION_COUNT }, (_, k) => {
    const option: Record<string, unknown> = { additions: [] };
    slots.forEach((name, i) => {
      option[name] =
        input.schema.slots[name]?.type === "image"
          ? stringOf(cover, name)
          : clampToLimit(sentences[(k + 1 + i * COVER_OPTION_COUNT) % sentences.length]!, softLimitFor(input.schema, name, type));
    });
    return option;
  });
  return { options };
}

function stringOf(slide: SlideContent, name: string): string {
  const value = slide[name];
  return typeof value === "string" && value.trim() ? value : "symbol: a bright idea";
}
