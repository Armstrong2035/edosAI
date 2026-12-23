import { SchemaViolation } from "./json.js";
import { describeSteps, effectiveRange, followsSteps } from "../templates/archetype.js";
import { codeArtBriefError, isTyped, slotsForSlide } from "../templates/inject.js";
import { isCodeArtMode, type Archetype, type LLMSlideResponse, type SlideContent, type SlotSchema } from "../types.js";

/**
 * Spec section 9, parsing rule: always validate the model response against the
 * slot schema before the render step. A missing slot, or a slide_count outside
 * min/max, rejects the whole response.
 */
export function validateResponse(
  raw: unknown,
  schema: SlotSchema,
  archetype?: Archetype | null,
): LLMSlideResponse {

  if (typeof raw !== "object" || raw === null) {
    throw new SchemaViolation("response was not a JSON object");
  }

  const r = raw as Partial<LLMSlideResponse>;

  if (typeof r.slide_count !== "number" || !Number.isInteger(r.slide_count)) {
    throw new SchemaViolation("slide_count missing or not an integer");
  }
  if (r.slide_count < schema.min_slides || r.slide_count > schema.max_slides) {
    throw new SchemaViolation(
      `slide_count ${r.slide_count} outside allowed range ${schema.min_slides}-${schema.max_slides}`,
    );
  }
  // An archetype can narrow the range.
  if (archetype) {
    const range = effectiveRange(schema, archetype);
    if (r.slide_count < range.min || r.slide_count > range.max) {
      throw new SchemaViolation(
        `slide_count ${r.slide_count} outside the range ${range.min}-${range.max} of archetype "${archetype.key}"`,
      );
    }
  }
  if (!Array.isArray(r.slides)) {
    throw new SchemaViolation("slides missing or not an array");
  }
  if (r.slides.length !== r.slide_count) {
    throw new SchemaViolation(
      `slide_count is ${r.slide_count} but slides array has ${r.slides.length} entries`,
    );
  }

  const slideCount = r.slide_count;
  const normalized: SlideContent[] = [];

  for (let i = 0; i < slideCount; i++) {
    const slide = r.slides[i] as Partial<SlideContent> | undefined;
    if (typeof slide !== "object" || slide === null) {
      throw new SchemaViolation(`slides[${i}] is not an object`);
    }

    // Trust position over the model's own index — it is the only thing that
    // reliably tracks which slide this is.
    const slideIndex = i + 1;
    const out: SlideContent = { slide_index: slideIndex };

    let slideType: string | undefined;
    if (isTyped(schema)) {
      slideType = checkSlideType(slide, slideIndex, schema);
      out.type = slideType;
    }

    const required = slotsForSlide(schema, slideIndex, slideCount, slideType);

    for (const name of required) {
      const value = slide[name];
      if (typeof value !== "string" || value.trim() === "") {
        throw new SchemaViolation(
          slideType
            ? `slide ${slideIndex} (type "${slideType}") is missing required slot "${name}"`
            : `slide ${slideIndex} is missing required slot "${name}" (applies_to: ${schema.slots[name]?.applies_to})`,
        );
      }
      const text = value.trim();
      checkCodeArtBrief(schema, name, text, slideIndex);
      out[name] = text;
    }

    normalized.push(out);
  }

  // Locked steps fix the order of the types. The model picks the counts.
  if (archetype?.steps && isTyped(schema)) {
    const types = normalized.map((s) => s.type ?? "");
    if (!followsSteps(types, archetype.steps)) {
      throw new SchemaViolation(
        `the slide types (${types.join(", ")}) do not follow archetype "${archetype.key}" ` +
          `(${describeSteps(archetype.steps)})`,
      );
    }
  }

  return { slide_count: slideCount, slides: normalized };
}

/**
 * Code draws the art of a code art mode from the brief, so the brief must be something that code
 * can draw, such as the numbers of a chart.
 */
function checkCodeArtBrief(schema: SlotSchema, slot: string, brief: string, slideIndex: number): void {
  const mode = schema.visuals?.mode;
  if (schema.slots[slot]?.type !== "image" || !isCodeArtMode(mode)) return;
  const error = codeArtBriefError(mode, brief);
  if (error) throw new SchemaViolation(`slide ${slideIndex} slot "${slot}": ${error}`);
}

/** Keys on a slide that are never slots. */
const NON_SLOT_KEYS = new Set(["slide_index", "type"]);

/**
 * Checks the type of one slide in a typed template, and returns it.
 *
 * It rejects an unknown type, and a slot that does not belong to the type. A
 * stray slot is rejected rather than dropped, because it shows that the model
 * wrote the slide for a different type.
 */
function checkSlideType(
  slide: Partial<SlideContent>,
  slideIndex: number,
  schema: SlotSchema,
): string {
  const types = schema.slide_types!;
  const type = slide.type;

  if (typeof type !== "string" || type.trim() === "") {
    throw new SchemaViolation(`slide ${slideIndex} has no "type"`);
  }
  const def = types[type.trim()];
  if (!def) {
    throw new SchemaViolation(
      `slide ${slideIndex} has unknown type "${type}" (known: ${Object.keys(types).join(", ")})`,
    );
  }
  if (def.first_only && slideIndex !== 1) {
    throw new SchemaViolation(`slide ${slideIndex} has type "${type}", which is only for slide 1`);
  }

  for (const key of Object.keys(slide)) {
    if (NON_SLOT_KEYS.has(key) || def.slots.includes(key)) continue;
    throw new SchemaViolation(
      schema.slots[key]
        ? `slide ${slideIndex} has slot "${key}", which does not belong to type "${type}"`
        : `slide ${slideIndex} has unknown slot "${key}"`,
    );
  }

  return type.trim();
}
