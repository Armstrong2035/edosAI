import { CREDIT_RATES } from "../credits/rates.js";
import { normalizeHex } from "./contrast.js";
import { brandInitials, escapeStaticHtml } from "./html.js";
import { storyArtGuidance } from "./story.js";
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
 * The "Comic Strip" Design Direction.
 *
 * Each slide is a page of a comic book: thick ink panels on a page of halftone dots, with
 * captions, speech bubbles, bursts and speed lines. The idea plays out as one story with one
 * lead character. The art is the `comic_ink` mode of generate_slide_art: a cutout in comic ink
 * that stands in a panel. The template draws the panels, the dots, the speed lines, the bubbles
 * and the bursts in code, so that the text never sits on a busy picture. Every drawing of a
 * style gets the colours of its ink set (`visuals.look`).
 *
 * The output obeys every rule of TEMPLATE-CONTRACT.md: a fixed 1080x1350 canvas, one layout per
 * slide type, an auto-fit box for each text slot, unitless line heights and local fonts only.
 * A border or a fill of a box sits on an outer box, because auto-fit counts the padding of a fit
 * box as free room. No fit box or parent of a fit box turns, because a turn changes the measured
 * height of the text.
 */

const COMIC_NEUE_FACES = [
  { family: "Comic Neue", file: "../_fonts/comic-neue-latin-400-normal.woff2", weight: 400 as const },
  { family: "Comic Neue", file: "../_fonts/comic-neue-latin-700-normal.woff2", weight: 700 as const },
];

/** A font pairing of Comic Strip: a loud face for the titles and Comic Neue for the lettering. */
interface ComicPairing extends FontPairingOption {
  /** The letter spacing of the titles, in em. */
  titleTracking: number;
}

export const COMIC_FONT_PAIRINGS: ComicPairing[] = [
  {
    id: "bangers_comic_neue",
    label: "Bangers + Comic Neue",
    note: "Classic comic-book titles over hand-lettered speech.",
    displayFamily: "Bangers",
    displayWeight: 400,
    bodyFamily: "Comic Neue",
    bodyWeight: 400,
    bodyBoldWeight: 700,
    titleTracking: 0.03,
    fonts: [{ family: "Bangers", file: "../_fonts/bangers-latin-400-normal.woff2", weight: 400 }, ...COMIC_NEUE_FACES],
  },
  {
    id: "luckiest_comic_neue",
    label: "Luckiest Guy + Comic Neue",
    note: "Round, friendly titles, like a Sunday cartoon.",
    displayFamily: "Luckiest Guy",
    displayWeight: 400,
    bodyFamily: "Comic Neue",
    bodyWeight: 400,
    bodyBoldWeight: 700,
    titleTracking: 0.02,
    fonts: [{ family: "Luckiest Guy", file: "../_fonts/luckiest-guy-latin-400-normal.woff2", weight: 400 }, ...COMIC_NEUE_FACES],
  },
  {
    id: "archivo_comic_neue",
    label: "Archivo Black + Comic Neue",
    note: "Heavy, modern titles, like a graphic novel.",
    displayFamily: "Archivo Black",
    displayWeight: 400,
    bodyFamily: "Comic Neue",
    bodyWeight: 400,
    bodyBoldWeight: 700,
    titleTracking: -0.01,
    fonts: [{ family: "Archivo Black", file: "../_fonts/archivo-black-latin-400-normal.woff2", weight: 400 }, ...COMIC_NEUE_FACES],
  },
];

/**
 * A set of inks: the colours of the page and of the drawings. `grounds` holds the colour of the
 * page, of the captions and of the bursts, in this order, so that the form shows them as the dots
 * of the set.
 */
interface InkSet extends PalettePreset {
  /** The halftone dots on the page. */
  dots: string;
  /** The fills of the panels, in turn. The first one is the fill of the big panels, under the white titles. */
  panels: [string, string, string];
  /** The speed lines: white on coloured panels, a thin ink line on white and grey panels. */
  speedLines: string;
  /** The colours and the print of every drawing, in words. It becomes `visuals.look`, and the art tool reads it. */
  colouring: string;
}

export const COMIC_INK_SETS: InkSet[] = [
  {
    id: "sunday_funnies",
    label: "Sunday Funnies",
    note: "A yellow page, sky-blue and pink panels, red bursts.",
    grounds: ["#FFD400", "#FFF6C9", "#E8212E"],
    dots: "#F08A00",
    panels: ["#FFE45C", "#7FD3FF", "#FFB5D0"],
    speedLines: "rgba(255,255,255,0.62)",
    colouring:
      "Bright Sunday-paper colours: primary red, sunny yellow, sky blue and black ink, with big Ben-Day dots, the look of a classic four-colour comic.",
  },
  {
    id: "pop_art",
    label: "Pop Art",
    note: "Cyan, hot pink and lemon, like a gallery print.",
    grounds: ["#00B4F0", "#FFFFFF", "#FF2E63"],
    dots: "#0087C2",
    panels: ["#FFE600", "#FF8CC6", "#FFFFFF"],
    speedLines: "rgba(255,255,255,0.62)",
    colouring:
      "Pop-art colours: hot pink, lemon yellow, cyan and black ink, with large, bold Ben-Day dots, the look of a 1960s pop-art print.",
  },
  {
    id: "noir_ink",
    label: "Noir Ink",
    note: "Black and white, with one red for the bursts.",
    grounds: ["#E9E6DF", "#FFFFFF", "#D7261E"],
    dots: "#BDB8AE",
    panels: ["#D9D6CF", "#FFFFFF", "#F4F2EC"],
    speedLines: "rgba(17,17,17,0.1)",
    colouring:
      "Black-and-white ink with heavy black shadows and crosshatching, like a crime comic. The only colour is a strong red on one detail.",
  },
  {
    id: "manga",
    label: "Manga",
    note: "Clean black lines and grey screentones.",
    grounds: ["#FFFFFF", "#FFFFFF", "#111111"],
    dots: "#CFCFCF",
    panels: ["#DCDCDC", "#FFFFFF", "#EDEDED"],
    speedLines: "rgba(17,17,17,0.1)",
    colouring:
      "Black-and-white manga: clean, thin ink lines, grey screentone shading, big expressive eyes and motion lines. No colour at all.",
  },
  {
    id: "retro_newsprint",
    label: "Retro Newsprint",
    note: "Faded cream paper, mustard, teal and brick red.",
    grounds: ["#F1E3C2", "#FFF8E3", "#D94F30"],
    dots: "#E2C48F",
    panels: ["#F6C445", "#9CCFC2", "#EE9A7A"],
    speedLines: "rgba(255,255,255,0.55)",
    colouring:
      "A faded 1950s comic on cheap newsprint: muted red, mustard, teal and brown-black ink, colours a little off-register, small Ben-Day dots.",
  },
];

