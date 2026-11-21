import fs from "node:fs";
import path from "node:path";
import { slotsForSlide, softLimitFor } from "./inject.js";
import type { SlotSchema, SlotStyle } from "../types.js";

/**
 * Compiles an image-backed template into the same HTML contract that a
 * hand-written template.html follows.
 *
 * This is the whole point of the design: an image template is a generator, not
 * a second render path. The output carries `{{slide_role}}`, one `{{slot}}` per
 * slot, and `data-autofit` boxes. Auto-fit, the overflow check, the retry, the
 * screenshot, the zip and the vision pass therefore need no change at all.
 */

const IMAGE_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const FONT_MIME: Record<string, string> = {
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
};

/** Reading and base64-encoding a 1MB background on every slide is wasteful. */
const dataUriCache = new Map<string, string>();

function dataUri(file: string, mimeByExt: Record<string, string>, label: string): string {
  const cached = dataUriCache.get(file);
  if (cached) return cached;

  const ext = path.extname(file).toLowerCase();
  const mime = mimeByExt[ext];
  if (!mime) {
    throw new Error(`${label}: unsupported file type "${ext}" (${path.basename(file)})`);
  }
  if (!fs.existsSync(file)) {
    throw new Error(`${label}: file not found — ${file}`);
  }

  const uri = `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
  dataUriCache.set(file, uri);
  return uri;
}

/** Clears the asset cache so an edited background shows up without a restart. */
export function clearTemplateAssetCache(): void {
  dataUriCache.clear();
}

const VALIGN: Record<string, string> = {
  top: "flex-start",
  center: "center",
  bottom: "flex-end",
};

function styleRules(style: SlotStyle): string {
  const rules = [
    `font-size:${style.size}px`,
    `line-height:${style.lineHeight ?? 1.2}`,
    `justify-content:${VALIGN[style.valign ?? "center"]}`,
  ];

  if (style.family) rules.push(`font-family:${JSON.stringify(style.family)},sans-serif`);
  if (style.weight) rules.push(`font-weight:${style.weight}`);
  if (style.italic) rules.push("font-style:italic");
  if (style.color) rules.push(`color:${style.color}`);
  if (style.align) rules.push(`text-align:${style.align}`);
  if (style.letterSpacing !== undefined) rules.push(`letter-spacing:${style.letterSpacing}em`);
  if (style.transform && style.transform !== "none") {
    rules.push(`text-transform:${style.transform}`);
  }
  if (style.shadow) rules.push(`text-shadow:${style.shadow}`);

  return rules.join(";");
}

const ROLE_FOR: Record<string, string> = {
  slide_1_only: "first",
  middle_slides: "middle",
  last_slide_only: "last",
};

export interface CompileOptions {
  /** Draws each box and its slot name, for checking placement. */
  debugBoxes?: boolean;
}

export function compileImageTemplate(
  schema: SlotSchema,
  templateDir: string,
  options: CompileOptions = {},
): string {
  const label = `templates/${path.basename(templateDir)}`;

  const background = dataUri(
    path.join(templateDir, schema.background ?? "background.png"),
    IMAGE_MIME,
    `${label} background`,
  );

  const fontFaces = (schema.fonts ?? [])
    .map((font) => {
      const uri = dataUri(path.join(templateDir, font.file), FONT_MIME, `${label} font`);
      return `@font-face{font-family:${JSON.stringify(font.family)};src:url(${uri});font-weight:${
        font.weight ?? 400
      };font-style:${font.style ?? "normal"};font-display:block}`;
    })
    .join("\n");

  const slotCss: string[] = [];
  const roleCss: string[] = [];
  const blocks: string[] = [];

  for (const [name, def] of Object.entries(schema.slots)) {
    // An auto slot without a box simply does not render. That is fine: a design
    // does not have to show a slide number.
    if (!def.box) continue;
    if (def.type !== "auto" && !def.style) {
      throw new Error(`${label}: slot "${name}" has a box but no style`);
    }

    const style: SlotStyle = def.style ?? { size: 24 };
    const { x, y, w, h } = def.box;
    const floor = style.minSize ?? Math.max(12, Math.round(style.size * 0.4));

    slotCss.push(
      `#slot-${name}{left:${x}px;top:${y}px;width:${w}px;height:${h}px}` +
        `#slot-${name} .fit{${styleRules(style)}}`,
    );

    // An auto slot shows on every slide, so it needs no role gate.
    const role = def.type === "auto" ? null : ROLE_FOR[def.applies_to] ?? null;
    if (role) roleCss.push(`[data-role="${role}"] #slot-${name}{display:block}`);

    const alwaysOn = def.type === "auto" || def.applies_to === "all_slides";
    blocks.push(
      `  <div class="block${alwaysOn ? " block--always" : ""}" id="slot-${name}"` +
        (options.debugBoxes ? ` data-label="${name}"` : "") +
        `><div class="fit" data-autofit data-slot="${name}" data-fit-min="${floor}">` +
        `<p>{{${name}}}</p></div></div>`,
    );
  }

  if (blocks.length === 0) {
    throw new Error(`${label}: no slot has a box, so the template would render no text`);
  }

  // The outline follows the role gates, so each preview shows only the boxes
  // that slide actually uses. Forcing them all on made them overlap.
  const debugCss = options.debugBoxes
    ? `
  .block{outline:2px solid rgba(255,0,110,.9);outline-offset:0}
  .block::after{content:attr(data-label);position:absolute;left:0;top:-26px;
    font:700 18px/1 "Segoe UI",sans-serif;letter-spacing:.08em;text-transform:uppercase;
    color:#fff;background:rgba(255,0,110,.95);padding:4px 8px;border-radius:3px}`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${schema.template_id}</title>
