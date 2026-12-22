import { CREDIT_RATES } from "../credits/rates.js";
import { normalizeHex, solveAccentOnGround, solveAccessibleGround } from "./contrast.js";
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
 * The "Archive" Design Direction.
 *
 * Each slide is an old photo from a family album, a yearbook or an archive. A big label names
 * the slide ("1998", "Age 18", "Step 2"), white pills under it hold two short captions, and a
 * line in italics says what the slide means. The art is the `archive_photo` mode of
 * generate_slide_art, and the archive look of the style (`visuals.look`) gives the print of the
 * photos: black and white, faded colour, sepia, flash, or a print that changes with the year.
 *
 * The theme gives only the design. The format of a run gives the shape of the writing. For
 * example, the Timeline format (archetypes/starters.json) tells a story year by year, and then
 * the labels give the ages or the years.
 *
 * The label, the captions and the line in italics sit in one stack at the foot of the photo.
 * Each box of the stack has a maximum height in place of a height, so that a box with one line
 * of text is one line high, and the label moves up when a caption needs two lines. Auto-fit
 * still works: a box with too much text stops at its maximum height, and the text shrinks.
 *
 * The output obeys every rule of TEMPLATE-CONTRACT.md: a fixed 1080x1350 canvas, one layout per
 * slide type, an auto-fit box for each text slot, unitless line heights and local fonts only.
 */

const CAPTION_FACES = [
  { family: "Inter", file: "../_fonts/inter-latin-500-normal.woff2", weight: 500 as const },
  { family: "Inter", file: "../_fonts/inter-latin-500-italic.woff2", weight: 500 as const, style: "italic" as const },
  { family: "Inter", file: "../_fonts/inter-latin-700-normal.woff2", weight: 700 as const },
];

/** A font pairing of Archive: a heavy face for the labels and Inter for the captions. */
interface ArchivePairing extends FontPairingOption {
  /** The letter spacing of the labels and the titles, in em. */
  titleTracking: number;
  /** True when the labels and the titles print in capitals. A serif keeps the case of the text. */
  titleCaps: boolean;
}

export const ARCHIVE_FONT_PAIRINGS: ArchivePairing[] = [
  {
    id: "inter_black",
    label: "Inter Black + Inter",
    note: "Heavy, tight capitals over clean captions.",
    displayFamily: "Inter",
    displayWeight: 900,
    bodyFamily: "Inter",
    bodyWeight: 500,
    bodyBoldWeight: 700,
    titleTracking: -0.04,
    titleCaps: true,
    fonts: [{ family: "Inter", file: "../_fonts/inter-latin-900-normal.woff2", weight: 900 }, ...CAPTION_FACES],
  },
  {
    id: "archivo_inter",
    label: "Archivo Black + Inter",
    note: "Wide, heavy capitals for a loud label.",
    displayFamily: "Archivo Black",
    displayWeight: 400,
    bodyFamily: "Inter",
    bodyWeight: 500,
    bodyBoldWeight: 700,
    titleTracking: -0.025,
    titleCaps: true,
    fonts: [{ family: "Archivo Black", file: "../_fonts/archivo-black-latin-400-normal.woff2", weight: 400 }, ...CAPTION_FACES],
  },
  {
    id: "dm_serif_inter",
    label: "DM Serif Display + Inter",
    note: "A soft serif in sentence case, like the cover of a memoir.",
    displayFamily: "DM Serif Display",
    displayWeight: 400,
    bodyFamily: "Inter",
    bodyWeight: 500,
    bodyBoldWeight: 700,
    titleTracking: -0.01,
    titleCaps: false,
    fonts: [{ family: "DM Serif Display", file: "../_fonts/dm-serif-display-latin-400-normal.woff2", weight: 400 }, ...CAPTION_FACES],
  },
];

/**
 * An archive look: the print of the photos and the colours of the slide. `grounds` holds the
 * colour of the dark cards, of the labels and of the caption pills, in this order, so that the
 * form shows them as the dots of the look.
 */
interface ArchiveLook extends PalettePreset {
  /** The print of every photo, in words. It becomes `visuals.look`, and the art tool reads it. */
  print: string;
  /**
   * A CSS filter on every photo. It gives a photo that a person uploads the print of the look,
   * such as black and white. A filter of "none" keeps the colours of the photo.
   */
  photoFilter: string;
  /** The opacity of the grain over the photos and the dark cards. */
  grain: number;
}