export const COMIC_STRIP_META: DesignDirectionMeta = {
  id: "comic_strip",
  name: "Comic Strip",
  tagline: "The idea plays out as a comic, with panels, captions and speech bubbles.",
  description:
    "Carousels that read like a comic book. Each slide is a page with thick ink panels, halftone dots, captions and speech bubbles. The idea plays out as one story with one lead character drawn in comic ink, plus a big speech bubble, three panels for a change in three steps, a sound effect for the key line and a last page.",
  tier: "premium",
  usesImages: true,
  surfaceOptions: false,
  defaultTexture: "none",
  usageNote: "Uses more tokens per carousel, because each panel gets its own AI comic drawing.",
  colorHint:
    "Pick a set of inks. It sets the page, the panels and the colours of the drawings. Your own colours change only the page and the bursts.",
  fontPairings: COMIC_FONT_PAIRINGS,
  palettePresets: COMIC_INK_SETS,
  editions: [
    {
      key: "comic_strip",
      label: "Comic Strip",
      suffix: "comic",
      summary:
        "7 slide types: a cover, a panel grid for a list, panels with a caption and a speech bubble, a big speech bubble, three panels, a sound effect and a last page.",
      tokenTier: "premium",
      credits: CREDIT_RATES.premium_carousel,
    },
  ],
};

/** The colour of the ink lines and the lettering. */
const INK = "#111111";

/** The panels of the list cover. Four panels fill a 2x2 grid (see src/templates/collage.ts). */
const FRAME_SLOTS = ["frame_1", "frame_2", "frame_3", "frame_4"];

/** The three panels of the "three_panels" slide: a label and a line for each panel. */
const STEP_NUMBERS = [1, 2, 3] as const;

/** The slide types, in their usual order in a carousel. */
const SLIDE_TYPES = [
  "cover",
  "panel_grid",
  "panel",
  "big_quote",
  "three_panels",
  "sound_effect",
  "next_issue",
] as const;

function resolveFontPairing(id?: string): ComicPairing {
  return COMIC_FONT_PAIRINGS.find((p) => p.id === id) ?? COMIC_FONT_PAIRINGS[0]!;
}

function resolveInkSet(id?: string): InkSet {
  return COMIC_INK_SETS.find((s) => s.id === id) ?? COMIC_INK_SETS[0]!;
}

/**
 * The one swatch of a Comic Strip style. The page and the bursts come from the brand's own two
 * colours when it gives them, else from the ink set. The lettering is always ink on a light
 * caption or a white bubble, and the big titles are white with an ink outline, so each text
 * reads on any page colour.
 */
function resolvePalette(input: BrandDirectionInput, inks: InkSet): PaletteSwatch[] {
  const [page, caption, burst] = inks.grounds as [string, string, string];
  const own = input.colors.map((c) => normalizeHex(c)).filter((c): c is string => c !== null);
  return [{ ground: own[0] ?? page, ink: INK, card_bg: caption, card_ink: INK, accent: own[1] ?? burst }];
}

function buildVoicePrefix(input: BrandDirectionInput): string {
  const brief = input.brandBrief.trim();
  const base = brief ? `Brand: ${input.brandName.trim()} (${brief}). ` : `Brand: ${input.brandName.trim()}. `;
  return (
    base +
    "Write like a comic writer who teaches: short spoken lines, sentence case, concrete moments and real numbers. The template letters the text in capitals, so never write ALL CAPS yourself. Never use hype words (ban Unlock, Elevate, Seamless, Empower, Supercharge, Game-changer)."
  );
}

/**
 * The writer's rules for the drawing of each slide. A comic keeps one lead and changes the
 * panel, so the rules ask for continuity of the lead and for big, clear poses.
 */
function buildDrawingGuidance(): string {
  return storyArtGuidance({
    opening:
      'Start with one panel kind, a colon, then a 1-sentence drawing brief, for example "scene: the lead, a young man with round glasses, a red beanie and a green bomber jacket, trips over a cable on a stage".',
    shotNotes: {
      scene: "the whole figure of the lead in one moment of the story, with only the props that the moment needs",
      portrait: "the head and shoulders of the lead or of one other character, with one big emotion",
      symbol: "one object that matters in the story, drawn big",
    },
    pacing: "Give each figure a big pose or a big expression that reads at a glance, as a comic does.",
    noText: "Never ask for text, speech bubbles, captions, sound effects, signs, logos, panel borders or a background scene in the drawing.",
  });
}

