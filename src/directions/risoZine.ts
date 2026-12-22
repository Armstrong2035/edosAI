import { CREDIT_RATES } from "../credits/rates.js";
import { normalizeHex, solveAccentOnGround } from "./contrast.js";
import { brandInitials, escapeStaticHtml } from "./html.js";
import { photoArtGuidance } from "./photoBrief.js";
import { noiseTileDataUri } from "./textures.js";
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
 * The "Riso Zine" Design Direction.
 *
 * Each slide is a page of a zine from a risograph: two bright inks on off-white paper. The key
 * ink prints the text and the shadows of the photos. The spot ink prints the shapes, a second
 * copy of each title and the mid-tones of the photos. The two inks multiply where they cross,
 * so a third colour shows, and the spot ink sits a few pixels off, as on a real print.
 *
 * The art is the `photo` mode of generate_slide_art. The template prints each photo as a
 * two-ink halftone in code: each ink gets a grey copy of the photo and a screen of dots, and a
 * high contrast turns the two into dots of ink. The look of the style asks the image model for
 * the bright, plain photos that a halftone needs.
 *
 * The output obeys every rule of TEMPLATE-CONTRACT.md: a fixed 1080x1350 canvas, one layout per
 * slide type, an auto-fit box for each text slot, unitless line heights and local fonts only.
 * No box with ink in it sets a z-index, because a z-index isolates the box, and then its ink
 * does not multiply with the ink under it. The page order of the boxes stacks them.
 */

const SPACE_MONO_FACES = [
  { family: "Space Mono", file: "../_fonts/space-mono-latin-400-normal.woff2", weight: 400 as const },
  { family: "Space Mono", file: "../_fonts/space-mono-latin-700-normal.woff2", weight: 700 as const },
];

/** A font pairing of Riso Zine: a heavy face for the titles and Space Mono for the notes. */
interface RisoPairing extends FontPairingOption {
  /** The letter spacing of the titles, in em. */
  titleTracking: number;
  /** True when the titles print in capitals. A serif title keeps the case of the text. */
  titleCaps: boolean;
}

export const RISO_FONT_PAIRINGS: RisoPairing[] = [
  {
    id: "anton_space_mono",
    label: "Anton + Space Mono",
    note: "Tall, condensed capitals over typewriter notes.",
    displayFamily: "Anton",
    displayWeight: 400,
    bodyFamily: "Space Mono",
    bodyWeight: 400,
    bodyBoldWeight: 700,
    titleTracking: 0.005,
    titleCaps: true,
    fonts: [{ family: "Anton", file: "../_fonts/anton-latin-400-normal.woff2", weight: 400 }, ...SPACE_MONO_FACES],
  },
  {
    id: "archivo_space_mono",
    label: "Archivo Black + Space Mono",
    note: "Wide, heavy capitals, like a gig poster.",
    displayFamily: "Archivo Black",
    displayWeight: 400,
    bodyFamily: "Space Mono",
    bodyWeight: 400,
    bodyBoldWeight: 700,
    titleTracking: -0.02,
    titleCaps: true,
    fonts: [{ family: "Archivo Black", file: "../_fonts/archivo-black-latin-400-normal.woff2", weight: 400 }, ...SPACE_MONO_FACES],
  },
  {
    id: "dm_serif_space_mono",
    label: "DM Serif Display + Space Mono",
    note: "A soft serif in sentence case, like an art-school zine.",
    displayFamily: "DM Serif Display",
    displayWeight: 400,
    bodyFamily: "Space Mono",
    bodyWeight: 400,
    bodyBoldWeight: 700,
    titleTracking: -0.01,
    titleCaps: false,
    fonts: [{ family: "DM Serif Display", file: "../_fonts/dm-serif-display-latin-400-normal.woff2", weight: 400 }, ...SPACE_MONO_FACES],
  },
];

/**
 * The ink sets: the paper, the key ink and the spot ink of each set, in this order in `grounds`,
 * so that the form shows them as the dots of the set. The inks are the colours of real
 * risograph drums.
 */
export const RISO_INK_SETS: PalettePreset[] = [
  {
    id: "blue_pink",
    label: "Blue + Fluorescent Pink",
    note: "The classic pair. Where the inks cross, they print a deep indigo.",
    grounds: ["#F4F0E6", "#0078BF", "#FF48B0"],
  },
  {
    id: "teal_orange",
    label: "Teal + Orange",
    note: "Fresh and warm. Where the inks cross, they print a dark green.",
    grounds: ["#F6F1E7", "#00838A", "#FF6C2F"],
  },
  {
    id: "navy_yellow",
    label: "Federal Blue + Yellow",
    note: "Calm blue and sunny yellow. Where the inks cross, they print an olive green.",
    grounds: ["#F7F4EA", "#3D5588", "#FFE800"],
  },
  {
    id: "black_red",
    label: "Black + Bright Red",
    note: "A punk zine: black ink and one loud red.",
    grounds: ["#EFEBE1", "#1D1D1D", "#F15060"],
  },
  {
    id: "purple_mint",
    label: "Purple + Mint",
    note: "Soft and strange. Where the inks cross, they print a deep blue.",
    grounds: ["#F5F2EC", "#765BA7", "#82D8D5"],
  },
];

