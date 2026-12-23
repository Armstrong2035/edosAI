import { clampToLimit } from "../../llm/text.js";
import { effectiveRange, planTypes } from "../../templates/archetype.js";
import { isTyped, mockCodeArtBrief, slotsForSlide, softLimitFor } from "../../templates/inject.js";
import { ART_KINDS, isCodeArtMode, type Archetype, type LLMSlideResponse, type SlideContent, type SlotSchema } from "../../types.js";

/**
 * Offline stand-in for the DeepSeek call.
 *
 * It does the same job — split one input text across the template's slots
 * within min/max slides — using only local text handling, so the render,
 * auto-fit, overflow, retry and zip stages stay exercisable with no API key.
 * The wording is not editorially good; that is the real model's job.
 */

/** The art kind of a slide: the kinds in turn, as the real writer mixes them. The mascot only when the style has one. */
function mockArtKind(schema: SlotSchema, slideIndex: number): string {
  const hasMascot = schema.visuals?.mode === "3d_mascot" && !!schema.visuals.character_brief?.trim();
  const kinds = ART_KINDS.filter((kind) => kind !== "mascot" || hasMascot);
  return kinds[(slideIndex - 1) % kinds.length]!;
}

function sentences(text: string): string[] {
  const parts = text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return parts.length > 0 ? parts : [text.trim() || "Untitled"];
}

/** Packs consecutive sentences up to the limit so bodies read as paragraphs. */
function packSentences(pool: string[], startAt: number, limit: number): string {
  let out = "";
  for (let i = 0; i < pool.length; i++) {
    const s = pool[(startAt + i) % pool.length]!;
    const next = out === "" ? s : `${out} ${s}`;
    if (next.length > limit) break;
    out = next;
  }
  return out === "" ? clampToLimit(pool[startAt % pool.length]!, limit) : out;
}

/**
 * Picks a type for a mock slide. The first declared type opens the set, the
 * last declared type closes it, and the others take turns in between. A type
 * for slide 1 only never takes a later turn.
 */
function mockTypeFor(schema: SlotSchema, types: string[], slideIndex: number, slideCount: number): string {
  if (slideIndex === 1 || types.length === 1) return types[0]!;
  if (slideIndex === slideCount && types.length > 1) return types[types.length - 1]!;
  const middle = types.slice(1, -1).filter((type) => !schema.slide_types?.[type]?.first_only);
  if (middle.length === 0) return types[0]!;
  return middle[(slideIndex - 2) % middle.length]!;
}

export function generateMockContent(
  inputText: string,
  schema: SlotSchema,
  variantIndex: number,
  archetype?: Archetype | null,
): { validated: LLMSlideResponse; raw: unknown } {
  const pool = sentences(inputText);

  // Slide count scales with how much the input actually supports, then is
  // clamped into the template's range — same contract the real model gets.
  // An archetype narrows the range further.
  const suggested = Math.round(pool.length / 1.6) + 2 + (variantIndex % 2);
  const range = archetype
    ? effectiveRange(schema, archetype)
    : { min: schema.min_slides, max: schema.max_slides };
  let slideCount = Math.min(range.max, Math.max(range.min, suggested));

  // With locked steps, the type of every slide is planned up front.
  const planned = archetype?.steps && isTyped(schema) ? planTypes(archetype.steps, slideCount) : null;
  if (planned) slideCount = planned.length;

  const slides: SlideContent[] = [];

  const types = isTyped(schema) ? Object.keys(schema.slide_types!) : [];

  for (let slideIndex = 1; slideIndex <= slideCount; slideIndex++) {
    const slide: SlideContent = { slide_index: slideIndex };
    // Offset by variant so different variants surface different sentences.
    const cursor = (slideIndex - 1 + variantIndex * 2) % pool.length;

    const slideType = planned
      ? planned[slideIndex - 1]
      : types.length
        ? mockTypeFor(schema, types, slideIndex, slideCount)
        : undefined;
    if (slideType) slide.type = slideType;

    for (const name of slotsForSlide(schema, slideIndex, slideCount, slideType)) {
      const def = schema.slots[name]!;
      const limit = softLimitFor(schema, name, slideType);

      if (def.type === "paragraph") {
        slide[name] = packSentences(pool, cursor, limit);
      } else if (def.type === "image") {
        const mode = schema.visuals?.mode;
        slide[name] = isCodeArtMode(mode)
          ? mockCodeArtBrief(mode, slideIndex - 1 + variantIndex * 3)
          : clampToLimit(`${mockArtKind(schema, slideIndex)}: 3D studio visual: ${pool[cursor]!}`, limit);
      } else if (name === "cta") {
        const ctas = ["Save this for later", "Share it forward", "Start here", "Try it today"];
        slide[name] = clampToLimit(ctas[variantIndex % ctas.length]!, limit);
      } else {
        slide[name] = clampToLimit(pool[cursor]!, limit);
      }
    }

    slides.push(slide);
  }

  const validated: LLMSlideResponse = { slide_count: slideCount, slides };
  return { validated, raw: { ...validated, _source: "mock" } };
}
