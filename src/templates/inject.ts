import type { AppliesTo, PaletteSwatch, SlideContent, SlotSchema } from "../types.js";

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

  const applies = new Set(slotsForSlide(schema, slideIndex, slideCount, slideType || undefined));
  for (const [name, def] of Object.entries(schema.slots)) {
    if (def.type === "auto") continue; // system-filled (slide_number), handled above
    if (def.type === "image") {
      if (!applies.has(name)) {
        values[name] = EMPTY_IMAGE_DATA_URI;
        continue;
      }
      const rawStr = content[name] === undefined || content[name] === null ? "" : String(content[name]).trim();
      const uri = rawStr.startsWith("data:image/")
        ? rawStr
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
