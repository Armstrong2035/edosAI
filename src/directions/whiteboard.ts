import { CREDIT_RATES } from "../credits/rates.js";
import { normalizeHex, relativeLuminance, solveAccentOnGround, solveAccessibleGround } from "./contrast.js";
import { brandInitials, escapeStaticHtml } from "./html.js";
import { placeStyle, turnAllowance, type Place } from "./place.js";
import { svgDataUri } from "./textures.js";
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
 * The "Whiteboard" Design Direction.
 *
 * Each slide is a board in a classroom: titles in marker, underlines, circled numbers, arrows,
 * sticky notes and quick sketches. The art is the `marker_sketch` mode of generate_slide_art:
 * black marker lines on white. The template turns the white of a sketch into the board and the
 * black into the ink of the board, so the same sketch fits a white board and a black lightboard.
 * The second marker (the brand's first colour) draws the underlines, the circles, the arrows and
 * the notes in code, so its colour is always exact.
 *
 * Two slide types draw a chart in code: a chart with a line that climbs and a line that stays
 * flat, and a T-chart with two columns. The writer gives only the labels, never numbers.
 *
 * The output obeys every rule of TEMPLATE-CONTRACT.md: a fixed 1080x1350 canvas, one layout per
 * slide type, an auto-fit box for each text slot, unitless line heights and local fonts only.
 */

/** A font pairing of Whiteboard: a marker face for the titles and a hand for the notes. */
interface WhiteboardPairing extends FontPairingOption {
  /**
   * The size of the hand against Caveat, from the width of one sentence. The sizes of the
   * layouts are for Caveat, so a line of notes holds the same words with each pairing. Each
   * title face is as wide as Permanent Marker or narrower, so the titles need no scale.
   */
  handScale: number;
}

const CAVEAT = { family: "Caveat", file: "../_fonts/caveat-latin-700-normal.woff2", weight: 700 as const };
const PATRICK_HAND = { family: "Patrick Hand", file: "../_fonts/patrick-hand-latin-400-normal.woff2", weight: 400 as const };

export const WHITEBOARD_FONT_PAIRINGS: WhiteboardPairing[] = [
  {
    id: "marker_caveat",
    label: "Permanent Marker + Caveat",
    note: "Thick marker titles over quick hand notes.",
    displayFamily: "Permanent Marker",
    displayWeight: 400,
    bodyFamily: CAVEAT.family,
    bodyWeight: CAVEAT.weight,
    bodyBoldWeight: CAVEAT.weight,
    handScale: 1,
    fonts: [{ family: "Permanent Marker", file: "../_fonts/permanent-marker-latin-400-normal.woff2", weight: 400 }, CAVEAT],
  },
  {
    id: "kalam",
    label: "Kalam",
    note: "The neat hand of a teacher, in two weights.",
    displayFamily: "Kalam",
    displayWeight: 700,
    bodyFamily: "Kalam",
    bodyWeight: 400,
    bodyBoldWeight: 700,
    handScale: 0.77,
    fonts: [
      { family: "Kalam", file: "../_fonts/kalam-latin-700-normal.woff2", weight: 700 },
      { family: "Kalam", file: "../_fonts/kalam-latin-400-normal.woff2", weight: 400 },
    ],
  },
  {
    id: "gochi_patrick",
    label: "Gochi Hand + Patrick Hand",
    note: "A bold, casual marker hand over a round, clear hand.",
    displayFamily: "Gochi Hand",
    displayWeight: 400,
    bodyFamily: PATRICK_HAND.family,
    bodyWeight: PATRICK_HAND.weight,
    bodyBoldWeight: PATRICK_HAND.weight,
    handScale: 0.95,
    fonts: [{ family: "Gochi Hand", file: "../_fonts/gochi-hand-latin-400-normal.woff2", weight: 400 }, PATRICK_HAND],
  },
];

/**
 * The frame and the face of a board: a white board in a metal rim, a glass board on steel pins,
 * the pad of a flip chart, or a black lightboard on steel pins.
 */
type BoardSurface = "rim" | "glass" | "pad" | "light";

/**
 * A board: the surface of every slide, and the colours on it. `grounds` holds the colour of the
 * board, of the second marker and of the sticky note, in this order, so that the form shows them
 * as the dots of the board.
 */
interface Board extends PalettePreset {
  /** The ink of the first marker: the titles, the notes and the sketches. */
  ink: string;
  surface: BoardSurface;
  /** True for a board with a fine printed grid. */
  grid: boolean;
}

export const WHITEBOARD_BOARDS: Board[] = [
  {
    id: "white_board",
    label: "White Board",
    note: "A white board in a metal frame, a navy marker, a red marker and a yellow sticky note.",
    grounds: ["#FAFAF7", "#D7261E", "#FFE45C"],
    ink: "#1D2B53",
    surface: "rim",
    grid: false,
  },
  {
    id: "grid_board",
    label: "Grid Board",
    note: "A white board with a fine blue grid, a black marker, an orange marker and a mint sticky note.",
    grounds: ["#F6F7F4", "#D9480F", "#9FE3C9"],
    ink: "#1A1C20",
    surface: "rim",
    grid: true,
  },
  {
    id: "glass_board",
    label: "Glass Board",
    note: "A frosted glass board on steel pins, a black marker, a blue marker and a pink sticky note.",
    grounds: ["#E9EFEC", "#1F5FD6", "#FFB3C7"],
    ink: "#15171A",
    surface: "glass",
    grid: false,
  },
  {
    id: "flip_chart",
    label: "Flip Chart",
    note: "A pad of paper on a flip chart, a black marker, a green marker and an orange sticky note.",
    grounds: ["#FBF8F0", "#0F7A45", "#FFB257"],
    ink: "#202329",
    surface: "pad",
    grid: false,
  },
  {
    id: "lightboard",
    label: "Lightboard",
    note: "A black glass board lit from its edges, a white marker that glows, a pink marker and a yellow sticky note.",
    grounds: ["#0C0E11", "#FF5FA2", "#FFE45C"],
    ink: "#F4F6FA",
    surface: "light",
    grid: false,
  },
];

export const WHITEBOARD_META: DesignDirectionMeta = {
  id: "whiteboard",
  name: "Whiteboard",
  tagline: "Marker titles, quick sketches, charts and sticky notes on a board.",
  description:
    "Each slide is a board in a classroom: titles in marker with an underline, quick AI sketches in marker, notes in a second colour with arrows, and sticky notes. It has steps in circled numbers, a chart with two lines, a T-chart, a quote, a circled statement and a back cover.",
  tier: "premium",
  usesImages: true,
  surfaceOptions: false,
  defaultTexture: "none",
  usageNote: "Uses more tokens per carousel, because each sketch slide gets its own AI sketch.",
  colorHint:
    "Pick a board. It sets the board and the ink of the writing and the sketches. Your first colour is the second marker: the underlines, the circles, the arrows and the notes. Edos makes it darker or lighter when it does not read on the board. Your second colour is the sticky note.",
  fontPairings: WHITEBOARD_FONT_PAIRINGS,
  palettePresets: WHITEBOARD_BOARDS,
  editions: [
    {
      key: "whiteboard",
      label: "Whiteboard",
      suffix: "whiteboard",
      summary:
        "8 slide types: a cover, a sketch, steps in circled numbers, a chart with two lines, a T-chart, a quote, a circled statement and a back cover.",
      tokenTier: "premium",
      credits: CREDIT_RATES.premium_carousel,
    },
  ],
};

/**
 * The contrast of the second marker on the board. The marker draws lines and big text only (the
 * notes are at least 40px), and WCAG asks 3:1 for those.
 */
const MARKER_CONTRAST = 3;

/** The steps on the board. */
const STEP_NUMBERS = [1, 2, 3] as const;

/** The slide types, in their usual order in a carousel. */
const SLIDE_TYPES = ["cover", "sketch", "steps", "chart", "versus", "quote", "statement", "back_cover"] as const;

function resolveFontPairing(id?: string): WhiteboardPairing {
  return WHITEBOARD_FONT_PAIRINGS.find((p) => p.id === id) ?? WHITEBOARD_FONT_PAIRINGS[0]!;
}

function resolveBoard(id?: string): Board {
  return WHITEBOARD_BOARDS.find((b) => b.id === id) ?? WHITEBOARD_BOARDS[0]!;
}

/** The colours of a style. Each ink is the colour of the text on its ground. */
interface WhiteboardColours {
  board: string;
  ink: string;
  marker: string;
  sticky: string;
  stickyInk: string;
}

/**
 * The second marker and the sticky note come from the brand's own two colours when it gives
 * them, else from the board. The marker writes on the board, so it must read on the board. The
 * sticky note carries its own text, so its ink is black or white.
 */
function resolveColours(input: BrandDirectionInput, board: Board): WhiteboardColours {
  const [ground, boardMarker, boardSticky] = board.grounds as [string, string, string];
  const own = input.colors.map((c) => normalizeHex(c)).filter((c): c is string => c !== null);
  const sticky = solveAccessibleGround(own[1] ?? boardSticky);
  return {
    board: ground,
    ink: board.ink,
    marker: solveAccentOnGround(own[0] ?? boardMarker, ground, MARKER_CONTRAST),
    sticky: sticky.ground,
    stickyInk: sticky.ink,
  };
}

/** The one swatch of a Whiteboard style. A card is a sticky note. */
function buildPalette(colours: WhiteboardColours): PaletteSwatch[] {
  return [{ ground: colours.board, ink: colours.ink, card_bg: colours.sticky, card_ink: colours.stickyInk, accent: colours.marker }];
}

function buildVoicePrefix(input: BrandDirectionInput): string {
  const brief = input.brandBrief.trim();
  const base = brief ? `Brand: ${input.brandName.trim()} (${brief}). ` : `Brand: ${input.brandName.trim()}. `;
  return (
    base +
    "Write like a good teacher at a whiteboard: plain words, one idea at a time, short sentences, concrete examples and real numbers. Write in sentence case and never in ALL CAPS. Never use hype words (ban Unlock, Elevate, Seamless, Empower, Supercharge, Game-changer)."
  );
}

/** What each kind of sketch shows, for the writer. A board has no mascot. */
const SKETCH_KIND_NOTES = {
  diagram: "shapes, arrows and simple objects that show steps, a cycle, a balance or a growth",
  symbol: "one simple object that stands for the point",
  scene: "one or two stick figures in one clear action, with the props that they use",
  portrait: "the simple face and shoulders of a type of person, never a living, real person",
} as const;

/**
 * The writer's rules for the brief of a marker sketch. generate_slide_art reads the kind. The
 * template draws the colours and the words, so a sketch has neither.
 */
function buildSketchGuidance(): string {
  const kinds = Object.entries(SKETCH_KIND_NOTES).map(([kind, note]) => `${kind} (${note})`);
  return (
    'Start with one kind, a colon, then a 1-sentence sketch brief, for example "diagram: three blocks that climb like stairs, with an arrow up". ' +
    `Kinds: ${kinds.join("; ")}. ` +
    "Draw like a teacher at a board: few lines, one idea, nothing that needs colour or shading. Use diagram or symbol on most slides, and never the same kind on two slides in a row. " +
    "Never ask for text, labels, numbers, colours or a board in the sketch."
  );
}

function buildWhiteboardSchema(params: {
  slug: string;
  input: BrandDirectionInput;
  pairing: WhiteboardPairing;
  palette: PaletteSwatch[];
  board: Board;
}): SlotSchema {
  const { slug, input, pairing, palette, board } = params;
  const voice = buildVoicePrefix(input);

  const stepSlots = STEP_NUMBERS.map((n): [string, SlotDef] => [
    `step_${n}`,
    {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "middle_slides",
      guidance: `Step ${n} on the board: one thing that the reader can do, as a plain action. At most 7 words.`,
    },
  ]);
  const columnSlots = (["left", "right"] as const).flatMap((side): Array<[string, SlotDef]> => [
    [
      `${side}_title`,
      {
        type: "short_text",
        soft_char_limit: 18,
        applies_to: "middle_slides",
        guidance: `The heading of the ${side} column of the T-chart, such as "${side === "left" ? "Cram" : "Drip"}". 1 to 3 words.`,
      },
    ],
    [
      `${side}_body`,
      {
        type: "paragraph",
        soft_char_limit: 90,
        applies_to: "middle_slides",
        guidance: `What the ${side} column says: two or three short sentences or fragments. At most 16 words.`,
      },
    ],
  ]);

  const slots: Record<string, SlotDef> = {
    headline: {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "all_slides",
      guidance: `${voice} The title of the slide, in big marker at the top of the board: the idea in 2 to 7 words, in sentence case.`,
    },
    note: {
      type: "short_text",
      soft_char_limit: 44,
      applies_to: "all_slides",
      guidance:
        'A short note in the second marker, as a teacher writes beside a drawing: an aside, a warning or the topic, such as "This is why cramming fails". At most 8 words.',
    },
    body: {
      type: "paragraph",
      soft_char_limit: 130,
      applies_to: "middle_slides",
      guidance: "The point, written by hand under the sketch: two or three short sentences. At most 24 words.",
    },
    ...Object.fromEntries(stepSlots),
    line_up: {
      type: "short_text",
      soft_char_limit: 28,
      applies_to: "middle_slides",
      guidance: 'The label of the line that climbs on the chart: the path that grows, such as "20 minutes a day". 2 to 5 words.',
    },
    line_flat: {
      type: "short_text",
      soft_char_limit: 30,
      applies_to: "middle_slides",
      guidance: 'The label of the line that stays flat on the chart: the other path, such as "one big weekend a month". 2 to 6 words.',
    },
    axis: {
      type: "short_text",
      soft_char_limit: 16,
      applies_to: "middle_slides",
      guidance: 'The label of the time along the bottom of the chart, such as "months" or "years". 1 or 2 words.',
    },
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
      soft_char_limit: 28,
      applies_to: "middle_slides",
      guidance: 'Who says it, such as "A piano teacher of 40 years". 1 to 5 words.',
    },
    statement: {
      type: "short_text",
      soft_char_limit: 36,
      applies_to: "middle_slides",
      guidance: 'The one claim of the carousel, in at most 6 words, such as "Short and often wins."',
    },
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
      guidance: `2 to 4 words for the sticky note: the exact action or place${input.website ? ` (such as "${input.website}")` : ""}.`,
    },
    source: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "last_slide_only",
      guidance: 'What the carousel is based on, in 2 to 6 words, such as "a talk on learning a skill". It follows the words "Based on".',
    },
    art: {
      type: "image",
      soft_char_limit: 200,
      applies_to: "all_slides",
      guidance: buildSketchGuidance(),
    },
    slide_number: {
      type: "auto",
      applies_to: "all_slides",
    },
  };

  const slideTypes: Record<(typeof SLIDE_TYPES)[number], SlideTypeDef> = {
    cover: {
      slots: ["headline", "note", "art"],
      guidance: "Slide 1 ONLY. The cover: the title in big marker, a sketch, and the topic on a sticky note.",
    },
    sketch: {
      slots: ["headline", "note", "art", "body"],
      guidance:
        "One point: the title, a sketch, a note in the second marker with an arrow to the sketch, and the point written under it. Use it for most middle slides.",
      soft_char_limits: { headline: 34 },
    },
    steps: {
      slots: ["headline", ...STEP_NUMBERS.map((n) => `step_${n}`)],
      guidance: "Three steps on the board, each beside a circled number, with an arrow down to the next. It has no sketch.",
      soft_char_limits: { headline: 34 },
    },
    chart: {
      slots: ["headline", "line_up", "line_flat", "axis"],
      guidance:
        "A chart drawn by hand: over time, one line climbs and one line stays flat. Use it only when the input text compares two paths over time, such as a little each day against a lot at once. It shows no numbers.",
      soft_char_limits: { headline: 34 },
    },
    versus: {
      slots: ["headline", "left_title", "left_body", "right_title", "right_body"],
      guidance: "A T-chart with two columns: two ways, two views, or a before and an after. It has no sketch.",
      soft_char_limits: { headline: 34 },
    },
    quote: {
      slots: ["quote", "speaker", "art"],
      guidance: "The strongest line of the input text, written on the board, with a sketch of a type of person and the speaker on a sticky note.",
    },
    statement: {
      slots: ["statement", "note"],
      guidance:
        "The one claim of the carousel in big marker, circled, with a note under it and no sketch. Use it once, so that the eye rests between sketches.",
    },
    back_cover: {
      slots: ["headline", "offer", "action_tag", "source"],
      guidance:
        "Last slide ONLY. A closing line, the invitation, the action on a sticky note, and what the carousel is based on. It has no sketch.",
      soft_char_limits: { headline: 32 },
    },
  };

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Whiteboard`,
    group: input.brandName.trim(),
    direction: "whiteboard",
    description: `Whiteboard · ${board.label} · ${pairing.displayFamily} · AI marker sketches.`,
    width: 1080,
    height: 1350,
    min_slides: 4,
    max_slides: 9,
    slide_number_pad: 2,
    fonts: pairing.fonts,
    palette,
    visuals: { mode: "marker_sketch" },
    slide_types: slideTypes,
    slots,
  };
}

/**
 * An auto-fit text box. Its height holds `lines` lines of text at the base size, plus `extraEm`
 * for an underline or a loop that the text carries. The font size is the base size times the
 * scale of the hand (`scale`, 1 for a title), so a line holds the same words with each pairing.
 * A turned box gets more height for the turn.
 */
function fitBox(params: {
  slot: string;
  min: number;
  cls: string;
  at: Omit<Place, "height">;
  size: number;
  scale?: number;
  lineHeight: number;
  lines: number;
  extraEm?: number;
  inner?: string;
  parentTurn?: number;
}): string {
  const allowance = turnAllowance(params.at.width, (params.at.turn ?? 0) + (params.parentTurn ?? 0));
  const height = Math.ceil(params.size * (params.lineHeight * params.lines + (params.extraEm ?? 0))) + 1 + allowance;
  const scale = params.scale ?? 1;
  const style = `${placeStyle({ ...params.at, height })};font-size:${Math.round(params.size * scale)}px;line-height:${params.lineHeight}`;
  const inner = params.inner ?? `{{${params.slot}}}`;
  return `<div class="fit ${params.cls}" data-autofit data-fit-measure="lines" data-slot="${params.slot}" data-fit-min="${Math.round(params.min * scale)}" style="${style}"><p>${inner}</p></div>`;
}

/** The underline of a title, in em of the title. fitBox gives the box this much more height. */
const UNDERLINE_EM = 0.24;

/** The room above and below a circled claim for its loop and its sparks, in em: the padding and the margin of `.circled`. */
const STATEMENT_LOOP_EM = 1.34;

/** A title in big marker, with an underline in the second marker under its last line. */
function titleBox(
  pairing: WhiteboardPairing,
  params: { slot: string; at: Omit<Place, "height">; size: number; lines: number; min: number; cls?: string },
): string {
  return fitBox({
    ...params,
    cls: `fit--title fit--underlined${params.cls ? ` ${params.cls}` : ""}`,
    lineHeight: 1.04,
    extraEm: UNDERLINE_EM,
  });
}

/** A note by hand: in the ink of the board, in the second marker, or on a sticky note. */
function handBox(
  pairing: WhiteboardPairing,
  params: {
    slot: string;
    at: Omit<Place, "height">;
    size: number;
    lines: number;
    min: number;
    cls?: string;
    lineHeight?: number;
    inner?: string;
    parentTurn?: number;
  },
): string {
  return fitBox({
    ...params,
    cls: `fit--hand${params.cls ? ` ${params.cls}` : ""}`,
    scale: pairing.handScale,
    lineHeight: params.lineHeight ?? 1.06,
  });
}

/** A marker sketch from the image model. The CSS turns its white into the board and its black into the ink. */
function sketch(place: Place): string {
  return `<div class="sketch" style="${placeStyle(place)}"><img data-image-slot="art" src="{{art}}" alt=""></div>`;
}

/** A sticky note on the board. Its content sits inside it. */
function stickyNote(place: Place, content: string): string {
  return `<div class="sticky" style="${placeStyle(place)}">${content}</div>`;
}

/** The paths of a drawing in marker, and the view that they fill. */
interface MarkerShape {
  view: string;
  paths: string[];
}

/** A drawing in marker: in the second marker, or in the ink of the board. */
function drawing(params: { left: number; top: number; width: number; height: number; shape: MarkerShape; ink?: boolean; turn?: number }): string {
  const turn = params.turn ? `;transform:rotate(${params.turn}deg)` : "";
  const cls = params.ink ? "drawing drawing--ink" : "drawing";
  const paths = params.shape.paths.map((d) => `<path d="${d}"/>`).join("");
  return `<svg class="${cls}" style="left:${params.left}px;top:${params.top}px;width:${params.width}px;height:${params.height}px${turn}" viewBox="${params.shape.view}" aria-hidden="true">${paths}</svg>`;
}

const ARROW_DOWN: MarkerShape = { view: "0 0 60 120", paths: ["M30 6 C 26 40, 34 72, 30 108", "M12 86 L30 112 L48 86"] };
const ARROW_DOWN_LEFT: MarkerShape = { view: "0 0 200 150", paths: ["M190 10 C 160 86, 100 122, 26 118", "M54 94 L24 118 L54 140"] };
const ARROW_LEFT: MarkerShape = { view: "0 0 200 140", paths: ["M188 30 C 150 104, 92 122, 26 106", "M52 82 L24 106 L56 126"] };
const ARROW_UP_RIGHT: MarkerShape = { view: "0 0 140 120", paths: ["M20 112 C 30 70, 70 34, 124 16", "M92 8 L126 14 L106 44"] };
/** The three strokes of `sparksUri`. */
const SPARKS: MarkerShape = { view: "0 0 100 100", paths: ["M34 62 L6 54", "M46 40 L28 12", "M70 30 L74 2"] };

/**
 * The chart of two paths over time, in a view of 912x840: the axes in ink, a line in the second
 * marker that climbs, a line in ink that stays flat, and an arrow across the gap between them.
 */
const CHART_AXES: MarkerShape = {
  view: "0 0 912 840",
  paths: ["M60 790 C 58 560, 62 300, 60 40", "M44 74 L60 38 L78 74", "M50 780 C 300 776, 600 784, 888 778", "M854 760 L890 778 L854 798"],
};
const CHART_FLAT: MarkerShape = { view: "0 0 912 840", paths: ["M84 650 C 300 640, 540 662, 860 636"] };
const CHART_UP: MarkerShape = { view: "0 0 912 840", paths: ["M84 640 C 300 630, 470 560, 600 430 S 790 130, 860 70"] };
const CHART_GAP: MarkerShape = { view: "0 0 912 840", paths: ["M792 210 L792 606", "M776 238 L792 206 L808 238", "M776 578 L792 610 L808 578"] };

/** The T of a T-chart, in a view of 912x840: a bar under the two headings, and a line between the columns. */
const T_CHART: MarkerShape = { view: "0 0 912 840", paths: ["M8 124 C 300 116, 600 130, 904 118", "M456 30 C 452 300, 460 560, 456 830"] };

/** A long swoosh of marker under a title. */
function underlineUri(colour: string): string {
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 40" preserveAspectRatio="none"><path d="M8 26 C 120 12, 260 30, 400 18 C 470 12, 540 16, 592 20" fill="none" stroke="${colour}" stroke-width="9" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`,
  );
}

