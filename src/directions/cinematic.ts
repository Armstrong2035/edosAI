import { CREDIT_RATES } from "../credits/rates.js";
import { normalizeHex, solveAccentOnGround } from "./contrast.js";
import { brandInitials, escapeStaticHtml } from "./html.js";
import { noiseTileDataUri } from "./textures.js";
import type {
  BrandDirectionInput,
  CompiledTemplateBundle,
  DesignDirectionMeta,
  DirectionEditionKey,
  FontPairingOption,
  PalettePreset,
} from "./types.js";
import type { ArtKind, PaletteSwatch, SlideTypeDef, SlotDef, SlotSchema } from "../types.js";

/**
 * The "Cinematic" Design Direction.
 *
 * Each slide is a still from one short film. The still sits between two black bars, a subtitle
 * tells the story over the foot of the still, and the point of the slide is the title in the
 * lower bar. The idea plays out as scenes with one lead character, and every still of a style
 * gets the colour grade of its film look (`visuals.look`). The art is the `film_still` mode of
 * generate_slide_art.
 *
 * The output obeys every rule of TEMPLATE-CONTRACT.md: a fixed 1080x1350 canvas, one layout per
 * slide type, an auto-fit box for each text slot, unitless line heights and local fonts only.
 * Each text box measures its line boxes (`data-fit-measure="lines"`), because a subtitle sits at
 * the foot of its box.
 */

const INTER_FACES = [
  { family: "Inter", file: "../_fonts/inter-latin-400-normal.woff2", weight: 400 as const },
  { family: "Inter", file: "../_fonts/inter-latin-600-normal.woff2", weight: 600 as const },
  { family: "Inter", file: "../_fonts/inter-latin-700-normal.woff2", weight: 700 as const },
];

/** A font pairing of Cinematic: a title face for the bars and Inter for the subtitles. */
interface CinematicPairing extends FontPairingOption {
  titleStyle: "normal" | "italic";
  /** The letter spacing of the titles, in em. */
  titleTracking: number;
}