export const RISO_ZINE_META: DesignDirectionMeta = {
  id: "riso_zine",
  name: "Riso Zine",
  tagline: "Two bright inks on off-white paper, with photos printed as a halftone.",
  description:
    "Carousels that look like a risograph zine. Two bright inks print over each other on off-white paper, and a third colour shows where they cross. AI photos print as a two-ink halftone under big titles and typewriter notes, plus a contact sheet for a list, a pull quote, a statement page, three steps and a back cover.",
  tier: "premium",
  usesImages: true,
  surfaceOptions: false,
  defaultTexture: "none",
  usageNote: "Uses more tokens per carousel, because each photo page gets its own AI photo.",
  colorHint:
    "Pick a pair of inks. Your first colour is the key ink, which prints the text, so Edos darkens it a little when it is too light to read. Your second colour is the spot ink, which prints the shapes.",
  fontPairings: RISO_FONT_PAIRINGS,
  palettePresets: RISO_INK_SETS,
  editions: [
    {
      key: "riso_zine",
      label: "Riso Zine",
      suffix: "riso",
      summary:
        "7 slide types: a cover, a contact sheet for a list, a photo page, a pull quote, a statement page, three steps and a back cover.",
      tokenTier: "premium",
      credits: CREDIT_RATES.photo_carousel,
    },
  ],
};

/**
 * The look of every photo of a Riso Zine style. A halftone keeps only light and shadow, so a
 * dark or a busy photo prints as a blot. The art tool adds this text to each photo prompt.
 */
const RISO_PHOTO_LOOK =
  "The zine prints this photo in two inks as a coarse halftone, so only its light and shadow show. Use bright, soft daylight, a plain and light background, one clear subject with a strong outline, and only small areas of deep shadow. No night scenes, no dark rooms and no busy backgrounds.";

/** The cards of the contact sheet. Four cards fill a 2x2 grid (see src/templates/collage.ts). */
const FRAME_SLOTS = ["frame_1", "frame_2", "frame_3", "frame_4"];

/** The steps of the "three_steps" slide. */
const STEP_NUMBERS = [1, 2, 3] as const;

/** The slide types, in their usual order in a carousel. */
const SLIDE_TYPES = [
  "cover",
  "contact_sheet",
  "photo_page",
  "pull_quote",
  "three_steps",
  "statement",
  "back_cover",
] as const;

function resolveFontPairing(id?: string): RisoPairing {
  return RISO_FONT_PAIRINGS.find((p) => p.id === id) ?? RISO_FONT_PAIRINGS[0]!;
}

function resolveInkSet(id?: string): PalettePreset {
  return RISO_INK_SETS.find((s) => s.id === id) ?? RISO_INK_SETS[0]!;
}

/** The paper and the two inks of a style. */
interface RisoInks {
  paper: string;
  key: string;
  spot: string;
}

/**
 * The inks come from the brand's own two colours when it gives them, else from the ink set. The
 * key ink prints all the text, as ink on the paper or as paper in a block of ink, so it must
 * read on the paper. The spot ink never carries text on its own, so any colour can be the spot.
 */
function resolveInks(input: BrandDirectionInput, set: PalettePreset): RisoInks {
  const [paper, key, spot] = set.grounds as [string, string, string];
  const own = input.colors.map((c) => normalizeHex(c)).filter((c): c is string => c !== null);
  return { paper, key: solveAccentOnGround(own[0] ?? key, paper), spot: own[1] ?? spot };
}

/** The one swatch of a Riso Zine style. A card is a block of key ink with the text in the colour of the paper. */
function buildPalette(inks: RisoInks): PaletteSwatch[] {
  return [{ ground: inks.paper, ink: inks.key, card_bg: inks.key, card_ink: inks.paper, accent: inks.spot }];
}

function buildVoicePrefix(input: BrandDirectionInput): string {
  const brief = input.brandBrief.trim();
  const base = brief ? `Brand: ${input.brandName.trim()} (${brief}). ` : `Brand: ${input.brandName.trim()}. `;
  return (
    base +
    "Write like the maker of a zine who teaches: personal, plain and direct, with short sentences, concrete moments and real numbers. Write in sentence case and never in ALL CAPS, because the template sets the case of the titles. Never use hype words (ban Unlock, Elevate, Seamless, Empower, Supercharge, Game-changer)."
  );
}