/** Three short strokes of marker, as a teacher marks a key point. */
function sparksUri(colour: string): string {
  const paths = SPARKS.paths.map((d) => `<path d="${d}"/>`).join("");
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SPARKS.view}"><g fill="none" stroke="${colour}" stroke-width="8" stroke-linecap="round">${paths}</g></svg>`,
  );
}

/** A loop of marker around a word or a number, as a teacher circles it by hand. */
function loopUri(colour: string, strokeWidth: number): string {
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 160" preserveAspectRatio="none"><path d="M60 22 C 150 0, 268 10, 290 70 C 308 128, 180 156, 80 148 C 12 140, 0 80, 40 44 C 80 12, 170 8, 230 20" fill="none" stroke="${colour}" stroke-width="${strokeWidth}" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`,
  );
}

/** The frame of each surface: a metal rim with corners, a glass edge with pins, the clamp of a pad, or a lit edge with pins. */
function surfaceHtml(surface: BoardSurface): string {
  const pins = '<i class="pin" style="left:24px;top:24px"></i><i class="pin" style="right:24px;top:24px"></i><i class="pin" style="left:24px;bottom:24px"></i><i class="pin" style="right:24px;bottom:24px"></i>';
  if (surface === "rim") {
    return '<i class="rim"></i><i class="corner" style="left:0;top:0"></i><i class="corner" style="right:0;top:0"></i><i class="corner" style="left:0;bottom:0"></i><i class="corner" style="right:0;bottom:0"></i>';
  }
  if (surface === "glass") return `<i class="glass-edge"></i>${pins}`;
  if (surface === "pad") return '<i class="clamp"><i class="knob" style="left:200px"></i><i class="knob" style="right:200px"></i></i><i class="perforation"></i>';
  return `<i class="light-edge"></i>${pins}`;
}