export const ARCHIVE_LOOKS: ArchiveLook[] = [
  {
    id: "yearbook",
    label: "Yearbook",
    note: "Black-and-white school photos with grain and dust, and yellow labels.",
    grounds: ["#101010", "#FFE11A", "#FFFFFF"],
    print:
      "Black and white: a silver print from a school yearbook or a photo studio of the 1960s. Fully monochrome with no colour at all, soft even light, deep blacks, a mottled grey backdrop behind a portrait, visible grain, small dust specks and a slightly soft focus.",
    photoFilter: "grayscale(1) contrast(1.04)",
    grain: 0.13,
  },
  {
    id: "faded_colour",
    label: "Faded Colour",
    note: "Warm, faded colour prints from a family album of the 1970s.",
    grounds: ["#15110D", "#FFD23F", "#FFF8EA"],
    print:
      "A faded colour print from a family album of the 1970s: warm reds and yellows, a deep blue sky, skin a little orange, soft contrast, lifted blacks, visible grain and a few dust specks, as if the print lay in a drawer for fifty years.",
    photoFilter: "none",
    grain: 0.11,
  },
  {
    id: "sepia",
    label: "Sepia",
    note: "Brown prints, like the oldest photos in an archive, with cream labels.",
    grounds: ["#1A130C", "#FFE7B0", "#F3E6CC"],
    print:
      "A sepia print, like a photo from the early 1900s: warm brown tones with no other colour, faded highlights, soft focus at the edges, fine scratches, small brown spots and dust, and a calm, formal pose.",
    photoFilter: "grayscale(1) sepia(0.55) contrast(0.96)",
    grain: 0.15,
  },
  {
    id: "flash",
    label: "Disposable Flash",
    note: "Bright flash snapshots from a 1990s disposable camera, with lime labels.",
    grounds: ["#0E0E10", "#C8FF3A", "#FFFFFF"],
    print:
      "A snapshot from a disposable camera of the 1990s: a hard on-camera flash, bright faces with dark shadows close behind them, saturated colours with a slight green tint, visible grain and soft, dark corners.",
    photoFilter: "none",
    grain: 0.11,
  },
  {
    id: "through_the_years",
    label: "Through the Years",
    note: "Each photo gets the print of its own year, from black and white to early digital.",
    grounds: ["#111111", "#FFFFFF", "#FFE11A"],
    print:
      "Match the print to the year at the start of the brief: a black-and-white print for a year before 1966, a faded colour print with warm tones for 1966 to 1989, a colour snapshot with an on-camera flash for 1990 to 2005, and a soft early digital photo for a later year. Each photo looks like a real print or file of its time, never like a modern photo with a filter.",
    photoFilter: "none",
    grain: 0.09,
  },
];

export const ARCHIVE_META: DesignDirectionMeta = {
  id: "archive",
  name: "Archive",
  tagline: "Old photos from an album, each with a big label and short captions in pills.",
  description:
    'Carousels of old photos from a family album, a yearbook or an archive. Each slide is a full photo with a big label, such as "1998" or "Age 18", short captions in white pills and a comment in italics. It also has a pile of old prints for a list, two photos, a quote, a dark card for one statement, three steps and a back cover. For a story year by year, pick the Timeline format.',
  tier: "premium",
  usesImages: true,
  surfaceOptions: false,
  defaultTexture: "none",
  usageNote:
    "Uses more tokens per carousel, because each photo slide gets its own AI photo. The AI photos show invented people. To show a real person, upload your own photos in the slide editor.",
  colorHint:
    "Pick an archive look. It sets the print of the photos and the colours of the labels. Your first colour is the big label, so Edos makes it lighter when it is too dark to read over a photo. Your second colour is the caption pills.",
  fontPairings: ARCHIVE_FONT_PAIRINGS,
  palettePresets: ARCHIVE_LOOKS,
  editions: [
    {
      key: "archive",
      label: "Archive",
      suffix: "archive",
      summary:
        "8 slide types: a cover, a pile of old prints for a list, a photo with captions, two photos, a quote, a statement, three steps and a back cover.",
      tokenTier: "premium",
      credits: CREDIT_RATES.photo_carousel,
    },
  ],
};

/**
 * The colour under a label over a photo: the shade at the foot of a photo over a mid-tone. A
 * label passes 4.55:1 on it, so it also passes on the darker cards.
 */
const SHADED_PHOTO = "#2A2A2A";
/** The colour of the line in italics, the quotes and the statements. */
const WHITE = "#FFFFFF";

/** The prints of the album cover. Four prints fill the pile (see src/templates/collage.ts). */
const FRAME_SLOTS = ["frame_1", "frame_2", "frame_3", "frame_4"];

/** The steps of the "three_steps" slide. */
const STEP_NUMBERS = [1, 2, 3] as const;

/** The slide types, in their usual order in a carousel. */
const SLIDE_TYPES = [
  "cover",
  "album",
  "captioned_photo",
  "two_photos",
  "quote",
  "statement",
  "three_steps",
  "back_cover",
] as const;

function resolveFontPairing(id?: string): ArchivePairing {
  return ARCHIVE_FONT_PAIRINGS.find((p) => p.id === id) ?? ARCHIVE_FONT_PAIRINGS[0]!;
}

function resolveLook(id?: string): ArchiveLook {
  return ARCHIVE_LOOKS.find((l) => l.id === id) ?? ARCHIVE_LOOKS[0]!;
}

/** The colours of a style. Each ink is the colour of the text on its ground. */
interface ArchiveColours {
  ground: string;
  label: string;
  labelInk: string;
  pill: string;
  pillInk: string;
}

/**
 * The label and the pills come from the brand's own two colours when it gives them, else from
 * the look. A label sits over a photo, so it must read on a shaded photo. A pill carries its own
 * text, so its ink is black or white, whichever reads better.
 */