function buildRisoSchema(params: {
  slug: string;
  input: BrandDirectionInput;
  pairing: RisoPairing;
  palette: PaletteSwatch[];
  inkSetLabel: string;
}): SlotSchema {
  const { slug, input, pairing, palette, inkSetLabel } = params;
  const voice = buildVoicePrefix(input);

  const stepSlots = STEP_NUMBERS.map((n): [string, SlotDef] => [
    `step_${n}`,
    {
      type: "short_text",
      soft_char_limit: 70,
      applies_to: "middle_slides",
      guidance: `Step ${n}: one plain action that the reader can take, at most 12 words.`,
    },
  ]);

  const slots: Record<string, SlotDef> = {
    kicker: {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "slide_1_only",
      guidance: 'The masthead line of the cover, such as "Issue 01 · Notes from a talk on habits". 3 to 8 words.',
    },
    headline: {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "all_slides",
      guidance: `${voice} The title of the page: its point in 3 to 7 words, in sentence case.`,
    },
    count: {
      type: "short_text",
      soft_char_limit: 2,
      applies_to: "slide_1_only",
      guidance:
        'The number of things in the list, in digits only (for example "5"). It must equal the number of list slides that follow.',
    },
    label: {
      type: "short_text",
      soft_char_limit: 26,
      applies_to: "middle_slides",
      guidance: 'A small tag over the photo: the part and its name, such as "Part 2 · The wait". 2 to 5 words.',
    },
    body: {
      type: "paragraph",
      soft_char_limit: 170,
      applies_to: "middle_slides",
      guidance: "The text of the page: two or three short sentences, with one concrete moment or one real number. At most 30 words.",
    },
    quote: {
      type: "paragraph",
      soft_char_limit: 110,
      applies_to: "middle_slides",
      quote: true,
      guidance:
        "The big quote: the turn of the idea, in the words of the speaker or of one person in the story. At most 20 words, no quotation marks.",
    },
    speaker: {
      type: "short_text",
      soft_char_limit: 28,
      applies_to: "middle_slides",
      guidance: 'Who said the quote, such as "The speaker" or "A print shop owner". 1 to 4 words.',
    },
    statement: {
      type: "paragraph",
      soft_char_limit: 70,
      applies_to: "middle_slides",
      quote: true,
      guidance: "The key line of the talk, printed huge: one short sentence, at most 10 words, no quotation marks.",
    },
    note: {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "middle_slides",
      guidance: "A small line under the key line: who said it, or what it means for the reader. At most 7 words.",
    },
    ...Object.fromEntries(stepSlots),
    offer: {
      type: "paragraph",
      soft_char_limit: 110,
      applies_to: "last_slide_only",
      guidance: "One or two short sentences: the next step, or the invitation.",
    },
    action_tag: {
      type: "short_text",
      soft_char_limit: 28,
      applies_to: "last_slide_only",
      guidance: `2 to 5 words: the exact action or place${input.website ? ` (such as "${input.website}")` : ""}.`,
    },
    source: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "last_slide_only",
      guidance: 'What the zine is based on, in 2 to 6 words, such as "a 40-minute talk on making things". It follows the words "Based on".',
    },
    art: {
      type: "image",
      soft_char_limit: 160,
      applies_to: "all_slides",
      guidance: photoArtGuidance(),
    },
    slide_number: {
      type: "auto",
      applies_to: "all_slides",
    },
    ...Object.fromEntries(
      FRAME_SLOTS.map((name): [string, SlotDef] => [name, { type: "image", applies_to: "slide_1_only", collage: true }]),
    ),
  };

  const slideTypes: Record<(typeof SLIDE_TYPES)[number], SlideTypeDef> = {
    cover: {
      slots: ["kicker", "headline", "art"],
      guidance: "Slide 1 ONLY. The cover of the zine: the masthead line, a big title and one photo. For a list idea, use contact_sheet instead.",
    },
    contact_sheet: {
      slots: ["count", "headline", ...FRAME_SLOTS],
      guidance:
        'Slide 1 ONLY, in place of cover, when the idea is a list: 3 to 7 things with one slide for each thing. The count prints huge beside the headline, so the headline names the things without the number (for example "habits that keep a team calm"). The cover shows the photos of the later slides as a contact sheet, so it has no photo of its own.',
      soft_char_limits: { headline: 36 },
      first_only: true,
    },
    photo_page: {
      slots: ["label", "headline", "body", "art"],
      guidance: "One page of the zine: a small tag, the point as a title, a short text and one photo. Use it for most middle slides.",
      soft_char_limits: { headline: 34 },
    },
    pull_quote: {
      slots: ["quote", "speaker", "art"],
      guidance:
        "A big quote from the speaker or from one person in the story, with a small round portrait of the kind of person who says it.",
    },
    three_steps: {
      slots: ["headline", ...STEP_NUMBERS.map((n) => `step_${n}`)],
      guidance: "Three numbered steps that the reader can take this week. It has no photo.",
      soft_char_limits: { headline: 34 },
    },
    statement: {
      slots: ["statement", "note"],
      guidance:
        "The key line of the talk, printed huge in a full page of ink. Use it once, so that the eye rests between photos. It has no photo.",
    },
    back_cover: {
      slots: ["headline", "offer", "action_tag", "source"],
      guidance:
        "Last slide ONLY. The back cover: a closing line, the invitation, the action in a cut-out coupon, and what the zine is based on.",
      soft_char_limits: { headline: 34 },
    },
  };

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Riso Zine`,
    group: input.brandName.trim(),
    direction: "riso_zine",
    description: `Riso Zine · ${inkSetLabel} · ${pairing.displayFamily} · AI photos as a two-ink halftone.`,
    width: 1080,
    height: 1350,
    min_slides: 4,
    max_slides: 9,
    fonts: pairing.fonts,
    palette,
    visuals: { mode: "photo", look: RISO_PHOTO_LOOK },
    slide_types: slideTypes,
    slots,
  };
}

/** A box in pixels, from the top left of its parent. */
interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

function boxStyle(box: Box): string {
  return `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
}

/**
 * An auto-fit text box. Each box measures its line boxes. An overprint box also prints its text
 * a second time in the spot ink, a little off (see `.overprint`).
 */
function fitBox(params: { slot: string; min: number; cls: string; style: string; tag?: string; overprint?: boolean }): string {
  const tag = params.tag ?? "p";
  const child = params.overprint ? ` class="overprint" data-ink="{{${params.slot}}}"` : "";
  return `<div class="fit ${params.cls}" data-autofit data-fit-measure="lines" data-slot="${params.slot}" data-fit-min="${params.min}" style="${params.style}"><${tag}${child}>{{${params.slot}}}</${tag}></div>`;
}

