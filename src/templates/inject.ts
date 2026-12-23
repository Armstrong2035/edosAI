import { isCodeArtMode, type AppliesTo, type PaletteSwatch, type SlideContent, type SlotDef, type SlotSchema } from "../types.js";
import { renderCodeArtDataUri } from "./codeArt.js";

export { nextShapeId, renderShapeDataUri, resolveShapeId, SHAPE_IDS, type ShapeId } from "./shapes.js";
export {
  codeArtBriefError,
  codeArtFigureText,
  mockCodeArtBrief,
  redrawCodeArtBrief,
  renderCodeArtDataUri,
  type RedrawnBrief,
} from "./codeArt.js";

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

/** True for a slot that the model writes: not an auto slot, a slot with fixed text, or a collage card. */
export function isWritten(def: SlotDef | undefined): boolean {
  return !!def && def.type !== "auto" && def.fixed === undefined && !def.collage;
}

/**
 * The slots that render on one slide, except the auto slots.
 *
 * A typed template takes them from the slide's type. An older template takes
 * them from each slot's `applies_to` and the slide's position.
 */
export function renderedSlotsForSlide(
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

/** The model-written slots that render on one slide. A slot with fixed text is not one of them. */
export function slotsForSlide(
  schema: SlotSchema,
  slideIndex: number,
  slideCount: number,
  slideType?: string,
): string[] {
  return renderedSlotsForSlide(schema, slideIndex, slideCount, slideType).filter((name) =>
    isWritten(schema.slots[name]),
  );
}

/** The brand values that fixed text can name. */
export interface BrandText {
  name: string;
  handle: string;
  website: string;
}

/** The brand fields that fixed text can name, as in {brand.handle}. */
export const BRAND_TEXT_FIELDS: ReadonlyArray<keyof BrandText> = ["name", "handle", "website"];

/** One brand field in fixed text, with an optional fallback after "|". */
export const BRAND_FIELD_PATTERN = /\{brand\.([a-z_]+)(?:\|([^{}]*))?\}/g;

/**
 * The text of a fixed slot, with each brand field filled in. A field that the
 * brand does not have takes its fallback, or nothing.
 */
export function resolveFixedText(fixed: string, brand?: BrandText | null): string {
  return fixed
    .replace(BRAND_FIELD_PATTERN, (_match, field: string, fallback?: string) => {
      const value = brand && (BRAND_TEXT_FIELDS as readonly string[]).includes(field)
        ? brand[field as keyof BrandText].trim()
        : "";
      return value || (fallback ?? "").trim();
    })
    .trim();
}

/**
 * The slides with the text of each fixed slot that renders on them. A run
 * keeps these values, so that a later change of the brand does not change a
 * finished carousel.
 */
export function withFixedText(slides: SlideContent[], schema: SlotSchema, brand: BrandText | null): SlideContent[] {
  const fixed = Object.entries(schema.slots).filter(([, def]) => def.fixed !== undefined);
  if (fixed.length === 0) return slides;
  return slides.map((slide) => {
    const type = typeof slide.type === "string" ? slide.type : undefined;
    const rendered = new Set(renderedSlotsForSlide(schema, slide.slide_index, slides.length, type));
    const out: SlideContent = { ...slide };
    for (const [name, def] of fixed) if (rendered.has(name)) out[name] = resolveFixedText(def.fixed!, brand);
    return out;
  });
}

/**
 * The start of the guidance that the HTML import writes for the template
 * author to replace. The model never reads such a placeholder.
 */
export const GUIDANCE_PLACEHOLDER = "TODO(Bezalel):";

/** The guidance of a slot or a slide type that the model can use, or "" for none or a placeholder. */
export function usableGuidance(guidance: string | undefined): string {
  const text = (guidance ?? "").trim();
  return text.startsWith(GUIDANCE_PLACEHOLDER) ? "" : text;
}

/** The soft character limit of a slot, with a per-type override where one exists. */
export function softLimitFor(schema: SlotSchema, slot: string, slideType?: string): number {
  const override = slideType ? schema.slide_types?.[slideType]?.soft_char_limits?.[slot] : undefined;
  const def = schema.slots[slot];
  const fallback = def?.type === "paragraph" ? 220 : def?.type === "image" ? 140 : 60;
  return override ?? def?.soft_char_limit ?? fallback;
}

/** Deterministic 0-based palette index for a slide so adjacent slides rotate grounds. */
export function slidePaletteIndex(schema: SlotSchema, slideIndex: number): number {
  const count = schema.palette?.length ?? 0;
  if (count <= 0) return 0;
  return (Math.max(1, slideIndex) - 1) % count;
}

/** 1x1 transparent GIF so hidden `<img src="{{slot}}">` tags never fire network requests. */
export const EMPTY_IMAGE_DATA_URI =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Self-contained 3D-styled geometric cutout SVG data URI for offline mocks,
 * contract checks, and style previews when no raster PNG is attached yet.
 */
export function placeholderArtDataUri(brief: string, swatch?: PaletteSwatch): string {
  const seed = hashSeed(brief || "studio-3d");
  const variant = seed % 3;
  const primary = swatch?.accent ?? "#FF4D2E";
  const blockLight = swatch?.card_bg ?? "#FFFFFF";
  const blockDark = swatch?.ink === "#FFFFFF" ? "#151821" : (swatch?.ink ?? "#14161A");
  const tilt = ((seed >> 4) % 13) - 6;

  const shape =
    variant === 0
      ? `<g transform="translate(260 250) rotate(${tilt})">
          <ellipse cx="0" cy="175" rx="155" ry="26" fill="rgba(0,0,0,0.22)"/>
          <polygon points="0,-150 138,-72 0,6 -138,-72" fill="${blockLight}" stroke="${blockDark}" stroke-width="8" stroke-linejoin="round"/>
          <polygon points="-138,-72 0,6 0,152 -138,74" fill="${primary}" stroke="${blockDark}" stroke-width="8" stroke-linejoin="round"/>
          <polygon points="138,-72 0,6 0,152 138,74" fill="${blockDark}" stroke="${blockDark}" stroke-width="8" stroke-linejoin="round"/>
          <circle cx="0" cy="-96" r="44" fill="${primary}" stroke="${blockDark}" stroke-width="8"/>
          <circle cx="-14" cy="-110" r="11" fill="${blockLight}" opacity="0.85"/>
        </g>`
      : variant === 1
        ? `<g transform="translate(260 255) rotate(${tilt})">
            <ellipse cx="0" cy="170" rx="150" ry="24" fill="rgba(0,0,0,0.22)"/>
            <rect x="-126" y="-84" width="252" height="196" rx="44" fill="${blockLight}" stroke="${blockDark}" stroke-width="10"/>
            <rect x="-92" y="-44" width="184" height="92" rx="22" fill="${blockDark}"/>
            <circle cx="-40" cy="2" r="18" fill="${primary}"/>
            <circle cx="40" cy="2" r="18" fill="${primary}"/>
            <path d="M-48 -84 L-48 -134 L48 -134 L48 -84" fill="${primary}" stroke="${blockDark}" stroke-width="10" stroke-linejoin="round"/>
          </g>`
        : `<g transform="translate(260 255) rotate(${tilt})">
            <ellipse cx="0" cy="170" rx="160" ry="25" fill="rgba(0,0,0,0.22)"/>
            <circle cx="-30" cy="-10" r="124" fill="${primary}" stroke="${blockDark}" stroke-width="10"/>
            <circle cx="-68" cy="-54" r="30" fill="${blockLight}" opacity="0.7"/>
            <rect x="18" y="-118" width="128" height="224" rx="28" fill="${blockLight}" stroke="${blockDark}" stroke-width="10"/>
            <circle cx="82" cy="-34" r="28" fill="${blockDark}"/>
            <rect x="48" y="26" width="68" height="44" rx="10" fill="${primary}"/>
          </g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 500" width="520" height="500">${shape}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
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

  const paletteIndex = slidePaletteIndex(schema, slideIndex);
  const values: Record<string, string> = {
    slide_role: role,
    slide_type: slideType,
    slide_palette: String(paletteIndex),
    slide_number: padNumber(slideIndex, schema.slide_number_pad),
    slide_count: padNumber(slideCount, schema.slide_number_pad),
  };

  const applies = new Set(renderedSlotsForSlide(schema, slideIndex, slideCount, slideType || undefined));
  for (const [name, def] of Object.entries(schema.slots)) {
    if (def.type === "auto") continue; // system-filled (slide_number), handled above
    // A run stores the fixed text with the brand filled in. A preview has no
    // brand, so it shows the fixed text with each fallback.
    if (def.fixed !== undefined) {
      const stored = content[name];
      const text = typeof stored === "string" ? stored : resolveFixedText(def.fixed);
      values[name] = applies.has(name) ? escapeHtml(text) : "";
      continue;
    }
    if (def.type === "image") {
      if (!applies.has(name)) {
        values[name] = EMPTY_IMAGE_DATA_URI;
        continue;
      }
      const rawStr = content[name] === undefined || content[name] === null ? "" : String(content[name]).trim();
      // A collage card with no later slide to show stays empty, and the template hides it.
      if (def.collage && !rawStr) {
        values[name] = EMPTY_IMAGE_DATA_URI;
        continue;
      }
      const mode = schema.visuals?.mode;
      const uri = rawStr.startsWith("data:image/")
        ? rawStr
        : isCodeArtMode(mode)
          ? renderCodeArtDataUri(mode, rawStr, schema.palette?.[paletteIndex])
          : placeholderArtDataUri(rawStr, schema.palette?.[paletteIndex]);
      values[name] = escapeHtml(uri);
      continue;
    }
    const raw = applies.has(name) ? content[name] : "";
    values[name] = escapeHtml(raw === undefined || raw === null ? "" : String(raw));
  }

  // Replace every {{ token }}. Unknown tokens collapse to empty so a stray
  // placeholder never leaks braces into a rendered image.
  return html.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, token: string) =>
    Object.prototype.hasOwnProperty.call(values, token) ? values[token]! : "",
  );
}
