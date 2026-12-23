import { CHART_COLUMN, CHART_COLUMNS, CHART_GUTTER, CHART_HEIGHT, CHART_WIDTH, MIN_CHART_BARS } from "../templates/chart.js";
import { normalizeHex, solveAccentOnGround, solveAccessibleGround } from "./contrast.js";
import { brandInitials, escapeStaticHtml } from "./html.js";
import { placeStyle, type Place } from "./place.js";
import type {
  BrandDirectionInput,
  CompiledTemplateBundle,
  DesignDirectionMeta,
  DirectionEditionKey,
  FontPairingOption,
  PalettePreset,
} from "./types.js";
import type { PaletteSwatch, SlideTypeDef, SlotDef, SlotSchema } from "../types.js";

/**
 * The "Swiss Design" Design Direction.
 *
 * Each slide is a poster on a strict grid of six columns: big flush-left sans type, small text in
 * columns, rules, and plain shapes in the ink and one colour. A row of facts runs along the top
 * of each slide, as on a Swiss poster: the handle, the label of the slide and its number.
 *
 * The chart slide is a bar chart that code draws from the numbers of the writer (the "chart" art
 * mode, src/templates/chart.ts). The chart uses the same grid, so its bars stand in the columns of
 * the text. The theme needs no image model, so it costs no credits. An optional photo of the
 * speaker fills the big circle of the cover in black and white.
 *
 * The output obeys every rule of TEMPLATE-CONTRACT.md: a fixed 1080x1350 canvas, one layout per
 * slide type, an auto-fit box for each text slot, unitless line heights and local fonts only.
 */

/** A font pairing of Swiss Design: a display face for the big type, and Inter for the small type and the chart. */
interface SwissPairing extends FontPairingOption {
  /** The letter spacing of the big type, in em. Big sans type looks loose at its normal spacing. */
  tracking: number;
  /**
   * The size of the display face against Inter Bold, from the width of one sentence. The sizes of
   * the layouts are for Inter Bold, so a line of big type holds the same words with each pairing.
   */
  displayScale: number;
}

const INTER_600 = { family: "Inter", file: "../_fonts/inter-latin-600-normal.woff2", weight: 600 as const };
const INTER_500 = { family: "Inter", file: "../_fonts/inter-latin-500-normal.woff2", weight: 500 as const };

export const SWISS_FONT_PAIRINGS: SwissPairing[] = [
  {
    id: "inter_bold",
    label: "Inter Bold",
    note: "The classic grotesque look: bold, tight and neutral.",
    displayFamily: "Inter",
    displayWeight: 700,
    bodyFamily: "Inter",
    bodyWeight: 500,
    bodyBoldWeight: 600,
    tracking: -0.045,
    displayScale: 1,
    fonts: [{ family: "Inter", file: "../_fonts/inter-latin-700-normal.woff2", weight: 700 }, INTER_600, INTER_500],
  },
  {
    id: "inter_black",
    label: "Inter Black",
    note: "The same grotesque at its heaviest, for a louder poster.",
    displayFamily: "Inter",
    displayWeight: 900,
    bodyFamily: "Inter",
    bodyWeight: 500,
    bodyBoldWeight: 600,
    tracking: -0.035,
    displayScale: 0.98,
    fonts: [{ family: "Inter", file: "../_fonts/inter-latin-900-normal.woff2", weight: 900 }, INTER_600, INTER_500],
  },
  {
    id: "archivo_inter",
    label: "Archivo Black + Inter",
    note: "A wide, heavy grotesque for the big type over Inter.",
    displayFamily: "Archivo Black",
    displayWeight: 400,
    bodyFamily: "Inter",
    bodyWeight: 500,
    bodyBoldWeight: 600,
    tracking: -0.03,
    displayScale: 0.86,
    fonts: [{ family: "Archivo Black", file: "../_fonts/archivo-black-latin-400-normal.woff2", weight: 400 }, INTER_600, INTER_500],
  },
];

/** A set of colours: `grounds` holds the ground, the ink and the one colour, in this order. */
export const SWISS_PALETTES: PalettePreset[] = [
  {
    id: "paper_red",
    label: "Paper and Red",
    note: "Off-white paper, black type and one signal red.",
    grounds: ["#F4F3EF", "#111111", "#E3241B"],
  },
  {
    id: "black_red",
    label: "Black and Red",
    note: "A black ground, off-white type and one signal red.",
    grounds: ["#111111", "#F4F3EF", "#E3241B"],
  },
  {
    id: "paper_blue",
    label: "Paper and Blue",
    note: "Off-white paper, black type and one deep blue.",
    grounds: ["#F2F1EC", "#111111", "#1F45D1"],
  },
  {
    id: "yellow_black",
    label: "Yellow and Black",
    note: "A yellow ground, black type and one deep red.",
    grounds: ["#F6C400", "#111111", "#B3140D"],
  },
];