/** A title in the title face: key ink with a spot copy, or paper in a block of ink. */
function titleBox(params: { slot: string; min: number; box: Box; size: number; lineHeight: number; tag?: string; knockout?: boolean; extraCls?: string }): string {
  return fitBox({
    slot: params.slot,
    min: params.min,
    tag: params.tag ?? "h2",
    cls: `fit--title${params.knockout ? " fit--knockout" : ""}${params.extraCls ? ` ${params.extraCls}` : ""}`,
    overprint: !params.knockout,
    style: `${boxStyle(params.box)};font-size:${params.size}px;line-height:${params.lineHeight}`,
  });
}

/** A text box in the mono face. */
function monoBox(params: { slot: string; min: number; box: Box; size: number; lineHeight: number; cls: string }): string {
  return fitBox({
    slot: params.slot,
    min: params.min,
    cls: params.cls,
    style: `${boxStyle(params.box)};font-size:${params.size}px;line-height:${params.lineHeight}`,
  });
}

/**
 * A photo printed in two inks. Each plate holds a grey copy of the photo under a screen of dots.
 * The spot plate prints the mid-tones, and it sits a few pixels off. The key plate prints only
 * the shadows. Only the key copy names the image slot, so the slot has one image.
 *
 * A photo prints on its own patch of paper, so a shape under it shows only at its edges. The
 * cover photo has the class `print--overprint`: it prints over the spot circle under it.
 */
function print(params: { slot: string; box: Box; shape: "rect" | "circle"; cls?: string }): string {
  const plate = (ink: "spot" | "key") =>
    `<div class="plate plate--${ink}"><div class="screen"><img${ink === "key" ? ` data-image-slot="${params.slot}"` : ""} src="{{${params.slot}}}" alt=""><i class="dots"></i></div><i class="ink"></i></div>`;
  return `<div class="print print--${params.shape}${params.cls ? ` ${params.cls}` : ""}" style="${boxStyle(params.box)}">${plate("spot")}${plate("key")}</div>`;
}

/** A solid shape of ink: a circle or a block. */
function shape(params: { box: Box; ink: "spot" | "key"; round?: boolean }): string {
  return `<i class="shape shape--${params.ink}${params.round ? " shape--round" : ""}" style="${boxStyle(params.box)}"></i>`;
}

/**
 * A ball of spot dots: a screen over a round grey gradient, so that the dots grow from a light
 * spot at the top left to a solid edge, as a printed sphere.
 */
function halftoneBall(box: Box): string {
  return `<div class="ball" style="${boxStyle(box)}"><div class="screen"><i class="ball-tone"></i><i class="dots"></i></div><i class="ink"></i></div>`;
}

/** A big number in the title face: the spot ink with a key copy, a little off. */
function numeral(n: number, params: { left: number; top: number; size: number }): string {
  return `<span class="numeral" data-ink="${n}" style="left:${params.left}px;top:${params.top}px;font-size:${params.size}px">${n}</span>`;
}

/** A registration mark: the cross and circle of each plate, printed in both inks a little off. */
const REGISTRATION_MARK = (() => {
  const mark = '<circle cx="20" cy="20" r="11"/><path d="M20 1V39M1 20H39"/>';
  return `<svg class="reg" viewBox="0 0 40 40" aria-hidden="true"><g class="reg-spot">${mark}</g><g class="reg-key">${mark}</g></svg>`;
})();

/** Scissors on the dashed line of the coupon. */
const SCISSORS =
  '<svg class="scissors" viewBox="0 0 48 32" aria-hidden="true"><circle cx="9" cy="8" r="6"/><circle cx="9" cy="24" r="6"/><path d="M14 11L46 26M14 21L46 6"/></svg>';

