import type { AppliesTo, SlideContent, SlotSchema } from "../types.js";

export type SlideRole = "first" | "middle" | "last";

export function slideRole(slideIndex: number, slideCount: number): SlideRole {
  if (slideIndex <= 1) return "first";
  if (slideIndex >= slideCount) return "last";
  return "middle";
}

/** Does a slot with this applies_to render on this slide? */
export function slotApplies(
  appliesTo: AppliesTo,
  slideIndex: number,
  slideCount: number,
): boolean {
  switch (appliesTo) {
    case "all_slides":
      return true;
    case "slide_1_only":
      return slideIndex === 1;
    case "last_slide_only":
      return slideIndex === slideCount;
    case "middle_slides":
      return slideIndex > 1 && slideIndex < slideCount;
    case "all_but_first":
      return slideIndex > 1;
  }
}

/** A typed template declares `slide_types`. An older template applies slots by role. */
export function isTyped(schema: SlotSchema): boolean {
  return !!schema.slide_types && Object.keys(schema.slide_types).length > 0;
}

/**
 * The model-written slots that render on one slide.
 *
 * A typed template takes them from the slide's type. An older template takes
 * them from each slot's `applies_to` and the slide's position.
 */
export function slotsForSlide(
  schema: SlotSchema,
  slideIndex: number,
  slideCount: number,
  slideType?: string,
): string[] {
  if (isTyped(schema)) {
    const def = slideType ? schema.slide_types![slideType] : undefined;
    return def ? def.slots.filter((name) => schema.slots[name]?.type !== "auto") : [];
  }
  return Object.entries(schema.slots)
    .filter(([, def]) => def.type !== "auto" && slotApplies(def.applies_to, slideIndex, slideCount))
    .map(([name]) => name);
}

/** The soft character limit of a slot, with a per-type override where one exists. */
export function softLimitFor(schema: SlotSchema, slot: string, slideType?: string): number {
  const override = slideType ? schema.slide_types?.[slideType]?.soft_char_limits?.[slot] : undefined;
  const def = schema.slots[slot];
  return override ?? def?.soft_char_limit ?? (def?.type === "paragraph" ? 220 : 60);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Pads a slide number with leading zeros, so a design can print "01 / 08". */
function padNumber(value: number, width = 0): string {
  return String(value).padStart(width, "0");
}

/**
 * Server-side string replace of {{slot}} placeholders.
 *
 * Content is HTML-escaped: model output is text, never markup. A slot that
 * does not apply to this slide resolves to an empty string; the template's
 * CSS hides the block anyway, so nothing renders.
 */
export function injectSlide(
  html: string,
  schema: SlotSchema,
  content: SlideContent,
  slideCount: number,
): string {
  const slideIndex = content.slide_index;
  const role = slideRole(slideIndex, slideCount);

  // A typed template shows one layout per type. An older template has no
  // {{slide_type}} placeholder, so the empty value changes nothing there.
  const slideType = isTyped(schema) && typeof content.type === "string" ? content.type : "";

  const values: Record<string, string> = {
    slide_role: role,
    slide_type: slideType,
    slide_number: padNumber(slideIndex, schema.slide_number_pad),
    slide_count: padNumber(slideCount, schema.slide_number_pad),
  };

  const applies = new Set(slotsForSlide(schema, slideIndex, slideCount, slideType || undefined));
  for (const [name, def] of Object.entries(schema.slots)) {
    if (def.type === "auto") continue; // system-filled (slide_number), handled above
    const raw = applies.has(name) ? content[name] : "";
    values[name] = escapeHtml(raw === undefined || raw === null ? "" : String(raw));
  }

  // Replace every {{ token }}. Unknown tokens collapse to empty so a stray
  // placeholder never leaks braces into a rendered image.
  return html.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, token: string) =>
    Object.prototype.hasOwnProperty.call(values, token) ? values[token]! : "",
  );
}