/** The texture of the face of a board: the marks of old writing, a printed grid, the grain of paper or a reflection. */
function boardToneCss(board: Board, dark: boolean): string {
  const smudge = dark ? "rgba(255,255,255,0.035)" : "rgba(110,120,140,0.06)";
  const ghosts = [
    `radial-gradient(ellipse 260px 90px at 76% 18%,${smudge},transparent 70%)`,
    `radial-gradient(ellipse 320px 110px at 22% 74%,${smudge},transparent 70%)`,
    `radial-gradient(ellipse 200px 80px at 64% 88%,${smudge},transparent 70%)`,
  ];
  const layers: string[] = board.surface === "pad" ? [] : [...ghosts];
  if (board.grid) {
    const line = "rgba(70,120,210,0.14)";
    layers.push(`linear-gradient(${line} 2px,transparent 2px) 0 0/54px 54px`, `linear-gradient(90deg,${line} 2px,transparent 2px) 0 0/54px 54px`);
  }
  if (board.surface === "glass") {
    layers.push("linear-gradient(115deg,rgba(255,255,255,0) 30%,rgba(255,255,255,0.45) 37%,rgba(255,255,255,0) 45%)");
  }
  if (board.surface === "pad") {
    layers.push("linear-gradient(90deg,rgba(0,0,0,0.05),rgba(0,0,0,0) 4%,rgba(0,0,0,0) 96%,rgba(0,0,0,0.05))");
  }
  if (board.surface === "light") {
    layers.push("radial-gradient(ellipse 900px 520px at 50% 0%,rgba(140,170,255,0.10),transparent 70%)");
  }
  return layers.length ? layers.join(",") : "none";
}

