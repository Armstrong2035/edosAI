import { MAX_WRITING_STYLE_CHARS } from "../behaviour/limits.js";
import { normalizeHex } from "../directions/contrast.js";
import { BrandError, type BrandInput } from "./types.js";

/**
 * The rules for the fields that a brand and a direction brief share. The
 * Brands screen and the direction form both send these fields, so both
 * parsers use these rules.
 */

export const MAX_BRAND_NAME = 60;
export const MAX_BRAND_BRIEF = 260;
const MAX_HANDLE = 44;
const MAX_WEBSITE = 60;
const MAX_BRAND_COLORS = 6;

const text = (raw: unknown): string => (typeof raw === "string" ? raw.trim() : "");

/** The trimmed name, or the message that says what is wrong with it. */
export function checkBrandName(raw: unknown): { name: string } | { problem: string } {
  const name = text(raw).replace(/\s+/g, " ");
  if (!name) return { problem: "Enter a brand or series name." };
  if (name.length > MAX_BRAND_NAME) return { problem: `Keep the brand name under ${MAX_BRAND_NAME} characters.` };
  return { name };
}

/** A social handle with an "@", or an address as it is. Empty stays empty. */
export function cleanHandle(raw: unknown): string {
  const handle = text(raw).slice(0, MAX_HANDLE);
  if (!handle) return "";
  return handle.startsWith("@") || handle.includes(".") ? handle : `@${handle}`;
}

/** A website with no protocol and no end slash. */
export function cleanWebsite(raw: unknown): string {
  return text(raw)
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .slice(0, MAX_WEBSITE);
}

export function cleanBrief(raw: unknown): string {
  return text(raw).slice(0, MAX_BRAND_BRIEF);
}

/** The writing style of a brand, trimmed. Too long a text is refused, because the slide writer reads all of it. */
export function cleanWritingStyle(raw: unknown): string {
  if (raw !== undefined && raw !== null && typeof raw !== "string") {
    throw new BrandError("invalid", "Send the writing style as text.");
  }
  const style = text(raw).replace(/\r\n/g, "\n");
  if (style.length > MAX_WRITING_STYLE_CHARS) {
    throw new BrandError("invalid", `Keep the writing style under ${MAX_WRITING_STYLE_CHARS} characters.`);
  }
  return style;
}

/** The colours as #RRGGBB. `bad` is the first value that is not a hex colour. */
export function readColors(raw: unknown): { colors: string[]; bad: string | null } {
  const colors: string[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (typeof item !== "string" || !item.trim()) continue;
    const hex = normalizeHex(item);
    if (!hex) return { colors, bad: item };
    colors.push(hex);
  }
  return { colors, bad: null };
}

/** Validates the body of a brand request from the Brands screen. */
export function parseBrandInput(raw: unknown): BrandInput {
  if (!raw || typeof raw !== "object") {
    throw new BrandError("invalid", "Send a JSON body with the brand details.");
  }
  const body = raw as Record<string, unknown>;
  const name = checkBrandName(body.name);
  if ("problem" in name) throw new BrandError("invalid", name.problem);

  const { colors, bad } = readColors(body.colors);
  if (bad !== null) throw new BrandError("invalid", `"${bad}" is not a valid hex colour (use #RRGGBB).`);
  if (colors.length > MAX_BRAND_COLORS) {
    throw new BrandError("invalid", `Use at most ${MAX_BRAND_COLORS} brand colours.`);
  }

  return {
    name: name.name,
    handle: cleanHandle(body.handle),
    website: cleanWebsite(body.website),
    brief: cleanBrief(body.brief),
    colors: [...new Set(colors)],
  };
}
