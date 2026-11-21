import { slotApplies } from "../templates/inject.js";
import type { LLMSlideResponse, SlideContent, SlotSchema } from "../types.js";

export class SchemaViolation extends Error {}

/**
 * Spec section 9, parsing rule: always validate the model response against the
 * slot schema before the render step. A missing slot, or a slide_count outside
 * min/max, rejects the whole response.
 */
export function validateResponse(raw: unknown, schema: SlotSchema): LLMSlideResponse {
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

    for (const [name, def] of Object.entries(schema.slots)) {
      if (def.type === "auto") continue; // system fills these
      if (!slotApplies(def.applies_to, slideIndex, slideCount)) continue;

      const value = slide[name];
      if (typeof value !== "string" || value.trim() === "") {
        throw new SchemaViolation(
          `slide ${slideIndex} is missing required slot "${name}" (applies_to: ${def.applies_to})`,
        );
      }
      out[name] = value.trim();
    }

    normalized.push(out);
  }

  return { slide_count: slideCount, slides: normalized };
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