function buildLayoutsHtml(params: { pairing: WhiteboardPairing; brandName: string; handle: string; website: string; logoDataUri?: string | null }): string {
  const { pairing, brandName, handle, website, logoDataUri } = params;
  const safeLogo = logoDataUri && logoDataUri.startsWith("data:image/") ? escapeStaticHtml(logoDataUri) : null;
  const brandMark = safeLogo
    ? `<img class="brand-logo" src="${safeLogo}" alt="">`
    : `<div class="brand-tile">${escapeStaticHtml(brandInitials(brandName, "WB"))}</div>`;
  const steps = STEP_NUMBERS.map((n, i) => {
    const top = 370 + i * 290;
    const arrow = i < STEP_NUMBERS.length - 1 ? drawing({ left: 128, top: top + 150, width: 60, height: 124, shape: ARROW_DOWN }) : "";
    return `<div class="num" style="top:${top}px">${n}</div>
    ${handBox(pairing, { slot: `step_${n}`, at: { left: 270, top: top - 8, width: 726 }, size: 76, lines: 2, min: 44 })}
    ${arrow}`;
  }).join("\n    ");

  return `
  <!-- cover: Slide 1. The title in big marker, a sketch, and the topic on a sticky note with an arrow -->
  <section class="layout layout--cover">
    ${titleBox(pairing, { slot: "headline", at: { left: 84, top: 96, width: 912 }, size: 118, lines: 3, min: 64 })}
    ${sketch({ left: 84, top: 530, width: 600, height: 660 })}
    ${stickyNote({ left: 676, top: 560, width: 340, height: 340, turn: 4 }, handBox(pairing, { slot: "note", at: { left: 28, top: 28, width: 284 }, size: 60, lines: 4, min: 36, cls: "fit--on-sticky", parentTurn: 4 }))}
    ${drawing({ left: 630, top: 930, width: 200, height: 150, shape: ARROW_DOWN_LEFT })}
  </section>

  <!-- sketch: the title, a sketch, a note in the second marker with an arrow to the sketch, and the point -->
  <section class="layout layout--sketch">
    ${titleBox(pairing, { slot: "headline", at: { left: 84, top: 96, width: 912 }, size: 100, lines: 2, min: 58 })}
    ${sketch({ left: 84, top: 340, width: 580, height: 560 })}
    ${handBox(pairing, { slot: "note", at: { left: 680, top: 400, width: 330, turn: -4 }, size: 66, lines: 3, min: 42, cls: "fit--marker" })}
    ${drawing({ left: 590, top: 670, width: 200, height: 150, shape: ARROW_DOWN_LEFT })}
    ${handBox(pairing, { slot: "body", at: { left: 84, top: 930, width: 912 }, size: 68, lines: 4, min: 40, lineHeight: 1.1 })}
  </section>

  <!-- steps: three steps beside circled numbers, with an arrow down to the next -->
  <section class="layout layout--steps">
    ${titleBox(pairing, { slot: "headline", at: { left: 84, top: 96, width: 912 }, size: 100, lines: 2, min: 58 })}
    ${steps}
  </section>

  <!-- chart: a line in the second marker that climbs, a line in ink that stays flat, and their labels -->
  <section class="layout layout--chart">
    ${titleBox(pairing, { slot: "headline", at: { left: 84, top: 96, width: 912 }, size: 96, lines: 2, min: 56 })}
    ${drawing({ left: 84, top: 360, width: 912, height: 840, shape: CHART_AXES, ink: true })}
    ${drawing({ left: 84, top: 360, width: 912, height: 840, shape: CHART_FLAT, ink: true })}
    ${drawing({ left: 84, top: 360, width: 912, height: 840, shape: CHART_UP })}
    ${drawing({ left: 84, top: 360, width: 912, height: 840, shape: CHART_GAP })}
    ${handBox(pairing, { slot: "line_up", at: { left: 184, top: 396, width: 460 }, size: 68, lines: 2, min: 42, cls: "fit--marker fit--right" })}
    ${handBox(pairing, { slot: "line_flat", at: { left: 384, top: 1028, width: 560 }, size: 60, lines: 1, min: 38, cls: "fit--right" })}
    ${handBox(pairing, { slot: "axis", at: { left: 624, top: 1146, width: 350 }, size: 54, lines: 1, min: 34, cls: "fit--right" })}
  </section>

  <!-- versus: a T-chart with a heading and a note in each column -->
  <section class="layout layout--versus">
    ${titleBox(pairing, { slot: "headline", at: { left: 84, top: 96, width: 912 }, size: 96, lines: 2, min: 56 })}
    ${drawing({ left: 84, top: 360, width: 912, height: 840, shape: T_CHART, ink: true })}
    ${fitBox({ slot: "left_title", min: 44, cls: "fit--title fit--center", at: { left: 84, top: 376, width: 420 }, size: 76, lineHeight: 1.1, lines: 1 })}
    ${fitBox({ slot: "right_title", min: 44, cls: "fit--title fit--center fit--marker", at: { left: 576, top: 376, width: 420 }, size: 76, lineHeight: 1.1, lines: 1 })}
    ${handBox(pairing, { slot: "left_body", at: { left: 84, top: 530, width: 420 }, size: 66, lines: 7, min: 38, lineHeight: 1.12, cls: "fit--top" })}
    ${handBox(pairing, { slot: "right_body", at: { left: 576, top: 530, width: 420 }, size: 66, lines: 7, min: 38, lineHeight: 1.12, cls: "fit--top" })}
  </section>

  <!-- quote: a big quote mark, a sketch of a type of person, the quote by hand, and the speaker on a sticky note -->
  <section class="layout layout--quote">
    <span class="quote-mark" aria-hidden="true">&ldquo;</span>
    ${sketch({ left: 600, top: 70, width: 400, height: 400 })}
    ${handBox(pairing, { slot: "quote", at: { left: 84, top: 480, width: 912 }, size: 100, lines: 5, min: 52, lineHeight: 1.06 })}
    ${stickyNote({ left: 520, top: 1040, width: 470, height: 190, turn: -3 }, handBox(pairing, { slot: "speaker", at: { left: 30, top: 26, width: 410 }, size: 54, lines: 2, min: 34, cls: "fit--on-sticky fit--speaker", parentTurn: -3 }))}
  </section>

  <!-- statement: the claim in big marker, circled, and a note in the second marker with an arrow up to it -->
  <section class="layout layout--statement">
    ${fitBox({ slot: "statement", min: 64, cls: "fit--title fit--center fit--claim", at: { left: 90, top: 290, width: 900 }, size: 132, lineHeight: 1.06, lines: 3, extraEm: STATEMENT_LOOP_EM, inner: '<span class="circled">{{statement}}</span>' })}
    ${drawing({ left: 120, top: 900, width: 140, height: 120, shape: ARROW_UP_RIGHT })}
    ${handBox(pairing, { slot: "note", at: { left: 270, top: 940, width: 700 }, size: 70, lines: 2, min: 44, cls: "fit--marker" })}
  </section>

  <!-- back_cover: the closing title, the invitation, the action on a sticky note, and the credits -->
  <section class="layout layout--back_cover">
    ${titleBox(pairing, { slot: "headline", at: { left: 84, top: 96, width: 912 }, size: 104, lines: 3, min: 58 })}
    ${handBox(pairing, { slot: "offer", at: { left: 84, top: 490, width: 912 }, size: 68, lines: 3, min: 40, lineHeight: 1.1 })}
    ${stickyNote({ left: 84, top: 740, width: 620, height: 220, turn: -2.5 }, fitBox({ slot: "action_tag", min: 32, cls: "fit--title fit--on-sticky", at: { left: 32, top: 36, width: 556 }, size: 58, lineHeight: 1.08, lines: 2, parentTurn: -2.5 }))}
    ${drawing({ left: 740, top: 770, width: 200, height: 140, shape: ARROW_LEFT })}
    <div class="credits">
      ${brandMark}
      <div class="credits-lines">
        <div class="credit-name">${escapeStaticHtml(brandName)}</div>
        <div class="credit-based"><span class="credit-role">Based on</span><div class="fit fit--source" data-autofit data-fit-measure="lines" data-slot="source" data-fit-min="${Math.round(26 * pairing.handScale)}" style="height:50px;font-size:${Math.round(42 * pairing.handScale)}px;line-height:1.15"><p>{{source}}</p></div></div>
        <div class="credit-handle">${escapeStaticHtml(handle || website || brandName)}</div>
      </div>
    </div>
  </section>`;
}