function resolveColours(input: BrandDirectionInput, look: ArchiveLook): ArchiveColours {
  const [ground, lookLabel, lookPill] = look.grounds as [string, string, string];
  const own = input.colors.map((c) => normalizeHex(c)).filter((c): c is string => c !== null);
  const label = solveAccentOnGround(own[0] ?? lookLabel, SHADED_PHOTO);
  const pill = solveAccessibleGround(own[1] ?? lookPill);
  return { ground, label, labelInk: solveAccessibleGround(label).ink, pill: pill.ground, pillInk: pill.ink };
}

/** The one swatch of an Archive style. A card is a caption pill. */
function buildPalette(colours: ArchiveColours): PaletteSwatch[] {
  return [{ ground: colours.ground, ink: WHITE, card_bg: colours.pill, card_ink: colours.pillInk, accent: colours.label }];
}

function buildVoicePrefix(input: BrandDirectionInput): string {
  const brief = input.brandBrief.trim();
  const base = brief ? `Brand: ${input.brandName.trim()} (${brief}). ` : `Brand: ${input.brandName.trim()}. `;
  return (
    base +
    "Write like the captions of an old family album: short facts in the present tense, plain words, real places and real numbers. Write in sentence case and never in ALL CAPS, because the template sets the case of the labels. Never use hype words (ban Unlock, Elevate, Seamless, Empower, Supercharge, Game-changer)."
  );
}