<style>
${fontFaces}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{width:${schema.width}px;height:${schema.height}px;overflow:hidden;
  -webkit-font-smoothing:antialiased;
  /* A slot style.family overrides this. Without it the browser default is a
     serif, which is rarely what a design intends. */
  font-family:"Segoe UI",system-ui,-apple-system,Helvetica,Arial,sans-serif}
.canvas{position:relative;width:${schema.width}px;height:${schema.height}px;
  background-image:url(${background});
  background-size:${schema.width}px ${schema.height}px;background-repeat:no-repeat}

/* Same auto-fit contract as a hand-written template: a fixed-height box, one
   child, hidden overflow, and a unitless line-height. */
.block{position:absolute;display:none}
.block--always{display:block}
.fit{height:100%;overflow:hidden;display:flex;flex-direction:column}
.fit>*{margin:0;font-size:1em}
${roleCss.join("\n")}
${slotCss.join("\n")}${debugCss}
</style>
</head>
<body data-role="{{slide_role}}">
<div class="canvas">
${blocks.join("\n")}
</div>
</body>
</html>`;
}

/**
 * Sample content for the preview and the thumbnail.
 *
 * An older template picks slots by role. A typed template picks them from
 * `slideType`, and the sample carries that type.
 */
export function sampleContentFor(
  schema: SlotSchema,
  slideIndex: number,
  slideCount: number,
  slideType?: string,
) {
  const sample: Record<string, string | number> = { slide_index: slideIndex };
  if (slideType) sample.type = slideType;

  for (const name of slotsForSlide(schema, slideIndex, slideCount, slideType)) {
    const def = schema.slots[name]!;
    const limit = softLimitFor(schema, name, slideType);
    const filler =
      def.type === "paragraph"
        ? "This body copy shows how a full paragraph sits inside its box once the auto-fit pass has sized it to fit."
        : `Sample ${name} text for this box`;

    // Cut on a word boundary. A mid-word cut looks like a clipping bug in the
    // preview when it is only the sample text hitting the character limit.
    if (filler.length <= limit) {
      sample[name] = filler;
    } else {
      const cut = filler.slice(0, limit);
      const lastSpace = cut.lastIndexOf(" ");
      sample[name] = (lastSpace > limit * 0.5 ? cut.slice(0, lastSpace) : cut).trim();
    }
  }

  return sample;
}
