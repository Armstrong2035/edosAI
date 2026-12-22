import { CREDIT_RATES } from "../credits/rates.js";
import { normalizeHex, relativeLuminance, solveAccentOnGround, solveAccessibleGround } from "./contrast.js";
import { brandInitials, escapeStaticHtml } from "./html.js";
import { photoArtGuidance } from "./photoBrief.js";
import { noiseTileDataUri, svgDataUri } from "./textures.js";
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
 * The "Scrapbook" Design Direction.
 *
 * Each slide is a page of a scrapbook: printed photos with tape on a sheet of paper, titles on
 * strips of torn paper, hand-written notes with arrows, typed notes on lined paper, a sticky
 * note with ticks and a label from a label maker. The art is the `photo` mode of
 * generate_slide_art, and the paper of the style (`visuals.look`) gives the light of the photos.
 *
 * The titles print on strips of torn paper, one strip for each line of text. A strip is the
 * background of an inline span, so it breaks with the line, and each line gets its own torn
 * edges (`box-decoration-break: clone`). The lines of a lined sheet are the background of the
 * text box, in em, so that they stay under the text when auto-fit shrinks it.
 *
 * The output obeys every rule of TEMPLATE-CONTRACT.md: a fixed 1080x1350 canvas, one layout per
 * slide type, an auto-fit box for each text slot, unitless line heights and local fonts only.
 */

/** The hand-written notes and the typed notes. Each pairing changes only the face of the strips. */
const HAND_FACE = { family: "Caveat", file: "../_fonts/caveat-latin-700-normal.woff2", weight: 700 as const };
const TYPE_FACE = { family: "Special Elite", file: "../_fonts/special-elite-latin-400-normal.woff2", weight: 400 as const };

/** A font pairing of Scrapbook: a face for the strips, Caveat for the hand notes and Special Elite for the typed notes. */
interface ScrapbookPairing extends FontPairingOption {
  /** The letter spacing of the strips, in em. */
  titleTracking: number;
  /** True when the strips print in capitals. */
  titleCaps: boolean;
  /**
   * The line height of the strips. A strip is as high as the face (its ascent and descent: 1.35em
   * in Archivo Black, 1.51em in Anton), so a tall face needs a larger line height to keep a gap
   * between the strips of two lines.
   */
  stripLineHeight: number;
}

export const SCRAPBOOK_FONT_PAIRINGS: ScrapbookPairing[] = [
  {
    id: "archivo_caveat",
    label: "Archivo Black + Caveat",
    note: "Heavy titles cut from a magazine, over hand notes and typed notes.",
    displayFamily: "Archivo Black",
    displayWeight: 400,
    bodyFamily: TYPE_FACE.family,
    bodyWeight: 400,
    bodyBoldWeight: 400,
    titleTracking: -0.01,
    titleCaps: false,
    stripLineHeight: 1.58,
    fonts: [{ family: "Archivo Black", file: "../_fonts/archivo-black-latin-400-normal.woff2", weight: 400 }, HAND_FACE, TYPE_FACE],
  },
  {
    id: "anton_caveat",
    label: "Anton + Caveat",
    note: "Tall, narrow capitals, like the headlines of a newspaper.",
    displayFamily: "Anton",
    displayWeight: 400,
    bodyFamily: TYPE_FACE.family,
    bodyWeight: 400,
    bodyBoldWeight: 400,
    titleTracking: 0.01,
    titleCaps: true,
    stripLineHeight: 1.74,
    fonts: [{ family: "Anton", file: "../_fonts/anton-latin-400-normal.woff2", weight: 400 }, HAND_FACE, TYPE_FACE],
  },
  {
    id: "dm_serif_caveat",
    label: "DM Serif Display + Caveat",
    note: "A soft serif, like the titles of a magazine about books.",
    displayFamily: "DM Serif Display",
    displayWeight: 400,
    bodyFamily: TYPE_FACE.family,
    bodyWeight: 400,
    bodyBoldWeight: 400,
    titleTracking: -0.005,
    titleCaps: false,
    stripLineHeight: 1.61,
    fonts: [{ family: "DM Serif Display", file: "../_fonts/dm-serif-display-latin-400-normal.woff2", weight: 400 }, HAND_FACE, TYPE_FACE],
  },
];

/** The texture of a paper: kraft fibres, a grid of fine lines, or a plain card. */
type PaperPattern = "kraft" | "grid" | "card";

/**
 * A paper: the sheet under every slide, and the colours on it. `grounds` holds the colour of
 * the paper, of the marker and of the tape, in this order, so that the form shows them as the
 * dots of the paper.
 */
interface Paper extends PalettePreset {
  /** The ink of the hand notes on the paper. */
  hand: string;
  /** The paper strips of the titles and the colour of their text. */
  strip: string;
  stripInk: string;
  pattern: PaperPattern;
  /** The opacity of the grain of the paper. */
  grain: number;
  /** The light of every photo, in words. It becomes `visuals.look`, and the art tool reads it. */
  photoLook: string;
}

export const SCRAPBOOK_PAPERS: Paper[] = [
  {
    id: "kraft",
    label: "Kraft",
    note: "Brown kraft paper, white strips, a red marker and yellow tape.",
    grounds: ["#C9AC84", "#A3140F", "#F3E2A0"],
    hand: "#1F2A44",
    strip: "#FFFDF7",
    stripInk: "#151515",
    pattern: "kraft",
    grain: 0.5,
    photoLook:
      "Warm, soft daylight and natural colour, like a candid snapshot from a phone: a real moment, not a posed stock photo.",
  },
  {
    id: "black_album",
    label: "Black Album",
    note: "The black pages of an old photo album, with white pen, a yellow marker and pink tape.",
    grounds: ["#1D1C1A", "#FFD23F", "#F6B5C5"],
    hand: "#F4EFE6",
    strip: "#FFFDF7",
    stripInk: "#151515",
    pattern: "card",
    grain: 0.16,
    photoLook:
      "Bright colour with an on-camera flash, like a snapshot from a party or a night out: a real moment, not a posed stock photo.",
  },
  {
    id: "grid_paper",
    label: "Grid Paper",
    note: "A page of grid paper, black strips with white text, a blue marker and mint tape.",
    grounds: ["#F2EFE6", "#2457D6", "#A8DCCB"],
    hand: "#1F2A44",
    strip: "#161616",
    stripInk: "#FFFFFF",
    pattern: "grid",
    grain: 0.22,
    photoLook: "Clean, bright daylight and true colour, with a simple background, like a sharp photo for a study notebook.",
  },
  {
    id: "blush",
    label: "Blush",
    note: "Pink card, a deep red marker and sky-blue tape.",
    grounds: ["#EBC3BA", "#9E1530", "#9FD0EA"],
    hand: "#3A1E26",
    strip: "#FFFDF7",
    stripInk: "#151515",
    pattern: "card",
    grain: 0.3,
    photoLook: "Soft, warm light and gentle pastel colour, like a film snapshot on a sunny afternoon.",
  },
  {
    id: "navy_card",
    label: "Navy Card",
    note: "Deep navy card, white pen, an amber marker and white tape.",
    grounds: ["#1F2A44", "#FFB703", "#F7F3E8"],
    hand: "#F4EFE6",
    strip: "#FFFDF7",
    stripInk: "#151515",
    pattern: "card",
    grain: 0.16,
    photoLook: "Cool evening light with warm lamps, like a candid snapshot at dusk: a real moment, not a posed stock photo.",
  },
];