function buildArchiveSchema(params: {
  slug: string;
  input: BrandDirectionInput;
  pairing: ArchivePairing;
  palette: PaletteSwatch[];
  look: ArchiveLook;
}): SlotSchema {
  const { slug, input, pairing, palette, look } = params;
  const voice = buildVoicePrefix(input);

  const stepSlots = STEP_NUMBERS.map((n): [string, SlotDef] => [
    `step_${n}`,
    {
      type: "short_text",
      soft_char_limit: 44,
      applies_to: "middle_slides",
      guidance: `Step ${n}: one point that the reader can act on, as a plain action. At most 8 words.`,
    },
  ]);

  const slots: Record<string, SlotDef> = {
    headline: {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "all_slides",
      guidance: `${voice} The title of the slide: the idea or its point in 3 to 8 words, in sentence case.`,
    },
    hook: {
      type: "short_text",
      soft_char_limit: 44,
      applies_to: "slide_1_only",
      guidance: 'One caption under the cover title that makes the reader swipe, such as "What the old photos already knew". At most 8 words.',
    },
    marker: {
      type: "short_text",
      soft_char_limit: 10,
      applies_to: "middle_slides",
      guidance:
        'The big label over the captions: a short word or number that names the slide, such as a year, an age, a step or a place ("1998", "Age 18", "Step 2", "Lagos"). At most 10 characters. The labels of one carousel have one form. Labels that count or give a time go forward from slide to slide.',
    },
    line_1: {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "middle_slides",
      guidance:
        'The first caption: one short fact, in the present tense, such as "Leaves home for a job in Lagos". At most 7 words.',
    },
    line_2: {
      type: "short_text",
      soft_char_limit: 40,
      applies_to: "middle_slides",
      guidance: "The second caption: the next fact, the cost or the reason, in the same form as the first. At most 7 words.",
    },
    aside: {
      type: "short_text",
      soft_char_limit: 44,
      applies_to: "middle_slides",
      guidance:
        'A short comment in italics under the captions: what the slide means, or the turn that nobody saw, such as "Nobody saw it at the time." One sentence, at most 8 words.',
    },
    marker_2: {
      type: "short_text",
      soft_char_limit: 10,
      applies_to: "middle_slides",
      guidance: 'The big label of the second photo, in the same form as the first label, such as "Now" or "2024".',
    },
    quote: {
      type: "paragraph",
      soft_char_limit: 100,
      applies_to: "middle_slides",
      quote: true,
      guidance: "The strongest line of the input text, in the words of the speaker. At most 18 words, no quotation marks.",
    },
    speaker: {
      type: "short_text",
      soft_char_limit: 28,
      applies_to: "middle_slides",
      guidance: 'Who says it, and when or where, such as "Ada, at 52". 1 to 5 words.',
    },
    statement: {
      type: "paragraph",
      soft_char_limit: 64,
      applies_to: "middle_slides",
      guidance:
        'The one claim or the turn of the carousel, in one plain sentence in the present tense, such as "The bank lets her go after 26 years." At most 10 words.',
    },
    note: {
      type: "short_text",
      soft_char_limit: 48,
      applies_to: "middle_slides",
      guidance: "A short line in italics under the statement: what comes of it, or why it matters. At most 9 words.",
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
      guidance: 'What the carousel is based on, in 2 to 6 words, such as "a talk on late starts". It follows the words "Based on".',
    },
    art: {
      type: "image",
      // The kind, the year and the words for a person take about 90 characters of the brief.
      soft_char_limit: 220,
      applies_to: "all_slides",
      guidance: photoArtGuidance({ dated: true }),
    },
    art_2: {
      type: "image",
      soft_char_limit: 220,
      applies_to: "middle_slides",
      guidance:
        "The second photo of two_photos, as a photo brief with the same rules as art. It shows the other side of the first photo: a later year, the change or the contrast.",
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
      slots: ["headline", "hook", "art"],
      guidance:
        "Slide 1 ONLY. The cover: the title over a full photo, and one caption that makes the reader swipe. For a list idea, use album instead.",
    },
    album: {
      slots: ["headline", "hook", ...FRAME_SLOTS],
      guidance:
        'Slide 1 ONLY, in place of cover, when the idea is a list: 3 to 7 points or times with one slide for each. The cover shows the photos of the later slides as a pile of old prints, so it has no photo of its own. The headline names the number, such as "5 rules from my grandmother".',
      soft_char_limits: { headline: 34 },
      first_only: true,
    },
    captioned_photo: {
      slots: ["marker", "line_1", "line_2", "aside", "art"],
      guidance:
        "One point on a full photo: the big label, two short captions and a comment in italics. Use it for most middle slides.",
    },
    two_photos: {
      slots: ["marker", "line_1", "marker_2", "line_2", "art", "art_2"],
      guidance:
        "Two photos, one over the other, each with its label and one caption: then and now, before and after, or two sides of one choice.",
    },
    quote: {
      slots: ["quote", "speaker", "art"],
      guidance: "The strongest line of the input text, in the words of the speaker, over a portrait.",
    },
    statement: {
      slots: ["marker", "statement", "note"],
      guidance:
        "The one claim or the turn of the carousel, on a dark card with no photo. Use it once, so that the eye rests between photos.",
    },
    three_steps: {
      slots: ["headline", ...STEP_NUMBERS.map((n) => `step_${n}`), "art"],
      guidance: "Three points that the reader can act on, as numbered captions over a photo.",
      soft_char_limits: { headline: 30 },
    },
    back_cover: {
      slots: ["headline", "offer", "action_tag", "source"],
      guidance: "Last slide ONLY. A closing line, the invitation, the action, and what the carousel is based on. It has no photo.",
      soft_char_limits: { headline: 32 },
    },
  };

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Archive`,
    group: input.brandName.trim(),
    direction: "archive",
    description: `Archive · ${look.label} · ${pairing.displayFamily} · AI archive photos.`,
    width: 1080,
    height: 1350,
    min_slides: 4,
    max_slides: 9,
    slide_number_pad: 2,
    fonts: pairing.fonts,
    palette,
    visuals: { mode: "archive_photo", look: look.print },
    slide_types: slideTypes,
    slots,
  };
}

/**
 * An auto-fit text box in a stack. It has a maximum height in place of a height, so that it is
 * as high as its text, and auto-fit shrinks the text when it passes the maximum.
 */
function stackBox(params: { slot: string; min: number; cls: string; size: number; lineHeight: number; maxLines: number; inner?: string }): string {
  const maxHeight = Math.ceil(params.size * params.lineHeight * params.maxLines) + 1;
  const inner = params.inner ?? `{{${params.slot}}}`;
  return `<div class="fit ${params.cls}" data-autofit data-fit-measure="lines" data-slot="${params.slot}" data-fit-min="${params.min}" style="max-height:${maxHeight}px;font-size:${params.size}px;line-height:${params.lineHeight}"><p>${inner}</p></div>`;
}

/** The big label of a photo, such as "Age 18", on one line. */
function markerBox(slot: string, size: number): string {
  return stackBox({ slot, min: Math.round(size * 0.55), cls: "fit--marker", size, lineHeight: 1, maxLines: 1 });
}

/**
 * The line height of a caption. A pill is the height of the font plus its padding (about 1.53em
 * in Inter), so a line of 1.66em leaves a small gap between the pills of two lines.
 */
const PILL_LINE_HEIGHT = 1.66;

/** A caption in white pills: one pill for each line of the text. */
function pillBox(params: { slot: string; size?: number; maxLines?: number; prefix?: string }): string {
  const size = params.size ?? 40;
  return stackBox({
    slot: params.slot,
    min: 24,
    cls: "fit--pill",
    size,
    lineHeight: PILL_LINE_HEIGHT,
    maxLines: params.maxLines ?? 2,
    inner: `<span class="pill">${params.prefix ?? ""}{{${params.slot}}}</span>`,
  });
}

/** A line in italics with a soft shadow, under the captions. */
function asideBox(slot: string): string {
  return stackBox({ slot, min: 24, cls: "fit--aside", size: 40, lineHeight: 1.25, maxLines: 2 });
}

/** A title in the label face. */
function titleBox(params: { slot: string; size: number; maxLines: number; min: number }): string {
  return stackBox({ slot: params.slot, min: params.min, cls: "fit--title", size: params.size, lineHeight: 0.96, maxLines: params.maxLines });
}

/** A full photo with the shade at its foot. `cls` places a photo that fills only part of the slide. */
function photo(slot: string, cls = ""): string {
  return `<div class="photo${cls ? ` ${cls}` : ""}"><img data-image-slot="${slot}" src="{{${slot}}}" alt=""><i class="shade"></i></div>`;
}

/** The grain of the film over the photos and the dark cards, under the text. */
const GRAIN = `<i class="grain"></i>`;

/** Specks of dust on a dark card, as on an old print. */
const DUST = `<i class="dust"></i>`;

/** A rule with ticks and a dot in the label colour: the dot sits at the middle, or at the end on the back cover. */
const RULER = `<i class="ruler" aria-hidden="true"></i>`;

function buildLayoutsHtml(params: { brandName: string; handle: string; website: string; logoDataUri?: string | null }): string {
  const { brandName, handle, website, logoDataUri } = params;
  const safeLogo = logoDataUri && logoDataUri.startsWith("data:image/") ? escapeStaticHtml(logoDataUri) : null;
  const brandMark = safeLogo
    ? `<img class="brand-logo" src="${safeLogo}" alt="">`
    : `<div class="brand-tile">${escapeStaticHtml(brandInitials(brandName, "AR"))}</div>`;
  const prints = FRAME_SLOTS.map(
    (name, i) => `<div class="print print--${i + 1}"><img data-image-slot="${name}" src="{{${name}}}" alt=""></div>`,
  ).join("\n    ");

  return `
  <!-- cover: Slide 1. A full photo, the title in the label colour, and one caption -->
  <section class="layout layout--cover">
    ${photo("art", "photo--deep")}
    ${GRAIN}
    <div class="stack">
      ${titleBox({ slot: "headline", size: 112, maxLines: 3, min: 60 })}
      ${pillBox({ slot: "hook" })}
    </div>
  </section>

  <!-- album: Slide 1 of a list. The photos of the later slides as a pile of old prints, the title and one caption -->
  <section class="layout layout--album">
    ${DUST}
    ${prints}
    ${GRAIN}
    <div class="stack">
      ${titleBox({ slot: "headline", size: 100, maxLines: 2, min: 56 })}
      ${pillBox({ slot: "hook" })}
    </div>
  </section>

  <!-- captioned_photo: a full photo, the big label, two captions in pills and a line in italics -->
  <section class="layout layout--captioned_photo">
    ${photo("art")}
    ${GRAIN}
    <div class="stack">
      ${markerBox("marker", 148)}
      ${pillBox({ slot: "line_1" })}
      ${pillBox({ slot: "line_2" })}
      ${asideBox("aside")}
    </div>
  </section>

  <!-- two_photos: two photos, one over the other, each with its label and one caption -->
  <section class="layout layout--two_photos">
    ${photo("art", "photo--top")}
    ${photo("art_2", "photo--bottom")}
    ${GRAIN}
    <div class="stack stack--top">
      ${markerBox("marker", 116)}
      ${pillBox({ slot: "line_1" })}
    </div>
    <div class="stack">
      ${markerBox("marker_2", 116)}
      ${pillBox({ slot: "line_2" })}
    </div>
  </section>

  <!-- quote: a portrait, a big quote mark, the quote and the speaker in a pill -->
  <section class="layout layout--quote">
    ${photo("art", "photo--deep")}
    ${GRAIN}
    <div class="stack">
      <span class="quote-mark" aria-hidden="true">&ldquo;</span>
      ${stackBox({ slot: "quote", min: 36, cls: "fit--quote", size: 68, lineHeight: 1.1, maxLines: 5 })}
      ${pillBox({ slot: "speaker", size: 32, maxLines: 1 })}
    </div>
  </section>

  <!-- statement: a dark card with no photo. The big label, the statement and a line in italics -->
  <section class="layout layout--statement">
    ${DUST}
    ${GRAIN}
    <div class="stack stack--centre">
      ${RULER}
      ${markerBox("marker", 220)}
      ${stackBox({ slot: "statement", min: 44, cls: "fit--statement", size: 80, lineHeight: 1.05, maxLines: 4 })}
      ${asideBox("note")}
    </div>
  </section>

  <!-- three_steps: a full photo, the title, and three numbered steps in pills -->
  <section class="layout layout--three_steps">
    ${photo("art", "photo--deeper")}
    ${GRAIN}
    <div class="stack">
      ${titleBox({ slot: "headline", size: 92, maxLines: 2, min: 52 })}
      ${STEP_NUMBERS.map((n) => pillBox({ slot: `step_${n}`, size: 38, prefix: `<b class="pill-num">${n}</b>` })).join("\n      ")}
    </div>
  </section>

  <!-- back_cover: a dark card. The closing title, the invitation, the action in a pill, and the credits -->
  <section class="layout layout--back_cover">
    ${DUST}
    ${GRAIN}
    <div class="stack stack--back">
      ${RULER}
      ${titleBox({ slot: "headline", size: 120, maxLines: 3, min: 60 })}
      ${stackBox({ slot: "offer", min: 26, cls: "fit--offer", size: 44, lineHeight: 1.35, maxLines: 4 })}
      ${stackBox({ slot: "action_tag", min: 26, cls: "fit--pill fit--action", size: 40, lineHeight: PILL_LINE_HEIGHT, maxLines: 1, inner: `<span class="pill">{{action_tag}}</span>` })}
    </div>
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

function buildArchiveHtml(params: {
  slug: string;
  brandName: string;
  handle: string;
  website: string;
  logoDataUri?: string | null;
  pairing: ArchivePairing;
  look: ArchiveLook;
  colours: ArchiveColours;
}): string {
  const { slug, brandName, handle, website, logoDataUri, pairing, look, colours } = params;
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
  --ground:${colours.ground};
  --label:${colours.label};
  --label-ink:${colours.labelInk};
  --pill:${colours.pill};
  --pill-ink:${colours.pillInk};
  --white:${WHITE};
  --photo-filter:${look.photoFilter};
  --grain:${look.grain};
  --font-title:${JSON.stringify(pairing.displayFamily)},sans-serif;
  --font-body:${JSON.stringify(pairing.bodyFamily)},sans-serif;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden}
body{
  background:var(--ground);
  color:var(--white);
  font-family:var(--font-body);
  font-weight:${pairing.bodyWeight};
  -webkit-font-smoothing:antialiased;
}
.slide{
  position:relative;
  width:1080px;
  height:1350px;
  overflow:hidden;
  background:var(--ground);
}
.layout{
  display:none;
  position:absolute;
  inset:0;
}
${typeShowCss}

/* The photos. The filter of the look gives a photo that a person uploads the same print. */
.photo{
  position:absolute;
  inset:0;
  overflow:hidden;
  background:var(--ground);
}
.photo img{
  display:block;
  width:100%;
  height:100%;
  object-fit:cover;
  object-position:50% 30%;
  filter:var(--photo-filter);
}
/* The shade at the foot of a photo, so that the label and the captions read on any photo. */
.shade{
  position:absolute;
  left:0;
  right:0;
  bottom:0;
  height:60%;
  background:linear-gradient(180deg,rgba(0,0,0,0) 0%,rgba(0,0,0,0.2) 42%,rgba(0,0,0,0.62) 100%);
}
.photo--deep .shade{
  height:72%;
  background:linear-gradient(180deg,rgba(0,0,0,0) 0%,rgba(0,0,0,0.3) 40%,rgba(0,0,0,0.74) 100%);
}
.photo--deeper .shade{
  height:82%;
  background:linear-gradient(180deg,rgba(0,0,0,0) 0%,rgba(0,0,0,0.42) 35%,rgba(0,0,0,0.8) 100%);
}
.photo--top{
  bottom:auto;
  height:671px;
}
.photo--bottom{
  top:679px;
}
.photo--top img,
.photo--bottom img{
  object-position:50% 26%;
}
.photo--top .shade,
.photo--bottom .shade{
  height:70%;
}
.grain{
  position:absolute;
  inset:0;
  pointer-events:none;
  background-image:url("${noiseTileDataUri()}");
  background-size:220px 220px;
  opacity:var(--grain);
  mix-blend-mode:overlay;
}
/* Specks of dust and a soft dark edge on a card with no photo, as on an old print. */
.dust{
  position:absolute;
  inset:0;
  pointer-events:none;
  background:
    radial-gradient(circle at 14% 22%,rgba(255,255,255,0.16) 0 1.5px,transparent 2.5px),
    radial-gradient(circle at 81% 12%,rgba(255,255,255,0.12) 0 1px,transparent 2px),
    radial-gradient(circle at 67% 38%,rgba(255,255,255,0.1) 0 2px,transparent 3px),
    radial-gradient(circle at 27% 71%,rgba(255,255,255,0.12) 0 1px,transparent 2px),
    radial-gradient(circle at 90% 64%,rgba(255,255,255,0.14) 0 1.5px,transparent 2.5px),
    radial-gradient(circle at 46% 88%,rgba(255,255,255,0.1) 0 1px,transparent 2px),
    radial-gradient(circle at 8% 93%,rgba(255,255,255,0.12) 0 2px,transparent 3px),
    radial-gradient(ellipse at 50% 45%,rgba(255,255,255,0.06) 0%,rgba(0,0,0,0) 55%,rgba(0,0,0,0.45) 100%);
}

/* The stack of text at the foot of a slide. Each box is as high as its text, so the stack grows up. */
.stack{
  position:absolute;
  left:56px;
  right:56px;
  bottom:112px;
  display:flex;
  flex-direction:column;
  align-items:center;
}
.stack--top{
  bottom:707px;
}
.stack--centre{
  top:0;
  bottom:0;
  justify-content:center;
}
/* The back cover centres its text in the space over the credits. */
.stack--back{
  top:0;
  bottom:330px;
  justify-content:center;
  align-items:flex-start;
}

/* Auto-fit contract: a bounded height, one child, unitless line-height. Each box measures its line boxes. */
.fit{
  position:relative;
  flex:none;
  width:100%;
  display:flex;
  flex-direction:column;
  justify-content:center;
  overflow:clip;
  overflow-clip-margin:16px;
  text-align:center;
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
.stack--back .fit{
  text-align:left;
}

/* The big label and the titles. */
.fit--marker,
.fit--title{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  letter-spacing:${pairing.titleTracking}em;
  text-transform:${titleCase};
  color:var(--label);
  text-shadow:0 2px 28px rgba(0,0,0,0.35);
}
.fit--marker{
  white-space:nowrap;
}
.fit--marker > *{
  white-space:nowrap;
}

/* The captions: one pill for each line of the text. The pill sits inside the line box, so the
   pills of two lines keep a small gap, and the box measures only its lines. */
.fit--pill > *{
  padding:0 0.4em;
}
.fit--pill{
  letter-spacing:-0.01em;
}
.pill{
  background:var(--pill);
  color:var(--pill-ink);
  padding:0.16em 0.4em;
  border-radius:0.26em;
  -webkit-box-decoration-break:clone;
  box-decoration-break:clone;
}
.pill-num{
  font-weight:${pairing.bodyBoldWeight};
  margin-right:0.45em;
}
.fit--action .pill{
  background:var(--label);
  color:var(--label-ink);
  font-weight:${pairing.bodyBoldWeight};
}

/* A line in italics with a soft shadow. */
.fit--aside{
  font-style:italic;
  color:var(--white);
  text-shadow:0 2px 14px rgba(0,0,0,0.6),0 1px 3px rgba(0,0,0,0.4);
}

/* The quote, the statement and the invitation, in white. */
.fit--quote,
.fit--statement{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  letter-spacing:${(pairing.titleTracking / 2).toFixed(3)}em;
  color:var(--white);
  text-shadow:0 2px 24px rgba(0,0,0,0.4);
}
.fit--offer{
  color:var(--white);
}

/* The gaps in a stack. */
.fit--title + .fit--pill,
.fit--marker + .fit--pill{
  margin-top:10px;
}
/* Two captions keep a wider gap than the two lines of one caption, so that each caption reads as one. */
.fit--pill + .fit--pill{
  margin-top:10px;
}
.fit--pill + .fit--aside{
  margin-top:14px;
}
.fit--title + .fit--pill.fit--action{
  margin-top:0;
}
.fit--marker + .fit--statement{
  margin-top:28px;
}
.fit--statement + .fit--aside{
  margin-top:30px;
}
.fit--quote + .fit--pill{
  margin-top:26px;
}
.fit--title + .fit--offer{
  margin-top:40px;
}
.fit--offer + .fit--action{
  margin-top:44px;
}
.stack--back .fit--pill > *{
  padding:0 0.4em 0 0;
}
.quote-mark{
  display:block;
  height:120px;
  margin-bottom:6px;
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:260px;
  line-height:0.9;
  color:var(--label);
  text-shadow:0 2px 28px rgba(0,0,0,0.35);
}

/* A thin rule with ticks, and a dot in the label colour with a soft ring. */
.ruler{
  display:block;
  position:relative;
  flex:none;
  width:100%;
  height:40px;
  margin-bottom:56px;
  background:
    linear-gradient(rgba(255,255,255,0.6),rgba(255,255,255,0.6)) 0 50%/100% 2px no-repeat,
    repeating-linear-gradient(90deg,rgba(255,255,255,0.4) 0 2px,transparent 2px 60px) 0 50%/100% 16px no-repeat;
}
.ruler::after{
  content:"";
  position:absolute;
  left:50%;
  top:50%;
  width:26px;
  height:26px;
  margin:-13px 0 0 -13px;
  border-radius:50%;
  background:var(--label);
  box-shadow:0 0 0 9px color-mix(in srgb,var(--label) 24%,transparent);
}
.stack--back .ruler::after{
  left:auto;
  right:0;
  margin:-13px 0 0 0;
}

/* The pile of old prints on the album cover. An empty print (a 1x1 GIF) hides. */
.print{
  position:absolute;
  width:400px;
  height:470px;
  padding:16px 16px 52px;
  background:#F3EFE6;
  box-shadow:0 18px 40px rgba(0,0,0,0.55),0 2px 6px rgba(0,0,0,0.4);
}
.print img{
  display:block;
  width:100%;
  height:100%;
  object-fit:cover;
  object-position:50% 30%;
  filter:var(--photo-filter);
}
.print:has(img[src^="data:image/gif"]){
  display:none;
}
.print--1{left:100px;top:70px;transform:rotate(-4deg)}
.print--2{left:584px;top:52px;transform:rotate(3deg)}
.print--3{left:124px;top:470px;transform:rotate(2.5deg)}
.print--4{left:566px;top:452px;transform:rotate(-2deg)}
.layout--album .stack{
  bottom:104px;
}

/* The credits of the back cover. */
.credits{
  position:absolute;
  left:56px;
  right:56px;
  bottom:112px;
  display:flex;
  align-items:center;
  gap:28px;
  padding-top:36px;
  border-top:2px solid rgba(255,255,255,0.22);
}
.brand-logo{
  width:112px;
  height:112px;
  object-fit:contain;
}
.brand-tile{
  flex:none;
  width:112px;
  height:112px;
  display:flex;
  align-items:center;
  justify-content:center;
  background:var(--label);
  color:var(--label-ink);
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-size:44px;
  letter-spacing:${pairing.titleTracking}em;
}
.credits-lines{
  flex:1 1 0;
  min-width:0;
  display:flex;
  flex-direction:column;
  gap:6px;
  font-size:26px;
  line-height:1.3;
  color:rgba(255,255,255,0.86);
}
.credit-name{
  font-weight:${pairing.bodyBoldWeight};
  color:var(--white);
  font-size:30px;
}
.credit-based{
  display:flex;
  align-items:baseline;
  gap:10px;
}
.credit-role{
  flex:none;
  font-style:italic;
}
.fit--source{
  flex:1 1 0;
  min-width:0;
  text-align:left;
}

/* The footer: the handle, and a cue for the next slide. */
.foot{
  position:absolute;
  left:56px;
  right:56px;
  bottom:40px;
  display:flex;
  align-items:center;
  gap:24px;
  font-size:24px;
  line-height:1.2;
  font-weight:${pairing.bodyWeight};
  color:rgba(255,255,255,0.86);
  text-shadow:0 1px 8px rgba(0,0,0,0.6);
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
${buildLayoutsHtml({ brandName, handle, website, logoDataUri })}
  <footer class="foot">
    <span class="foot-handle">${safeHandle}</span>
    <span class="foot-cue"><span class="cue--swipe">Swipe →</span><span class="cue--page">{{slide_number}} / {{slide_count}}</span><span class="cue--end">The end</span></span>
  </footer>
</div>
</body>
</html>
`;
}

/** The baker of the sample, in the same words in each brief that shows her. */
const SAMPLE_BAKER = "a Black woman with dark brown skin and a round face";

/**
 * The sample copy of a new style: a talk on late starts, told as the life of a baker who opened
 * her first bakery at 52. It goes year by year, as the Timeline format does, because the labels
 * of an age show the design best. The previews of a new style show it with sample photos.
 */
function buildOriginalCopy(input: BrandDirectionInput): CompiledTemplateBundle["originalCopy"] {
  const action = input.website.trim() || input.handle.trim() || `Follow ${input.brandName.trim()}`;
  const slides = [
    {
      slide_index: 1,
      type: "cover",
      headline: "She opened her first bakery at 52.",
      hook: "Every year before it, in photos.",
      art: `portrait: 1993, ${SAMPLE_BAKER}, 52, with short grey hair and a flour-dusted apron, smiles in the door of a small bakery`,
    },
    {
      slide_index: 2,
      type: "captioned_photo",
      marker: "Age 9",
      line_1: "Bakes her first loaf with her grandmother",
      line_2: "Burns it, and bakes another",
      aside: "She never forgets the smell.",
      art: "scene: 1950, a Black girl of 9 with dark brown skin, a round face and two short braids, kneads dough beside her grandmother at a wooden kitchen table",
    },
    {
      slide_index: 3,
      type: "captioned_photo",
      marker: "Age 23",
      line_1: "Takes a bank job to pay the rent",
      line_2: "Bakes for friends every Sunday",
      aside: "The dream goes on a shelf.",
      art: `portrait: 1964, ${SAMPLE_BAKER}, 23, with short pressed black hair and a white blouse, in a studio`,
    },
    {
      slide_index: 4,
      type: "statement",
      marker: "Age 49",
      statement: "The bank lets her go after 26 years.",
      note: "She calls it the best bad day of her life.",
    },
    {
      slide_index: 5,
      type: "two_photos",
      marker: "Age 30",
      line_1: "Counts other people's money",
      marker_2: "Age 52",
      line_2: "Sells out of bread by 10 a.m.",
      art: `scene: 1971, ${SAMPLE_BAKER}, 30, with short pressed black hair, counts banknotes behind a bank counter`,
      art_2: `scene: 1993, ${SAMPLE_BAKER}, 52, with short grey hair, hands a loaf of bread to a customer across her bakery counter`,
    },
    {
      slide_index: 6,
      type: "quote",
      quote: "I was not late. I was getting ready.",
      speaker: "Ada, at 52",
      art: `portrait: 1993, ${SAMPLE_BAKER}, 52, with short grey hair, laughs with flour on her cheek`,
    },
    {
      slide_index: 7,
      type: "three_steps",
      headline: "What her story teaches",
      step_1: "Keep the skill alive, even on Sundays",
      step_2: "Save a little for the leap",
      step_3: "Start at the age you are",
      art: "symbol: 1993, a tray of fresh round loaves on a wooden bakery shelf in morning light",
    },
    {
      slide_index: 8,
      type: "back_cover",
      headline: "Start at the age you are.",
      offer: input.brandBrief.trim() || "The thing that you put on a shelf is still there. Take it down this week.",
      action_tag: action,
      source: "a talk on late starts",
    },
  ];
  return { slide_count: slides.length, slides };
}

export function compileArchiveDirection(
  input: BrandDirectionInput,
  slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
): CompiledTemplateBundle[] {
  const pairing = resolveFontPairing(input.fontPairingId);
  const look = resolveLook(input.palettePresetId);
  const colours = resolveColours(input, look);
  const palette = buildPalette(colours);

  return input.editions.map((edition) => {
    const editionMeta = ARCHIVE_META.editions.find((e) => e.key === edition) ?? ARCHIVE_META.editions[0]!;
    const slug = slugForEdition(edition, editionMeta.suffix);
    const schema = buildArchiveSchema({ slug, input, pairing, palette, look });
    const html = buildArchiveHtml({
      slug,
      brandName: input.brandName.trim(),
      handle: input.handle.trim(),
      website: input.website.trim(),
      logoDataUri: input.logoDataUri,
      pairing,
      look,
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
