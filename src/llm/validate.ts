import { describeSteps, effectiveRange, followsSteps } from "../templates/archetype.js";
import { isTyped, slotsForSlide } from "../templates/inject.js";
import type { Archetype, LLMSlideResponse, SlideContent, SlotSchema } from "../types.js";

export class SchemaViolation extends Error {}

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
      out[name] = value.trim();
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

/** Pulls the first JSON object out of a response that may be fenced or prefixed. */
export function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // fall through to brace extraction
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      // fall through
    }
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    return JSON.parse(trimmed.slice(start, end + 1));
  }

  throw new SchemaViolation("no JSON object found in response");
}