export const SCRAPBOOK_META: DesignDirectionMeta = {
  id: "scrapbook",
  name: "Scrapbook",
  tagline: "Taped photos, torn paper titles and hand-written notes on a page of a scrapbook.",
  description:
    "Each slide is a page of a scrapbook: AI photos printed and taped down, titles on strips of torn paper, hand-written notes with arrows, typed notes on lined paper, a sticky note with ticks and a label from a label maker. It has a pile of photos for a list, a page of notes, a quote on an index card, a checklist, a statement and a back cover.",
  tier: "premium",
  usesImages: true,
  surfaceOptions: false,
  defaultTexture: "none",
  usageNote: "Uses more tokens per carousel, because each photo slide gets its own AI photo.",
  colorHint:
    "Pick a paper. It sets the paper, the ink of the hand notes and the strips. Your first colour is the marker: the circles, the arrows, the ticks and the label. Edos makes it darker or lighter when it does not read on the paper. Your second colour is the tape and the sticky note.",
  fontPairings: SCRAPBOOK_FONT_PAIRINGS,
  palettePresets: SCRAPBOOK_PAPERS,
  editions: [
    {
      key: "scrapbook",
      label: "Scrapbook",
      suffix: "scrapbook",
      summary:
        "8 slide types: a cover, a pile of photos for a list, a taped photo, a page of notes, a quote, a checklist, a statement and a back cover.",
      tokenTier: "premium",
      credits: CREDIT_RATES.photo_carousel,
    },
  ],
};

/**
 * The contrast of the marker on the paper. The marker draws lines and big text only (the stamp
 * and the quote mark), and WCAG asks 3:1 for those. A mid-tone paper such as kraft has few
 * bright colours at 4.5:1.
 */
const MARKER_CONTRAST = 3;

/** The paper of the typed notes, the lined pages and the index card. */
const SHEET = "#FFFEFA";
/** The ink of a ballpoint pen on a white sheet, and the ink of a typewriter. */
const PEN = "#1F3B8F";
const TYPE_INK = "#26241F";

/** The photos of the list cover. Four photos fill the pile (see src/templates/collage.ts). */
const FRAME_SLOTS = ["frame_1", "frame_2", "frame_3", "frame_4"];

/** The items of the checklist. */
const STEP_NUMBERS = [1, 2, 3] as const;

/** The slide types, in their usual order in a carousel. */
const SLIDE_TYPES = [
  "cover",
  "collage",
  "taped_photo",
  "notes_page",
  "quote",
  "checklist",
  "statement",
  "back_cover",
] as const;

function resolveFontPairing(id?: string): ScrapbookPairing {
  return SCRAPBOOK_FONT_PAIRINGS.find((p) => p.id === id) ?? SCRAPBOOK_FONT_PAIRINGS[0]!;
}

function resolvePaper(id?: string): Paper {
  return SCRAPBOOK_PAPERS.find((p) => p.id === id) ?? SCRAPBOOK_PAPERS[0]!;
}

/** The colours of a style. Each ink is the colour of the text on its ground. */
interface ScrapbookColours {
  paper: string;
  hand: string;
  marker: string;
  label: string;
  labelInk: string;
  tape: string;
  tapeInk: string;
  strip: string;
  stripInk: string;
}

/**
 * The marker and the tape come from the brand's own two colours when it gives them, else from
 * the paper. The marker draws big text on the paper (the stamp), so it must read on the paper. The
 * label and the sticky note carry their own text, so their ink is black or white.
 */
function resolveColours(input: BrandDirectionInput, paper: Paper): ScrapbookColours {
  const [ground, paperMarker, paperTape] = paper.grounds as [string, string, string];
  const own = input.colors.map((c) => normalizeHex(c)).filter((c): c is string => c !== null);
  const marker = solveAccentOnGround(own[0] ?? paperMarker, ground, MARKER_CONTRAST);
  const label = solveAccessibleGround(marker);
  const tape = solveAccessibleGround(own[1] ?? paperTape);
  return {
    paper: ground,
    hand: paper.hand,
    marker,
    label: label.ground,
    labelInk: label.ink,
    tape: tape.ground,
    tapeInk: tape.ink,
    strip: paper.strip,
    stripInk: paper.stripInk,
  };
}

/** The one swatch of a Scrapbook style. A card is a paper strip. */
function buildPalette(colours: ScrapbookColours): PaletteSwatch[] {
  return [{ ground: colours.paper, ink: colours.hand, card_bg: colours.strip, card_ink: colours.stripInk, accent: colours.marker }];
}

function buildVoicePrefix(input: BrandDirectionInput): string {
  const brief = input.brandBrief.trim();
  const base = brief ? `Brand: ${input.brandName.trim()} (${brief}). ` : `Brand: ${input.brandName.trim()}. `;
  return (
    base +
    "Write like a person who keeps a scrapbook of what they learn: personal, warm and plain, with short sentences, concrete moments and real numbers. Write in sentence case and never in ALL CAPS, because the template sets the case of the titles. Never use hype words (ban Unlock, Elevate, Seamless, Empower, Supercharge, Game-changer)."
  );
}