export const SWISS_META: DesignDirectionMeta = {
  id: "swiss",
  name: "Swiss Design",
  tagline: "A strict grid, big flush-left type, one colour, and charts drawn from real numbers.",
  description:
    "Each slide is a poster on a grid of six columns: big flush-left sans type, small text in columns, rules, and plain shapes in black and one colour. It has a cover with a big circle, a point with a big number, a stat, a bar chart that Edos draws from the numbers of the talk, steps, two columns, a quote and a back cover in the colour. Pure typography and code: fast, free and needs no image key.",
  tier: "standard",
  usesImages: false,
  surfaceOptions: false,
  defaultTexture: "none",
  colorHint:
    "Pick a set. Your first colour is the ground, and Edos picks black or white type for it. Your second colour is the one colour of the shapes, the chart and the back cover. Edos makes it darker or lighter when it does not stand out on the ground.",
  fontPairings: SWISS_FONT_PAIRINGS,
  palettePresets: SWISS_PALETTES,
  editions: [
    {
      key: "swiss",
      label: "Swiss Design",
      suffix: "swiss",
      summary:
        "8 slide types: a cover with a big circle, a point with a big number, a stat, a bar chart drawn from the numbers of the talk, steps, two columns, a quote and a back cover.",
      tokenTier: "standard",
    },
  ],
};

/**
 * The contrast of the one colour on the ground. It colours shapes, bars and big type only (the
 * smallest text in it is the value of a bar, at 30px or more), and WCAG asks 3:1 for those.
 */
const ACCENT_CONTRAST = 3;

/** The grid: a margin, then six columns with gutters between them. The chart uses the same columns. */
const MARGIN = 72;

/** The left edge of a column, from 1 to 6. */
function colX(column: number): number {
  return MARGIN + (column - 1) * (CHART_COLUMN + CHART_GUTTER);
}

/** The width of `count` columns side by side, with the gutters between them. */
function spanWidth(count: number): number {
  return count * CHART_COLUMN + (count - 1) * CHART_GUTTER;
}

/** Big type starts a few pixels left of the column, so that the edge of its letters lines up with the small type. */
const OPTICAL_INDENT = 5;

/** The steps of the steps slide. */
const STEP_NUMBERS = [1, 2, 3] as const;

/** The slide types, in their usual order in a carousel. */
const SLIDE_TYPES = ["cover", "point", "stat", "chart", "steps", "versus", "quote", "back_cover"] as const;

function resolveFontPairing(id?: string): SwissPairing {
  return SWISS_FONT_PAIRINGS.find((p) => p.id === id) ?? SWISS_FONT_PAIRINGS[0]!;
}

function resolvePalette(id?: string): PalettePreset {
  return SWISS_PALETTES.find((p) => p.id === id) ?? SWISS_PALETTES[0]!;
}

/** The colours of a style. The end is the ground of the back cover: the one colour, with its own ink. */
interface SwissColours {
  ground: string;
  ink: string;
  accent: string;
  end: string;
  endInk: string;
}

/**
 * The ground and the one colour come from the brand's own two colours when it gives them, else from
 * the set. An own ground gets black or white ink. The one colour must stand out on the ground.
 */
function resolveColours(input: BrandDirectionInput, preset: PalettePreset): SwissColours {
  const [presetGround, presetInk, presetAccent] = preset.grounds as [string, string, string];
  const own = input.colors.map((c) => normalizeHex(c)).filter((c): c is string => c !== null);
  const ownGround = own[0] ? solveAccessibleGround(own[0]) : null;
  const ground = ownGround?.ground ?? presetGround;
  const accent = solveAccentOnGround(own[1] ?? presetAccent, ground, ACCENT_CONTRAST);
  const end = solveAccessibleGround(accent);
  return { ground, ink: ownGround?.ink ?? presetInk, accent, end: end.ground, endInk: end.ink };
}

/** The one swatch of a Swiss style. The card is the back cover in the one colour. */
function buildPalette(colours: SwissColours): PaletteSwatch[] {
  return [{ ground: colours.ground, ink: colours.ink, card_bg: colours.end, card_ink: colours.endInk, accent: colours.accent }];
}

function buildVoicePrefix(input: BrandDirectionInput): string {
  const brief = input.brandBrief.trim();
  const base = brief ? `Brand: ${input.brandName.trim()} (${brief}). ` : `Brand: ${input.brandName.trim()}. `;
  return (
    base +
    "Write like a Swiss poster: plain, exact and short. One idea for each slide, facts before opinions, and the numbers of the input text where it gives them. Write in sentence case and never in ALL CAPS. Never use hype words (ban Unlock, Elevate, Seamless, Empower, Supercharge, Game-changer)."
  );
}

/** The writer's rules for the data of a chart. src/templates/chart.ts reads them, and the run checks them. */
function buildChartGuidance(): string {
  return (
    `The data of the bar chart that Edos draws: ${MIN_CHART_BARS} to ${CHART_COLUMNS} bars, each a short label, an equals sign and a number, with "|" between the bars, such as "Mon = 1,000 | Tue = 720 | Wed = 420". ` +
    'Put a star after the bar that the slide is about, such as "Fri = 150*". With no star, the tallest bar gets the colour. ' +
    'Use only numbers that the input text gives, word for word, and the same unit on each bar, such as "%" or "min". Never invent, estimate or round a number. Each label has at most 12 characters.'
  );
}

