import fs from "node:fs";
import path from "node:path";
import { FONT_MIME, dataUri } from "./assets.js";
import type { FontFace, SlotSchema } from "../types.js";

/**
 * Builds the `@font-face` rules for the fonts a template declares in
 * `schema.json`. Html and image templates use the same rules.
 *
 * A missing font file does not stop the template from loading. The face is
 * left out and a warning is printed. The font guard in `npm run check`, and
 * the check in the renderer, then fail with a message that names the font.
 * This keeps the failure in one place, with one clear message.
 */
export function fontFaceCss(schema: SlotSchema, templateDir: string): string {
  const label = `templates/${path.basename(templateDir)}`;

  return (schema.fonts ?? [])
    .map((font) => {
      const file = path.join(templateDir, font.file);
      if (!fs.existsSync(file)) {
        console.warn(`[fonts] ${label}: font file not found for "${font.family}" — ${font.file}`);
        return "";
      }
      const uri = dataUri(file, FONT_MIME, `${label} font`);
      return (
        `@font-face{font-family:${JSON.stringify(font.family)};src:url(${uri});` +
        `font-weight:${font.weight ?? 400};font-style:${font.style ?? "normal"};font-display:block}`
      );
    })
    .filter(Boolean)
    .join("\n");
}

/**
 * Puts the font rules into an html template, at the start of its head. The
 * template's own styles come after them, so nothing else changes.
 */
export function embedFonts(html: string, schema: SlotSchema, templateDir: string): string {
  if (!schema.fonts?.length) return html;
  const style = `<style data-edos-fonts>\n${fontFaceCss(schema, templateDir)}\n</style>`;

  const head = html.match(/<head[^>]*>/i);
  if (head?.index !== undefined) {
    const at = head.index + head[0].length;
    return `${html.slice(0, at)}\n${style}${html.slice(at)}`;
  }
  return `${style}\n${html}`;
}

/** Checks the shape of a `fonts` list. Returns a message, or null when it is valid. */
export function fontListProblem(fonts: unknown): string | null {
  if (fonts === undefined) return null;
  if (!Array.isArray(fonts)) return "fonts must be an array";

  for (const [i, raw] of fonts.entries()) {
    const font = raw as Partial<FontFace>;
    if (typeof font.family !== "string" || font.family.trim() === "") {
      return `fonts[${i}] needs a "family" string`;
    }
    if (typeof font.file !== "string" || font.file.trim() === "") {
      return `fonts[${i}] ("${font.family}") needs a "file" string`;
    }
    if (!FONT_MIME[path.extname(font.file).toLowerCase()]) {
      return `fonts[${i}] ("${font.family}") must be a .woff2, .woff, .ttf or .otf file`;
    }
    if (font.weight !== undefined && (typeof font.weight !== "number" || font.weight <= 0)) {
      return `fonts[${i}] ("${font.family}") has a weight that is not a positive number`;
    }
    if (font.style !== undefined && font.style !== "normal" && font.style !== "italic") {
      return `fonts[${i}] ("${font.family}") has a style that is not "normal" or "italic"`;
    }
  }
  return null;
}