function buildScrapbookSchema(params: {
  slug: string;
  input: BrandDirectionInput;
  pairing: ScrapbookPairing;
  palette: PaletteSwatch[];
  paper: Paper;
}): SlotSchema {
  const { slug, input, pairing, palette, paper } = params;
  const voice = buildVoicePrefix(input);

  const stepSlots = STEP_NUMBERS.map((n): [string, SlotDef] => [
    `step_${n}`,
    {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "middle_slides",
      guidance: `Item ${n} of the checklist: one thing that the reader can do, as a plain action. At most 7 words.`,
    },
  ]);

  const slots: Record<string, SlotDef> = {
    headline: {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "all_slides",
      guidance: `${voice} The title of the slide, printed on strips of torn paper: the idea in 2 to 7 words, in sentence case.`,
    },
    note: {
      type: "short_text",
      soft_char_limit: 44,
      applies_to: "all_slides",
      guidance:
        'A hand-written note in the margin: a short aside in the first person, as a reader writes next to a page, such as "This part changed my mind." At most 8 words.',
    },
    body: {
      type: "paragraph",
      soft_char_limit: 130,
      applies_to: "middle_slides",
      guidance: "Typed notes that explain the point: two or three short sentences. At most 24 words.",
    },
    tag: {
      type: "short_text",
      soft_char_limit: 18,
      applies_to: "middle_slides",
      guidance: 'One to three words that sum up the page, circled by hand in the corner, such as "own words". No full stop.',
    },
    quote: {
      type: "paragraph",
      soft_char_limit: 110,
      applies_to: "middle_slides",
      quote: true,
      guidance: "The strongest line of the input text, in the words of the speaker. At most 20 words, no quotation marks.",
    },
    speaker: {
      type: "short_text",
      soft_char_limit: 28,
      applies_to: "middle_slides",
      guidance: 'Who says it, such as "A teacher of 30 years". 1 to 5 words.',
    },
    statement: {
      type: "short_text",
      soft_char_limit: 36,
      applies_to: "middle_slides",
      guidance: 'The one claim of the carousel, in at most 6 words, such as "Saving is not learning."',
    },
    ...Object.fromEntries(stepSlots),
    offer: {
      type: "paragraph",
      soft_char_limit: 100,
      applies_to: "last_slide_only",
      guidance: "One or two short sentences: the next step, or the invitation.",
    },
    action_tag: {
      type: "short_text",
      soft_char_limit: 24,
      applies_to: "last_slide_only",
      guidance: `2 to 4 words for the label: the exact action or place${input.website ? ` (such as "${input.website}")` : ""}.`,
    },
    source: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "last_slide_only",
      guidance: 'What the carousel is based on, in 2 to 6 words, such as "a talk on how we remember". It follows the words "Based on".',
    },
    art: {
      type: "image",
      soft_char_limit: 200,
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
      slots: ["headline", "note", "art"],
      guidance:
        "Slide 1 ONLY. The cover: a taped photo, a hand-written note with an arrow, and the title on torn paper strips. For a list idea, use collage instead.",
    },
    collage: {
      slots: ["headline", "note", ...FRAME_SLOTS],
      guidance:
        'Slide 1 ONLY, in place of cover, when the idea is a list: 3 to 7 points with one slide for each. The cover shows the photos of the later slides as a pile of taped photos, so it has no photo of its own. The headline names the number, such as "5 notes from one talk".',
      soft_char_limits: { headline: 34 },
      first_only: true,
    },
    taped_photo: {
      slots: ["headline", "note", "body", "art"],
      guidance:
        "One point: a taped photo, a hand-written note that points at it, the point on torn paper strips, and typed notes on lined paper. Use it for most middle slides.",
      soft_char_limits: { headline: 32 },
    },
    notes_page: {
      slots: ["headline", "body", "tag"],
      guidance:
        "A page of hand-written notes on lined paper, with no photo: a heading, the notes, and a word circled in the corner. Use it for the slide that explains the most.",
      soft_char_limits: { headline: 34, body: 240 },
    },
    quote: {
      slots: ["quote", "speaker", "art"],
      guidance: "The strongest line of the input text, written by hand on an index card, with a taped portrait.",
    },
    checklist: {
      slots: ["headline", ...STEP_NUMBERS.map((n) => `step_${n}`)],
      guidance: "Three things that the reader can do, ticked on a sticky note, with no photo.",
      soft_char_limits: { headline: 30 },
    },
    statement: {
      slots: ["statement", "note"],
      guidance:
        "The one claim of the carousel on big torn paper strips, with a hand-written note under it and no photo. Use it once, so that the eye rests between photos.",
    },
    back_cover: {
      slots: ["headline", "offer", "action_tag", "source"],
      guidance: "Last slide ONLY. A closing line, the invitation, the action on a label, and what the carousel is based on. It has no photo.",
      soft_char_limits: { headline: 32 },
    },
  };

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Scrapbook`,
    group: input.brandName.trim(),
    direction: "scrapbook",
    description: `Scrapbook · ${paper.label} · ${pairing.displayFamily} · AI photos.`,
    width: 1080,
    height: 1350,
    min_slides: 4,
    max_slides: 9,
    slide_number_pad: 2,
    fonts: pairing.fonts,
    palette,
    visuals: { mode: "photo", look: paper.photoLook },
    slide_types: slideTypes,
    slots,
  };
}

/** The place of an element on the canvas, and its turn in degrees. */
interface Place {
  left: number;
  top: number;
  width: number;
  height: number;
  turn?: number;
}

function placeStyle(place: Place): string {
  const turn = place.turn ? `;transform:rotate(${place.turn}deg)` : "";
  return `left:${place.left}px;top:${place.top}px;width:${place.width}px;height:${place.height}px${turn}`;
}

/**
 * An auto-fit text box. Its height holds `lines` lines of text at the full size. A lined box
 * draws its lines in em, one under each line of text, so the lines shrink with the text.
 *
 * Auto-fit measures the text with getBoundingClientRect, which includes each turn of the box
 * and of the element that holds it (`parentTurn`). A turned box measures taller by its width
 * times the sine of the turn, so the box gets that much more height.
 */
function fitBox(params: {
  slot: string;
  min: number;
  cls: string;
  at: Omit<Place, "height">;
  size: number;
  lineHeight: number;
  lines: number;
  inner?: string;
  lined?: boolean;
  parentTurn?: number;
}): string {
  const turn = ((params.at.turn ?? 0) + (params.parentTurn ?? 0)) * (Math.PI / 180);
  const turnAllowance = Math.ceil(params.at.width * Math.abs(Math.sin(turn)));
  const height = Math.ceil(params.size * params.lineHeight * params.lines) + 1 + turnAllowance;
  const lined = params.lined ? `;background-size:100% ${params.lineHeight}em` : "";
  const style = `${placeStyle({ ...params.at, height })};font-size:${params.size}px;line-height:${params.lineHeight}${lined}`;
  const inner = params.inner ?? `{{${params.slot}}}`;
  return `<div class="fit ${params.cls}${params.lined ? " fit--lined" : ""}" data-autofit data-fit-measure="lines" data-slot="${params.slot}" data-fit-min="${params.min}" style="${style}"><p>${inner}</p></div>`;
}

/** The line height of the strips of the first pairing. The sizes of the layouts are for it. */
const BASE_STRIP_LINE_HEIGHT = SCRAPBOOK_FONT_PAIRINGS[0]!.stripLineHeight;

/**
 * A title on strips of torn paper: one strip for each line of the text. A face with taller
 * strips gets a smaller size, so that each box keeps its height with every pairing.
 */
function stripBox(pairing: ScrapbookPairing, params: { slot: string; at: Omit<Place, "height">; size: number; lines: number; min: number }): string {
  const scale = BASE_STRIP_LINE_HEIGHT / pairing.stripLineHeight;
  return fitBox({
    ...params,
    size: Math.round(params.size * scale),
    min: Math.round(params.min * scale),
    cls: "fit--strip",
    lineHeight: pairing.stripLineHeight,
    inner: `<span class="strip">{{${params.slot}}}</span>`,
  });
}

/** A hand-written note on the paper. */
function handBox(params: { slot: string; at: Omit<Place, "height">; size: number; lines: number; min: number; cls?: string; inner?: string; parentTurn?: number }): string {
  return fitBox({ ...params, cls: `fit--hand${params.cls ? ` ${params.cls}` : ""}`, lineHeight: 1.05 });
}

/** Typed notes on the lines of a sheet. */
function typedBox(params: { slot: string; at: Omit<Place, "height">; size: number; lines: number; min: number; parentTurn: number }): string {
  return fitBox({ ...params, cls: "fit--typed", lineHeight: 1.55, lined: true });
}

/** A strip of tape. Inside a photo or a sheet, its place is relative to that element. */
function tape(left: number, top: number, turn: number, width = 200): string {
  return `<i class="tape" style="left:${left}px;top:${top}px;width:${width}px;transform:rotate(${turn}deg)"></i>`;
}

/** A printed photo with a white border and two strips of tape. A polaroid has a deep border at its foot. */
function print(params: { slot: string; place: Place; tapes: string; polaroid?: boolean }): string {
  const cls = params.polaroid ? "print print--polaroid" : "print";
  return `<div class="${cls}" style="${placeStyle(params.place)}"><img data-image-slot="${params.slot}" src="{{${params.slot}}}" alt="">${params.tapes}</div>`;
}

/** A doodle in pen or in marker: an arrow, a star or an underline. */
function doodle(params: { left: number; top: number; width: number; height: number; shape: DoodleShape; marker?: boolean; turn?: number }): string {
  const turn = params.turn ? `;transform:rotate(${params.turn}deg)` : "";
  return `<svg class="doodle${params.marker ? " doodle--marker" : ""}" style="left:${params.left}px;top:${params.top}px;width:${params.width}px;height:${params.height}px${turn}" viewBox="${params.shape.view}" aria-hidden="true"><path d="${params.shape.path}"/></svg>`;
}

/** The path of a doodle, and the view that it fills. */
interface DoodleShape {
  view: string;
  path: string;
}

const ARROW_DOWN_RIGHT: DoodleShape = { view: "0 0 200 140", path: "M12 18 C 52 96, 110 122, 178 104 M150 84 L180 104 L148 126" };
const ARROW_LEFT: DoodleShape = { view: "0 0 200 140", path: "M188 30 C 150 104, 92 122, 26 106 M52 82 L24 106 L56 126" };
const ARROW_UP: DoodleShape = { view: "0 0 200 140", path: "M60 132 C 46 92, 70 44, 132 22 M104 12 L134 22 L114 48" };
const STAR: DoodleShape = { view: "0 0 200 140", path: "M100 14 L116 58 L162 58 L124 86 L138 130 L100 102 L62 130 L76 86 L38 58 L84 58 Z" };
/** A long swoosh of marker under a heading. */
const UNDERLINE: DoodleShape = { view: "0 0 400 40", path: "M8 26 C 90 14, 200 12, 300 18 C 340 20, 370 24, 392 16 M40 34 C 140 26, 240 26, 330 30" };

/** A hand-drawn box of the checklist, with a tick in marker. */
const CHECKBOX =
  '<svg class="checkbox" viewBox="0 0 100 100" aria-hidden="true"><path class="checkbox-box" d="M14 18 C 40 12, 70 14, 88 16 C 90 44, 88 70, 86 88 C 60 90, 34 88, 12 86 C 10 62, 12 38, 14 16"/><path class="checkbox-tick" d="M24 50 L44 74 L94 4"/></svg>';

/** The edges of a torn paper strip: a ragged line, the colour of the strip under it. */
function tornEdges(colour: string): { top: string; bottom: string } {
  const top = "M0 16V9L8 5L13 10L22 3L27 8L38 6L44 12L52 4L58 7L69 2L75 9L83 6L92 11L99 4L108 7L113 3L124 10L131 5L140 8L147 2L154 7L160 9V16Z";
  const bottom = "M0 0V7L8 11L13 6L22 13L27 8L38 10L44 4L52 12L58 9L69 14L75 7L83 10L92 5L99 12L108 9L113 13L124 6L131 11L140 8L147 14L154 9L160 7V0Z";
  const svg = (d: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 16" preserveAspectRatio="none"><path fill="${colour}" d="${d}"/></svg>`;
  return { top: svgDataUri(svg(top)), bottom: svgDataUri(svg(bottom)) };
}