function buildLayoutsHtml(params: { brandName: string; handle: string; website: string; logoDataUri?: string | null }): string {
  const { brandName, handle, website, logoDataUri } = params;
  const safeLogo = logoDataUri && logoDataUri.startsWith("data:image/") ? escapeStaticHtml(logoDataUri) : null;
  const colophonMark = safeLogo
    ? `<img class="colophon-logo" src="${safeLogo}" alt="">`
    : `<div class="colophon-tile">${escapeStaticHtml(brandInitials(brandName, "RZ"))}</div>`;
  const credit = (role: string, value: string) => `<div class="credit"><span class="credit-role">${role}</span>${value}</div>`;
  const frames = FRAME_SLOTS.map((name, i) => {
    const box = { left: i % 2 === 0 ? 60 : 555, top: i < 2 ? 500 : 870, width: 465, height: 340 };
    return `${shape({ box: { ...box, left: box.left + 14, top: box.top + 14 }, ink: "spot" })}
    ${print({ slot: name, box, shape: "rect", cls: "print--frame" })}
    <span class="frame-tag" style="left:${box.left}px;top:${box.top}px">${String(i + 1).padStart(2, "0")}</span>`;
  }).join("\n    ");

  return `
  <!-- cover: Slide 1. The masthead line, a round photo over a spot circle, the page count and a big title -->
  <section class="layout layout--cover">
    ${monoBox({ slot: "kicker", min: 18, box: { left: 60, top: 52, width: 960, height: 44 }, size: 30, lineHeight: 1.2, cls: "fit--masthead" })}
    <i class="rule" style="left:60px;top:112px;width:960px"></i>
    ${shape({ box: { left: 500, top: 150, width: 300, height: 300 }, ink: "spot", round: true })}
    ${print({ slot: "art", box: { left: 330, top: 168, width: 690, height: 690 }, shape: "circle", cls: "print--overprint" })}
    <div class="stamp"><span class="stamp-count">{{slide_count}}</span><span class="stamp-word">pages</span></div>
    ${titleBox({ slot: "headline", min: 64, tag: "h1", box: { left: 60, top: 870, width: 960, height: 360 }, size: 128, lineHeight: 0.92 })}
  </section>

  <!-- contact_sheet: Slide 1 of a list. The count and the title, and the photos of the later slides as a contact sheet -->
  <section class="layout layout--contact_sheet">
    ${titleBox({ slot: "count", min: 160, tag: "h1", box: { left: 60, top: 60, width: 340, height: 400 }, size: 420, lineHeight: 0.86, extraCls: "fit--count" })}
    ${titleBox({ slot: "headline", min: 44, box: { left: 430, top: 80, width: 590, height: 370 }, size: 92, lineHeight: 0.94 })}
    ${frames}
  </section>

  <!-- photo_page: a tag, a wide photo over a spot block, the point as the title and a short text -->
  <section class="layout layout--photo_page">
    ${shape({ box: { left: 120, top: 190, width: 960, height: 640 }, ink: "spot" })}
    ${print({ slot: "art", box: { left: 60, top: 130, width: 960, height: 640 }, shape: "rect" })}
    <div class="tag">${fitBox({ slot: "label", min: 18, cls: "fit--inbox fit--tag", style: "height:36px;font-size:28px;line-height:1.2" })}</div>
    ${titleBox({ slot: "headline", min: 48, box: { left: 60, top: 856, width: 960, height: 190 }, size: 100, lineHeight: 0.94 })}
    ${monoBox({ slot: "body", min: 22, box: { left: 60, top: 1060, width: 920, height: 180 }, size: 32, lineHeight: 1.4, cls: "fit--body" })}
  </section>

  <!-- pull_quote: a huge quote mark in the spot ink, the quote, and a round portrait beside the name of the speaker -->
  <section class="layout layout--pull_quote">
    <span class="quote-mark">&ldquo;</span>
    ${titleBox({ slot: "quote", min: 44, box: { left: 60, top: 230, width: 960, height: 640 }, size: 110, lineHeight: 0.98 })}
    ${shape({ box: { left: 20, top: 1000, width: 220, height: 220 }, ink: "spot", round: true })}
    ${print({ slot: "art", box: { left: 60, top: 920, width: 300, height: 300 }, shape: "circle" })}
    <i class="rule" style="left:400px;top:1000px;width:120px"></i>
    ${monoBox({ slot: "speaker", min: 24, box: { left: 400, top: 1030, width: 620, height: 120 }, size: 44, lineHeight: 1.2, cls: "fit--speaker" })}
  </section>

  <!-- three_steps: the title, then three numbered steps between dashed cut lines -->
  <section class="layout layout--three_steps">
    ${titleBox({ slot: "headline", min: 48, box: { left: 60, top: 70, width: 960, height: 250 }, size: 100, lineHeight: 0.94 })}
    ${STEP_NUMBERS.map((n, i) => {
      const top = 360 + i * 290;
      return `<i class="cut" style="top:${top}px"></i>
    ${numeral(n, { left: 64, top: top + 26, size: 230 })}
    ${monoBox({ slot: `step_${n}`, min: 24, box: { left: 300, top: top + 40, width: 720, height: 200 }, size: 40, lineHeight: 1.3, cls: "fit--step" })}`;
    }).join("\n    ")}
  </section>

  <!-- statement: a full page of key ink with a spot circle, and the key line in the colour of the paper -->
  <section class="layout layout--statement">
    ${shape({ box: { left: 40, top: 40, width: 1000, height: 1190 }, ink: "key" })}
    ${halftoneBall({ left: 560, top: 600, width: 640, height: 640 })}
    ${titleBox({ slot: "statement", min: 56, box: { left: 100, top: 120, width: 880, height: 700 }, size: 124, lineHeight: 0.95, knockout: true })}
    ${monoBox({ slot: "note", min: 18, box: { left: 100, top: 1100, width: 440, height: 90 }, size: 30, lineHeight: 1.25, cls: "fit--note" })}
  </section>

  <!-- back_cover: the closing title, the invitation, the action in a cut-out coupon, and the colophon -->
  <section class="layout layout--back_cover">
    ${titleBox({ slot: "headline", min: 56, box: { left: 60, top: 70, width: 960, height: 280 }, size: 116, lineHeight: 0.92 })}
    ${monoBox({ slot: "offer", min: 22, box: { left: 60, top: 380, width: 900, height: 150 }, size: 34, lineHeight: 1.4, cls: "fit--body" })}
    <div class="coupon"></div>
    ${SCISSORS}
    <span class="coupon-word">Cut out and keep</span>
    ${titleBox({ slot: "action_tag", min: 30, box: { left: 100, top: 652, width: 880, height: 110 }, size: 72, lineHeight: 1, extraCls: "fit--centre" })}
    <i class="rule" style="left:60px;top:860px;width:960px"></i>
    ${shape({ box: { left: 76, top: 916, width: 200, height: 200 }, ink: "spot" })}
    ${colophonMark}
    <div class="credits">
      ${credit("Made by", `<span class="credit-name">${escapeStaticHtml(brandName)}</span>`)}
      ${credit("Based on", fitBox({ slot: "source", min: 18, cls: "fit--inbox fit--credit", style: "width:574px;height:40px;font-size:28px;line-height:1.3" }))}
      ${credit("Follow", `<span class="credit-name">${escapeStaticHtml(handle || brandName)}</span>`)}
      ${website ? credit("More at", `<span class="credit-name">${escapeStaticHtml(website)}</span>`) : ""}
    </div>
  </section>`;
}