function buildSwissSchema(params: {
  slug: string;
  input: BrandDirectionInput;
  pairing: SwissPairing;
  palette: PaletteSwatch[];
  preset: PalettePreset;
}): SlotSchema {
  const { slug, input, pairing, palette, preset } = params;
  const voice = buildVoicePrefix(input);

  const stepSlots = STEP_NUMBERS.map((n): [string, SlotDef] => [
    `step_${n}`,
    {
      type: "short_text",
      soft_char_limit: 44,
      applies_to: "middle_slides",
      guidance: `Step ${n}: one thing that the reader can do, as a plain action. At most 8 words.`,
    },
  ]);
  const columnSlots = (["left", "right"] as const).flatMap((side): Array<[string, SlotDef]> => [
    [
      `${side}_title`,
      {
        type: "short_text",
        soft_char_limit: 22,
        applies_to: "middle_slides",
        guidance: `The heading of the ${side} column, such as "${side === "left" ? "Every day" : "Three a week"}". 1 to 3 words.`,
      },
    ],
    [
      `${side}_body`,
      {
        type: "paragraph",
        soft_char_limit: 110,
        applies_to: "middle_slides",
        guidance: `What the ${side} column says: two or three short sentences. At most 20 words.`,
      },
    ],
  ]);

  const slots: Record<string, SlotDef> = {
    label: {
      type: "short_text",
      soft_char_limit: 26,
      applies_to: "all_slides",
      guidance:
        'The label of the slide in the row of facts at the top, such as "The problem", "Reach per post" or "The method". On the cover, the topic of the talk. 1 to 4 words.',
    },
    headline: {
      type: "short_text",
      soft_char_limit: 48,
      applies_to: "all_slides",
      guidance: `${voice} The title of the slide in big flush-left type: the idea in 3 to 8 words, in sentence case.`,
    },
    lead: {
      type: "paragraph",
      soft_char_limit: 80,
      applies_to: "slide_1_only",
      guidance: "One sentence in small type beside the circle of the cover: what the carousel gives, such as the lesson of a talk in a few slides. At most 14 words.",
    },
    body: {
      type: "paragraph",
      soft_char_limit: 190,
      applies_to: "middle_slides",
      guidance: "The point, in small type in a column: two or three short sentences. At most 34 words.",
    },
    figure: {
      type: "short_text",
      soft_char_limit: 7,
      applies_to: "middle_slides",
      figures: true,
      guidance: 'The one number of the slide, in very big type, as the input text gives it, such as "72%", "3x" or "1 in 4". Never invent, estimate or round a number.',
    },
    figure_label: {
      type: "short_text",
      soft_char_limit: 70,
      applies_to: "middle_slides",
      guidance: 'What the number counts, so that it reads on from the number, such as "the reach of a post that people save, against one that they only like". At most 14 words.',
    },
    caption: {
      type: "paragraph",
      soft_char_limit: 90,
      applies_to: "middle_slides",
      guidance: 'What the chart shows and where its numbers come from, such as "The reach of one post on each day of a week of daily posts, from the talk." At most 18 words.',
    },
    chart: {
      type: "image",
      soft_char_limit: 120,
      applies_to: "middle_slides",
      figures: true,
      guidance: buildChartGuidance(),
    },
    ...Object.fromEntries(stepSlots),
    ...Object.fromEntries(columnSlots),
    quote: {
      type: "paragraph",
      soft_char_limit: 110,
      applies_to: "middle_slides",
      quote: true,
      guidance: "The strongest line of the input text, in the words of the speaker. At most 20 words, no quotation marks.",
    },
    speaker: {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "middle_slides",
      guidance: 'Who says it, such as "A social media manager of 12 years". 1 to 7 words.',
    },
    offer: {
      type: "paragraph",
      soft_char_limit: 100,
      applies_to: "last_slide_only",
      guidance: "One or two short sentences: the next step, or the invitation.",
    },
    action_tag: {
      type: "short_text",
      soft_char_limit: 26,
      applies_to: "last_slide_only",
      guidance: `2 to 4 words for the bar of the back cover: the exact action or place${input.website ? ` (such as "${input.website}")` : ""}.`,
    },
    source: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "last_slide_only",
      guidance: 'What the carousel is based on, in 2 to 6 words, such as "a talk on social media growth". It follows the words "Based on".',
    },
    slide_number: {
      type: "auto",
      applies_to: "all_slides",
    },
  };

  const slideTypes: Record<(typeof SLIDE_TYPES)[number], SlideTypeDef> = {
    cover: {
      slots: ["label", "headline", "lead"],
      guidance: "Slide 1 ONLY. The cover: the topic in the top row, the title in very big type, and one sentence in small type beside a big circle.",
      soft_char_limits: { headline: 40 },
      first_only: true,
    },
    point: {
      slots: ["label", "headline", "body"],
      guidance:
        "One point: the title in big type, and the point in small type in a column beside the big number of the slide. Use it for most middle slides.",
      soft_char_limits: { headline: 44 },
    },
    stat: {
      slots: ["label", "figure", "figure_label", "body"],
      guidance:
        "One number of the input text in very big type, what it counts, and what it means in small type. Use it only when the input text gives the number.",
    },
    chart: {
      slots: ["label", "headline", "caption", "chart"],
      guidance:
        "A bar chart that Edos draws from 2 to 6 numbers of the input text, with a title and a caption. Use it only when the input text gives 2 to 6 numbers of the same kind, such as the reach of each day, or a before and an after.",
      soft_char_limits: { headline: 36 },
    },
    steps: {
      slots: ["label", "headline", ...STEP_NUMBERS.map((n) => `step_${n}`)],
      guidance: "Three steps, each beside a big number in the colour, between rules.",
      soft_char_limits: { headline: 36 },
    },
    versus: {
      slots: ["label", "headline", "left_title", "left_body", "right_title", "right_body"],
      guidance: "Two columns: two ways, two views, or a before and an after. The right column is on a black block.",
      soft_char_limits: { headline: 36 },
    },
    quote: {
      slots: ["label", "quote", "speaker"],
      guidance: "The strongest line of the input text in big type, under a big quotation mark in the colour, with the speaker.",
    },
    back_cover: {
      slots: ["label", "headline", "offer", "action_tag", "source"],
      guidance: "Last slide ONLY. The whole slide is in the colour: a closing line, the invitation, the action on a bar, and what the carousel is based on.",
      soft_char_limits: { headline: 40 },
    },
  };

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Swiss Design`,
    group: input.brandName.trim(),
    direction: "swiss",
    description: `Swiss Design · ${preset.label} · ${pairing.label} · charts drawn from the numbers.`,
    width: 1080,
    height: 1350,
    min_slides: 4,
    max_slides: 9,
    slide_number_pad: 2,
    fonts: pairing.fonts,
    palette,
    visuals: { mode: "chart" },
    slide_types: slideTypes,
    slots,
  };
}

/**
 * An auto-fit text box. Its height holds `lines` lines at the base size. Big type (`display`) gets
 * the scale of its face, so a line holds the same words with each pairing.
 */
function fitBox(
  pairing: SwissPairing,
  params: {
    slot: string;
    at: Omit<Place, "height">;
    size: number;
    lineHeight: number;
    lines: number;
    min: number;
    cls: string;
    display?: boolean;
  },
): string {
  const scale = params.display ? pairing.displayScale : 1;
  const height = Math.ceil(params.size * params.lineHeight * params.lines) + 1;
  const style = `${placeStyle({ ...params.at, height })};font-size:${Math.round(params.size * scale)}px;line-height:${params.lineHeight}`;
  return `<div class="fit ${params.cls}" data-autofit data-fit-measure="lines" data-slot="${params.slot}" data-fit-min="${Math.round(params.min * scale)}" style="${style}"><p>{{${params.slot}}}</p></div>`;
}

/** Big flush-left type, a few pixels left of its column for the side bearing of its letters. */
function bigType(
  pairing: SwissPairing,
  params: { slot: string; column?: number; columns: number; top: number; size: number; lines: number; min: number; lineHeight?: number; cls?: string },
): string {
  const left = colX(params.column ?? 1) - OPTICAL_INDENT;
  return fitBox(pairing, {
    slot: params.slot,
    at: { left, top: params.top, width: spanWidth(params.columns) + OPTICAL_INDENT },
    size: params.size,
    lineHeight: params.lineHeight ?? 0.96,
    lines: params.lines,
    min: params.min,
    cls: `fit--big${params.cls ? ` ${params.cls}` : ""}`,
    display: true,
  });
}

/** Small type in a column. */
function smallType(
  pairing: SwissPairing,
  params: { slot: string; column: number; columns: number; top: number; size: number; lines: number; min: number; lineHeight?: number; cls?: string },
): string {
  return fitBox(pairing, {
    slot: params.slot,
    at: { left: colX(params.column), top: params.top, width: spanWidth(params.columns) },
    size: params.size,
    lineHeight: params.lineHeight ?? 1.28,
    lines: params.lines,
    min: params.min,
    cls: `fit--small${params.cls ? ` ${params.cls}` : ""}`,
  });
}

/** A plain block of the ink or of the one colour. */
function block(place: Place, cls: string): string {
  return `<i class="${cls}" style="${placeStyle(place)}"></i>`;
}

function buildLayoutsHtml(params: {
  pairing: SwissPairing;
  brandName: string;
  handle: string;
  logoDataUri?: string | null;
  coverPhotoDataUri?: string | null;
}): string {
  const { pairing, brandName, handle, logoDataUri, coverPhotoDataUri } = params;
  const safeLogo = logoDataUri && logoDataUri.startsWith("data:image/") ? escapeStaticHtml(logoDataUri) : null;
  const safePhoto = coverPhotoDataUri && coverPhotoDataUri.startsWith("data:image/") ? escapeStaticHtml(coverPhotoDataUri) : null;
  const brandMark = safeLogo
    ? `<img class="brand-logo" src="${safeLogo}" alt="">`
    : `<div class="brand-tile">${escapeStaticHtml(brandInitials(brandName, "SD"))}</div>`;
  const disc = `<div class="disc${safePhoto ? " disc--photo" : ""}">${safePhoto ? `<img src="${safePhoto}" alt="">` : ""}</div>`;

  const steps = STEP_NUMBERS.map((n, i) => {
    const top = 420 + i * 262;
    return `${block({ left: MARGIN, top, width: spanWidth(6), height: 2 }, "rule")}
    <div class="step-num" style="left:${colX(1) - OPTICAL_INDENT}px;top:${top + 22}px">${n}</div>
    ${fitBox(pairing, { slot: `step_${n}`, at: { left: colX(2), top: top + 30, width: spanWidth(5) }, size: 54, lineHeight: 1.08, lines: 3, min: 32, cls: "fit--big fit--step", display: true })}`;
  }).join("\n    ");

  return `
  <!-- cover: Slide 1. The topic in the top row, a big circle, one sentence in small type, a bar, and the title in very big type -->
  <section class="layout layout--cover">
    ${disc}
    ${smallType(pairing, { slot: "lead", column: 1, columns: 2, top: 190, size: 34, lines: 6, min: 24, lineHeight: 1.25, cls: "fit--top" })}
    ${block({ left: MARGIN, top: 560, width: spanWidth(2), height: 24 }, "bar")}
    ${bigType(pairing, { slot: "headline", columns: 6, top: 800, size: 134, lines: 3, min: 72, lineHeight: 0.94, cls: "fit--bottom" })}
  </section>

  <!-- point: the title in big type at the top. At the foot, the big number of the slide in the colour, and the point in a column -->
  <section class="layout layout--point">
    ${bigType(pairing, { slot: "headline", columns: 5, top: 170, size: 96, lines: 3, min: 56 })}
    <div class="index">{{slide_number}}</div>
    ${smallType(pairing, { slot: "body", column: 4, columns: 3, top: 620, size: 38, lines: 12, min: 26, cls: "fit--bottom" })}
  </section>

  <!-- stat: one number in very big type, a heavy rule, what it counts, a quarter circle and what it means -->
  <section class="layout layout--stat">
    ${bigType(pairing, { slot: "figure", columns: 6, top: 170, size: 300, lines: 1, min: 120, lineHeight: 0.92, cls: "fit--figure" })}
    ${block({ left: MARGIN, top: 486, width: spanWidth(6), height: 12 }, "bar")}
    ${bigType(pairing, { slot: "figure_label", columns: 5, top: 540, size: 62, lines: 3, min: 38, lineHeight: 1.02, cls: "fit--top" })}
    ${block({ left: MARGIN, top: 776, width: spanWidth(3), height: spanWidth(3) }, "quarter")}
    ${smallType(pairing, { slot: "body", column: 4, columns: 3, top: 800, size: 36, lines: 9, min: 24, cls: "fit--top" })}
  </section>

  <!-- chart: the title, a caption, and the bar chart that code draws on the six columns -->
  <section class="layout layout--chart">
    ${bigType(pairing, { slot: "headline", columns: 5, top: 170, size: 88, lines: 2, min: 52 })}
    ${smallType(pairing, { slot: "caption", column: 1, columns: 4, top: 382, size: 32, lines: 3, min: 22, cls: "fit--top fit--soft" })}
    <img class="chart" data-image-slot="chart" src="{{chart}}" alt="" style="left:${MARGIN}px;top:560px;width:${CHART_WIDTH}px;height:${CHART_HEIGHT}px">
  </section>

  <!-- steps: the title, and three steps between rules, each beside a big number in the colour -->
  <section class="layout layout--steps">
    ${bigType(pairing, { slot: "headline", columns: 5, top: 170, size: 88, lines: 2, min: 52 })}
    ${steps}
  </section>

  <!-- versus: the title, a column on the ground, and a column on a black block that runs off the right edge -->
  <section class="layout layout--versus">
    ${bigType(pairing, { slot: "headline", columns: 5, top: 170, size: 88, lines: 2, min: 52 })}
    ${block({ left: colX(4) - CHART_GUTTER / 2, top: 392, width: 1080 - colX(4) + CHART_GUTTER / 2, height: 818 }, "slab")}
    ${bigType(pairing, { slot: "left_title", columns: 3, top: 424, size: 58, lines: 2, min: 36, lineHeight: 1.02, cls: "fit--top" })}
    ${smallType(pairing, { slot: "left_body", column: 1, columns: 3, top: 580, size: 36, lines: 8, min: 24, cls: "fit--top" })}
    ${fitBox(pairing, { slot: "right_title", at: { left: colX(4) + CHART_GUTTER - OPTICAL_INDENT, top: 424, width: spanWidth(3) - CHART_GUTTER + OPTICAL_INDENT }, size: 58, lineHeight: 1.02, lines: 2, min: 36, cls: "fit--big fit--top fit--on-slab", display: true })}
    ${fitBox(pairing, { slot: "right_body", at: { left: colX(4) + CHART_GUTTER, top: 580, width: spanWidth(3) - CHART_GUTTER }, size: 36, lineHeight: 1.28, lines: 8, min: 24, cls: "fit--small fit--top fit--on-slab" })}
  </section>

  <!-- quote: a big quotation mark in the colour at the top. At the foot, the quote in big type, and the speaker under a rule -->
  <section class="layout layout--quote">
    <span class="quote-mark" aria-hidden="true">&ldquo;</span>
    ${bigType(pairing, { slot: "quote", columns: 6, top: 420, size: 88, lines: 5, min: 48, lineHeight: 1.02, cls: "fit--bottom fit--quote" })}
    ${block({ left: MARGIN, top: 940, width: spanWidth(2), height: 3 }, "rule")}
    ${smallType(pairing, { slot: "speaker", column: 1, columns: 4, top: 964, size: 34, lines: 2, min: 24, lineHeight: 1.25, cls: "fit--top fit--strong" })}
  </section>

  <!-- back_cover: the whole slide in the colour. The closing title, the invitation, the action on a bar, and the credits -->
  <section class="layout layout--back_cover">
    ${bigType(pairing, { slot: "headline", columns: 6, top: 170, size: 112, lines: 3, min: 60, lineHeight: 0.94 })}
    ${smallType(pairing, { slot: "offer", column: 1, columns: 4, top: 560, size: 38, lines: 4, min: 26, cls: "fit--top" })}
    <div class="tag" style="left:${MARGIN}px;top:810px;width:${spanWidth(4)}px;height:128px">
      ${fitBox(pairing, { slot: "action_tag", at: { left: 32, top: 26, width: spanWidth(4) - 64 }, size: 64, lineHeight: 1.1, lines: 1, min: 34, cls: "fit--big fit--on-tag", display: true })}
    </div>
    <div class="credits">
      ${brandMark}
      <div class="credits-lines">
        <div class="credit-name">${escapeStaticHtml(brandName)}</div>
        <div class="credit-based"><span class="credit-role">Based on</span><div class="fit fit--source" data-autofit data-fit-measure="lines" data-slot="source" data-fit-min="20" style="height:40px;font-size:30px;line-height:1.3"><p>{{source}}</p></div></div>
        <div class="credit-handle">${escapeStaticHtml(handle || brandName)}</div>
      </div>
    </div>
  </section>`;
}

function buildSwissHtml(params: {
  slug: string;
  brandName: string;
  handle: string;
  website: string;
  logoDataUri?: string | null;
  coverPhotoDataUri?: string | null;
  pairing: SwissPairing;
  colours: SwissColours;
}): string {
  const { slug, brandName, handle, website, logoDataUri, coverPhotoDataUri, pairing, colours } = params;
  const safeHandle = escapeStaticHtml(handle || brandName);
  const safeFootName = escapeStaticHtml(website || brandName);
  const typeShowCss = SLIDE_TYPES.map((t) => `[data-type="${t}"] .layout--${t}{display:block}`).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeStaticHtml(slug)}</title>
<style>
:root{
  --ground:${colours.ground};
  --ink:${colours.ink};
  --accent:${colours.accent};
  --end:${colours.end};
  --end-ink:${colours.endInk};
  --font-big:${JSON.stringify(pairing.displayFamily)},"Inter",Arial,sans-serif;
  --font-small:${JSON.stringify(pairing.bodyFamily)},Arial,sans-serif;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden}
body{
  background:var(--ground);
  color:var(--ink);
  font-family:var(--font-small);
  font-weight:${pairing.bodyWeight};
  -webkit-font-smoothing:antialiased;
}
.slide{
  position:relative;
  width:1080px;
  height:1350px;
  overflow:hidden;
  background:var(--ground);
  color:var(--ink);
}
/* The back cover is the one colour, with its own ink. Every part of the slide reads the two variables. */
[data-type="back_cover"] .slide{
  --ground:var(--end);
  --ink:var(--end-ink);
  --accent:var(--end-ink);
}
.layout{
  display:none;
  position:absolute;
  inset:0;
}
${typeShowCss}

/* The row of facts at the top and at the foot of each slide, on rules. */
.meta,
.foot{
  position:absolute;
  left:${MARGIN}px;
  right:${MARGIN}px;
  height:34px;
  font-family:var(--font-small);
  font-weight:${pairing.bodyBoldWeight};
  font-size:26px;
  line-height:1.3;
  color:var(--ink);
}
.meta{
  top:72px;
}
.foot{
  top:1262px;
}
/* The handle, the page number and the cue stay on one line. The label is an auto-fit box, so it shrinks instead. */
.meta > span,
.foot > span{
  position:absolute;
  top:0;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.meta-handle,
.foot-name{
  left:0;
  width:${spanWidth(2)}px;
}
.meta .fit--label{
  left:${colX(3) - MARGIN}px;
  width:${spanWidth(3)}px;
}
.meta-page,
.foot-cue{
  left:${colX(6) - MARGIN}px;
  width:${spanWidth(1)}px;
}
.foot-cue{
  color:var(--accent);
}
.rule--meta,
.rule--foot{
  position:absolute;
  left:${MARGIN}px;
  width:${spanWidth(6)}px;
  background:var(--ink);
}
.rule--meta{
  top:124px;
  height:3px;
}
.rule--foot{
  top:1236px;
  height:2px;
}
.cue--page,
.cue--end{
  display:none;
}
[data-role="middle"] .cue--swipe,
[data-role="last"] .cue--swipe{
  display:none;
}
[data-role="middle"] .cue--page,
[data-role="last"] .cue--end{
  display:inline;
}

/* Auto-fit contract: a bounded height, one child, unitless line-height. Each box measures its line boxes. */
.fit{
  position:absolute;
  display:flex;
  flex-direction:column;
  justify-content:center;
  align-items:stretch;
  overflow:clip;
  overflow-clip-margin:24px;
  text-align:left;
}
.fit > *{
  margin:0;
  font-size:1em;
  font-weight:inherit;
  line-height:inherit;
  letter-spacing:inherit;
  white-space:pre-line;
  /* Lines of near-equal length, never one word alone on the last line. It comes after white-space, which resets the wrap mode. */
  text-wrap:balance;
}
.fit--big{
  font-family:var(--font-big);
  font-weight:${pairing.displayWeight};
  letter-spacing:${pairing.tracking}em;
  color:var(--ink);
  justify-content:flex-start;
}
.fit--small{
  font-family:var(--font-small);
  font-weight:${pairing.bodyWeight};
  color:var(--ink);
}
.fit--small > *{
  text-wrap:pretty;
}
.fit--top{
  justify-content:flex-start;
}
.fit--bottom{
  justify-content:flex-end;
}
.fit--soft{
  color:color-mix(in srgb,var(--ink) 72%,transparent);
}
.fit--strong{
  font-weight:${pairing.bodyBoldWeight};
}
.fit--figure{
  color:var(--accent);
  justify-content:flex-end;
  letter-spacing:${(pairing.tracking - 0.01).toFixed(3)}em;
}
.fit--step,
.fit--quote{
  letter-spacing:${(pairing.tracking / 2).toFixed(3)}em;
}
.fit--label{
  position:absolute;
  font-family:var(--font-small);
  font-weight:${pairing.bodyBoldWeight};
  font-size:26px;
  line-height:1.3;
  height:34px;
}

/* Plain shapes: the big circle, bars, rules, a quarter circle and a block. */
.rule,
.bar,
.quarter,
.slab{
  position:absolute;
  display:block;
  background:var(--ink);
}
.quarter{
  border-top-right-radius:100%;
}
.slab{
  background:var(--ink);
}
.fit--on-slab{
  color:var(--ground);
}
.disc{
  position:absolute;
  left:420px;
  top:110px;
  width:780px;
  height:780px;
  border-radius:50%;
  overflow:hidden;
  background:var(--accent);
}
/* A photo of the speaker in the circle: black and white, printed into the colour. The circle is
   smaller and ends above the title, because black type does not read on a dark photo. */
.disc--photo{
  left:470px;
  width:680px;
  height:680px;
}
.disc--photo img{
  display:block;
  width:100%;
  height:100%;
  object-fit:cover;
  filter:grayscale(1) contrast(1.15);
  mix-blend-mode:multiply;
}

/* The big number of a point slide, in the colour. Its foot stands on the line of the foot of the point. */
.index{
  position:absolute;
  left:${colX(1) - OPTICAL_INDENT * 3}px;
  top:896px;
  height:340px;
  font-family:var(--font-big);
  font-weight:${pairing.displayWeight};
  font-size:${Math.round(380 * pairing.displayScale)}px;
  line-height:0.9;
  letter-spacing:-0.06em;
  color:var(--accent);
}

/* The numbers of the steps, in the colour. */
.step-num{
  position:absolute;
  font-family:var(--font-big);
  font-weight:${pairing.displayWeight};
  font-size:120px;
  line-height:1;
  letter-spacing:-0.04em;
  color:var(--accent);
}

/* The chart that code draws. It fills the six columns. */
.chart{
  position:absolute;
  display:block;
}

.quote-mark{
  position:absolute;
  left:${colX(1) - OPTICAL_INDENT * 3}px;
  top:96px;
  height:300px;
  font-family:var(--font-big);
  font-weight:${pairing.displayWeight};
  font-size:400px;
  line-height:1;
  color:var(--accent);
}

/* The action of the back cover on a bar in the ink. */
.tag{
  position:absolute;
  background:var(--ink);
}
.fit--on-tag{
  color:var(--ground);
}

/* The credits of the back cover. */
.credits{
  position:absolute;
  left:${MARGIN}px;
  right:${MARGIN}px;
  top:1010px;
  display:flex;
  align-items:center;
  gap:28px;
  padding-top:28px;
  border-top:2px solid var(--ink);
}
.brand-logo,
.brand-tile{
  flex:none;
  width:136px;
  height:136px;
}
.brand-logo{
  object-fit:contain;
  padding:14px;
  background:#FFFFFF;
}
.brand-tile{
  display:flex;
  align-items:center;
  justify-content:center;
  font-family:var(--font-big);
  font-weight:${pairing.displayWeight};
  font-size:52px;
  letter-spacing:-0.03em;
  color:var(--ground);
  background:var(--ink);
}
.credits-lines{
  flex:1 1 0;
  min-width:0;
  display:flex;
  flex-direction:column;
  gap:4px;
  font-size:30px;
  line-height:1.3;
  color:var(--ink);
}
.credit-name{
  font-family:var(--font-big);
  font-weight:${pairing.displayWeight};
  font-size:40px;
  letter-spacing:${pairing.tracking / 2}em;
}
.credit-based{
  display:flex;
  align-items:baseline;
  gap:10px;
}
.credit-role{
  flex:none;
  font-weight:${pairing.bodyBoldWeight};
}
.fit--source{
  position:relative;
  flex:1 1 0;
  min-width:0;
}
[data-type="back_cover"] .foot-name{
  visibility:hidden;
}
</style>
</head>
<body data-role="{{slide_role}}" data-type="{{slide_type}}" data-palette="{{slide_palette}}">
<div class="slide">
${buildLayoutsHtml({ pairing, brandName, handle, logoDataUri, coverPhotoDataUri })}
  <header class="meta">
    <span class="meta-handle">${safeHandle}</span>
    <div class="fit fit--label" data-autofit data-fit-measure="lines" data-slot="label" data-fit-min="18"><p>{{label}}</p></div>
    <span class="meta-page">{{slide_number}} / {{slide_count}}</span>
  </header>
  <i class="rule--meta"></i>
  <i class="rule--foot"></i>
  <footer class="foot">
    <span class="foot-name">${safeFootName}</span>
    <span class="foot-cue"><span class="cue--swipe">Swipe →</span><span class="cue--page">Next →</span><span class="cue--end">End</span></span>
  </footer>
</div>
</body>
</html>
`;
}