export const CINEMATIC_FONT_PAIRINGS: CinematicPairing[] = [
  {
    id: "dm_serif_inter",
    label: "DM Serif Display + Inter",
    note: "Classic film titles over clean, easy subtitles.",
    displayFamily: "DM Serif Display",
    displayWeight: 400,
    bodyFamily: "Inter",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    titleStyle: "normal",
    titleTracking: -0.01,
    fonts: [{ family: "DM Serif Display", file: "../_fonts/dm-serif-display-latin-400-normal.woff2", weight: 400 }, ...INTER_FACES],
  },
  {
    id: "cinzel_inter",
    label: "Cinzel + Inter",
    note: "Carved capitals, like the poster of an epic.",
    displayFamily: "Cinzel",
    displayWeight: 600,
    bodyFamily: "Inter",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    titleStyle: "normal",
    titleTracking: 0.02,
    fonts: [{ family: "Cinzel", file: "../_fonts/cinzel-latin-600-normal.woff2", weight: 600 }, ...INTER_FACES],
  },
  {
    id: "garamond_inter",
    label: "EB Garamond Italic + Inter",
    note: "Quiet italic titles for a personal, arthouse feel.",
    displayFamily: "EB Garamond",
    displayWeight: 500,
    bodyFamily: "Inter",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    titleStyle: "italic",
    titleTracking: -0.005,
    fonts: [
      { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-500-italic.woff2", weight: 500, style: "italic" },
      ...INTER_FACES,
    ],
  },
];

/**
 * A film look: the colour grade of the stills and the colours of the slide. `grounds` holds the
 * colour of the bars, of the subtitles and of the accent, in this order, so that the form shows
 * them as the dots of the look.
 */
interface FilmLook extends PalettePreset {
  /** The grade of every still, in words. It becomes `visuals.look`, and the art tool reads it. */
  grade: string;
  /** The opacity of the film grain over the stills. */
  grain: number;
}

export const CINEMATIC_FILM_LOOKS: FilmLook[] = [
  {
    id: "golden_hour",
    label: "Golden Hour",
    note: "Warm amber light and cream subtitles, like a film shot at sunset.",
    grounds: ["#0B0907", "#FFE6A6", "#F0A548"],
    grade: "A warm golden-hour grade: amber highlights, soft brown shadows, a gentle glow around bright lights, the look of 35mm colour film.",
    grain: 0.16,
  },
  {
    id: "teal_amber",
    label: "Teal & Amber",
    note: "Cool shadows and warm skin, like a modern drama.",
    grounds: ["#05090C", "#FFF3B8", "#38C6B8"],
    grade: "A teal and amber grade: cool teal shadows, warm amber skin tones, deep contrast, the look of a digital cinema camera with a fine grain.",
    grain: 0.14,
  },
  {
    id: "noir",
    label: "Noir",
    note: "Black and white, with hard light and white subtitles.",
    grounds: ["#000000", "#FFFFFF", "#D4D4D4"],
    grade: "Black-and-white film noir: fully monochrome with no colour at all, deep blacks, hard light from one side, bright highlights, the look of black-and-white 35mm film with visible grain.",
    grain: 0.22,
  },
  {
    id: "neon_night",
    label: "Neon Night",
    note: "Night scenes in magenta and cyan light.",
    grounds: ["#07050C", "#F6EEFF", "#FF5FB0"],
    grade: "A night grade lit by coloured practical lights: magenta and cyan light on faces, blue-black shadows, wet reflections on the ground, the look of a night shoot on a fast cinema lens.",
    grain: 0.16,
  },
  {
    id: "cold_morning",
    label: "Cold Morning",
    note: "Soft grey daylight and pale blue subtitles.",
    grounds: ["#070A0E", "#E8F1FF", "#8CB6FF"],
    grade: "A cold, quiet grade: muted blue-grey tones, soft overcast daylight, low saturation, the look of a slow drama shot in winter.",
    grain: 0.14,
  },
];

export const CINEMATIC_META: DesignDirectionMeta = {
  id: "cinematic",
  name: "Cinematic",
  tagline: "Each slide is a still from a film, with a subtitle that tells the story.",
  description:
    "Carousels that read like a short film. Each slide is an AI film still between black bars, with a subtitle, a title and a scene number. The idea plays out as scenes of one story with one lead character and one colour grade, plus close-ups with dialogue, a split screen, three takes, a silent-film title card and end credits.",
  tier: "premium",
  usesImages: true,
  surfaceOptions: false,
  defaultTexture: "none",
  usageNote: "Uses more tokens per carousel, because each scene gets its own AI film still.",
  colorHint:
    "Pick a film look. It sets the colour grade of the stills and the colours of the subtitles. Your own colours change only the subtitles and the accent.",
  fontPairings: CINEMATIC_FONT_PAIRINGS,
  palettePresets: CINEMATIC_FILM_LOOKS,
  editions: [
    {
      key: "cinematic",
      label: "Cinematic",
      suffix: "cinematic",
      summary:
        "8 slide types: an opening shot, a film strip for a list, scenes, close-ups with dialogue, a split screen, three takes, a title card and end credits.",
      tokenTier: "premium",
      credits: CREDIT_RATES.photo_carousel,
    },
  ],
};

/** The colour of the titles in the bars. */
const TITLE_INK = "#F4F1EA";
/** The colour of a frame of the film strip before its still loads. */
const FRAME_BG = "#161514";

/** The frames of the film strip on a list cover. Five frames fit across the slide (see src/templates/collage.ts). */
const FRAME_SLOTS = ["frame_1", "frame_2", "frame_3", "frame_4", "frame_5"];

/** The rows of the "takes" slide. */
const TAKE_SLOTS = ["take_1", "take_2", "take_3"];

/** The slide types, in their usual order in a carousel. */
const SLIDE_TYPES = [
  "opening_shot",
  "film_strip",
  "scene",
  "close_up",
  "split_screen",
  "takes",
  "intertitle",
  "end_credits",
] as const;

function resolveFontPairing(id?: string): CinematicPairing {
  return CINEMATIC_FONT_PAIRINGS.find((p) => p.id === id) ?? CINEMATIC_FONT_PAIRINGS[0]!;
}

function resolveFilmLook(id?: string): FilmLook {
  return CINEMATIC_FILM_LOOKS.find((l) => l.id === id) ?? CINEMATIC_FILM_LOOKS[0]!;
}

/**
 * The one swatch of a Cinematic style. The bars come from the film look. The subtitles and the
 * accent come from the brand's own two colours when it gives them, else from the look. Each of
 * them passes 4.55:1 against the bars.
 */
function resolvePalette(input: BrandDirectionInput, look: FilmLook): PaletteSwatch[] {
  const [bar, lookSubtitle, lookAccent] = look.grounds as [string, string, string];
  const own = input.colors.map((c) => normalizeHex(c)).filter((c): c is string => c !== null);
  return [
    {
      ground: bar,
      ink: TITLE_INK,
      card_bg: FRAME_BG,
      card_ink: solveAccentOnGround(own[0] ?? lookSubtitle, bar),
      accent: solveAccentOnGround(own[1] ?? lookAccent, bar),
    },
  ];
}

function buildVoicePrefix(input: BrandDirectionInput): string {
  const brief = input.brandBrief.trim();
  const base = brief ? `Brand: ${input.brandName.trim()} (${brief}). ` : `Brand: ${input.brandName.trim()}. `;
  return (
    base +
    "Write like a screenwriter who teaches: spoken words, short lines, sentence case, concrete moments and real numbers. Never ALL CAPS, except the name of a speaker. Never use hype words (ban Unlock, Elevate, Seamless, Empower, Supercharge, Game-changer)."
  );
}

/** What each kind of still shows, for the writer. generate_slide_art reads the kind. */
const SHOT_NOTES: Record<Extract<ArtKind, "scene" | "portrait" | "symbol">, string> = {
  scene: "a wide or medium shot of the lead in one moment of the story",
  portrait: "a close-up of the face of the lead or of one other character, with one clear emotion",
  symbol: "an insert shot: a close-up of one object or one pair of hands that matters in the story",
};

/**
 * The writer's rules for the still of each slide. A film keeps one lead and changes the shot, so
 * the rules ask for continuity of the lead and for variety of the shot and the place.
 */
function buildStillGuidance(): string {
  const kinds = Object.entries(SHOT_NOTES).map(([kind, note]) => `${kind} (${note})`);
  return (
    'Start with one shot kind, a colon, then a 1-sentence shot brief, for example "scene: wide shot, the lead, a woman in her thirties with short locs and a mustard cardigan, walks out of a quiet office at night". ' +
    `Kinds: ${kinds.join("; ")}. ` +
    "Tell one story with one lead character. Describe the lead in the same words in every brief that shows them: age, hair and one piece of clothing. " +
    "Use scene or portrait on slide 1, because a face or a moment stops the scroll. Never the same kind on two slides in a row. Change the place or the time of day from scene to scene, as a film does. " +
    "When the input text does not say who the lead is, choose any age, gender and skin tone. " +
    "Name real places, light and materials. Never ask for text, subtitles, signs, screens with words, logos or black bars in the frame."
  );
}

function buildCinematicSchema(params: {
  slug: string;
  input: BrandDirectionInput;
  pairing: CinematicPairing;
  palette: PaletteSwatch[];
  look: FilmLook;
}): SlotSchema {
  const { slug, input, pairing, palette, look } = params;
  const voice = buildVoicePrefix(input);
  const stillGuidance = buildStillGuidance();

  const slots: Record<string, SlotDef> = {
    kicker: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "slide_1_only",
      guidance:
        'A small line over the opening still, in the voice of a film poster, such as "A lesson in five scenes" or "Based on a true mistake". 2 to 6 words.',
    },
    headline: {
      type: "short_text",
      soft_char_limit: 44,
      applies_to: "all_slides",
      guidance: `${voice} The title of the slide: its point in 3 to 7 words, in sentence case. It sits in the black bar under the still, so it must make sense without the still.`,
    },
    twist: {
      type: "short_text",
      soft_char_limit: 70,
      applies_to: "slide_1_only",
      guidance:
        "The first line of the story, as a subtitle: what the lead says or thinks when the problem starts. At most 12 words, no quotation marks.",
    },
    subtitle: {
      type: "short_text",
      soft_char_limit: 92,
      applies_to: "middle_slides",
      guidance:
        "One line of narration or dialogue that moves the story on and carries the point. Write it like a subtitle: spoken words, at most 16 words, no quotation marks.",
    },
    speaker: {
      type: "short_text",
      soft_char_limit: 20,
      applies_to: "middle_slides",
      guidance: 'The name of the character who speaks, in capitals as in a screenplay, such as "THE COACH" or "MAYA". 1 to 3 words.',
    },
    quote: {
      type: "short_text",
      soft_char_limit: 100,
      applies_to: "middle_slides",
      guidance:
        "The line that the character says: the turn of the story, or the lesson in their own words. At most 18 words, no quotation marks.",
    },
    top_label: {
      type: "short_text",
      soft_char_limit: 22,
      applies_to: "middle_slides",
      guidance: 'A label for the top still, such as "What we think" or "Before". 1 to 3 words.',
    },
    top_line: {
      type: "short_text",
      soft_char_limit: 64,
      applies_to: "middle_slides",
      guidance: "One subtitle over the top still: the usual way, the myth or the before. At most 12 words.",
    },
    bottom_label: {
      type: "short_text",
      soft_char_limit: 22,
      applies_to: "middle_slides",
      guidance: 'A label for the bottom still, such as "What works" or "After". 1 to 3 words.',
    },
    bottom_line: {
      type: "short_text",
      soft_char_limit: 64,
      applies_to: "middle_slides",
      guidance: "One subtitle over the bottom still: the better way, the truth or the after. At most 12 words.",
    },
    take_1: {
      type: "short_text",
      soft_char_limit: 36,
      applies_to: "middle_slides",
      guidance: "Take 1: a first attempt that fails, starting with ✗ (2 to 6 words).",
    },
    take_2: {
      type: "short_text",
      soft_char_limit: 36,
      applies_to: "middle_slides",
      guidance: "Take 2: a second attempt that fails, starting with ✗ (2 to 6 words).",
    },
    take_3: {
      type: "short_text",
      soft_char_limit: 36,
      applies_to: "middle_slides",
      guidance: "Take 3: the attempt that works, starting with ✓ (2 to 6 words).",
    },
    line: {
      type: "paragraph",
      soft_char_limit: 110,
      applies_to: "middle_slides",
      quote: true,
      guidance:
        "The key line of the talk, as the title card of a silent film: one or two short sentences, at most 20 words, no quotation marks.",
    },
    note: {
      type: "short_text",
      soft_char_limit: 56,
      applies_to: "middle_slides",
      guidance: "A short line under the card: who said it, or what it means for the reader. At most 10 words.",
    },
    offer: {
      type: "paragraph",
      soft_char_limit: 100,
      applies_to: "last_slide_only",
      guidance: "One or two short sentences: the next step, or the invitation.",
    },
    action_tag: {
      type: "short_text",
      soft_char_limit: 30,
      applies_to: "last_slide_only",
      guidance: `2 to 5 words: the exact action or place${input.website ? ` (such as "${input.website}")` : ""}.`,
    },
    source: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "last_slide_only",
      guidance: 'What the carousel is based on, in 2 to 6 words, such as "a 40-minute talk on growth". It follows the words "Based on".',
    },
    count: {
      type: "short_text",
      soft_char_limit: 2,
      applies_to: "slide_1_only",
      guidance:
        'The number of things in the list, in digits only (for example "7"). It must equal the number of list slides that follow.',
    },
    art: {
      type: "image",
      // The kind label and the words for the lead take about 70 characters of the brief.
      soft_char_limit: 200,
      applies_to: "all_slides",
      guidance: stillGuidance,
    },
    art_2: {
      type: "image",
      soft_char_limit: 200,
      applies_to: "middle_slides",
      guidance:
        "The bottom still of a split screen, as a shot brief with the same rules as art. It shows the same lead, in the better way or after the change.",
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
    opening_shot: {
      slots: ["kicker", "headline", "twist", "art"],
      guidance:
        "Slide 1 ONLY. The opening still of the film: a scroll-stopping title and the first line of the story. The still shows the lead in the moment where the problem starts. A plain title over a calm still is a failure. For a list idea, use film_strip instead.",
      soft_char_limits: { headline: 42 },
    },
    film_strip: {
      slots: ["count", "headline", "twist", ...FRAME_SLOTS],
      guidance:
        'Slide 1 ONLY, in place of opening_shot, when the idea is a list: 3 to 7 things with one slide for each thing. The count is huge, so the headline names the things without the number (for example "habits that keep a marriage strong"). The cover shows the stills of the later slides on a film strip, so it has no still of its own.',
      soft_char_limits: { headline: 54 },
      first_only: true,
    },
    scene: {
      slots: ["subtitle", "headline", "art"],
      guidance:
        "One beat of the story: a still, one subtitle line over it, and the point as the title in the bar. Use it for most middle slides.",
    },
    close_up: {
      slots: ["speaker", "quote", "art"],
      guidance:
        "A full-frame close-up where one character says the key line, written as in a screenplay: the name of the speaker, then the line. The still is a portrait of that character.",
    },
    split_screen: {
      slots: ["headline", "top_label", "top_line", "bottom_label", "bottom_line", "art", "art_2"],
      guidance:
        "Two stills, one over the other: the usual way on top and the better way below, or before and after. The title between them names the difference.",
      soft_char_limits: { headline: 34 },
    },
    takes: {
      slots: ["headline", ...TAKE_SLOTS, "art"],
      guidance:
        "Three takes of the same shot under one still: two attempts that fail (✗), then the one that works (✓).",
      soft_char_limits: { headline: 36 },
    },
    intertitle: {
      slots: ["line", "note"],
      guidance:
        "A black title card with no still, as in a silent film. Use it once for the key line of the talk, so that the eye rests between stills.",
    },
    end_credits: {
      slots: ["headline", "offer", "action_tag", "source"],
      guidance:
        "Last slide ONLY. The end credits: a closing line, the invitation, the action, and what the carousel is based on.",
      soft_char_limits: { headline: 36 },
    },
  };

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Cinematic`,
    group: input.brandName.trim(),
    direction: "cinematic",
    description: `Cinematic · ${look.label} · ${pairing.displayFamily} · AI film stills.`,
    width: 1080,
    height: 1350,
    min_slides: 4,
    max_slides: 9,
    slide_number_pad: 2,
    fonts: pairing.fonts,
    palette,
    visuals: { mode: "film_still", look: look.grade },
    slide_types: slideTypes,
    slots,
  };
}

/** A small ornament of a silent-film title card: two rules and a diamond. */
const CARD_ORNAMENT = `<svg viewBox="0 0 240 24" aria-hidden="true"><path d="M0 12h98M142 12h98"/><path d="M120 2l10 10-10 10-10-10z"/></svg>`;

/** An auto-fit text box. Each box measures its line boxes, so the text can sit at its foot. */
function fitBox(params: { slot: string; min: number; cls: string; style: string; tag?: string }): string {
  const tag = params.tag ?? "p";
  return `<div class="fit ${params.cls}" data-autofit data-fit-measure="lines" data-slot="${params.slot}" data-fit-min="${params.min}" style="${params.style}"><${tag}>{{${params.slot}}}</${tag}></div>`;
}

function picture(slot: string, cls: string, style: string): string {
  return `<div class="picture ${cls}" style="${style}"><img data-image-slot="${slot}" src="{{${slot}}}" alt=""></div>`;
}

const SCENE_TAG = `<div class="scene-tag">Scene {{slide_number}}</div>`;

function buildLayoutsHtml(params: { brandName: string; handle: string; website: string; logoDataUri?: string | null }): string {
  const { brandName, handle, website, logoDataUri } = params;
  const safeLogo = logoDataUri && logoDataUri.startsWith("data:image/") ? escapeStaticHtml(logoDataUri) : null;
  const creditsMark = safeLogo
    ? `<img class="credits-logo" src="${safeLogo}" alt="">`
    : `<div class="credits-tile">${escapeStaticHtml(brandInitials(brandName, "CN"))}</div>`;
  const credit = (role: string, value: string) =>
    `<div class="credit"><span class="credit-role">${role}</span>${value}</div>`;

  return `
  <!-- opening_shot: Slide 1. A kicker in the top bar, the still, the first subtitle, the title in the lower bar -->
  <section class="layout layout--opening_shot">
    ${fitBox({ slot: "kicker", min: 16, cls: "fit--label", style: "left:64px;top:46px;width:952px;height:60px;font-size:24px;line-height:1.2" })}
    ${picture("art", "picture--subtitled", "top:140px;height:900px")}
    ${fitBox({ slot: "twist", min: 28, cls: "fit--sub", style: "left:90px;top:868px;width:900px;height:138px;font-size:44px;line-height:1.26" })}
    ${fitBox({ slot: "headline", min: 44, cls: "fit--title", tag: "h1", style: "left:64px;top:1066px;width:952px;height:180px;font-size:76px;line-height:1.04" })}
  </section>

  <!-- film_strip: Slide 1 of a list. A big count, the title, and the stills of the later slides on a film strip -->
  <section class="layout layout--film_strip">
    ${fitBox({ slot: "count", min: 120, cls: "fit--count", style: "left:64px;top:60px;width:952px;height:250px;font-size:250px;line-height:0.95" })}
    ${fitBox({ slot: "headline", min: 44, cls: "fit--title", tag: "h1", style: "left:64px;top:326px;width:952px;height:190px;font-size:76px;line-height:1.04" })}
    ${fitBox({ slot: "twist", min: 26, cls: "fit--sub fit--sub-top", style: "left:110px;top:532px;width:860px;height:112px;font-size:40px;line-height:1.26" })}
    <div class="strip" aria-hidden="true">
      <div class="strip-frames">
        ${FRAME_SLOTS.map((name) => `<div class="strip-frame"><img data-image-slot="${name}" src="{{${name}}}" alt=""></div>`).join("\n        ")}
      </div>
    </div>
  </section>

  <!-- scene: the scene number, the still with a subtitle, the point as the title in the lower bar -->
  <section class="layout layout--scene">
    ${SCENE_TAG}
    ${picture("art", "picture--subtitled", "top:140px;height:850px")}
    ${fitBox({ slot: "subtitle", min: 28, cls: "fit--sub", style: "left:90px;top:800px;width:900px;height:156px;font-size:44px;line-height:1.26" })}
    ${fitBox({ slot: "headline", min: 42, cls: "fit--title", tag: "h2", style: "left:64px;top:1018px;width:952px;height:190px;font-size:72px;line-height:1.05" })}
  </section>

  <!-- close_up: a full-frame still, and one line of dialogue in screenplay form -->
  <section class="layout layout--close_up">
    ${picture("art", "picture--full", "top:0;height:1350px")}
    ${SCENE_TAG}
    ${fitBox({ slot: "speaker", min: 18, cls: "fit--speaker", style: "left:90px;top:900px;width:900px;height:52px;font-size:26px;line-height:1.2" })}
    ${fitBox({ slot: "quote", min: 30, cls: "fit--sub fit--sub-top", style: "left:80px;top:964px;width:920px;height:246px;font-size:52px;line-height:1.24" })}
  </section>

  <!-- split_screen: two stills, one over the other, with a label and a subtitle each, and the title between them -->
  <section class="layout layout--split_screen">
    ${picture("art", "picture--subtitled", "top:0;height:560px")}
    ${fitBox({ slot: "top_label", min: 16, cls: "fit--chip", style: "left:48px;top:40px;height:54px;font-size:22px;line-height:1.2" })}
    ${fitBox({ slot: "top_line", min: 26, cls: "fit--sub", style: "left:90px;top:398px;width:900px;height:128px;font-size:40px;line-height:1.26" })}
    ${fitBox({ slot: "headline", min: 34, cls: "fit--title", tag: "h2", style: "left:64px;top:576px;width:952px;height:108px;font-size:54px;line-height:1.05" })}
    ${picture("art_2", "picture--subtitled", "top:700px;height:560px")}
    ${fitBox({ slot: "bottom_label", min: 16, cls: "fit--chip", style: "left:48px;top:740px;height:54px;font-size:22px;line-height:1.2" })}
    ${fitBox({ slot: "bottom_line", min: 26, cls: "fit--sub", style: "left:90px;top:1098px;width:900px;height:128px;font-size:40px;line-height:1.26" })}
  </section>

  <!-- takes: the still, the title, and three takes: two that fail and the one that works -->
  <section class="layout layout--takes">
    ${SCENE_TAG}
    ${picture("art", "", "top:140px;height:600px")}
    ${fitBox({ slot: "headline", min: 38, cls: "fit--title", tag: "h2", style: "left:64px;top:766px;width:952px;height:136px;font-size:62px;line-height:1.05" })}
    <div class="takes">
      ${TAKE_SLOTS.map(
        (slot, i) =>
          `<div class="take"><span class="take-no">Take ${i + 1}</span>${fitBox({ slot, min: 24, cls: "fit--take", style: "height:84px;font-size:38px;line-height:1.15" })}</div>`,
      ).join("\n      ")}
    </div>
  </section>

  <!-- intertitle: a silent-film title card with the key line, and a note under it -->
  <section class="layout layout--intertitle">
    <div class="card" aria-hidden="true">
      <div class="ornament ornament--top">${CARD_ORNAMENT}</div>
      <div class="ornament ornament--bottom">${CARD_ORNAMENT}</div>
    </div>
    ${fitBox({ slot: "line", min: 40, cls: "fit--title", style: "left:170px;top:380px;width:740px;height:480px;font-size:68px;line-height:1.16" })}
    ${fitBox({ slot: "note", min: 20, cls: "fit--note", style: "left:170px;top:900px;width:740px;height:90px;font-size:30px;line-height:1.3" })}
  </section>

  <!-- end_credits: the closing line, the invitation, the action, and the credits of the brand -->
  <section class="layout layout--end_credits">
    ${fitBox({ slot: "headline", min: 46, cls: "fit--title", tag: "h2", style: "left:64px;top:120px;width:952px;height:200px;font-size:84px;line-height:1.04" })}
    ${fitBox({ slot: "offer", min: 24, cls: "fit--offer", style: "left:120px;top:344px;width:840px;height:150px;font-size:36px;line-height:1.36" })}
    <div class="cta">${fitBox({ slot: "action_tag", min: 22, cls: "fit--cta", style: "width:600px;height:56px;font-size:34px;line-height:1.2" })}</div>
    <div class="credits">
      ${creditsMark}
      ${credit("A film by", `<span class="credit-name">${escapeStaticHtml(brandName)}</span>`)}
      ${credit("Based on", fitBox({ slot: "source", min: 24, cls: "fit--credit", style: "width:520px;height:56px;font-size:40px;line-height:1.2" }))}
      ${credit("Follow", `<span class="credit-name">${escapeStaticHtml(handle || brandName)}</span>`)}
      ${website ? credit("Watch more", `<span class="credit-name">${escapeStaticHtml(website)}</span>`) : ""}
    </div>
  </section>`;
}

function buildCinematicHtml(params: {
  slug: string;
  brandName: string;
  handle: string;
  website: string;
  logoDataUri?: string | null;
  pairing: CinematicPairing;
  palette: PaletteSwatch[];
  look: FilmLook;
}): string {
  const { slug, brandName, handle, website, logoDataUri, pairing, palette, look } = params;
  const swatch = palette[0]!;
  const safeHandle = escapeStaticHtml(handle || brandName);
  const safeWeb = escapeStaticHtml(website);
  const grain = `url("${noiseTileDataUri()}")`;
  const typeShowCss = SLIDE_TYPES.map((t) => `[data-type="${t}"] .layout--${t}{display:block}`).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeStaticHtml(slug)}</title>
<style>
:root{
  --bar:${swatch.ground};
  --title:${swatch.ink};
  --subtitle:${swatch.card_ink};
  --accent:${swatch.accent};
  --frame:${swatch.card_bg};
  --meta:rgba(244,241,234,0.62);
  --font-title:${JSON.stringify(pairing.displayFamily)},serif;
  --font-sub:${JSON.stringify(pairing.bodyFamily)},sans-serif;
  --grain:${look.grain};
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden}
body{
  background:var(--bar);
  color:var(--title);
  font-family:var(--font-sub);
  font-weight:${pairing.bodyWeight};
  -webkit-font-smoothing:antialiased;
}
.slide{
  position:relative;
  width:1080px;
  height:1350px;
  overflow:hidden;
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
  z-index:3;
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
  font-style:inherit;
  line-height:inherit;
  letter-spacing:inherit;
  text-transform:inherit;
  white-space:pre-line;
  /* Film titles and subtitles break into lines of near-equal length, never with one word alone on the last line.
     Balance keeps the count of lines, so auto-fit measures the same height. It comes after white-space, which resets the wrap mode. */
  text-wrap:balance;
}
.fit--title{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-style:${pairing.titleStyle};
  letter-spacing:${pairing.titleTracking}em;
  color:var(--title);
  text-align:center;
}
/* A subtitle: white-on-dark film type, at the foot of its box like a real subtitle. */
.fit--sub{
  font-family:var(--font-sub);
  font-weight:${pairing.bodyBoldWeight};
  color:var(--subtitle);
  text-align:center;
  justify-content:flex-end;
  text-shadow:0 2px 3px rgba(0,0,0,0.92),0 0 16px rgba(0,0,0,0.75);
}
.fit--sub-top{
  justify-content:flex-start;
}
.fit--label{
  font-family:var(--font-sub);
  font-weight:${pairing.bodyBoldWeight};
  letter-spacing:0.3em;
  text-transform:uppercase;
  color:var(--meta);
  text-align:center;
}
.fit--count{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-style:${pairing.titleStyle};
  color:var(--accent);
  text-align:center;
  font-variant-numeric:lining-nums;
}
.fit--speaker{
  font-family:var(--font-sub);
  font-weight:700;
  letter-spacing:0.3em;
  text-transform:uppercase;
  color:var(--accent);
  text-align:center;
  text-shadow:0 2px 3px rgba(0,0,0,0.9);
}
/* A label on a still: a small chip in the colour of the bars. */
.fit--chip{
  max-width:640px;
  padding:0 20px;
  background:var(--bar);
  font-family:var(--font-sub);
  font-weight:700;
  letter-spacing:0.26em;
  text-transform:uppercase;
  color:var(--accent);
}
.fit--note{
  font-family:var(--font-sub);
  font-weight:${pairing.bodyWeight};
  color:var(--meta);
  text-align:center;
}
.fit--offer{
  font-family:var(--font-sub);
  font-weight:${pairing.bodyWeight};
  color:var(--title);
  text-align:center;
}

/* A still: cover-cropped, with a soft vignette and the film grain of the look. */
.picture{
  position:absolute;
  left:0;
  width:1080px;
  z-index:0;
  overflow:hidden;
  background:var(--frame);
}
.picture img{
  display:block;
  width:100%;
  height:100%;
  object-fit:cover;
  object-position:center;
}
.picture::before{
  content:"";
  position:absolute;
  inset:0;
  z-index:1;
  pointer-events:none;
  background:radial-gradient(ellipse 78% 72% at 50% 48%,rgba(0,0,0,0) 56%,rgba(0,0,0,0.5) 100%);
}
.picture::after{
  content:"";
  position:absolute;
  inset:0;
  z-index:2;
  pointer-events:none;
  background-image:${grain};
  background-size:220px 220px;
  opacity:var(--grain);
  mix-blend-mode:overlay;
}
/* A shade at the foot of a still, so that its subtitle reads on any picture. */
.picture--subtitled::before{
  background:
    linear-gradient(180deg,rgba(0,0,0,0) 58%,rgba(0,0,0,0.6) 100%),
    radial-gradient(ellipse 78% 72% at 50% 48%,rgba(0,0,0,0) 56%,rgba(0,0,0,0.5) 100%);
}
/* A full-frame close-up: a shade at the top for the scene number and a deep shade at the foot for the dialogue. */
.picture--full::before{
  background:
    linear-gradient(180deg,rgba(0,0,0,0.78) 0%,rgba(0,0,0,0.42) 8%,rgba(0,0,0,0) 18%,rgba(0,0,0,0) 50%,rgba(0,0,0,0.82) 76%,rgba(0,0,0,0.92) 100%),
    radial-gradient(ellipse 78% 72% at 50% 40%,rgba(0,0,0,0) 56%,rgba(0,0,0,0.45) 100%);
}

/* The scene number in the top bar. */
.scene-tag{
  position:absolute;
  left:0;
  right:0;
  top:60px;
  z-index:3;
  text-align:center;
  font-family:var(--font-sub);
  font-weight:${pairing.bodyBoldWeight};
  font-size:22px;
  line-height:1.2;
  letter-spacing:0.42em;
  text-transform:uppercase;
  color:var(--meta);
  text-shadow:0 1px 3px rgba(0,0,0,0.9),0 0 14px rgba(0,0,0,0.6);
}
/* On a full-frame close-up, the scene number sits on the still, so it takes the full title colour. */
.layout--close_up .scene-tag{
  color:var(--title);
}

/* The film strip of a list cover. Edos fills the frames from the middle out. */
.strip{
  position:absolute;
  left:-90px;
  top:700px;
  width:1260px;
  height:400px;
  z-index:1;
  display:flex;
  align-items:center;
  justify-content:center;
  background:#0E0E0E;
  transform:rotate(-3deg);
  box-shadow:0 24px 60px rgba(0,0,0,0.6);
}
.strip::before,
.strip::after{
  content:"";
  position:absolute;
  left:0;
  right:0;
  height:26px;
  background-image:linear-gradient(90deg,transparent 0 12px,rgba(244,241,234,0.78) 12px 34px,transparent 34px 46px);
  background-size:46px 26px;
}
.strip::before{top:20px}
.strip::after{bottom:20px}
.strip-frames{
  display:flex;
  gap:18px;
  align-items:center;
  justify-content:center;
  height:292px;
}
.strip-frame{
  flex:none;
  width:228px;
  height:292px;
  overflow:hidden;
  background:var(--frame);
}
.strip-frame img{
  display:block;
  width:100%;
  height:100%;
  object-fit:cover;
}
/* An empty frame stays on the strip as a dark, unexposed frame, so the strip always shows five frames, as real film does. */
.strip-frame:has(img[src^="data:image/gif"]) img{
  visibility:hidden;
}

/* The takes: a slate row for each take, and a bright row for the take that works. */
.takes{
  position:absolute;
  left:96px;
  right:96px;
  top:922px;
  z-index:3;
  display:flex;
  flex-direction:column;
  gap:14px;
}
.take{
  display:flex;
  align-items:center;
  gap:32px;
  height:96px;
  padding:0 28px;
  border-top:2px solid rgba(244,241,234,0.16);
}
.take:last-child{
  border:2px solid var(--accent);
  background:color-mix(in srgb,var(--accent) 12%,transparent);
}
.take-no{
  flex:none;
  width:150px;
  font-family:var(--font-sub);
  font-weight:700;
  font-size:22px;
  letter-spacing:0.26em;
  text-transform:uppercase;
  color:var(--meta);
}
.take:last-child .take-no{
  color:var(--accent);
}
.fit--take{
  position:relative;
  flex:1 1 auto;
  font-family:var(--font-sub);
  font-weight:${pairing.bodyBoldWeight};
  color:var(--title);
}

/* The silent-film title card: a double frame, two ornaments and the grain of the film. */
.card{
  position:absolute;
  left:110px;
  top:150px;
  width:860px;
  height:1010px;
  border:3px solid rgba(244,241,234,0.78);
  box-shadow:inset 0 0 0 12px var(--bar),inset 0 0 0 14px rgba(244,241,234,0.42);
  overflow:hidden;
}
.card::after{
  content:"";
  position:absolute;
  inset:0;
  pointer-events:none;
  background-image:${grain};
  background-size:220px 220px;
  opacity:calc(var(--grain) * 1.4);
  mix-blend-mode:screen;
}
.ornament{
  position:absolute;
  left:50%;
  width:240px;
  height:24px;
  transform:translateX(-50%);
}
.ornament svg{
  display:block;
  width:100%;
  height:100%;
  fill:none;
  stroke:rgba(244,241,234,0.72);
  stroke-width:2.5;
}
.ornament--top{top:86px}
.ornament--bottom{bottom:110px}

/* The end credits: the action in an outlined box, then a column of credits. */
.cta{
  position:absolute;
  left:50%;
  top:528px;
  z-index:3;
  transform:translateX(-50%);
  padding:14px 40px;
  border:2px solid var(--accent);
}
.fit--cta{
  position:relative;
  font-family:var(--font-sub);
  font-weight:700;
  letter-spacing:0.06em;
  color:var(--accent);
  text-align:center;
}
.credits{
  position:absolute;
  left:0;
  right:0;
  top:690px;
  z-index:3;
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:20px;
}
.credits-logo{
  width:96px;
  height:96px;
  object-fit:contain;
  margin-bottom:14px;
}
.credits-tile{
  width:96px;
  height:96px;
  margin-bottom:14px;
  display:flex;
  align-items:center;
  justify-content:center;
  border:2px solid var(--title);
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-style:${pairing.titleStyle};
  font-size:40px;
  color:var(--title);
}
.credit{
  display:grid;
  grid-template-columns:400px 520px;
  column-gap:40px;
  align-items:center;
  width:960px;
  height:60px;
}
.credit-role{
  text-align:right;
  font-family:var(--font-sub);
  font-weight:${pairing.bodyBoldWeight};
  font-size:22px;
  letter-spacing:0.3em;
  text-transform:uppercase;
  color:var(--meta);
}
.credit-name,
.fit--credit{
  font-family:var(--font-title);
  font-weight:${pairing.displayWeight};
  font-style:${pairing.titleStyle};
  font-size:40px;
  line-height:1.2;
  color:var(--title);
}
.credit-name{
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.fit--credit{
  position:relative;
  text-align:left;
}

/* The meta row in the lower bar of every slide. */
.meta{
  position:absolute;
  left:64px;
  right:64px;
  bottom:34px;
  height:32px;
  z-index:4;
  display:flex;
  align-items:center;
  gap:24px;
  font-family:var(--font-sub);
  font-weight:${pairing.bodyBoldWeight};
  font-size:21px;
  letter-spacing:0.08em;
  color:var(--meta);
  text-shadow:0 1px 3px rgba(0,0,0,0.6);
}
.meta > span{
  flex:1 1 0;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.meta-mid{text-align:center}
.meta-end{
  text-align:right;
  letter-spacing:0.2em;
  text-transform:uppercase;
}
[data-type="end_credits"] .meta-start,
[data-type="end_credits"] .meta-mid{
  visibility:hidden;
}
.swipe-cue--end{
  display:none;
}
[data-role="last"] .swipe-cue--next{
  display:none;
}
[data-role="last"] .swipe-cue--end{
  display:inline;
}
</style>
</head>
<body data-role="{{slide_role}}" data-type="{{slide_type}}" data-palette="{{slide_palette}}">
<div class="slide">
${buildLayoutsHtml({ brandName, handle, website, logoDataUri })}
  <footer class="meta">
    <span class="meta-start">${safeHandle}</span>
    <span class="meta-mid">${safeWeb}</span>
    <span class="meta-end"><span class="swipe-cue--next">Swipe →</span><span class="swipe-cue--end">{{slide_number}} / {{slide_count}}</span></span>
  </footer>
</div>
</body>
</html>
`;
}