function buildComicSchema(params: {
  slug: string;
  input: BrandDirectionInput;
  pairing: ComicPairing;
  palette: PaletteSwatch[];
  inks: InkSet;
}): SlotSchema {
  const { slug, input, pairing, palette, inks } = params;
  const voice = buildVoicePrefix(input);

  const stepSlots = STEP_NUMBERS.flatMap((n): Array<[string, SlotDef]> => [
    [
      `label_${n}`,
      {
        type: "short_text",
        soft_char_limit: 16,
        applies_to: "middle_slides",
        guidance: `The label of panel ${n}: the time or the step, such as "Monday" or "Move ${n}". 1 to 3 words.`,
      },
    ],
    [
      `line_${n}`,
      {
        type: "short_text",
        soft_char_limit: 48,
        applies_to: "middle_slides",
        guidance: `What happens in panel ${n}, or what the lead says in it. At most 9 words.`,
      },
    ],
  ]);

  const slots: Record<string, SlotDef> = {
    kicker: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "slide_1_only",
      guidance:
        'A small line on the cover, in the voice of a comic book, such as "Issue 1 · A lesson from a talk" or "Based on a true mistake". 2 to 7 words.',
    },
    headline: {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "all_slides",
      guidance: `${voice} The title of the slide: its point in 3 to 7 words, in sentence case. It is lettered in big comic capitals.`,
    },
    burst: {
      type: "short_text",
      soft_char_limit: 14,
      applies_to: "slide_1_only",
      guidance: 'A loud shout in a burst on the cover, such as "True story!" or "Don\'t do it!". 1 to 3 words.',
    },
    caption: {
      type: "short_text",
      soft_char_limit: 56,
      applies_to: "middle_slides",
      guidance:
        'The narration in the caption box of the panel: where and when, or what the lead thinks, such as "Slide 31. Still no point.". At most 10 words.',
    },
    speech: {
      type: "short_text",
      soft_char_limit: 60,
      applies_to: "middle_slides",
      guidance: "What a character in the panel says, in a speech bubble: spoken words, at most 11 words, no quotation marks.",
    },
    speaker: {
      type: "short_text",
      soft_char_limit: 18,
      applies_to: "middle_slides",
      guidance: 'Who says the big line, such as "The mentor" or "Grandma". 1 to 3 words.',
    },
    quote: {
      type: "short_text",
      soft_char_limit: 96,
      applies_to: "middle_slides",
      guidance:
        "The big line in the speech bubble: the turn of the story, or the lesson in the words of a character. At most 18 words, no quotation marks.",
    },
    ...Object.fromEntries(stepSlots),
    sfx: {
      type: "short_text",
      soft_char_limit: 10,
      applies_to: "middle_slides",
      guidance: 'A comic sound effect for the key moment, such as "Click!", "Boom!" or "Ka-ching!". 1 or 2 words.',
    },
    punchline: {
      type: "paragraph",
      soft_char_limit: 100,
      applies_to: "middle_slides",
      quote: true,
      guidance: "The key line of the talk, under the sound effect: one or two short sentences, at most 18 words, no quotation marks.",
    },
    note: {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "middle_slides",
      guidance: "A small note under the key line: who said it, or what it means for the reader. At most 7 words.",
    },
    offer: {
      type: "paragraph",
      soft_char_limit: 100,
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
      soft_char_limit: 32,
      applies_to: "last_slide_only",
      guidance: 'What the carousel is based on, in 2 to 6 words, such as "a 30-minute talk on presenting". It follows the words "Based on".',
    },
    count: {
      type: "short_text",
      soft_char_limit: 2,
      applies_to: "slide_1_only",
      guidance:
        'The number of things in the list, in digits only (for example "5"). It must equal the number of list slides that follow.',
    },
    art: {
      type: "image",
      // The kind label and the words for the lead take about 70 characters of the brief.
      soft_char_limit: 200,
      applies_to: "all_slides",
      guidance: buildDrawingGuidance(),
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
      slots: ["kicker", "headline", "burst", "art"],
      guidance:
        "Slide 1 ONLY. The cover of the comic: a loud title, a shout in a burst, and the lead in the moment where the problem starts. For a list idea, use panel_grid instead.",
    },
    panel_grid: {
      slots: ["count", "headline", ...FRAME_SLOTS],
      guidance:
        'Slide 1 ONLY, in place of cover, when the idea is a list: 3 to 7 things with one slide for each thing. The count sits in a burst, so the headline names the things without the number (for example "habits that keep a team calm"). The cover shows the drawings of the later slides in four panels, so it has no drawing of its own.',
      soft_char_limits: { headline: 36 },
      first_only: true,
    },
    panel: {
      slots: ["headline", "caption", "speech", "art"],
      guidance:
        "One beat of the story: the point as the title over the panel, a narration caption, one line of speech and one drawing. Use it for most middle slides.",
      soft_char_limits: { headline: 34 },
    },
    big_quote: {
      slots: ["speaker", "quote", "art"],
      guidance: "A big speech bubble with the key line of the story, said by one character, and the drawing of that character.",
    },
    three_panels: {
      slots: ["headline", ...STEP_NUMBERS.flatMap((n) => [`label_${n}`, `line_${n}`])],
      guidance:
        "Three panels that show one change in three steps: a label (the time or the step) and a short line for each panel. It has no drawing.",
      soft_char_limits: { headline: 34 },
    },
    sound_effect: {
      slots: ["sfx", "punchline", "note"],
      guidance:
        "A huge burst with a comic sound effect for the key moment, and the key line of the talk under it. Use it once, so that the eye rests between drawings. It has no drawing.",
    },
    next_issue: {
      slots: ["headline", "offer", "action_tag", "source"],
      guidance: "Last slide ONLY. The last page: a closing line, the invitation, the action, and what the comic is based on.",
      soft_char_limits: { headline: 34 },
    },
  };

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Comic Strip`,
    group: input.brandName.trim(),
    direction: "comic_strip",
    description: `Comic Strip · ${inks.label} · ${pairing.displayFamily} · AI comic drawings.`,
    width: 1080,
    height: 1350,
    min_slides: 4,
    max_slides: 9,
    fonts: pairing.fonts,
    palette,
    visuals: { mode: "comic_ink", look: inks.colouring },
    slide_types: slideTypes,
    slots,
  };
}

/** The points of a starburst, in a 100x100 box. */
const BURST_POINTS =
  "50,0 61,18 82,8 79,30 100,36 83,52 98,70 75,70 76,94 58,80 45,100 38,79 16,92 21,68 0,62 17,47 3,27 25,27 22,4 40,18";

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

/** An auto-fit text box. Each box measures its line boxes. */
function fitBox(params: { slot: string; min: number; cls: string; style: string; tag?: string }): string {
  const tag = params.tag ?? "p";
  return `<div class="fit ${params.cls}" data-autofit data-fit-measure="lines" data-slot="${params.slot}" data-fit-min="${params.min}" style="${params.style}"><${tag}>{{${params.slot}}}</${tag}></div>`;
}

/** Text type: the size and the line height of a text box, and its auto-fit floor. */
interface TextType {
  size: number;
  lineHeight: number;
  min: number;
}

/**
 * A caption box: a light box with an ink border and a hard shadow. The fit box inside has a
 * fixed height. Without a width, the box takes the width of its text, up to `maxWidth`.
 */
function captionBox(params: {
  slot: string;
  cls: string;
  left: number;
  top: number;
  width?: number;
  maxWidth?: number;
  textHeight: number;
  type: TextType;
  extraCls?: string;
  tag?: string;
}): string {
  const size = params.width ? `width:${params.width}px` : `max-width:${params.maxWidth ?? 900}px`;
  return `<div class="caption ${params.extraCls ?? ""}" style="left:${params.left}px;top:${params.top}px;${size}">${fitBox({
    slot: params.slot,
    min: params.type.min,
    cls: `fit--inbox ${params.cls}`,
    tag: params.tag,
    style: `height:${params.textHeight}px;font-size:${params.type.size}px;line-height:${params.type.lineHeight}`,
  })}</div>`;
}

type TailSide = "left" | "right" | "down";

/**
 * A speech bubble: an ink-outlined oval with a tail, and an auto-fit box in the largest
 * rectangle that sits well inside the oval. The ink copy of the shape has a wide stroke and
 * the white copy has none, so the oval and the tail share one outline.
 */
function speechBubble(params: { slot: string; box: Box; tail: TailSide; type: TextType }): string {
  const { box, tail, type } = params;
  const tailLength = 72;
  const cx = box.width / 2;
  const cy = box.height / 2;
  const rx = box.width / 2 - 10;
  const ry = box.height / 2 - 10;
  const side = tail === "left" ? -1 : tail === "right" ? 1 : 0;
  const baseX = Math.round(cx + side * rx * 0.34);
  const baseY = Math.round(cy + ry * 0.55);
  const tipX = Math.round(cx + side * rx * 0.6);
  const tipY = box.height + tailLength - 8;
  const shapes = `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/><path d="M${baseX - 34} ${baseY}L${tipX} ${tipY}L${baseX + 34} ${baseY}Z"/>`;
  const textWidth = Math.round(rx * 2 * 0.74);
  const textHeight = Math.round(ry * 2 * 0.64);
  const text = fitBox({
    slot: params.slot,
    min: type.min,
    cls: "fit--speech",
    style: `left:${Math.round(cx - textWidth / 2)}px;top:${Math.round(cy - textHeight / 2)}px;width:${textWidth}px;height:${textHeight}px;font-size:${type.size}px;line-height:${type.lineHeight}`,
  });
  return `<div class="bubble" style="${boxStyle({ ...box, height: box.height + tailLength })}"><svg class="bubble-shape" width="${box.width}" height="${box.height + tailLength}" viewBox="0 0 ${box.width} ${box.height + tailLength}" aria-hidden="true"><g class="bubble-ink">${shapes}</g><g class="bubble-fill">${shapes}</g></svg>${text}</div>`;
}

/** A starburst with an ink outline and a hard shadow, and the content that sits in its middle. */
function burstShape(box: Box, content: string): string {
  return `<div class="burst" style="${boxStyle(box)}"><svg class="burst-shape" viewBox="-3 -3 106 106" preserveAspectRatio="none" aria-hidden="true"><polygon points="${BURST_POINTS}"/></svg>${content}</div>`;
}

/** A panel: a fill with an ink border, shade dots and, when `speedAt` is set, speed lines from that point. */
function panel(params: { box: Box; fill: 0 | 1 | 2; speedAt?: string; content?: string }): string {
  const speedClass = params.speedAt ? " panel--speed" : "";
  const speedAt = params.speedAt ? `--speed-at:${params.speedAt};` : "";
  return `<div class="panel panel--fill-${params.fill}${speedClass}" style="${speedAt}${boxStyle(params.box)}">${params.content ?? ""}</div>`;
}

/** The big step number in a panel of the three panels, in the panel's own pixels. */
function numeral(n: number, params: { left: number; top: number; size: number }): string {
  return `<span class="numeral" style="left:${params.left}px;top:${params.top}px;font-size:${params.size}px">${n}</span>`;
}

/** A drawing in a panel: the cutout stands on the foot of its box. */
function art(slot: string, box: Box): string {
  return `<div class="art" style="${boxStyle(box)}"><img data-image-slot="${slot}" src="{{${slot}}}" alt=""></div>`;
}

const TITLE_IN_CAPTION: TextType = { size: 70, lineHeight: 0.98, min: 36 };
const NARRATION: TextType = { size: 34, lineHeight: 1.18, min: 22 };
const LABEL: TextType = { size: 32, lineHeight: 1.15, min: 20 };

function buildLayoutsHtml(params: { brandName: string; handle: string; website: string; logoDataUri?: string | null }): string {
  const { brandName, handle, website, logoDataUri } = params;
  const safeLogo = logoDataUri && logoDataUri.startsWith("data:image/") ? escapeStaticHtml(logoDataUri) : null;
  const creditsMark = safeLogo
    ? `<img class="credits-logo" src="${safeLogo}" alt="">`
    : `<div class="credits-tile">${escapeStaticHtml(brandInitials(brandName, "CS"))}</div>`;
  const credit = (role: string, value: string) => `<div class="credit"><span class="credit-role">${role}</span>${value}</div>`;
  const pageTitle = captionBox({
    slot: "headline",
    cls: "fit--caption-title",
    tag: "h2",
    left: 40,
    top: 40,
    width: 1000,
    textHeight: 136,
    type: TITLE_IN_CAPTION,
  });

  return `
  <!-- cover: Slide 1. One big panel with speed lines, the issue line, a loud title, a burst and the lead -->
  <section class="layout layout--cover">
    ${panel({ box: { left: 40, top: 40, width: 1000, height: 1174 }, fill: 0, speedAt: "68% 66%", content: art("art", { left: 380, top: 550, width: 600, height: 604 }) })}
    ${captionBox({ slot: "kicker", cls: "fit--narration", left: 76, top: 76, maxWidth: 760, textHeight: 40, type: { size: 32, lineHeight: 1.2, min: 20 } })}
    ${fitBox({ slot: "headline", min: 64, cls: "fit--boom", tag: "h1", style: "left:76px;top:168px;width:928px;height:420px;font-size:150px;line-height:0.94" })}
    ${burstShape({ left: 76, top: 760, width: 380, height: 360 }, fitBox({ slot: "burst", min: 30, cls: "fit--burst", style: "left:84px;top:118px;width:212px;height:124px;font-size:64px;line-height:0.95" }))}
  </section>

  <!-- panel_grid: Slide 1 of a list. The count in a burst, the title, and the drawings of the later slides in four panels -->
  <section class="layout layout--panel_grid">
    ${burstShape({ left: 40, top: 40, width: 330, height: 320 }, fitBox({ slot: "count", min: 80, cls: "fit--burst fit--count", style: "left:70px;top:86px;width:190px;height:150px;font-size:150px;line-height:0.9" }))}
    ${fitBox({ slot: "headline", min: 48, cls: "fit--boom", tag: "h1", style: "left:396px;top:56px;width:644px;height:290px;font-size:96px;line-height:0.96" })}
    ${FRAME_SLOTS.map((name, i) =>
      panel({
        box: { left: i % 2 === 0 ? 40 : 552, top: i < 2 ? 384 : 811, width: 488, height: 403 },
        fill: (i % 3) as 0 | 1 | 2,
        speedAt: "50% 62%",
        content: `<img class="grid-art" data-image-slot="${name}" src="{{${name}}}" alt="">`,
      }),
    ).join("\n    ")}
  </section>

  <!-- panel: the point as the title, then one panel with a narration caption, a speech bubble and the drawing -->
  <section class="layout layout--panel">
    ${pageTitle}
    ${panel({ box: { left: 40, top: 236, width: 1000, height: 978 }, fill: 0, speedAt: "45% 80%", content: art("art", { left: 20, top: 354, width: 940, height: 604 }) })}
    ${captionBox({ slot: "caption", cls: "fit--narration", left: 70, top: 266, maxWidth: 460, textHeight: 120, type: NARRATION })}
    ${speechBubble({ slot: "speech", box: { left: 548, top: 262, width: 468, height: 300 }, tail: "left", type: { size: 38, lineHeight: 1.14, min: 22 } })}
  </section>

  <!-- big_quote: one panel with a big speech bubble, the drawing of the speaker and the name of the speaker -->
  <section class="layout layout--big_quote">
    ${panel({ box: { left: 40, top: 40, width: 1000, height: 1174 }, fill: 1, speedAt: "72% 82%", content: art("art", { left: 410, top: 600, width: 560, height: 554 }) })}
    ${speechBubble({ slot: "quote", box: { left: 70, top: 76, width: 940, height: 520 }, tail: "right", type: { size: 68, lineHeight: 1.1, min: 30 } })}
    ${captionBox({ slot: "speaker", cls: "fit--caption-title fit--speaker", left: 76, top: 1090, maxWidth: 380, textHeight: 52, type: { size: 46, lineHeight: 1.1, min: 24 } })}
  </section>

  <!-- three_panels: the title, then three panels that show one change in three steps -->
  <section class="layout layout--three_panels">
    ${pageTitle}
    ${panel({ box: { left: 40, top: 236, width: 1000, height: 430 }, fill: 0, content: numeral(1, { left: 44, top: 168, size: 220 }) })}
    ${panel({ box: { left: 40, top: 690, width: 488, height: 524 }, fill: 1, content: numeral(2, { left: 356, top: 4, size: 150 }) })}
    ${panel({ box: { left: 552, top: 690, width: 488, height: 524 }, fill: 2, content: numeral(3, { left: 356, top: 4, size: 150 }) })}
    ${captionBox({ slot: "label_1", cls: "fit--narration", left: 70, top: 266, maxWidth: 400, textHeight: 38, type: LABEL })}
    ${speechBubble({ slot: "line_1", box: { left: 380, top: 280, width: 620, height: 270 }, tail: "left", type: { size: 42, lineHeight: 1.12, min: 24 } })}
    ${captionBox({ slot: "label_2", cls: "fit--narration", left: 70, top: 720, maxWidth: 300, textHeight: 38, type: LABEL })}
    ${speechBubble({ slot: "line_2", box: { left: 64, top: 860, width: 450, height: 260 }, tail: "left", type: { size: 34, lineHeight: 1.12, min: 20 } })}
    ${captionBox({ slot: "label_3", cls: "fit--narration", left: 582, top: 720, maxWidth: 300, textHeight: 38, type: LABEL })}
    ${speechBubble({ slot: "line_3", box: { left: 576, top: 860, width: 450, height: 260 }, tail: "left", type: { size: 34, lineHeight: 1.12, min: 20 } })}
  </section>

  <!-- sound_effect: one panel with speed lines, a huge burst with the sound, and the key line under it -->
  <section class="layout layout--sound_effect">
    ${panel({ box: { left: 40, top: 40, width: 1000, height: 1174 }, fill: 0, speedAt: "50% 36%" })}
    ${burstShape({ left: 90, top: 100, width: 900, height: 660 }, fitBox({ slot: "sfx", min: 80, cls: "fit--burst", style: "left:200px;top:216px;width:500px;height:228px;font-size:190px;line-height:0.9" }))}
    ${captionBox({ slot: "punchline", cls: "fit--narration fit--centre", left: 90, top: 820, width: 900, textHeight: 200, type: { size: 50, lineHeight: 1.16, min: 28 } })}
    <div class="note-chip">${fitBox({ slot: "note", min: 18, cls: "fit--inbox fit--note", style: "height:38px;font-size:30px;line-height:1.2" })}</div>
  </section>

  <!-- next_issue: the closing title, the invitation, the action and the credits of the brand -->
  <section class="layout layout--next_issue">
    ${fitBox({ slot: "headline", min: 56, cls: "fit--boom fit--centre", tag: "h2", style: "left:76px;top:66px;width:928px;height:300px;font-size:120px;line-height:0.94" })}
    ${captionBox({ slot: "offer", cls: "fit--narration fit--centre", left: 90, top: 398, width: 900, textHeight: 150, type: { size: 40, lineHeight: 1.2, min: 24 } })}
    <div class="cta">${fitBox({ slot: "action_tag", min: 26, cls: "fit--inbox fit--burst", style: "height:66px;font-size:56px;line-height:1.1" })}</div>
    ${panel({ box: { left: 40, top: 790, width: 1000, height: 424 }, fill: 2 })}
    <div class="continued">To be continued…</div>
    <div class="credits">
      ${creditsMark}
      <div class="credit-list">
        ${credit("Story by", `<span class="credit-name">${escapeStaticHtml(brandName)}</span>`)}
        ${credit("Based on", fitBox({ slot: "source", min: 22, cls: "fit--inbox fit--credit", style: "width:460px;height:52px;font-size:40px;line-height:1.2" }))}
        ${credit("Follow", `<span class="credit-name">${escapeStaticHtml(handle || brandName)}</span>`)}
        ${website ? credit("More at", `<span class="credit-name">${escapeStaticHtml(website)}</span>`) : ""}
      </div>
    </div>
  </section>`;
}

function buildComicHtml(params: {
  slug: string;
  brandName: string;
  handle: string;
  website: string;
  logoDataUri?: string | null;
  pairing: ComicPairing;
  palette: PaletteSwatch[];
  inks: InkSet;
  ownPage: boolean;
}): string {
  const { slug, brandName, handle, website, logoDataUri, pairing, palette, inks, ownPage } = params;
  const swatch = palette[0]!;
  const safeHandle = escapeStaticHtml(handle || brandName);
  const typeShowCss = SLIDE_TYPES.map((t) => `[data-type="${t}"] .layout--${t}{display:block}`).join("\n");
  // The dots of a page in the brand's own colour are a darker tone of that colour.
  const dots = ownPage ? "color-mix(in srgb,var(--page) 74%,#000)" : inks.dots;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeStaticHtml(slug)}</title>
<style>
:root{
  --page:${swatch.ground};
  --dots:${dots};
  --ink:${swatch.ink};
  --caption:${swatch.card_bg};
  --burst:${swatch.accent};
  --panel-0:${inks.panels[0]};
  --panel-1:${inks.panels[1]};
  --panel-2:${inks.panels[2]};
  --speed-lines:${inks.speedLines};
  --font-title:${JSON.stringify(pairing.displayFamily)},sans-serif;
  --font-letter:${JSON.stringify(pairing.bodyFamily)},sans-serif;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden}
body{
  background:var(--page);
  color:var(--ink);
  font-family:var(--font-letter);
  font-weight:${pairing.bodyBoldWeight};
  -webkit-font-smoothing:antialiased;
}
.slide{
  position:relative;
  width:1080px;
  height:1350px;
  overflow:hidden;
}
/* The halftone dots of the page. */
.slide::before{
  content:"";
  position:absolute;
  inset:0;
  background-image:radial-gradient(circle,var(--dots) 4px,transparent 4.5px);
  background-size:22px 22px;
  opacity:0.55;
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
  z-index:4;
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
  /* Comic lines break into lines of near-equal length, never with one word alone on the last line.
     Balance keeps the count of lines, so auto-fit measures the same height. It comes after white-space, which resets the wrap mode. */
  text-wrap:balance;
}
/* A fit box inside a box with a border: it takes its place in the flow of that box. */
.fit--inbox{
  position:relative;
}
.fit--centre{
  text-align:center;
}
/* The loud titles: white letters with an ink outline and a hard ink shadow. The outline grows with the size of the text. */
.fit--boom{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  letter-spacing:${pairing.titleTracking}em;
  text-transform:uppercase;
  color:#FFFFFF;
  -webkit-text-stroke:0.08em var(--ink);
  paint-order:stroke fill;
  text-shadow:0.06em 0.06em 0 var(--ink);
}
.fit--caption-title{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  letter-spacing:${pairing.titleTracking}em;
  text-transform:uppercase;
  color:var(--ink);
  text-align:center;
}
.fit--speaker{
  text-align:left;
}
.fit--speaker > *::before{
  content:"— ";
}
/* Comic lettering: bold capitals in ink. */
.fit--narration,
.fit--speech,
.fit--note{
  font-family:var(--font-letter);
  font-weight:${pairing.bodyBoldWeight};
  letter-spacing:0.02em;
  text-transform:uppercase;
  color:var(--ink);
}
.fit--speech{
  text-align:center;
}
/* A caption box takes the width of its longest line, so its lines fill the box. Only a lone last word moves down. */
.fit--narration > *{
  text-wrap:pretty;
}
.fit--burst{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  letter-spacing:${pairing.titleTracking}em;
  text-transform:uppercase;
  color:#FFFFFF;
  text-align:center;
  -webkit-text-stroke:0.07em var(--ink);
  paint-order:stroke fill;
}
.fit--count{
  font-variant-numeric:lining-nums;
}

/* A caption box: a light box with an ink border and a hard shadow. */
.caption{
  position:absolute;
  z-index:4;
  padding:12px 20px;
  background:var(--caption);
  border:6px solid var(--ink);
  box-shadow:6px 6px 0 var(--ink);
}

/* A panel: a fill, an ink border, shade dots at its lower corner, and speed lines in some panels. */
.panel{
  position:absolute;
  z-index:1;
  overflow:hidden;
  border:10px solid var(--ink);
  background:var(--panel-0);
}
.panel--fill-1{background:var(--panel-1)}
.panel--fill-2{background:var(--panel-2)}
.panel::before{
  content:"";
  position:absolute;
  inset:0;
  background-image:radial-gradient(circle,rgba(17,17,17,0.16) 3px,transparent 3.6px);
  background-size:14px 14px;
  -webkit-mask-image:linear-gradient(160deg,transparent 38%,#000 100%);
  mask-image:linear-gradient(160deg,transparent 38%,#000 100%);
}
.panel--speed::after{
  content:"";
  position:absolute;
  inset:0;
  background:repeating-conic-gradient(from 0deg at var(--speed-at),var(--speed-lines) 0deg 2.6deg,transparent 2.6deg 8deg);
  -webkit-mask-image:radial-gradient(circle at var(--speed-at),transparent 20%,#000 64%);
  mask-image:radial-gradient(circle at var(--speed-at),transparent 20%,#000 64%);
}
/* A drawing stands on the foot of its box, over the speed lines. */
.art{
  position:absolute;
  z-index:2;
}
.art img{
  display:block;
  width:100%;
  height:100%;
  object-fit:contain;
  object-position:center bottom;
}
/* The panels of a list cover. Edos fills them from the middle out, and an empty panel keeps only its fill. */
.grid-art{
  position:relative;
  z-index:2;
  display:block;
  width:100%;
  height:100%;
  padding:22px;
  object-fit:contain;
}
.panel:has(img[src^="data:image/gif"]) .grid-art{
  visibility:hidden;
}

/* A speech bubble: the shape fills its box, and the words sit in the oval. */
.bubble{
  position:absolute;
  z-index:4;
}
.bubble-shape{
  position:absolute;
  left:0;
  top:0;
  overflow:visible;
}
.bubble-ink{
  fill:var(--ink);
  stroke:var(--ink);
  stroke-width:16px;
  stroke-linejoin:round;
}
.bubble-fill{
  fill:#FFFFFF;
}

/* A burst: a starburst with an ink outline and a hard shadow. */
.burst{
  position:absolute;
  z-index:4;
}
.burst-shape{
  position:absolute;
  inset:0;
  width:100%;
  height:100%;
  overflow:visible;
  filter:drop-shadow(10px 10px 0 var(--ink));
}
.burst-shape polygon{
  fill:var(--burst);
  stroke:var(--ink);
  stroke-width:8px;
  stroke-linejoin:miter;
  vector-effect:non-scaling-stroke;
}

/* The big step number in a panel of the three panels. */
.numeral{
  position:absolute;
  z-index:2;
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  line-height:1;
  color:var(--burst);
  -webkit-text-stroke:0.04em var(--ink);
  paint-order:stroke fill;
  text-shadow:0.04em 0.04em 0 var(--ink);
}

/* The small note under the key line of a sound effect. */
.note-chip{
  position:absolute;
  left:50%;
  top:1090px;
  z-index:4;
  max-width:760px;
  padding:8px 22px;
  transform:translateX(-50%);
  background:#FFFFFF;
  border:5px solid var(--ink);
}
.fit--note{
  text-align:center;
}

/* The last page: the action in a burst-coloured box, and the credits in the last panel. */
.cta{
  position:absolute;
  left:50%;
  top:612px;
  z-index:4;
  min-width:520px;
  max-width:900px;
  padding:14px 36px;
  transform:translateX(-50%);
  background:var(--burst);
  border:8px solid var(--ink);
  box-shadow:10px 10px 0 var(--ink);
}
.continued{
  position:absolute;
  right:70px;
  top:760px;
  z-index:4;
  padding:8px 20px;
  background:var(--caption);
  border:6px solid var(--ink);
  box-shadow:6px 6px 0 var(--ink);
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:36px;
  line-height:1.1;
  letter-spacing:${pairing.titleTracking}em;
  text-transform:uppercase;
}
.credits{
  position:absolute;
  left:90px;
  right:90px;
  top:860px;
  z-index:4;
  display:flex;
  align-items:center;
  gap:44px;
}
.credits-logo,
.credits-tile{
  flex:none;
  width:180px;
  height:180px;
  background:#FFFFFF;
  border:8px solid var(--ink);
  box-shadow:8px 8px 0 var(--ink);
}
.credits-logo{
  object-fit:contain;
  padding:14px;
}
.credits-tile{
  display:flex;
  align-items:center;
  justify-content:center;
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:72px;
  color:var(--ink);
}
.credit-list{
  flex:1 1 auto;
  display:flex;
  flex-direction:column;
  gap:6px;
  min-width:0;
}
.credit{
  display:flex;
  align-items:center;
  gap:24px;
  height:64px;
}
.credit-role{
  flex:none;
  width:170px;
  font-family:var(--font-letter);
  font-weight:${pairing.bodyBoldWeight};
  font-size:24px;
  letter-spacing:0.06em;
  text-transform:uppercase;
}
.credit-name,
.fit--credit{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  letter-spacing:${pairing.titleTracking}em;
  text-transform:uppercase;
}
.credit-name{
  flex:1 1 auto;
  min-width:0;
  font-size:40px;
  line-height:1.2;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.fit--credit{
  text-align:left;
}

/* The footer of every page: the handle, and the swipe cue, the page number or the end. */
.foot{
  position:absolute;
  left:40px;
  right:40px;
  top:1240px;
  z-index:5;
  display:flex;
  justify-content:space-between;
  gap:24px;
}
.foot-chip{
  max-width:560px;
  padding:6px 18px;
  background:#FFFFFF;
  border:5px solid var(--ink);
  box-shadow:5px 5px 0 var(--ink);
  font-family:var(--font-letter);
  font-weight:${pairing.bodyBoldWeight};
  font-size:26px;
  line-height:1.2;
  letter-spacing:0.04em;
  text-transform:uppercase;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.foot-end{margin-left:auto}
[data-type="next_issue"] .foot-start{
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
    <span class="foot-chip foot-start">${safeHandle}</span>
    <span class="foot-chip foot-end"><span class="cue--swipe">Swipe →</span><span class="cue--page">{{slide_number}} / {{slide_count}}</span><span class="cue--end">The end!</span></span>
  </footer>
</div>
</body>
</html>
`;
}

