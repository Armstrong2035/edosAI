/** Text helpers for the model steps and their offline mocks. */

/** Collapses the white space of a model value and cuts it to `max` characters. Not a string gives "". */
export function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Cuts text to the limit on a word boundary, not in the middle of a word. */
export function clampToLimit(text: string, limit: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;

  const cut = clean.slice(0, limit);
  const lastSpace = cut.lastIndexOf(" ");
  const trimmed = (lastSpace > limit * 0.6 ? cut.slice(0, lastSpace) : cut).trim();
  return trimmed.replace(/[,;:.\-–—]$/, "");
}