/** A loop of marker around a word, as a person circles a word by hand. */
function markerLoop(colour: string): string {
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120" preserveAspectRatio="none"><path d="M46 20 C 130 0, 262 6, 288 50 C 306 94, 176 118, 72 108 C 10 100, 2 52, 50 28 C 96 8, 176 8, 226 18" fill="none" stroke="${colour}" stroke-width="6" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`,
  );
}

/** The texture of each paper, under everything else. */
function paperToneCss(pattern: PaperPattern): string {
  const vignette = "radial-gradient(ellipse at 50% 45%,rgba(255,255,255,0.08) 0%,rgba(0,0,0,0) 55%,rgba(0,0,0,0.26) 100%)";
  if (pattern === "kraft") {
    return `repeating-linear-gradient(17deg,rgba(90,58,20,0.035) 0 1px,transparent 1px 9px),repeating-linear-gradient(-71deg,rgba(255,240,210,0.04) 0 1px,transparent 1px 13px),${vignette}`;
  }
  if (pattern === "grid") {
    const line = "rgba(60,100,170,0.18)";
    return `linear-gradient(${line} 2px,transparent 2px) 0 0/54px 54px,linear-gradient(90deg,${line} 2px,transparent 2px) 0 0/54px 54px,${vignette}`;
  }
  return vignette;
}

