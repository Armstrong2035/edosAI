import { config, slideWriter } from "../../config.js";
import { COVER_OPTION_COUNT } from "../../behaviour/limits.js";
import { COVER_OPTIONS_PROMPT, COVER_TYPE_RULE } from "../../behaviour/prompts/covers.js";
import { SLIDES_SYSTEM_PROMPT } from "../../behaviour/prompts/slides.js";
import { markAdditions } from "../../llm/additions.js";
import { fillPrompt } from "../../llm/fill.js";
import { SchemaViolation } from "../../llm/json.js";
import { buildSlidesPrompt } from "../../llm/slidePrompt.js";
import { validateResponse } from "../../llm/validate.js";
import { writeChatJson } from "../../llm/writer.js";
import { slotsForSlide } from "../../templates/inject.js";
import { failure, messageOf, type Failure } from "../contract.js";
import { mockCoverReply } from "./mock.js";
import type { Archetype, LLMSlideResponse, SlideAddition, SlideContent, SlotSchema } from "../../types.js";

/**
 * write_cover_options: other covers for slide 1 of a finished carousel.
 *
 * The writer reads the slide prompt of the carousel and the carousel as it is
 * now. Then it writes COVER_OPTION_COUNT other versions of slide 1, each from
 * its own angle. A version must pass the slot schema in the place of slide 1,
 * with the same slide type, and with the other slides as they are. Each text
 * that goes beyond the input text comes back as an addition, as in write_slides.
 * Without a writer key, the offline mock writes the versions.
 */

export interface Input {
  /** The text that the slides tell. */
  inputText: string;
  schema: SlotSchema;
  /** The archetype of the carousel, for the context of the slide prompt. */
  archetype: Archetype | null;
  /** The slides of the carousel as they are now, in order. Slide 1 is the cover. */
  slides: SlideContent[];
  /** The writing style of the brand, or "" for none. */
  writingStyle?: string;
  /** How the person wants the carousel to feel, or "" for no wish. */
  feel?: string;
}

/** One other cover: the written slots of slide 1 (the texts and the art briefs), and its additions. */
export interface CoverOption {
  slots: Record<string, string>;
  additions: SlideAddition[];
}

export type Output =
  | { ok: true; options: CoverOption[] }
  /** bad_reply: the reply broke the schema on each call. failed: the call itself failed. */
  | Failure<"bad_reply" | "failed">;

export async function run(input: Input): Promise<Output> {
  const carousel = writerView(input);
  if (!carousel.slides.length) return failure("failed", "the carousel has no slides");

  if (slideWriter.provider === "mock") {
    try {
      return { ok: true, options: readOptions(mockCoverReply(input, carousel), input, carousel) };
    } catch (err) {
      return failure("bad_reply", messageOf(err));
    }
  }

  const messages = [
    { role: "system" as const, content: SLIDES_SYSTEM_PROMPT },
    {
      role: "user" as const,
      content: buildSlidesPrompt(input.inputText, input.schema, 0, input.archetype, {
        writingStyle: input.writingStyle,
        feel: input.feel,
      }),
    },
    { role: "assistant" as const, content: JSON.stringify(carousel) },
    { role: "user" as const, content: coverRequest(input.schema, carousel) },
  ];
  try {
    const options = await writeChatJson(messages, (raw) => readOptions(raw, input, carousel), {
      tool: "write_cover_options",
      temperature: config.temperatures.write_cover_options,
    });
    return { ok: true, options };
  } catch (err) {
    return failure(err instanceof SchemaViolation ? "bad_reply" : "failed", messageOf(err));
  }
}

/** The written slots of slide 1, in order. */
function coverSlots(schema: SlotSchema, carousel: LLMSlideResponse): string[] {
  const cover = carousel.slides[0]!;
  return slotsForSlide(schema, 1, carousel.slide_count, cover.type);
}

/** The carousel as the writer wrote it: each slide with its type and its written slots only. */
function writerView(input: Input): LLMSlideResponse {
  const slideCount = input.slides.length;
  const slides = input.slides.map((slide, i): SlideContent => {
    const type = typeof slide.type === "string" ? slide.type : undefined;
    const out: SlideContent = { slide_index: i + 1, ...(type ? { type } : {}) };
    for (const name of slotsForSlide(input.schema, i + 1, slideCount, type)) {
      if (typeof slide[name] === "string") out[name] = slide[name];
    }
    return out;
  });
  return { slide_count: slideCount, slides };
}

function coverRequest(schema: SlotSchema, carousel: LLMSlideResponse): string {
  const type = carousel.slides[0]!.type;
  const slots = coverSlots(schema, carousel);
  const example = Object.fromEntries([...slots.map((name) => [name, "..."]), ["additions", []]]);
  return fillPrompt(COVER_OPTIONS_PROMPT, {
    option_count: COVER_OPTION_COUNT,
    type_rule: type ? fillPrompt(COVER_TYPE_RULE, { slide_type: type }) : "",
    slot_list: slots.join(", "),
    reply_example: JSON.stringify(example),
  });
}

/**
 * Reads the options of a reply. Each one goes through the schema check in the
 * place of slide 1. A reply with too few options, or with one bad option, is
 * refused, so that the writer is asked again.
 */
function readOptions(raw: unknown, input: Input, carousel: LLMSlideResponse): CoverOption[] {
  const list = (raw as { options?: unknown } | null)?.options;
  if (!Array.isArray(list)) throw new SchemaViolation('the reply has no "options" list');
  if (list.length < COVER_OPTION_COUNT) {
    throw new SchemaViolation(`the reply has ${list.length} options, not ${COVER_OPTION_COUNT}`);
  }
  const coverType = carousel.slides[0]!.type;
  return list.slice(0, COVER_OPTION_COUNT).map((item, i) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new SchemaViolation(`option ${i + 1} is not an object`);
    }
    const { additions, type, slide_index: _index, ...slots } = item as Record<string, unknown>;
    if (coverType && type !== undefined && type !== coverType) {
      throw new SchemaViolation(`option ${i + 1} changed the slide type to "${String(type)}"`);
    }
    const slide = { slide_index: 1, ...(coverType ? { type: coverType } : {}), ...slots };
    // The archetype is left out: the other slides passed it before, and the type of slide 1 stays.
    const content = validateResponse({ slide_count: carousel.slide_count, slides: [slide, ...carousel.slides.slice(1)] }, input.schema, null);
    const { slide_index: _i, type: _t, ...written } = content.slides[0]!;
    const listed = Array.isArray(additions)
      ? additions.map((a) => ({ ...(typeof a === "object" && a !== null ? a : {}), slide_index: 1 }))
      : [];
    const marks = markAdditions({ additions: listed }, content, input.schema, input.inputText)
      .filter((mark) => mark.slide_index === 1)
      .map(({ slot, note, by }) => ({ slot, note, by }));
    return { slots: written as Record<string, string>, additions: marks };
  });
}