/**
 * The CSS that turns a marker sketch into marker on the board. Inside the group of the sketch,
 * the ink in screen mode makes the black lines ink and leaves the white white. The group then
 * multiplies onto a light board, where white is no change. On a dark board, the sketch first
 * inverts, so the steps swap: multiply for the ink, and screen onto the board.
 */
function sketchCss(dark: boolean): string {
  const groupBlend = dark ? "screen" : "multiply";
  const groupGround = dark ? "#000000" : "#FFFFFF";
  const inkBlend = dark ? "multiply" : "screen";
  const invert = dark ? " invert(1)" : "";
  return `.sketch{
  position:absolute;
  background:${groupGround};
  mix-blend-mode:${groupBlend};
}
.sketch img{
  display:block;
  width:100%;
  height:100%;
  object-fit:contain;
  filter:grayscale(1) contrast(1.5)${invert};
}
.sketch::after{
  content:"";
  position:absolute;
  inset:0;
  background:var(--ink);
  mix-blend-mode:${inkBlend};
}`;
}

/** The marker on a lightboard glows. The text and the drawings get a soft light of their own colour. */
const GLOW_CSS = `.fit--title,
.fit--hand,
.quote-mark,
.num{
  text-shadow:0 0 16px color-mix(in srgb,currentColor 55%,transparent);
}
.fit--on-sticky,
.sticky .fit{
  text-shadow:none;
}
.drawing,
.fit--underlined > p::after,
.circled,
.num{
  filter:drop-shadow(0 0 6px color-mix(in srgb,var(--marker) 60%,transparent));
}
.drawing--ink{
  filter:drop-shadow(0 0 6px color-mix(in srgb,var(--ink) 45%,transparent));
}`;