function buildLayoutsHtml(params: { pairing: ScrapbookPairing; brandName: string; handle: string; website: string; logoDataUri?: string | null }): string {
  const { pairing, brandName, handle, website, logoDataUri } = params;
  const safeLogo = logoDataUri && logoDataUri.startsWith("data:image/") ? escapeStaticHtml(logoDataUri) : null;
  const brandMark = safeLogo
    ? `<img class="brand-logo" src="${safeLogo}" alt="">`
    : `<div class="brand-tile">${escapeStaticHtml(brandInitials(brandName, "SB"))}</div>`;
  const piles: Place[] = [
    { left: 70, top: 50, width: 420, height: 450, turn: -5 },
    { left: 566, top: 36, width: 440, height: 460, turn: 4 },
    { left: 96, top: 440, width: 430, height: 430, turn: 3 },
    { left: 584, top: 424, width: 420, height: 440, turn: -3 },
  ];
  const pile = FRAME_SLOTS.map((slot, i) => print({ slot, place: piles[i]!, tapes: tape(i % 2 ? 250 : 40, -22, i % 2 ? 8 : -9, 150) })).join("\n    ");
  const checklist = STEP_NUMBERS.map((n, i) => {
    const top = 120 + i * 220;
    return `<div class="check" style="top:${top}px">${CHECKBOX}</div>
      ${fitBox({ slot: `step_${n}`, min: 32, cls: "fit--check", at: { left: 170, top: top - 22, width: 590 }, size: 60, lineHeight: 1.1, lines: 2, parentTurn: -2 })}`;
  }).join("\n      ");

  return `
  <!-- cover: Slide 1. A taped photo, a hand-written note with an arrow, and the title on torn paper strips -->
  <section class="layout layout--cover">
    ${print({ slot: "art", place: { left: 452, top: 70, width: 560, height: 650, turn: 4 }, polaroid: true, tapes: tape(180, -26, -5) + tape(420, 600, 38, 160) })}
    ${handBox({ slot: "note", at: { left: 60, top: 130, width: 380, turn: -5 }, size: 70, lines: 4, min: 40 })}
    ${doodle({ left: 250, top: 440, width: 220, height: 154, shape: ARROW_DOWN_RIGHT })}
    ${doodle({ left: 84, top: 500, width: 140, height: 98, shape: STAR, marker: true, turn: -10 })}
    ${stripBox(pairing, { slot: "headline", at: { left: 56, top: 760, width: 968, turn: -1.5 }, size: 98, lines: 3, min: 54 })}
  </section>

  <!-- collage: Slide 1 of a list. The photos of the later slides as a pile of taped photos, the title and a note -->
  <section class="layout layout--collage">
    ${pile}
    ${stripBox(pairing, { slot: "headline", at: { left: 56, top: 860, width: 968, turn: -1.5 }, size: 88, lines: 2, min: 48 })}
    ${handBox({ slot: "note", at: { left: 64, top: 1180, width: 940, turn: -1 }, size: 56, lines: 1, min: 32 })}
  </section>

  <!-- taped_photo: a taped photo, a hand-written note that points at it, the point on strips, and typed notes -->
  <section class="layout layout--taped_photo">
    ${print({ slot: "art", place: { left: 64, top: 60, width: 640, height: 500, turn: -4 }, tapes: tape(-44, -6, -38, 170) + tape(514, -16, 32, 170) })}
    ${handBox({ slot: "note", at: { left: 740, top: 140, width: 300, turn: 6 }, size: 60, lines: 5, min: 34 })}
    ${doodle({ left: 690, top: 450, width: 200, height: 140, shape: ARROW_LEFT })}
    ${stripBox(pairing, { slot: "headline", at: { left: 56, top: 610, width: 968, turn: -1 }, size: 92, lines: 2, min: 50 })}
    <div class="sheet" style="${placeStyle({ left: 96, top: 940, width: 888, height: 300, turn: 1.2 })}">
      ${tape(360, -24, -3, 170)}
      ${typedBox({ slot: "body", at: { left: 40, top: 34, width: 808 }, size: 38, lines: 4, min: 24, parentTurn: 1.2 })}
    </div>
  </section>

  <!-- notes_page: a page of hand-written notes on lined paper, a heading, and a word circled in the corner -->
  <section class="layout layout--notes_page">
    <div class="page" style="${placeStyle({ left: 70, top: 64, width: 940, height: 1170, turn: -1.4 })}">
      <i class="hole" style="top:200px"></i><i class="hole" style="top:560px"></i><i class="hole" style="top:920px"></i>
      ${tape(-40, -14, -34, 180)}${tape(800, -18, 30, 180)}
      ${handBox({ slot: "headline", at: { left: 140, top: 64, width: 760 }, size: 84, lines: 2, min: 48, cls: "fit--pen fit--heading", parentTurn: -1.4 })}
      ${doodle({ left: 132, top: 246, width: 440, height: 44, shape: UNDERLINE, marker: true })}
      ${fitBox({ slot: "body", min: 32, cls: "fit--hand fit--pen", at: { left: 140, top: 300, width: 760 }, size: 60, lineHeight: 1.3, lines: 8, lined: true, parentTurn: -1.4 })}
      ${fitBox({ slot: "tag", min: 34, cls: "fit--hand fit--pen fit--tag", at: { left: 440, top: 980, width: 460 }, size: 60, lineHeight: 1.6, lines: 1, inner: '<span class="circled">{{tag}}</span>', parentTurn: -1.4 })}
    </div>
  </section>

  <!-- quote: a taped portrait, a big quote mark in marker, and the quote written by hand on an index card -->
  <section class="layout layout--quote">
    ${print({ slot: "art", place: { left: 590, top: 64, width: 420, height: 480, turn: 5 }, polaroid: true, tapes: tape(110, -24, -4, 190) })}
    <span class="quote-mark" aria-hidden="true">&ldquo;</span>
    <div class="card" style="${placeStyle({ left: 64, top: 520, width: 952, height: 580, turn: -1.6 })}">
      ${fitBox({ slot: "quote", min: 40, cls: "fit--hand fit--pen", at: { left: 54, top: 124, width: 844 }, size: 80, lineHeight: 1.2, lines: 4, lined: true, parentTurn: -1.6 })}
    </div>
    ${fitBox({ slot: "speaker", min: 24, cls: "fit--strip fit--speaker", at: { left: 300, top: 1130, width: 720, turn: -2 }, size: 40, lineHeight: 1.8, lines: 1, inner: '<span class="strip">{{speaker}}</span>' })}
  </section>

  <!-- checklist: the title on strips, and three ticked items on a sticky note -->
  <section class="layout layout--checklist">
    ${stripBox(pairing, { slot: "headline", at: { left: 56, top: 80, width: 968, turn: -1.5 }, size: 92, lines: 2, min: 50 })}
    <div class="sticky" style="${placeStyle({ left: 130, top: 400, width: 820, height: 800, turn: -2 })}">
      ${tape(300, -26, 3, 220)}
      ${checklist}
    </div>
  </section>

  <!-- statement: a rubber stamp with the page number, the claim on big strips, and a hand-written note with a highlight -->
  <section class="layout layout--statement">
    <div class="stamp" aria-hidden="true"><span class="stamp-no">No.</span><span class="stamp-num">{{slide_number}}</span></div>
    ${doodle({ left: 70, top: 150, width: 420, height: 42, shape: UNDERLINE, marker: true, turn: -6 })}
    ${doodle({ left: 520, top: 96, width: 110, height: 77, shape: STAR, marker: true, turn: 12 })}
    ${stripBox(pairing, { slot: "statement", at: { left: 56, top: 300, width: 968, turn: -2 }, size: 116, lines: 3, min: 60 })}
    ${doodle({ left: 60, top: 896, width: 120, height: 120, shape: ARROW_UP })}
    ${handBox({ slot: "note", at: { left: 180, top: 920, width: 820, turn: -1 }, size: 66, lines: 2, min: 38, inner: '<span class="hl">{{note}}</span>' })}
  </section>

  <!-- back_cover: the closing title on strips, the invitation typed on a sheet, the action on a label, and the credits -->
  <section class="layout layout--back_cover">
    ${stripBox(pairing, { slot: "headline", at: { left: 56, top: 70, width: 968, turn: -1.5 }, size: 96, lines: 3, min: 52 })}
    <div class="sheet" style="${placeStyle({ left: 96, top: 590, width: 888, height: 260, turn: -1 })}">
      ${tape(-30, -12, -30, 160)}
      ${typedBox({ slot: "offer", at: { left: 40, top: 32, width: 808 }, size: 40, lines: 3, min: 26, parentTurn: -1 })}
    </div>
    ${fitBox({ slot: "action_tag", min: 26, cls: "fit--label", at: { left: 96, top: 890, width: 888, turn: -2 }, size: 46, lineHeight: 1.6, lines: 1, inner: '<span class="label">{{action_tag}}</span>' })}
    <div class="credits">
      ${brandMark}
      <div class="credits-lines">
        <div class="credit-name">${escapeStaticHtml(brandName)}</div>
        <div class="credit-based"><span class="credit-role">Based on</span><div class="fit fit--source" data-autofit data-fit-measure="lines" data-slot="source" data-fit-min="18" style="height:34px;font-size:26px;line-height:1.3"><p>{{source}}</p></div></div>
        <div class="credit-handle">${escapeStaticHtml(handle || website || brandName)}</div>
      </div>
    </div>
  </section>`;
}

