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
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

  const values: Record<string, string> = {
    slide_role: role,
    slide_number: String(slideIndex),
    slide_count: String(slideCount),
  };

  for (const [name, def] of Object.entries(schema.slots)) {
    if (def.type === "auto") continue; // system-filled (slide_number), handled above
    const applies = slotApplies(def.applies_to, slideIndex, slideCount);
    const raw = applies ? content[name] : "";
    values[name] = escapeHtml(raw === undefined || raw === null ? "" : String(raw));
  }

  // Replace every {{ token }}. Unknown tokens collapse to empty so a stray
  // placeholder never leaks braces into a rendered image.
  return html.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, token: string) =>
    Object.prototype.hasOwnProperty.call(values, token) ? values[token]! : "",
  );
}