function buildRisoHtml(params: {
  slug: string;
  brandName: string;
  handle: string;
  website: string;
  logoDataUri?: string | null;
  pairing: RisoPairing;
  inks: RisoInks;
}): string {
  const { slug, brandName, handle, website, logoDataUri, pairing, inks } = params;
  const safeHandle = escapeStaticHtml(handle || brandName);
  const typeShowCss = SLIDE_TYPES.map((t) => `[data-type="${t}"] .layout--${t}{display:block}`).join("\n");
  const titleCase = pairing.titleCaps ? "uppercase" : "none";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeStaticHtml(slug)}</title>
<style>
:root{
  --paper:${inks.paper};
  --key:${inks.key};
  --spot:${inks.spot};
  --font-title:${JSON.stringify(pairing.displayFamily)},sans-serif;
  --font-mono:${JSON.stringify(pairing.bodyFamily)},monospace;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden}
body{
  background:var(--paper);
  color:var(--key);
  font-family:var(--font-mono);
  font-weight:${pairing.bodyWeight};
  -webkit-font-smoothing:antialiased;
}
/* The slide holds the paper, because the inks multiply only with what the slide paints. */
.slide{
  position:relative;
  width:1080px;
  height:1350px;
  overflow:hidden;
  isolation:isolate;
  background:var(--paper);
}
/* The grain of the paper, over the paper and the inks. */
.slide::after{
  content:"";
  position:absolute;
  inset:0;
  pointer-events:none;
  background-image:url("${noiseTileDataUri()}");
  background-size:220px 220px;
  opacity:0.16;
  mix-blend-mode:multiply;
}
.layout{
  display:none;
  position:absolute;
  inset:0;
}
${typeShowCss}

/* Auto-fit contract: fixed pixel height, one child, unitless line-height. Each box measures its line boxes. */
.fit{
  position:absolute;
  display:flex;
  flex-direction:column;
  justify-content:center;
  overflow:clip;
  overflow-clip-margin:16px;
}
.fit > *{
  margin:0;
  font-size:1em;
  font-weight:inherit;
  line-height:inherit;
  letter-spacing:inherit;
  text-transform:inherit;
  white-space:pre-line;
  /* Lines of near-equal length, never one word alone on the last line. Balance keeps the count
     of lines, so auto-fit measures the same height. It comes after white-space, which resets the wrap mode. */
  text-wrap:balance;
}
/* A fit box inside a box of ink: it takes its place in the flow of that box. */
.fit--inbox{
  position:relative;
}
.fit--centre{
  text-align:center;
}
/* The titles: the key ink, multiplied with the ink under it. */
.fit--title{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  letter-spacing:${pairing.titleTracking}em;
  text-transform:${titleCase};
  color:var(--key);
  mix-blend-mode:multiply;
}
/* A title in a block of key ink: the paper shows through, so the text takes the colour of the paper. */
.fit--knockout{
  color:var(--paper);
  mix-blend-mode:normal;
}
/* The second plate of a title: the same text in the spot ink, a little off, as on a real print.
   It moves left and down, so it never adds to the scroll width that auto-fit measures. */
.overprint{
  position:relative;
}
.overprint::after{
  content:attr(data-ink);
  position:absolute;
  left:-0.05em;
  top:0.035em;
  width:100%;
  color:var(--spot);
  mix-blend-mode:multiply;
  pointer-events:none;
}
.fit--count{
  font-variant-numeric:lining-nums;
}
/* The typewriter notes. */
.fit--body,
.fit--step,
.fit--masthead,
.fit--speaker,
.fit--note,
.fit--tag,
.fit--credit{
  font-family:var(--font-mono);
  color:var(--key);
}
.fit--body > *{
  text-wrap:pretty;
}
.fit--masthead,
.fit--speaker,
.fit--note,
.fit--tag,
.fit--step,
.fit--credit{
  font-weight:${pairing.bodyBoldWeight};
}
.fit--masthead,
.fit--speaker,
.fit--note,
.fit--tag,
.fit--credit{
  letter-spacing:0.06em;
  text-transform:uppercase;
}
/* A credit has a long line, so it has the tight spacing of the other credits. */
.fit--credit{
  letter-spacing:0.02em;
}
.fit--note,
.fit--tag{
  color:var(--paper);
}

/* A line of key ink. */
.rule{
  position:absolute;
  height:6px;
  background:var(--key);
  mix-blend-mode:multiply;
}
/* A solid shape of ink. It multiplies with the ink under it, so a third colour shows where two inks cross. */
.shape{
  position:absolute;
  mix-blend-mode:multiply;
}
.shape--spot{background:var(--spot)}
.shape--key{background:var(--key)}
.shape--round{border-radius:50%}

/* A photo in two inks. Each plate is a grey copy of the photo under a screen of dots. A high
   contrast turns the sum of the two into dots of ink: big dots where the photo is dark, small
   dots where it is light. The ink over the screen turns the black dots into the colour of the plate. */
.print{
  position:absolute;
  background:var(--paper);
}
.print--circle{
  border-radius:50%;
}
.print--overprint{
  background:none;
}
.plate{
  position:absolute;
  inset:0;
  overflow:hidden;
  mix-blend-mode:multiply;
}
/* A round plate clips its blended result. A border radius clips each layer on its own, and
   then each ink shows as a thin ring at the edge. */