function buildWhiteboardHtml(params: {
  slug: string;
  brandName: string;
  handle: string;
  website: string;
  logoDataUri?: string | null;
  pairing: WhiteboardPairing;
  board: Board;
  colours: WhiteboardColours;
}): string {
  const { slug, brandName, handle, website, logoDataUri, pairing, board, colours } = params;
  const safeHandle = escapeStaticHtml(handle || brandName);
  const typeShowCss = SLIDE_TYPES.map((t) => `[data-type="${t}"] .layout--${t}{display:block}`).join("\n");
  const dark = relativeLuminance(colours.board) < 0.25;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeStaticHtml(slug)}</title>
<style>
:root{
  --board:${colours.board};
  --ink:${colours.ink};
  --marker:${colours.marker};
  --sticky:${colours.sticky};
  --sticky-ink:${colours.stickyInk};
  --font-title:${JSON.stringify(pairing.displayFamily)},cursive;
  --font-hand:${JSON.stringify(pairing.bodyFamily)},cursive;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden}
body{
  background:var(--board);
  color:var(--ink);
  font-family:var(--font-hand);
  font-weight:${pairing.bodyWeight};
  -webkit-font-smoothing:antialiased;
}
.slide{
  position:relative;
  width:1080px;
  height:1350px;
  overflow:hidden;
  background:var(--board);
}
.layout{
  display:none;
  position:absolute;
  inset:0;
}
${typeShowCss}