function buildScrapbookHtml(params: {
  slug: string;
  brandName: string;
  handle: string;
  website: string;
  logoDataUri?: string | null;
  pairing: ScrapbookPairing;
  paper: Paper;
  colours: ScrapbookColours;
}): string {
  const { slug, brandName, handle, website, logoDataUri, pairing, paper, colours } = params;
  const safeHandle = escapeStaticHtml(handle || brandName);
  const typeShowCss = SLIDE_TYPES.map((t) => `[data-type="${t}"] .layout--${t}{display:block}`).join("\n");
  const titleCase = pairing.titleCaps ? "uppercase" : "none";
  const torn = tornEdges(colours.strip);
  // Grain darkens a light paper, and it lightens a dark paper, as on real card.
  const grainBlend = relativeLuminance(colours.paper) < 0.25 ? "overlay" : "multiply";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeStaticHtml(slug)}</title>
<style>
:root{
  --paper:${colours.paper};
  --hand:${colours.hand};
  --marker:${colours.marker};
  --marker-soft:color-mix(in srgb,${colours.marker} 38%,transparent);
  --label:${colours.label};
  --label-ink:${colours.labelInk};
  --tape:${colours.tape};
  --tape-ink:${colours.tapeInk};
  --strip:${colours.strip};
  --strip-ink:${colours.stripInk};
  --sheet:${SHEET};
  --pen:${PEN};
  --type-ink:${TYPE_INK};
  --rule:#A9C6E4;
  --margin:#E39A9A;
  --print:#FBFAF6;
  --font-title:${JSON.stringify(pairing.displayFamily)},sans-serif;
  --font-hand:${JSON.stringify(HAND_FACE.family)},cursive;
  --font-type:${JSON.stringify(TYPE_FACE.family)},monospace;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden}
body{
  background:var(--paper);
  color:var(--hand);
  font-family:var(--font-type);
  font-weight:400;
  -webkit-font-smoothing:antialiased;
}
.slide{
  position:relative;
  width:1080px;
  height:1350px;
  overflow:hidden;
  background:var(--paper);
}
.layout{
  display:none;
  position:absolute;
  inset:0;
}
${typeShowCss}

/* The paper: its fibres or its grid, a soft dark edge, and grain. */
.paper-tone,
.paper-grain{
  position:absolute;
  inset:0;
  pointer-events:none;
}
.paper-tone{
  background:${paperToneCss(paper.pattern)};
}
.paper-grain{
  background-image:url("${noiseTileDataUri()}");
  background-size:220px 220px;
  opacity:${paper.grain};
  mix-blend-mode:${grainBlend};
}