/**
 * The sample copy of a new style: the lesson of a talk on growth, told as scenes. The previews
 * of a new style show it with simple shapes in place of the stills.
 */
function buildOriginalCopy(input: BrandDirectionInput): CompiledTemplateBundle["originalCopy"] {
  const action = input.website.trim() || input.handle.trim() || `Follow ${input.brandName.trim()}`;
  const lead = "the lead, a woman in her thirties with short locs and a mustard cardigan";
  const slides = [
    {
      slide_index: 1,
      type: "opening_shot",
      kicker: "A lesson in seven scenes",
      headline: "Posting every day won't grow you.",
      twist: "I posted every day for a year. Nothing changed.",
      art: `scene: wide shot, ${lead}, sits alone on her bed at night, lit only by her phone`,
    },
    {
      slide_index: 2,
      type: "scene",
      subtitle: "Each new post took the reach of the one before it.",
      headline: "Each post steals from the last one.",
      art: `portrait: close-up, ${lead}, frowns at her phone on a crowded morning bus`,
    },
    {
      slide_index: 3,
      type: "close_up",
      speaker: "THE COACH",
      quote: "Your audience sees three of your posts a week. Make those three count.",
      art: "portrait: close-up, an older man with a grey beard and a tweed jacket leans across a cafe table to speak",
    },
    {
      slide_index: 4,
      type: "split_screen",
      headline: "Busy is not the same as good.",
      top_label: "Before",
      top_line: "Seven quick posts that nobody saved.",
      bottom_label: "After",
      bottom_line: "One clear idea that people sent to friends.",
      art: `scene: medium shot, ${lead}, types fast at a cluttered desk at midnight`,
      art_2: `scene: medium shot, ${lead}, smiles by a sunny window with a cup of coffee`,
    },
    {
      slide_index: 5,
      type: "takes",
      headline: "Three ways to fill a slot.",
      take_1: "✗ Repost an old quote",
      take_2: "✗ Chase a trending sound",
      take_3: "✓ Teach one clear idea",
      art: "symbol: insert shot, a thumb hovers over a phone on a cafe table, about to post",
    },
    {
      slide_index: 6,
      type: "intertitle",
      line: "Good ideas travel. Filler stays home.",
      note: "The rule of the talk, in six words.",
    },
    {
      slide_index: 7,
      type: "end_credits",
      headline: "Post less. Say more.",
      offer: input.brandBrief.trim() || "Pick one idea from your last talk, and give it a whole week.",
      action_tag: action,
      source: "a 40-minute talk on growth",
    },
  ];
  return { slide_count: slides.length, slides };
}

export function compileCinematicDirection(
  input: BrandDirectionInput,
  slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
): CompiledTemplateBundle[] {
  const pairing = resolveFontPairing(input.fontPairingId);
  const look = resolveFilmLook(input.palettePresetId);
  const palette = resolvePalette(input, look);

  return input.editions.map((edition) => {
    const editionMeta = CINEMATIC_META.editions.find((e) => e.key === edition) ?? CINEMATIC_META.editions[0]!;
    const slug = slugForEdition(edition, editionMeta.suffix);
    const schema = buildCinematicSchema({ slug, input, pairing, palette, look });
    const html = buildCinematicHtml({
      slug,
      brandName: input.brandName.trim(),
      handle: input.handle.trim(),
      website: input.website.trim(),
      logoDataUri: input.logoDataUri,
      pairing,
      palette,
      look,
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