/**
 * The sample copy of a new style: the lesson of a talk on presenting, told as a comic. The
 * previews of a new style show it with simple shapes in place of the drawings.
 */
function buildOriginalCopy(input: BrandDirectionInput): CompiledTemplateBundle["originalCopy"] {
  const action = input.website.trim() || input.handle.trim() || `Follow ${input.brandName.trim()}`;
  const lead = "the lead, a young man with round glasses, a red beanie and a green bomber jacket";
  const slides = [
    {
      slide_index: 1,
      type: "cover",
      kicker: "Issue 1 · A lesson from a talk",
      headline: "My slides put the room to sleep!",
      burst: "True story!",
      art: `scene: ${lead}, stands at a lectern and points at a huge screen while he sweats`,
    },
    {
      slide_index: 2,
      type: "panel",
      headline: "Nobody waits for the point.",
      caption: "Slide 31. Still no point.",
      speech: "And now, at last, my big idea…",
      art: `portrait: ${lead}, stares at a sleeping audience in panic, a drop of sweat on his forehead`,
    },
    {
      slide_index: 3,
      type: "big_quote",
      speaker: "The mentor",
      quote: "Say the point first. Then earn it with one story.",
      art: "scene: an older woman with silver hair in a bun and a purple scarf sits at a cafe table and raises one finger",
    },
    {
      slide_index: 4,
      type: "three_panels",
      headline: "Point first, in three moves.",
      label_1: "Move 1",
      line_1: "Say the point in one line.",
      label_2: "Move 2",
      line_2: "Tell one story that proves it.",
      label_3: "Move 3",
      line_3: "Say the point again, shorter.",
    },
    {
      slide_index: 5,
      type: "panel",
      headline: "Now they lean in.",
      caption: "One week later.",
      speech: "Here is the point: start with the end.",
      art: `portrait: ${lead}, grins with confidence and holds a slide clicker up like a trophy`,
    },
    {
      slide_index: 6,
      type: "sound_effect",
      sfx: "Click!",
      punchline: "If they leave early, they still leave with the point.",
      note: "The rule of the talk.",
    },
    {
      slide_index: 7,
      type: "next_issue",
      headline: "Point first. Story second.",
      offer: input.brandBrief.trim() || "Open your next deck, and move the last slide to the front.",
      action_tag: action,
      source: "a 30-minute talk on presenting",
    },
  ];
  return { slide_count: slides.length, slides };
}

export function compileComicStripDirection(
  input: BrandDirectionInput,
  slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
): CompiledTemplateBundle[] {
  const pairing = resolveFontPairing(input.fontPairingId);
  const inks = resolveInkSet(input.palettePresetId);
  const palette = resolvePalette(input, inks);
  const ownPage = input.colors.some((c) => normalizeHex(c) !== null);

  return input.editions.map((edition) => {
    const editionMeta = COMIC_STRIP_META.editions.find((e) => e.key === edition) ?? COMIC_STRIP_META.editions[0]!;
    const slug = slugForEdition(edition, editionMeta.suffix);
    const schema = buildComicSchema({ slug, input, pairing, palette, inks });
    const html = buildComicHtml({
      slug,
      brandName: input.brandName.trim(),
      handle: input.handle.trim(),
      website: input.website.trim(),
      logoDataUri: input.logoDataUri,
      pairing,
      palette,
      inks,
      ownPage,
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
