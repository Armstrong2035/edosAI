/**
 * Small HTML helpers that every theme compiler uses for the brand text that it writes into a
 * template: the brand name, the handle and the website.
 */

/** Escapes text for an HTML text node or a quoted attribute. */
export function escapeStaticHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The two letters of a logo tile, when the brand has no logo: the first letters of the first
 * two words ("Crumb House" is "CH"), or the first two letters of one word. A brand name with no
 * letters gets the fallback of the theme.
 */
export function brandInitials(brandName: string, fallback: string): string {
  const words = brandName.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0]!.charAt(0)}${words[1]!.charAt(0)}` : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase() || fallback;
}