/**
 * The sample copy of a new style: a talk on social media growth, with the reach of one post on
 * each day of a week. The previews of a new style show it.
 */
function buildOriginalCopy(input: BrandDirectionInput): CompiledTemplateBundle["originalCopy"] {
  const action = input.website.trim() || input.handle.trim() || `Follow ${input.brandName.trim()}`;
  const slides = [
    {
      slide_index: 1,
      type: "cover",
      label: "Notes on growth",
      headline: "Posting every day won't grow you.",
      lead: "The lesson of a 40-minute talk on growth, in eight slides.",
    },
    {
      slide_index: 2,
      type: "chart",
      label: "Reach per post",
      headline: "Each post steals from the last one.",
      caption: "The reach of one post on each day of a week of daily posts, from the talk.",
      chart: "Mon = 1,000 | Tue = 720 | Wed = 420 | Thu = 260 | Fri = 150 | Sat = 90",
    },
    {
      slide_index: 3,
      type: "point",
      label: "The problem",
      headline: "Your followers can only see so much.",
      body: "Each new post pushes the last one down the feed. Post twice as often, and each post gets about half the time. The total barely moves.",
    },
    {
      slide_index: 4,
      type: "stat",
      label: "The number",
      figure: "3x",
      figure_label: "the reach of a post that people save, against one that they only like",
      body: "A save tells the app that a post is worth a second look. So it shows the post to more people, for longer.",
    },
    {
      slide_index: 5,
      type: "versus",
      label: "Two plans",
      headline: "Seven a week, or three",
      left_title: "Every day",
      left_body: "Seven quick posts. Each one is gone by morning. Reach per post falls all week.",
      right_title: "Three a week",
      right_body: "Three strong posts. Each one has two days to spread. People save them.",
    },
    {
      slide_index: 6,
      type: "steps",
      label: "The method",
      headline: "Post less. Make each one count.",
      step_1: "Post three times a week, not seven",
      step_2: "Give each post one clear idea",
      step_3: "Ask people to save it, not to like it",
    },
    {
      slide_index: 7,
      type: "quote",
      label: "From the talk",
      quote: "Nobody ever unfollowed you for posting too little.",
      speaker: "A social media manager of 12 years",
    },
    {
      slide_index: 8,
      type: "back_cover",
      label: "Next",
      headline: "Post less. Say more.",
      offer: input.brandBrief.trim() || "Pick your three best ideas for next week. Give each one its own day.",
      action_tag: action,
      source: "a talk on social media growth",
    },
  ];
  return { slide_count: slides.length, slides };
}

export function compileSwissDirection(
  input: BrandDirectionInput,
  slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
): CompiledTemplateBundle[] {
  const pairing = resolveFontPairing(input.fontPairingId);
  const preset = resolvePalette(input.palettePresetId);
  const colours = resolveColours(input, preset);
  const palette = buildPalette(colours);

  return input.editions.map((edition) => {
    const editionMeta = SWISS_META.editions.find((e) => e.key === edition) ?? SWISS_META.editions[0]!;
    const slug = slugForEdition(edition, editionMeta.suffix);
    const schema = buildSwissSchema({ slug, input, pairing, palette, preset });
    const html = buildSwissHtml({
      slug,
      brandName: input.brandName.trim(),
      handle: input.handle.trim(),
      website: input.website.trim(),
      logoDataUri: input.logoDataUri,
      coverPhotoDataUri: input.coverPhotoDataUri,
      pairing,
      colours,
    });
    return {
      slug,
      edition,
      schema,
      html,
      palette,
      originalCopy: buildOriginalCopy(input),
      characterSheetBuffer: null,
    };
  });
}