/* Auto-fit contract: a bounded height, one child, unitless line-height. Each box measures its line boxes. */
.fit{
  position:absolute;
  display:flex;
  flex-direction:column;
  justify-content:center;
  align-items:stretch;
  overflow:clip;
  overflow-clip-margin:28px;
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

/* The titles on strips of torn paper. Each line of text gets its own strip with torn edges. */
.fit--strip{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  letter-spacing:${pairing.titleTracking}em;
  text-transform:${titleCase};
  color:var(--strip-ink);
  text-align:left;
}
.fit--strip > *{
  filter:drop-shadow(0 6px 7px rgba(30,18,4,0.3));
}
.strip{
  padding:0.03em 0.3em 0.05em;
  background:
    url("${torn.top}") left top/2.2em 0.2em repeat-x,
    url("${torn.bottom}") left bottom/2.2em 0.2em repeat-x,
    linear-gradient(var(--strip),var(--strip)) left 0.19em/100% calc(100% - 0.38em) no-repeat;
  -webkit-box-decoration-break:clone;
  box-decoration-break:clone;
}
/* The speaker of a quote: typed on a small strip, after a dash. */
.fit--speaker{
  font-family:var(--font-type);
  letter-spacing:0;
  text-transform:none;
  text-align:right;
}
.fit--speaker .strip::before{
  content:"— ";
}

/* Hand-written notes: in the ink of the paper, or in blue pen on a white sheet. */
.fit--hand{
  font-family:var(--font-hand);
  font-weight:${HAND_FACE.weight};
  color:var(--hand);
  text-align:left;
}
.fit--pen{
  color:var(--pen);
}
.fit--heading{
  justify-content:flex-end;
}
.fit--tag{
  text-align:center;
}
/* The loop needs room above and below the word, so the tag box has a line height of 1.6 and the loop 1.1. */
.circled{
  display:inline-block;
  line-height:1.1;
  padding:0.2em 0.6em 0.28em;
  background:url("${markerLoop(colours.marker)}") center/100% 100% no-repeat;
}
.hl{
  padding:0 0.08em;
  background:linear-gradient(transparent 58%,var(--marker-soft) 58% 92%,transparent 92%);
  -webkit-box-decoration-break:clone;
  box-decoration-break:clone;
}

/* Typed notes and hand notes on lines: the box draws one line under each line of text. */
.fit--typed{
  font-family:var(--font-type);
  color:var(--type-ink);
  text-align:left;
}
.fit--lined{
  justify-content:flex-start;
  background-image:linear-gradient(to bottom,transparent calc(100% - 2px),var(--rule) calc(100% - 2px));
  background-repeat:repeat;
}

/* The checklist: hand-drawn boxes with a tick in marker, on a sticky note. */
.fit--check{
  font-family:var(--font-hand);
  font-weight:${HAND_FACE.weight};
  color:var(--tape-ink);
  text-align:left;
}
.check{
  position:absolute;
  left:56px;
  width:84px;
  height:84px;
}
.checkbox{
  display:block;
  width:100%;
  height:100%;
  overflow:visible;
  fill:none;
  stroke-linecap:round;
  stroke-linejoin:round;
}
.checkbox-box{
  stroke:var(--tape-ink);
  stroke-width:6;
}
.checkbox-tick{
  stroke:var(--marker);
  stroke-width:12;
}

/* The label of the action, from a label maker: raised letters on a glossy strip. */
.fit--label{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  text-transform:uppercase;
  letter-spacing:0.12em;
  text-align:left;
}
.label{
  padding:0.14em 0.5em 0.18em;
  border-radius:0.1em;
  background:linear-gradient(180deg,rgba(255,255,255,0.16),rgba(255,255,255,0) 45%,rgba(0,0,0,0.12)),var(--label);
  color:var(--label-ink);
  box-shadow:0 6px 10px rgba(0,0,0,0.25);
  text-shadow:0 -1px 0 rgba(0,0,0,0.3),0 1px 0 rgba(255,255,255,0.25);
}

/* Printed photos with a white border. An empty photo of the pile (a 1x1 GIF) hides. */
.print{
  position:absolute;
  padding:20px;
  background:var(--print);
  box-shadow:0 22px 34px rgba(40,24,6,0.36),0 3px 6px rgba(0,0,0,0.22);
}
.print--polaroid{
  padding-bottom:92px;
}
.print img{
  display:block;
  width:100%;
  height:100%;
  object-fit:cover;
  object-position:50% 35%;
}
.print:has(img[src^="data:image/gif"]){
  display:none;
}

/* A strip of washi tape: see-through colour, fine stripes and torn ends. */
.tape{
  position:absolute;
  height:56px;
  background:
    repeating-linear-gradient(90deg,rgba(255,255,255,0.16) 0 5px,rgba(255,255,255,0) 5px 13px),
    color-mix(in srgb,var(--tape) 80%,transparent);
  clip-path:polygon(2% 0,98% 0,100% 12%,97% 25%,100% 38%,97% 50%,100% 63%,97% 75%,100% 88%,98% 100%,2% 100%,0 88%,3% 75%,0 63%,3% 50%,0 38%,3% 25%,0 12%);
}

/* Doodles in pen or in marker. */
.doodle{
  position:absolute;
  overflow:visible;
  fill:none;
  stroke:var(--hand);
  stroke-width:6;
  stroke-linecap:round;
  stroke-linejoin:round;
}
.doodle--marker{
  stroke:var(--marker);
  stroke-width:8;
}

/* White sheets: the typed notes, the page of notes and the index card. */
.sheet,
.page,
.card{
  position:absolute;
  background:var(--sheet);
  box-shadow:0 16px 26px rgba(40,24,6,0.3),0 2px 4px rgba(0,0,0,0.18);
}
/* The red margin of a page of notes, and its punched holes. */
.page::before{
  content:"";
  position:absolute;
  top:0;
  bottom:0;
  left:110px;
  width:3px;
  background:var(--margin);
}
.hole{
  position:absolute;
  left:34px;
  width:44px;
  height:44px;
  border-radius:50%;
  background:var(--paper);
  box-shadow:inset 0 3px 5px rgba(0,0,0,0.35);
}
/* The red line at the top of an index card. */
.card::before{
  content:"";
  position:absolute;
  left:0;
  right:0;
  top:104px;
  height:3px;
  background:var(--margin);
}
.quote-mark{
  position:absolute;
  left:56px;
  top:40px;
  height:300px;
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:360px;
  line-height:1;
  color:var(--marker);
}

/* A sticky note in the tape colour, with a soft curl at its foot. */
.sticky{
  position:absolute;
  background:var(--tape);
  box-shadow:0 20px 28px rgba(40,24,6,0.32),0 2px 4px rgba(0,0,0,0.2);
}
.sticky::after{
  content:"";
  position:absolute;
  inset:0;
  pointer-events:none;
  background:linear-gradient(170deg,rgba(255,255,255,0.18),rgba(255,255,255,0) 40%,rgba(0,0,0,0.08) 100%);
}

/* A rubber stamp in marker with the number of the slide. */
.stamp{
  position:absolute;
  left:800px;
  top:96px;
  width:210px;
  height:210px;
  border-radius:50%;
  border:7px solid var(--marker);
  box-shadow:inset 0 0 0 6px var(--paper),inset 0 0 0 10px var(--marker);
  display:flex;
  flex-direction:column;
  align-items:center;
  justify-content:center;
  color:var(--marker);
  transform:rotate(-14deg);
  opacity:0.9;
}
.stamp-no{
  font-family:var(--font-type);
  font-size:30px;
  line-height:1;
}
.stamp-num{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:84px;
  line-height:1;
}

/* The credits of the back cover. */
.credits{
  position:absolute;
  left:56px;
  right:56px;
  bottom:104px;
  display:flex;
  align-items:center;
  gap:30px;
  padding-top:30px;
  border-top:3px dashed color-mix(in srgb,var(--hand) 45%,transparent);
}
.brand-logo,
.brand-tile{
  flex:none;
  width:120px;
  height:120px;
  transform:rotate(-4deg);
  box-shadow:0 10px 16px rgba(40,24,6,0.3);
}
.brand-logo{
  object-fit:contain;
  padding:12px;
  background:var(--print);
}
.brand-tile{
  display:flex;
  align-items:center;
  justify-content:center;
  background:var(--label);
  color:var(--label-ink);
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:46px;
}
.credits-lines{
  flex:1 1 0;
  min-width:0;
  display:flex;
  flex-direction:column;
  gap:6px;
  font-size:26px;
  line-height:1.3;
  color:var(--hand);
}
.credit-name{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:34px;
}
.credit-based{
  display:flex;
  align-items:baseline;
  gap:10px;
}
.credit-role{
  flex:none;
}
.fit--source{
  position:relative;
  flex:1 1 0;
  min-width:0;
  text-align:left;
}

/* The footer: the handle, and a cue for the next slide, typed. */
.foot{
  position:absolute;
  left:56px;
  right:56px;
  bottom:36px;
  display:flex;
  align-items:center;
  gap:24px;
  font-family:var(--font-type);
  font-size:26px;
  line-height:1.2;
  color:var(--hand);
}
.foot-handle{
  flex:1 1 0;
  min-width:0;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.foot-cue{
  flex:none;
  white-space:nowrap;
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
  <i class="paper-tone"></i>
  <i class="paper-grain"></i>
${buildLayoutsHtml({ pairing, brandName, handle, website, logoDataUri })}
  <footer class="foot">
    <span class="foot-handle">${safeHandle}</span>
    <span class="foot-cue"><span class="cue--swipe">swipe →</span><span class="cue--page">{{slide_number}} / {{slide_count}}</span><span class="cue--end">the end</span></span>
  </footer>
</div>
</body>
</html>
`;
}

/**
 * The sample copy of a new style: a talk on how we remember what we learn. The previews of a
 * new style show it with sample photos.
 */
function buildOriginalCopy(input: BrandDirectionInput): CompiledTemplateBundle["originalCopy"] {
  const action = input.website.trim() || input.handle.trim() || `Follow ${input.brandName.trim()}`;
  const slides = [
    {
      slide_index: 1,
      type: "cover",
      headline: "You forget most of what you hear.",
      note: "Notes from a talk on memory",
      art: "portrait: a young woman with curly hair and a yellow cardigan writes in a notebook at a sunny cafe table",
    },
    {
      slide_index: 2,
      type: "taped_photo",
      headline: "Your phone is not a notebook.",
      note: "Guilty. 2,000 screenshots.",
      body: "Saving a post feels like learning. It is not. We remember what we put in our own words.",
      art: "scene: a man on a morning train scrolls through a long grid of screenshots on his phone",
    },
    {
      slide_index: 3,
      type: "notes_page",
      headline: "The one-page rule",
      body: "After a talk, a book or a meeting, write one page by hand. No copying. Only what you can say back in your own words. If it does not fit on one page, you did not get it yet.",
      tag: "own words",
    },
    {
      slide_index: 4,
      type: "quote",
      quote: "You do not remember what you read. You remember what you write.",
      speaker: "A teacher of 30 years",
      art: "portrait: an older woman with short grey hair and round glasses smiles in a classroom full of books",
    },
    {
      slide_index: 5,
      type: "statement",
      statement: "Saving is not learning.",
      note: "I needed to hear this one.",
    },
    {
      slide_index: 6,
      type: "taped_photo",
      headline: "Say it back the next day.",
      note: "This is the part that works.",
      body: "Read your page again the next morning. Then once more on Sunday. Three looks, and it stays.",
      art: "symbol: an open notebook full of hand-written notes next to a cup of coffee on a wooden desk in morning light",
    },
    {
      slide_index: 7,
      type: "checklist",
      headline: "Try it this week",
      step_1: "Pick one talk that you loved",
      step_2: "Write one page from memory",
      step_3: "Read it again on Sunday",
    },
    {
      slide_index: 8,
      type: "back_cover",
      headline: "Write it down.",
      offer: input.brandBrief.trim() || "Pick one thing that you learned today. Put it on paper before you sleep.",
      action_tag: action,
      source: "a talk on how we remember",
    },
  ];
  return { slide_count: slides.length, slides };
}

export function compileScrapbookDirection(
  input: BrandDirectionInput,
  slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
): CompiledTemplateBundle[] {
  const pairing = resolveFontPairing(input.fontPairingId);
  const paper = resolvePaper(input.palettePresetId);
  const colours = resolveColours(input, paper);
  const palette = buildPalette(colours);

  return input.editions.map((edition) => {
    const editionMeta = SCRAPBOOK_META.editions.find((e) => e.key === edition) ?? SCRAPBOOK_META.editions[0]!;
    const slug = slugForEdition(edition, editionMeta.suffix);
    const schema = buildScrapbookSchema({ slug, input, pairing, palette, paper });
    const html = buildScrapbookHtml({
      slug,
      brandName: input.brandName.trim(),
      handle: input.handle.trim(),
      website: input.website.trim(),
      logoDataUri: input.logoDataUri,
      pairing,
      paper,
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