/* The face of the board: the marks of old writing, a grid, a reflection or a lit edge. */
.board-tone{
  position:absolute;
  inset:0;
  pointer-events:none;
  background:${boardToneCss(board, dark)};
}

/* A white board: a rim of brushed metal with plastic corners. */
.rim{
  position:absolute;
  inset:0;
  border:24px solid #B8BEC6;
  border-image:linear-gradient(145deg,#E6E9EC,#A7AEB7 35%,#EEF0F2 55%,#9AA1AA) 1;
  box-shadow:inset 0 0 0 2px #8D949C,inset 0 8px 16px rgba(0,0,0,0.10);
}
.corner{
  position:absolute;
  width:54px;
  height:54px;
  border-radius:10px;
  background:linear-gradient(145deg,#5B6068,#33373D);
  box-shadow:0 2px 4px rgba(0,0,0,0.3);
}

/* A glass board: a bright edge, a soft green depth, and steel pins at the corners. */
.glass-edge{
  position:absolute;
  inset:0;
  box-shadow:inset 0 0 0 3px rgba(255,255,255,0.9),inset 0 0 0 14px rgba(150,178,170,0.28),inset 0 0 70px rgba(110,145,135,0.20);
}
.pin{
  position:absolute;
  width:34px;
  height:34px;
  border-radius:50%;
  background:radial-gradient(circle at 35% 35%,#FFFFFF,#C9CFD4 45%,#7F878F 100%);
  box-shadow:0 4px 8px rgba(0,0,0,0.3);
}

/* A flip chart: the clamp at the top of the pad, and the tear line of the sheet. */
.clamp{
  position:absolute;
  left:0;
  right:0;
  top:0;
  height:66px;
  background:linear-gradient(#3C4047,#22252A);
  box-shadow:0 6px 12px rgba(0,0,0,0.28);
}
.knob{
  position:absolute;
  top:15px;
  width:36px;
  height:36px;
  border-radius:50%;
  background:radial-gradient(circle at 35% 35%,#8A9099,#2B2E33);
}
.perforation{
  position:absolute;
  left:0;
  right:0;
  top:76px;
  border-top:3px dotted rgba(60,60,60,0.22);
}

/* A lightboard: an edge lit in cold light. */
.light-edge{
  position:absolute;
  inset:0;
  box-shadow:inset 0 0 0 2px rgba(180,200,255,0.20),inset 0 0 90px rgba(120,150,255,0.12);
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
  text-align:left;
}
.fit > *{
  margin:0;
  font-size:1em;
  font-weight:inherit;
  line-height:inherit;
  letter-spacing:inherit;
  white-space:pre-line;
  /* Lines of near-equal length, never one word alone on the last line. Balance keeps the count
     of lines, so auto-fit measures the same height. It comes after white-space, which resets the wrap mode. */
  text-wrap:balance;
}
.fit--title{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  color:var(--ink);
  justify-content:flex-start;
}
/* The underline of a title sits under its last line, so it is part of the text that auto-fit measures. */
.fit--underlined > p::after{
  content:"";
  display:block;
  width:min(100%,6.2em);
  height:0.2em;
  margin-top:0.04em;
  background:url("${underlineUri(colours.marker)}") left center/100% 100% no-repeat;
}
.fit--hand{
  font-family:var(--font-hand);
  font-weight:${pairing.bodyWeight};
  color:var(--ink);
}
.fit--marker{
  color:var(--marker);
}
.fit--on-sticky{
  color:var(--sticky-ink);
}
.fit--center{
  text-align:center;
}
.fit--right{
  text-align:right;
}
.fit--top{
  justify-content:flex-start;
}
.fit--speaker > p::before{
  content:"— ";
}
/* A claim circled in the second marker, with three strokes at two corners. The strokes sit in the
   margin of the loop, inside the box, so auto-fit does not see an overflow. The statement box has
   STATEMENT_LOOP_EM more height for the padding and the margin. */
.fit--claim{
  justify-content:center;
}
.circled{
  display:inline-block;
  position:relative;
  margin:0.22em;
  padding:0.42em 0.8em 0.48em;
  background:url("${loopUri(colours.marker, 11)}") center/100% 100% no-repeat;
}
.circled::before,
.circled::after{
  content:"";
  position:absolute;
  width:0.56em;
  height:0.56em;
  background:url("${sparksUri(colours.marker)}") center/contain no-repeat;
}
.circled::before{
  left:-0.22em;
  top:-0.22em;
}
.circled::after{
  right:-0.22em;
  bottom:-0.22em;
  transform:rotate(180deg);
}

/* Drawings in marker: arrows, the chart and the T-chart. */
.drawing{
  position:absolute;
  overflow:visible;
  fill:none;
  stroke:var(--marker);
  stroke-width:9;
  stroke-linecap:round;
  stroke-linejoin:round;
}
.drawing--ink{
  stroke:var(--ink);
  stroke-width:8;
}

/* The steps: a number circled in the second marker. */
.num{
  position:absolute;
  left:70px;
  width:170px;
  height:140px;
  display:flex;
  align-items:center;
  justify-content:center;
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:84px;
  line-height:1;
  color:var(--ink);
  background:url("${loopUri(colours.marker, 9)}") center/100% 100% no-repeat;
}

/* The marker sketches. */
${sketchCss(dark)}

/* A sticky note: a band of glue at the top, and a soft curl at its foot. */
.sticky{
  position:absolute;
  background:var(--sticky);
  box-shadow:0 18px 24px rgba(0,0,0,0.22),0 2px 4px rgba(0,0,0,0.15);
}
.sticky::before,
.sticky::after{
  content:"";
  position:absolute;
  pointer-events:none;
}
.sticky::before{
  left:0;
  right:0;
  top:0;
  height:22%;
  background:linear-gradient(rgba(0,0,0,0.06),rgba(0,0,0,0));
}
.sticky::after{
  inset:0;
  background:linear-gradient(170deg,rgba(255,255,255,0.16),rgba(255,255,255,0) 40%,rgba(0,0,0,0.08) 100%);
}

.quote-mark{
  position:absolute;
  left:70px;
  top:40px;
  height:320px;
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:320px;
  line-height:1;
  color:var(--marker);
}

/* The credits of the back cover. */
.credits{
  position:absolute;
  left:84px;
  right:84px;
  bottom:110px;
  display:flex;
  align-items:center;
  gap:30px;
  padding-top:30px;
  border-top:3px dashed color-mix(in srgb,var(--ink) 40%,transparent);
}
.brand-logo,
.brand-tile{
  flex:none;
  width:150px;
  height:150px;
}
.brand-logo{
  object-fit:contain;
  padding:14px;
  background:#FFFFFF;
  box-shadow:0 10px 16px rgba(0,0,0,0.22);
  transform:rotate(-3deg);
}
.brand-tile{
  display:flex;
  align-items:center;
  justify-content:center;
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:54px;
  color:var(--ink);
  background:url("${loopUri(colours.marker, 8)}") center/100% 100% no-repeat;
}
.credits-lines{
  flex:1 1 0;
  min-width:0;
  display:flex;
  flex-direction:column;
  gap:4px;
  font-size:${Math.round(42 * pairing.handScale)}px;
  line-height:1.2;
  color:var(--ink);
}
.credit-name{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:46px;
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
}

/* The footer: the handle, and a cue for the next slide, by hand. */
.foot{
  position:absolute;
  left:84px;
  right:84px;
  bottom:44px;
  display:flex;
  align-items:center;
  gap:24px;
  font-family:var(--font-hand);
  font-weight:${pairing.bodyWeight};
  font-size:${Math.round(42 * pairing.handScale)}px;
  line-height:1.2;
  color:var(--ink);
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
${dark ? `\n/* The lightboard. */\n${GLOW_CSS}` : ""}
</style>
</head>
<body data-role="{{slide_role}}" data-type="{{slide_type}}" data-palette="{{slide_palette}}">
<div class="slide">
  <i class="board-tone"></i>
  ${surfaceHtml(board.surface)}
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
 * The sample copy of a new style: a talk on how to learn a skill in short sessions. The previews
 * of a new style show it with sample sketches.
 */
function buildOriginalCopy(input: BrandDirectionInput): CompiledTemplateBundle["originalCopy"] {
  const action = input.website.trim() || input.handle.trim() || `Follow ${input.brandName.trim()}`;
  const slides = [
    {
      slide_index: 1,
      type: "cover",
      headline: "Twenty minutes beats a whole weekend.",
      note: "Notes from a talk on learning a skill",
      art: "scene: a stick figure sits on a chair and plays a guitar, with a small kitchen timer on the floor beside it",
    },
    {
      slide_index: 2,
      type: "sketch",
      headline: "Skill grows while you sleep.",
      note: "This is why cramming fails",
      body: "Each short session gets its own night of sleep to settle in. One long session gets only one night.",
      art: "diagram: a row of five small blocks that climb like stairs, with a crescent moon over each block and an arrow up",
    },
    {
      slide_index: 3,
      type: "chart",
      headline: "A little each day pulls away",
      line_up: "20 minutes a day",
      line_flat: "one big weekend a month",
      axis: "months",
    },
    {
      slide_index: 4,
      type: "versus",
      headline: "Two ways to practise",
      left_title: "Cram",
      left_body: "Four hours on a Saturday. Tired by hour two. Most of it is gone by Monday.",
      right_title: "Drip",
      right_body: "Twenty minutes each morning. Fresh every time. It adds up, and it stays.",
    },
    {
      slide_index: 5,
      type: "sketch",
      headline: "Stop before you are tired.",
      note: "Leave a little for tomorrow",
      body: "End each session while it still feels easy. Then you want to come back the next day.",
      art: "symbol: a round kitchen timer with a bell on top",
    },
    {
      slide_index: 6,
      type: "quote",
      quote: "You do not need more time. You need a smaller start.",
      speaker: "A piano teacher of 40 years",
      art: "portrait: an old piano teacher with a short white beard and round glasses smiles",
    },
    {
      slide_index: 7,
      type: "steps",
      headline: "Start tomorrow",
      step_1: "Pick one skill and one time",
      step_2: "Set a timer for 20 minutes",
      step_3: "Stop when it rings",
    },
    {
      slide_index: 8,
      type: "statement",
      statement: "Short and often wins.",
      note: "Put this on your fridge.",
    },
    {
      slide_index: 9,
      type: "back_cover",
      headline: "See you in twenty minutes.",
      offer: input.brandBrief.trim() || "Pick your skill tonight. Do the first 20 minutes tomorrow morning.",
      action_tag: action,
      source: "a talk on learning a skill",
    },
  ];
  return { slide_count: slides.length, slides };
}

export function compileWhiteboardDirection(
  input: BrandDirectionInput,
  slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
): CompiledTemplateBundle[] {
  const pairing = resolveFontPairing(input.fontPairingId);
  const board = resolveBoard(input.palettePresetId);
  const colours = resolveColours(input, board);
  const palette = buildPalette(colours);

  return input.editions.map((edition) => {
    const editionMeta = WHITEBOARD_META.editions.find((e) => e.key === edition) ?? WHITEBOARD_META.editions[0]!;
    const slug = slugForEdition(edition, editionMeta.suffix);
    const schema = buildWhiteboardSchema({ slug, input, pairing, palette, board });
    const html = buildWhiteboardHtml({
      slug,
      brandName: input.brandName.trim(),
      handle: input.handle.trim(),
      website: input.website.trim(),
      logoDataUri: input.logoDataUri,
      pairing,
      board,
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