.print--circle .plate{
  clip-path:circle(50% at 50% 50%);
}
/* The spot plate sits a few pixels off the key plate. */
.plate--spot{
  transform:translate(-7px,5px);
}
.screen{
  position:absolute;
  inset:0;
  overflow:hidden;
  background:#FFFFFF;
  filter:contrast(24);
}
.screen img{
  position:absolute;
  inset:0;
  width:100%;
  height:100%;
  object-fit:cover;
  object-position:50% 30%;
}
/* The key plate prints only the shadows. The spot plate prints the mid-tones, and a pale tint
   of small dots in the white of the photo, so that the frame of a photo on a white ground shows. */
.plate--key img{
  filter:grayscale(1) contrast(1.25) brightness(1.45);
}
.plate--spot img{
  filter:grayscale(1) contrast(0.68) blur(1px);
}
/* The screen: a dot from black at its centre to white at the corner of its cell. Each plate has
   its own angle, so the dots of the two plates make a rosette and not a stripe pattern. */
.dots{
  position:absolute;
  left:-50%;
  top:-50%;
  width:200%;
  height:200%;
  opacity:0.5;
  background:radial-gradient(circle,#000000,#FFFFFF) 0 0/11px 11px;
}
.plate--key .dots{
  transform:rotate(45deg);
}
.plate--spot .dots{
  background-size:13px 13px;
  transform:rotate(15deg);
}
.ink{
  position:absolute;
  inset:0;
  mix-blend-mode:lighten;
}
.plate--key .ink{background:var(--key)}
.plate--spot .ink{background:var(--spot)}
/* A ball of spot dots, with big dots for a printed sphere. */
.ball{
  position:absolute;
  clip-path:circle(50% at 50% 50%);
  mix-blend-mode:multiply;
}
.ball-tone{
  position:absolute;
  inset:0;
  background:radial-gradient(circle at 34% 30%,#FFFFFF 0%,#000000 76%);
}
.ball .dots{
  background-size:22px 22px;
  transform:rotate(15deg);
}
.ball .ink{
  background:var(--spot);
}
/* A card of the contact sheet with no photo: paper with a light tint of spot dots. */
.print--frame:has(img[src^="data:image/gif"]){
  background:radial-gradient(circle,var(--spot) 2px,transparent 2.6px) 0 0/12px 12px,var(--paper);
}
.print--frame:has(img[src^="data:image/gif"]) .plate{
  display:none;
}
.frame-tag{
  position:absolute;
  padding:4px 12px;
  background:var(--key);
  color:var(--paper);
  font-family:var(--font-mono);
  font-weight:${pairing.bodyBoldWeight};
  font-size:24px;
  line-height:1.2;
  letter-spacing:0.06em;
}

/* The page count on the cover, in a stamp of key ink. */
.stamp{
  position:absolute;
  left:170px;
  top:620px;
  width:210px;
  height:210px;
  border-radius:50%;
  display:flex;
  flex-direction:column;
  align-items:center;
  justify-content:center;
  background:var(--key);
  color:var(--paper);
  mix-blend-mode:multiply;
  transform:rotate(-10deg);
}
.stamp-count{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:96px;
  line-height:0.95;
}
.stamp-word{
  font-family:var(--font-mono);
  font-weight:${pairing.bodyBoldWeight};
  font-size:24px;
  line-height:1.2;
  letter-spacing:0.12em;
  text-transform:uppercase;
}

/* The tag of a photo page: a block of key ink with the text in the colour of the paper. */
.tag{
  position:absolute;
  left:60px;
  top:60px;
  max-width:760px;
  padding:6px 16px;
  background:var(--key);
}

/* The quote mark of a pull quote. */
.quote-mark{
  position:absolute;
  left:44px;
  top:20px;
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:360px;
  line-height:1;
  color:var(--spot);
  mix-blend-mode:multiply;
}

/* The big numbers of the steps: the spot ink with a key copy, a little off. */
.numeral{
  position:absolute;
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  line-height:1;
  color:var(--spot);
  mix-blend-mode:multiply;
}
.numeral::after{
  content:attr(data-ink);
  position:absolute;
  left:0.03em;
  top:-0.02em;
  color:var(--key);
  mix-blend-mode:multiply;
}
/* A dashed cut line across the page. */
.cut{
  position:absolute;
  left:60px;
  width:960px;
  height:0;
  border-top:4px dashed var(--key);
}

/* The coupon of the back cover: a dashed box to cut out, with scissors on its line. */
.coupon{
  position:absolute;
  left:60px;
  top:580px;
  width:960px;
  height:240px;
  border:5px dashed var(--key);
}
.scissors{
  position:absolute;
  left:96px;
  top:562px;
  width:54px;
  height:36px;
  padding:0 6px;
  background:var(--paper);
  fill:none;
  stroke:var(--key);
  stroke-width:3.5px;
  stroke-linecap:round;
}
.coupon-word{
  position:absolute;
  left:0;
  right:0;
  top:612px;
  text-align:center;
  font-family:var(--font-mono);
  font-weight:${pairing.bodyBoldWeight};
  font-size:24px;
  line-height:1.2;
  letter-spacing:0.12em;
  text-transform:uppercase;
}

/* The colophon of the back cover: the mark of the brand and the credits. */
.colophon-logo,
.colophon-tile{
  position:absolute;
  left:60px;
  top:900px;
  width:200px;
  height:200px;
}
.colophon-logo{
  object-fit:contain;
  padding:16px;
  background:var(--paper);
  border:5px solid var(--key);
}
.colophon-tile{
  display:flex;
  align-items:center;
  justify-content:center;
  background:var(--key);
  color:var(--paper);
  mix-blend-mode:multiply;
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:84px;
  letter-spacing:${pairing.titleTracking}em;
}
.credits{
  position:absolute;
  left:300px;
  right:60px;
  top:894px;
  display:flex;
  flex-direction:column;
  gap:4px;
}
.credit{
  display:flex;
  align-items:center;
  gap:16px;
  height:54px;
}
.credit-role{
  flex:none;
  width:130px;
  font-family:var(--font-mono);
  font-weight:${pairing.bodyWeight};
  font-size:22px;
  letter-spacing:0.06em;
  text-transform:uppercase;
}
.credit-name{
  flex:1 1 auto;
  min-width:0;
  font-family:var(--font-mono);
  font-weight:${pairing.bodyBoldWeight};
  font-size:28px;
  line-height:1.3;
  letter-spacing:0.02em;
  text-transform:uppercase;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}

/* The footer of every page: the handle, a registration mark, and the swipe cue, the page number or the end. */
.foot{
  position:absolute;
  left:60px;
  right:60px;
  top:1262px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:24px;
  font-family:var(--font-mono);
  font-weight:${pairing.bodyBoldWeight};
  font-size:26px;
  line-height:1.2;
  letter-spacing:0.06em;
  text-transform:uppercase;
}
.foot-handle{
  flex:1 1 0;
  min-width:0;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.foot-cue{
  flex:1 1 0;
  text-align:right;
  white-space:nowrap;
}
.reg{
  flex:none;
  width:40px;
  height:40px;
  overflow:visible;
}
.reg g{
  fill:none;
  stroke-width:3px;
  mix-blend-mode:multiply;
}
.reg-key{stroke:var(--key)}
.reg-spot{
  stroke:var(--spot);
  transform:translate(-3px,2px);
}
[data-type="back_cover"] .foot-handle{
  visibility:hidden;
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
</style>
</head>
<body data-role="{{slide_role}}" data-type="{{slide_type}}" data-palette="{{slide_palette}}">
<div class="slide">
${buildLayoutsHtml({ brandName, handle, website, logoDataUri })}
  <footer class="foot">
    <span class="foot-handle">${safeHandle}</span>
    ${REGISTRATION_MARK}
    <span class="foot-cue"><span class="cue--swipe">Swipe →</span><span class="cue--page">{{slide_number}} / {{slide_count}}</span><span class="cue--end">The end</span></span>
  </footer>
</div>
</body>
</html>
`;
}

/**
 * The sample copy of a new style: notes from a talk on making things. The previews of a new
 * style show it with sample photos.
 */
function buildOriginalCopy(input: BrandDirectionInput): CompiledTemplateBundle["originalCopy"] {
  const action = input.website.trim() || input.handle.trim() || `Follow ${input.brandName.trim()}`;
  const slides = [
    {
      slide_index: 1,
      type: "cover",
      kicker: "Issue 01 · Notes from a 40-min talk",
      headline: "Start before you feel ready.",
      art: "portrait: a young woman with short curly hair and paint on her hands looks at the camera in a bright white studio",
    },
    {
      slide_index: 2,
      type: "photo_page",
      label: "Part 1 · The wait",
      headline: "Ready never comes.",
      body: "The speaker waited three years for the right camera. In that time, a friend with a phone made 200 short films.",
      art: "scene: a man films a street musician with his phone on a sunny pavement",
    },
    {
      slide_index: 3,
      type: "pull_quote",
      quote: "Your first ten things will be bad. Make them fast, and make them small.",
      speaker: "A print shop owner",
      art: "portrait: an older man with a grey beard and a canvas apron laughs in a bright print shop",
    },
    {
      slide_index: 4,
      type: "three_steps",
      headline: "Start this week.",
      step_1: "Pick one small thing that you can finish in a day.",
      step_2: "Make it badly, and share it before Friday.",
      step_3: "Ask one person what to change next time.",
    },
    {
      slide_index: 5,
      type: "photo_page",
      label: "Part 2 · The pile",
      headline: "Small things add up.",
      body: "Fifty small zines taught the speaker more than one big book. Each one took a weekend.",
      art: "symbol: a tall stack of small handmade paper zines on a white table in soft daylight",
    },
    {
      slide_index: 6,
      type: "statement",
      statement: "Done and shared beats perfect and hidden.",
      note: "The rule of the talk.",
    },
    {
      slide_index: 7,
      type: "back_cover",
      headline: "Make the bad first one today.",
      offer: input.brandBrief.trim() || "Pick one small thing, finish it by Friday and share it.",
      action_tag: action,
      source: "a 40-minute talk on making things",
    },
  ];
  return { slide_count: slides.length, slides };
}

export function compileRisoZineDirection(
  input: BrandDirectionInput,
  slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
): CompiledTemplateBundle[] {
  const pairing = resolveFontPairing(input.fontPairingId);
  const inkSet = resolveInkSet(input.palettePresetId);
  const inks = resolveInks(input, inkSet);
  const palette = buildPalette(inks);

  return input.editions.map((edition) => {
    const editionMeta = RISO_ZINE_META.editions.find((e) => e.key === edition) ?? RISO_ZINE_META.editions[0]!;
    const slug = slugForEdition(edition, editionMeta.suffix);
    const schema = buildRisoSchema({ slug, input, pairing, palette, inkSetLabel: inkSet.label });
    const html = buildRisoHtml({
      slug,
      brandName: input.brandName.trim(),
      handle: input.handle.trim(),
      website: input.website.trim(),
      logoDataUri: input.logoDataUri,
      pairing,
      inks,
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
