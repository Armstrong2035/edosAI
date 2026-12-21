import { buildPaletteSwatches } from "./contrast.js";
import { buildSurfaceTextureCss } from "./textures.js";
import { SHAPE_IDS } from "../templates/shapes.js";
import { CREDIT_RATES } from "../credits/rates.js";
import type {
  BrandDirectionInput,
  CompiledTemplateBundle,
  DesignDirectionMeta,
  DirectionEditionKey,
  FontPairingOption,
  PalettePreset,
  SurfaceTextureId,
} from "./types.js";
import type { ArtKind, ArtMode, PaletteSwatch, SlideTypeDef, SlotDef, SlotSchema } from "../types.js";

/**
 * The "Revibe" Design Direction (built from Koladele Olaitan's Unvibe + Flyer Carousel kit).
 *
 * Compiles a Brand Profile into standard Edos HTML templates (`template.html` +
 * `schema.json`) that obey every rule of TEMPLATE-CONTRACT.md:
 * - Solid vibrant rotating per-slide grounds (`data-palette="{{slide_palette}}"`)
 * - Pre-calculated WCAG >= 4.55:1 contrast for every ground/ink and card pair
 * - Heavy characterful display faces + Radio Canada Big body face (no banned default fonts)
 * - No gradients, no eyebrow kickers, no middot pills, no decorative 01/02/03 numbers
 * - 60px safe margins, concentric or square corners, drawn spot illustrations
 * - Dedicated non-overlapping cutout stages (`[data-image-slot="art"]`) for the 3D or 2D art
 */

const RADIO_CANADA_FACES = [
  { family: "Radio Canada Big", file: "../_fonts/radio-canada-big-latin-400-normal.woff2", weight: 400 as const },
  { family: "Radio Canada Big", file: "../_fonts/radio-canada-big-latin-600-normal.woff2", weight: 600 as const },
  { family: "Radio Canada Big", file: "../_fonts/radio-canada-big-latin-700-normal.woff2", weight: 700 as const },
];

export const REVIBE_FONT_PAIRINGS: FontPairingOption[] = [
  {
    id: "archivo_radio",
    label: "Archivo Black + Radio Canada Big",
    note: "Punchy poster headlines with clean, easy body text.",
    displayFamily: "Archivo Black",
    displayWeight: 400,
    bodyFamily: "Radio Canada Big",
    bodyWeight: 400,
    bodyBoldWeight: 700,
    fonts: [
      { family: "Archivo Black", file: "../_fonts/archivo-black-latin-400-normal.woff2", weight: 400 },
      ...RADIO_CANADA_FACES,
    ],
  },
  {
    id: "bricolage_radio",
    label: "Bricolage Grotesque 800 + Radio Canada Big",
    note: "Expressive, curvy headlines that make numbers and quotes stand out.",
    displayFamily: "Bricolage Grotesque",
    displayWeight: 800,
    bodyFamily: "Radio Canada Big",
    bodyWeight: 400,
    bodyBoldWeight: 700,
    fonts: [
      { family: "Bricolage Grotesque", file: "../_fonts/bricolage-grotesque-latin-700-normal.woff2", weight: 700 },
      { family: "Bricolage Grotesque", file: "../_fonts/bricolage-grotesque-latin-800-normal.woff2", weight: 800 },
      ...RADIO_CANADA_FACES,
    ],
  },
  {
    id: "dela_radio",
    label: "Dela Gothic One + Radio Canada Big",
    note: "Extra-heavy flyer type for loud brands, food, culture and launches.",
    displayFamily: "Dela Gothic One",
    displayWeight: 400,
    bodyFamily: "Radio Canada Big",
    bodyWeight: 400,
    bodyBoldWeight: 700,
    fonts: [
      { family: "Dela Gothic One", file: "../_fonts/dela-gothic-one-latin-400-normal.woff2", weight: 400 },
      ...RADIO_CANADA_FACES,
    ],
  },
];

export const REVIBE_PALETTE_PRESETS: PalettePreset[] = [
  {
    id: "lagos_flyer",
    label: "Lagos Flyer",
    note: "Marigold yellow, pepper red, bottle green, cobalt blue and deep plum.",
    grounds: ["#F5B700", "#D7261E", "#0B7A5C", "#163B88", "#5B2A9D", "#E85D04"],
  },
  {
    id: "cobalt_mint",
    label: "Cobalt & Signal",
    note: "Electric cobalt, crisp emerald, signal vermilion, slate ink and bright cyan.",
    grounds: ["#1849C6", "#0D8A6A", "#111317", "#D9381E", "#0096C7"],
  },
  {
    id: "atarodo_heat",
    label: "Atarodo Heat",
    note: "Warm mango, deep teal, royal blue, hot magenta and crimson close.",
    grounds: ["#F2B705", "#0E7C6B", "#2457C5", "#F04E8C", "#B81428"],
  },
  {
    id: "studio_ink",
    label: "Studio Ink & Lime",
    note: "High-contrast obsidian, acid lime, ultramarine and punchy coral.",
    grounds: ["#111317", "#A7E82A", "#1E40AF", "#FF4D2E", "#0F766E"],
  },
];

export const REVIBE_META: DesignDirectionMeta = {
  id: "revibe",
  name: "Revibe",
  tagline: "Bold, flyer-style carousels with bright colours and 3D, 2D, photo or flat shape art.",
  description:
    "Bold, flyer-style carousels. Each slide gets its own bright colour, with 3D images, flat 2D illustrations, AI photos or flat shape art, plus checklists, worked numbers and side-by-side comparisons.",
  tier: "premium",
  defaultTexture: "none",
  usageNote:
    "Uses more tokens per carousel because 3D, 2D and Photo slides generate custom images. Pick Revibe Shapes for standard token usage.",
  fontPairings: REVIBE_FONT_PAIRINGS,
  palettePresets: REVIBE_PALETTE_PRESETS,
  editions: [
    {
      key: "3d_flyer",
      label: "Revibe 3D Flyer",
      suffix: "revibe-3d",
      summary: "8 slide types with 3D images, checklists, quotes, worked numbers and side-by-side comparisons.",
      tokenTier: "premium",
      credits: CREDIT_RATES.premium_carousel,
    },
    {
      key: "2d_flyer",
      label: "Revibe 2D Flyer",
      suffix: "revibe-2d",
      summary: "The same 8 slide types, with flat 2D illustrations in place of the 3D images.",
      tokenTier: "premium",
      credits: CREDIT_RATES.premium_carousel,
    },
    {
      key: "photo_flyer",
      label: "Revibe Photo",
      suffix: "revibe-photo",
      summary: "The same 8 slide types, with AI photos: full-bleed photos under the hook, and photo cards on the coloured slides.",
      tokenTier: "premium",
      credits: CREDIT_RATES.photo_carousel,
    },
    {
      key: "shapes_flyer",
      label: "Revibe Shapes",
      suffix: "revibe-shapes",
      summary: "The same 8 slide types, with flat shape art drawn in your slide colours. Fast, free and needs no image key.",
      tokenTier: "standard",
      credits: CREDIT_RATES.standard_carousel,
    },
  ],
};

/**
 * How the art of an edition is drawn: Revibe Shapes draws flat vector shapes in code,
 * the 2D Flyer draws flat 2D illustrations, Revibe Photo makes photographs, and the
 * 3D Flyer draws 3D objects or the brand mascot.
 */
function artModeFor(input: BrandDirectionInput, edition: DirectionEditionKey): ArtMode {
  if (edition === "shapes_flyer") return "shape_object";
  if (edition === "2d_flyer") return "2d_object";
  if (edition === "photo_flyer") return "photo";
  return input.visualMode === "3d_mascot" ? "3d_mascot" : "3d_object";
}

function escapeStaticHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resolveFontPairing(id?: string): FontPairingOption {
  return REVIBE_FONT_PAIRINGS.find((f) => f.id === id) ?? REVIBE_FONT_PAIRINGS[0]!;
}

function resolvePalette(input: BrandDirectionInput): PaletteSwatch[] {
  const preset =
    REVIBE_PALETTE_PRESETS.find((p) => p.id === input.palettePresetId) ?? REVIBE_PALETTE_PRESETS[0]!;
  return buildPaletteSwatches(input.colors, preset.grounds);
}

function buildVoicePrefix(input: BrandDirectionInput): string {
  const brief = input.brandBrief.trim();
  const base = brief ? `Brand: ${input.brandName.trim()} (${brief}). ` : `Brand: ${input.brandName.trim()}. `;
  return (
    base +
    "Write in sentence case like a sharp human with dry wit — never ALL CAPS, never AI hype words (ban Unlock, Elevate, Seamless, Empower, Supercharge, Game-changer, 'In today\\'s fast-paced world'). Prefer concrete nouns and real numbers."
  );
}

/** What each kind of art shows, for the writer. The mascot is in the list only when the style has one. */
const ART_KIND_NOTES: Record<Exclude<ArtKind, "mascot">, string> = {
  symbol: "one bold object or visual metaphor",
  diagram: "shapes, arrows and simple objects that show steps, a cycle, a balance or a growth, with no words",
  portrait:
    "the head and shoulders of a type of person (a farmer, a tired parent) or of a historical or biblical figure, never a living, real person",
  scene: "a small moment with one or two figures and the props they use",
};

/**
 * The writer's rule for variety across the art of one carousel. Without it, the art of a
 * carousel repeats one setting and one look of person (the Revibe creator had to ask for it by hand).
 */
const ART_VARIETY_RULE =
  "Change the setting, the light and the main colour of the art from slide to slide (indoors and outdoors, city and country, day and night). " +
  "When the art shows people, show a range of skin tones, ages and genders across the carousel, unless the input text names who they are.";

/**
 * The writer's rules for the art brief of the 3D and the 2D Flyer. The brief starts with a kind
 * (see ART_KINDS), and the carousel mixes the kinds. generate_slide_art reads the kind.
 */
function buildArtGuidance(artName: string, mascotBrief: string): string {
  const kinds = [
    ...(mascotBrief ? [`mascot (the recurring mascot, ${mascotBrief}, acting out the point with props)`] : []),
    ...Object.entries(ART_KIND_NOTES).map(([kind, note]) => `${kind} (${note})`),
  ];
  const mascotRule = mascotBrief ? " Use mascot on slide 1 and on one or two more slides." : "";
  return (
    `Start with one kind, a colon, then a 1-sentence ${artName} prompt, for example "diagram: three blocks that climb like stairs, with an arrow up". ` +
    `Kinds: ${kinds.join("; ")}. ` +
    `Change the kind from slide to slide: never the same kind on two slides in a row, and at least three kinds in the carousel.${mascotRule} ` +
    `${ART_VARIETY_RULE} ` +
    "Never ask for text, labels or background boxes in the image."
  );
}

/** What each kind of photo shows, for the writer. A photo has no diagram and no mascot. */
const PHOTO_KIND_NOTES: Record<Exclude<ArtKind, "mascot" | "diagram">, string> = {
  portrait: "the head and shoulders of a type of person or of a historical or biblical figure, never a living, real person",
  scene: "a real moment with one or two people, or a wide view of a place",
  symbol: "a still life of one real object that stands for the point",
};

/** The writer's rules for the photo brief of Revibe Photo. generate_slide_art reads the kind. */
function buildPhotoArtGuidance(): string {
  const kinds = Object.entries(PHOTO_KIND_NOTES).map(([kind, note]) => `${kind} (${note})`);
  return (
    `Start with one kind, a colon, then a 1-sentence photo brief, for example "scene: a grandmother teaches a boy to knead dough in a sunlit kitchen". ` +
    `Kinds: ${kinds.join("; ")}. ` +
    "Use portrait or scene on slide 1, because a face or a moment stops the scroll. Never the same kind on two slides in a row. " +
    `${ART_VARIETY_RULE} ` +
    "Name real places, light and materials. Never ask for text, signs, logos or a collage in the photo."
  );
}

/**
 * The two letters of the logo tile on the close, when the brand has no logo: the first
 * letters of the first two words ("Crumb House" is "CH"), or the first two letters of one word.
 */
function brandInitials(brandName: string): string {
  const words = brandName.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0]!.charAt(0)}${words[1]!.charAt(0)}` : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase() || "RV";
}

function buildPaletteCss(palette: PaletteSwatch[]): string {
  return palette
    .map(
      (sw, idx) =>
        `body[data-palette="${idx}"]{--ground:${sw.ground};--ink:${sw.ink};--card-bg:${sw.card_bg};--card-ink:${sw.card_ink};--accent:${sw.accent}}`,
    )
    .join("\n");
}

/**
 * Small drawn spot illustrations, after a tip of the Revibe creator. Each slide type has its
 * own, in a space that its layout keeps free, so a doodle never covers text. A doodle takes
 * the ink colour of its slide.
 */
const DOODLES = {
  bubbles: `<svg viewBox="0 0 150 150"><circle cx="44" cy="98" r="30"/><path d="M31 86a15 15 0 0 1 13-9"/><circle cx="106" cy="44" r="20"/><circle cx="120" cy="112" r="11"/></svg>`,
  burst: `<svg viewBox="0 0 150 150"><path d="M75 16v28M75 106v28M16 75h28M106 75h28M33 33l20 20M97 97l20 20M117 33l-20 20M53 97l-20 20"/></svg>`,
  squiggle: `<svg viewBox="0 0 150 150"><path d="M12 96c14-30 30-30 42 0s28 30 42 0 28-30 42 0"/><path d="M34 54c10-16 22-16 32 0"/></svg>`,
  circles: `<svg viewBox="0 0 150 150"><circle cx="75" cy="75" r="54"/><circle cx="75" cy="75" r="22"/></svg>`,
  dots: `<svg viewBox="0 0 150 150"><path d="M30 30h1M75 30h1M120 30h1M30 75h1M75 75h1M120 75h1M30 120h1M75 120h1M120 120h1" stroke-width="16"/></svg>`,
  arrow: `<svg viewBox="0 0 220 160"><path d="M16 28c44 4 100 18 134 66"/><path d="M116 98l38 2 4-38"/></svg>`,
} as const;

/** The cards of the list cover. Five cards fit in the arc at the width of a slide (see src/templates/collage.ts). */
const COLLAGE_SLOTS = ["card_1", "card_2", "card_3", "card_4", "card_5"];

/** Icons for the brand links on the close. */
const LINK_ICONS = {
  handle: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="5.5"/><path d="M21.5 16v2.5a3.5 3.5 0 0 0 7 0V16a12.5 12.5 0 1 0-5 10"/></svg>`,
  website: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="12"/><path d="M4 16h24M16 4c4 4 5 8 5 12s-1 8-5 12M16 4c-4 4-5 8-5 12s1 8 5 12"/></svg>`,
} as const;

/** The spot illustration in the top-right corner of each slide type. */
const CORNER_DOODLE: Record<string, keyof typeof DOODLES> = {
  purple_cow: "bubbles",
  list_cover: "dots",
  cast_point: "burst",
  cast_flip: "squiggle",
  speech_bubble: "circles",
  checklist: "dots",
  worked_sum: "burst",
  comparison: "squiggle",
};

/**
 * The styles of the photo layouts of Revibe Photo. A full-bleed photo fills the whole slide
 * under a dark shade at the foot, so the text and the footer on it are white.
 */
const PHOTO_CSS = `
/* Revibe Photo: full-bleed photos under a shade, and photo cards on the ground. */
.photo-full{
  position:absolute;
  left:-64px;
  top:-64px;
  width:1080px;
  height:1350px;
}
.photo-full::after{
  content:"";
  position:absolute;
  inset:0;
  background:linear-gradient(180deg,rgba(0,0,0,0) 34%,rgba(0,0,0,0.5) 58%,rgba(0,0,0,0.84) 100%);
}
.layout--photo-full .fit{
  position:relative;
  z-index:1;
}
.layout--photo-full .fit--display,
.layout--photo-full .fit--body{
  color:#fff;
}
body[data-type="purple_cow"] .footer-bar,
body[data-type="cast_point"] .footer-bar{
  color:#fff;
}
.photo-img{
  display:block;
  width:100%;
  height:100%;
  object-fit:cover;
  object-position:center;
}
.photo-card{
  flex:none;
  overflow:hidden;
  border-radius:var(--r-outer);
  box-shadow:0 18px 40px rgba(0,0,0,0.22);
}
.photo-print{
  flex:none;
  width:900px;
  height:620px;
  margin:30px auto 0;
  border:14px solid var(--card-bg);
  border-radius:var(--r-inner);
  box-shadow:0 22px 48px rgba(0,0,0,0.28);
  overflow:hidden;
  transform:rotate(-2deg);
}
/* A photo fills its card on the list cover. */
.collage-img{
  object-fit:cover;
  padding:0;
}`;

function buildRevibeHtml(params: {
  slug: string;
  brandName: string;
  handle: string;
  website: string;
  logoDataUri?: string | null;
  surfaceTexture: SurfaceTextureId;
  roundedCorners: boolean;
  pairing: FontPairingOption;
  palette: PaletteSwatch[];
  /** Revibe Photo: the art is a photograph, so the art slides use the photo layouts. */
  photo: boolean;
}): string {
  const {
    slug,
    brandName,
    handle,
    website,
    logoDataUri,
    surfaceTexture,
    roundedCorners,
    pairing,
    palette,
    photo,
  } = params;

  const rOuter = roundedCorners ? "24px" : "0px";
  const rInner = roundedCorners ? "12px" : "0px";
  const def = palette[0]!;
  const textureCss = buildSurfaceTextureCss(surfaceTexture, def.ground);
  const safeLogo = logoDataUri && logoDataUri.startsWith("data:image/") ? escapeStaticHtml(logoDataUri) : null;
  const safeBrand = escapeStaticHtml(brandName);
  const safeHandle = escapeStaticHtml(handle || brandName);
  const safeWeb = escapeStaticHtml(website);

  const logoMarkHtml = safeLogo
    ? `<img class="brand-logo" src="${safeLogo}" alt="">`
    : `<span class="brand-mark">${escapeStaticHtml(brandName.trim().charAt(0).toUpperCase() || "R")}</span>`;

  const closeBrandHtml = `<div class="brand-lockup">${
    safeLogo
      ? `<img class="brand-lockup-img" src="${safeLogo}" alt="">`
      : `<div class="brand-lockup-tile">${escapeStaticHtml(brandInitials(brandName))}</div>`
  }<div class="brand-lockup-meta"><div class="brand-lockup-name">${safeBrand}</div></div></div>`;

  const ctaLinksHtml = `<div class="cta-links">${[
    `<div class="cta-link"><span class="cta-icon">${LINK_ICONS.handle}</span><span>${safeHandle}</span></div>`,
    safeWeb ? `<div class="cta-link"><span class="cta-icon">${LINK_ICONS.website}</span><span>${safeWeb}</span></div>` : "",
  ].join("")}</div>`;

  const cornerDoodle = (type: string) =>
    `<div class="doodle doodle--corner" aria-hidden="true">${DOODLES[CORNER_DOODLE[type]!]}</div>`;

  const listCoverHtml = `
  <!-- list_cover: Slide 1 of a list. A big number, the headline, and cards with the art of the later slides -->
  <section class="layout layout--list_cover">
    ${cornerDoodle("list_cover")}
    <div class="fit fit--count" data-autofit data-slot="count" data-fit-min="120" style="height:290px;width:560px;font-size:280px;line-height:0.92">
      <p>{{count}}</p>
    </div>
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:230px;font-size:84px;line-height:1.02;margin-top:12px">
      <h1>{{headline}}</h1>
    </div>
    <div class="fit fit--body" data-autofit data-slot="twist" data-fit-min="24" style="height:96px;font-size:36px;line-height:1.24;margin-top:16px;max-width:860px">
      <p>{{twist}}</p>
    </div>
    <div class="collage">
      ${COLLAGE_SLOTS.map((name) => `<div class="collage-card"><img class="collage-img" data-image-slot="${name}" src="{{${name}}}" alt=""></div>`).join("\n      ")}
    </div>
  </section>`;

  // The speech bubble and the checklist are the same in both art styles, except for the art element.
  const speechBubbleHtml = (artHtml: string, artNote: string) => `
  <!-- 4. speech_bubble: headline + speech card + copy left, ${artNote} right -->
  <section class="layout layout--speech_bubble">
    ${cornerDoodle("speech_bubble")}
    <div class="fit fit--display fit--beside-doodle" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:210px;font-size:78px;line-height:1.03">
      <h2>{{headline}}</h2>
    </div>
    <div class="split-row" style="margin-top:28px">
      <div class="split-col split-col--copy" style="gap:34px">
        <div class="speech-card">
          <div class="fit fit--display-card" data-autofit data-slot="quote" data-fit-min="26" style="height:230px;font-size:42px;line-height:1.14;justify-content:center">
            <p>{{quote}}</p>
          </div>
        </div>
        <div class="fit fit--body" data-autofit data-slot="body" data-fit-min="24" style="height:310px;font-size:36px;line-height:1.28;justify-content:flex-start">
          <p>{{body}}</p>
        </div>
      </div>
      <div class="split-col split-col--art">
${artHtml}
      </div>
    </div>
  </section>`;

  const checklistHtml = (artHtml: string, artNote: string) => `
  <!-- 5. checklist: headline top, lead + ${artNote} left, 4 check items right -->
  <section class="layout layout--checklist">
    ${cornerDoodle("checklist")}
    <div class="fit fit--display fit--beside-doodle" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:200px;font-size:78px;line-height:1.03">
      <h2>{{headline}}</h2>
    </div>
    <div class="split-row" style="margin-top:24px">
      <div class="split-col" style="width:430px;gap:20px">
        <div class="fit fit--body-bold" data-autofit data-slot="lead" data-fit-min="24" style="height:150px;font-size:36px;line-height:1.22;justify-content:flex-start">
          <p>{{lead}}</p>
        </div>
${artHtml}
      </div>
      <div class="split-col" style="width:490px;gap:18px;justify-content:center">
        <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_1" data-fit-min="24" style="height:106px;font-size:34px;line-height:1.2;justify-content:center"><p>{{item_1}}</p></div></div>
        <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_2" data-fit-min="24" style="height:106px;font-size:34px;line-height:1.2;justify-content:center"><p>{{item_2}}</p></div></div>
        <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_3" data-fit-min="24" style="height:106px;font-size:34px;line-height:1.2;justify-content:center"><p>{{item_3}}</p></div></div>
        <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_4" data-fit-min="24" style="height:106px;font-size:34px;line-height:1.2;justify-content:center"><p>{{item_4}}</p></div></div>
      </div>
    </div>
  </section>`;

  const cutoutLayoutsHtml = `
  <!-- 1. purple_cow: Slide 1 thumbnail hero -->
  <section class="layout layout--purple_cow">
    ${cornerDoodle("purple_cow")}
    <div class="fit fit--display fit--beside-doodle" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="50" style="height:330px;font-size:104px;line-height:1.02">
      <h1>{{headline}}</h1>
    </div>
    <div class="fit fit--body" data-autofit data-slot="twist" data-fit-min="26" style="height:110px;font-size:40px;line-height:1.24;margin-top:18px;max-width:860px">
      <p>{{twist}}</p>
    </div>
    <div class="art-stage art-stage--hero">
      <img class="art-img" data-image-slot="art" src="{{art}}" alt="">
    </div>
  </section>

  <!-- 2. cast_point: headline top, copy left, 3D cutout right -->
  <section class="layout layout--cast_point">
    ${cornerDoodle("cast_point")}
    <div class="fit fit--display fit--beside-doodle" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:230px;font-size:80px;line-height:1.03">
      <h2>{{headline}}</h2>
    </div>
    <div class="split-row">
      <div class="split-col split-col--copy">
        <div class="fit fit--body" data-autofit data-slot="body" data-fit-min="26" style="height:540px;font-size:40px;line-height:1.28;justify-content:flex-start">
          <p>{{body}}</p>
        </div>
      </div>
      <div class="split-col split-col--art">
        <div class="art-stage art-stage--side">
          <img class="art-img" data-image-slot="art" src="{{art}}" alt="">
        </div>
      </div>
    </div>
  </section>

  <!-- 3. cast_flip: headline top, 3D cutout left, copy right -->
  <section class="layout layout--cast_flip">
    ${cornerDoodle("cast_flip")}
    <div class="fit fit--display fit--beside-doodle" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:230px;font-size:80px;line-height:1.03">
      <h2>{{headline}}</h2>
    </div>
    <div class="split-row">
      <div class="split-col split-col--art">
        <div class="art-stage art-stage--side">
          <img class="art-img" data-image-slot="art" src="{{art}}" alt="">
        </div>
      </div>
      <div class="split-col split-col--copy">
        <div class="fit fit--body" data-autofit data-slot="body" data-fit-min="26" style="height:540px;font-size:40px;line-height:1.28;justify-content:flex-start">
          <p>{{body}}</p>
        </div>
      </div>
    </div>
  </section>

  ${speechBubbleHtml(`        <div class="art-stage art-stage--side">
          <img class="art-img" data-image-slot="art" src="{{art}}" alt="">
        </div>`, "3D cutout")}

  ${checklistHtml(`        <div class="art-stage" style="width:430px;height:520px">
          <img class="art-img" data-image-slot="art" src="{{art}}" alt="">
        </div>`, "3D cutout")}`;

  // The photo layouts keep the slots and the box sizes of the cutout layouts. A photo fills a
  // rectangle, so it goes under a shade behind the text, or into a card or a print on the ground.
  const photoLayoutsHtml = `
  <!-- 1. purple_cow (photo): a full-bleed photo, with the hook over a shade at the foot -->
  <section class="layout layout--purple_cow layout--photo-full">
    <div class="photo-full"><img class="photo-img" data-image-slot="art" src="{{art}}" alt=""></div>
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="50" style="height:330px;font-size:104px;line-height:1.02;margin-top:auto;justify-content:flex-end">
      <h1>{{headline}}</h1>
    </div>
    <div class="fit fit--body" data-autofit data-slot="twist" data-fit-min="26" style="height:110px;font-size:40px;line-height:1.24;margin-top:18px;max-width:860px">
      <p>{{twist}}</p>
    </div>
  </section>

  <!-- 2. cast_point (photo): a full-bleed photo, with the point over a shade at the foot -->
  <section class="layout layout--cast_point layout--photo-full">
    <div class="photo-full"><img class="photo-img" data-image-slot="art" src="{{art}}" alt=""></div>
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:230px;font-size:80px;line-height:1.03;margin-top:auto;justify-content:flex-end">
      <h2>{{headline}}</h2>
    </div>
    <div class="fit fit--body" data-autofit data-slot="body" data-fit-min="26" style="height:160px;font-size:38px;line-height:1.28;margin-top:20px;max-width:880px">
      <p>{{body}}</p>
    </div>
  </section>

  <!-- 3. cast_flip (photo): headline top, a tilted print of the photo, copy below -->
  <section class="layout layout--cast_flip">
    ${cornerDoodle("cast_flip")}
    <div class="fit fit--display fit--beside-doodle" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:210px;font-size:78px;line-height:1.03">
      <h2>{{headline}}</h2>
    </div>
    <div class="photo-print"><img class="photo-img" data-image-slot="art" src="{{art}}" alt=""></div>
    <div class="fit fit--body" data-autofit data-slot="body" data-fit-min="26" style="height:170px;font-size:38px;line-height:1.28;margin-top:40px">
      <p>{{body}}</p>
    </div>
  </section>

  ${speechBubbleHtml(`        <div class="photo-card" style="width:460px;height:680px">
          <img class="photo-img" data-image-slot="art" src="{{art}}" alt="">
        </div>`, "photo card")}

  ${checklistHtml(`        <div class="photo-card" style="width:430px;height:520px">
          <img class="photo-img" data-image-slot="art" src="{{art}}" alt="">
        </div>`, "photo card")}`;

  const artLayoutsHtml = (photo ? photoLayoutsHtml : cutoutLayoutsHtml) + listCoverHtml;

  const textLayoutsHtml = `
  <!-- worked_sum: equation / cost breakdown card -->
  <section class="layout layout--worked_sum">
    ${cornerDoodle("worked_sum")}
    <div class="fit fit--display fit--beside-doodle" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:210px;font-size:80px;line-height:1.03">
      <h2>{{headline}}</h2>
    </div>
    <div class="sum-card" style="margin-top:28px">
      <div class="fit fit--card-body" data-autofit data-slot="formula_lines" data-fit-min="26" style="height:340px;font-size:40px;line-height:1.34;justify-content:center">
        <p>{{formula_lines}}</p>
      </div>
    </div>
    <div class="sum-card sum-card--verdict" style="margin-top:20px">
      <div class="fit fit--display-card" data-autofit data-slot="verdict" data-fit-min="28" style="height:130px;font-size:48px;line-height:1.12;justify-content:center">
        <p>{{verdict}}</p>
      </div>
    </div>
    <div class="fit fit--body-bold" data-autofit data-slot="takeaway" data-fit-min="24" style="height:140px;font-size:38px;line-height:1.24;margin-top:28px;justify-content:center">
      <p>{{takeaway}}</p>
    </div>
  </section>

  <!-- comparison: side-by-side white/ink contrast cards -->
  <section class="layout layout--comparison">
    ${cornerDoodle("comparison")}
    <div class="fit fit--display fit--beside-doodle" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:220px;font-size:80px;line-height:1.03">
      <h2>{{headline}}</h2>
    </div>
    <div class="compare-grid" style="margin-top:32px">
      <div class="compare-card compare-card--muted">
        <div class="fit fit--display-card" data-autofit data-slot="left_title" data-fit-min="26" style="height:116px;font-size:42px;line-height:1.1">
          <h3>{{left_title}}</h3>
        </div>
        <div class="fit fit--card-body" data-autofit data-slot="left_body" data-fit-min="24" style="height:490px;font-size:34px;line-height:1.3;justify-content:flex-start;margin-top:20px">
          <p>{{left_body}}</p>
        </div>
      </div>
      <div class="compare-card">
        <div class="fit fit--display-card" data-autofit data-slot="right_title" data-fit-min="26" style="height:116px;font-size:42px;line-height:1.1">
          <h3>{{right_title}}</h3>
        </div>
        <div class="fit fit--card-body" data-autofit data-slot="right_body" data-fit-min="24" style="height:490px;font-size:34px;line-height:1.3;justify-content:flex-start;margin-top:20px">
          <p>{{right_body}}</p>
        </div>
      </div>
    </div>
  </section>

  <!-- cta_close: final offer + action button + brand links + brand lockup -->
  <section class="layout layout--cta_close">
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="52" style="height:330px;font-size:100px;line-height:1.01">
      <h2>{{headline}}</h2>
    </div>
    <div class="fit fit--body" data-autofit data-slot="offer" data-fit-min="26" style="height:200px;font-size:42px;line-height:1.28;margin-top:24px;max-width:860px;justify-content:flex-start">
      <p>{{offer}}</p>
    </div>
    <div class="cta-row">
      <div class="cta-button">
        <div class="fit fit--slab" data-autofit data-slot="action_tag" data-fit-min="24" style="height:66px;width:560px;font-size:42px;line-height:1.15;justify-content:center">
          <p>{{action_tag}}</p>
        </div>
        <span class="cta-arrow" aria-hidden="true">→</span>
      </div>
      <div class="doodle doodle--cta" aria-hidden="true">${DOODLES.arrow}</div>
    </div>
    ${ctaLinksHtml}
    <div style="margin-top:auto">
      ${closeBrandHtml}
    </div>
  </section>`;

  const allTypes = ["purple_cow", "list_cover", "cast_point", "cast_flip", "speech_bubble", "checklist", "worked_sum", "comparison", "cta_close"];

  const typeShowCss = allTypes
    .map((t) => `[data-type="${t}"] .layout--${t}{display:flex}`)
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeStaticHtml(slug)}</title>
<style>
:root{
  --ground:${def.ground};
  --ink:${def.ink};
  --card-bg:${def.card_bg};
  --card-ink:${def.card_ink};
  --accent:${def.accent};
  --r-outer:${rOuter};
  --r-inner:${rInner};
  --font-display:${JSON.stringify(pairing.displayFamily)},sans-serif;
  --font-body:${JSON.stringify(pairing.bodyFamily)},sans-serif;
}
${buildPaletteCss(palette)}
${textureCss}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden}
body{
  background:var(--ground);
  color:var(--ink);
  font-family:var(--font-body);
  font-weight:${pairing.bodyWeight};
  -webkit-font-smoothing:antialiased;
}
.slide{
  position:relative;
  width:1080px;
  height:1350px;
  padding:64px 64px 132px;
  overflow:hidden;
  display:flex;
  flex-direction:column;
}
.layout{
  display:none;
  flex-direction:column;
  width:952px;
  height:1154px;
  position:relative;
}
${typeShowCss}

/* Auto-fit contract: fixed pixel height, single child, unitless line-height. */
.fit{
  flex:none;
  width:100%;
  overflow:hidden;
  display:flex;
  flex-direction:column;
  justify-content:flex-start;
}
.fit > *{
  margin:0;
  font-size:1em;
  font-weight:inherit;
  line-height:inherit;
  letter-spacing:inherit;
  white-space:pre-line;
}
.fit--display{
  font-family:var(--font-display);
  font-weight:${pairing.displayWeight};
  letter-spacing:-0.025em;
  color:var(--ink);
  overflow:clip;
  overflow-clip-margin:14px;
}
.fit--display-card{
  font-family:var(--font-display);
  font-weight:${pairing.displayWeight};
  letter-spacing:-0.02em;
  color:var(--card-ink);
}
.fit--body{
  font-family:var(--font-body);
  font-weight:${pairing.bodyWeight};
  color:var(--ink);
}
.fit--body-bold{
  font-family:var(--font-body);
  font-weight:${pairing.bodyBoldWeight};
  color:var(--ink);
}
.fit--card-body{
  font-family:var(--font-body);
  font-weight:${pairing.bodyWeight};
  color:var(--card-ink);
}
.fit--card-row{
  font-family:var(--font-body);
  font-weight:${pairing.bodyBoldWeight};
  color:var(--card-ink);
}
.fit--slab{
  font-family:var(--font-body);
  font-weight:${pairing.bodyBoldWeight};
  color:var(--card-ink);
}

/* Spot illustrations (see DOODLES) */
.doodle{
  position:absolute;
  pointer-events:none;
}
.doodle svg{
  display:block;
  width:100%;
  height:100%;
  fill:none;
  stroke:var(--ink);
  stroke-width:7;
  stroke-linecap:round;
  stroke-linejoin:round;
}
.doodle--corner{
  top:0;
  right:0;
  width:112px;
  height:112px;
}
/* A headline next to a corner doodle keeps the doodle's space free. */
.fit--beside-doodle{
  width:820px;
}

/* The close: the action as a button with a block shadow, then the brand links. */
.cta-row{
  display:flex;
  align-items:center;
  gap:28px;
  margin-top:40px;
}
.cta-button{
  display:inline-flex;
  align-items:center;
  gap:20px;
  background:var(--card-bg);
  color:var(--card-ink);
  padding:20px 36px;
  border-radius:var(--r-inner);
  box-shadow:12px 12px 0 var(--accent);
}
.cta-arrow{
  font-family:var(--font-display);
  font-size:48px;
  line-height:1;
}
.doodle--cta{
  position:relative;
  width:150px;
  height:110px;
  transform:scaleX(-1) rotate(-8deg);
}
.cta-links{
  display:flex;
  flex-direction:column;
  gap:18px;
  margin-top:48px;
  font-family:var(--font-body);
  font-weight:${pairing.bodyBoldWeight};
  font-size:34px;
  line-height:1.2;
  color:var(--ink);
}
.cta-link{
  display:flex;
  align-items:center;
  gap:16px;
}
.cta-icon{
  width:48px;
  height:48px;
  flex:none;
  display:flex;
  align-items:center;
  justify-content:center;
  background:var(--card-bg);
  color:var(--card-ink);
  border-radius:var(--r-inner);
}
.cta-icon svg{
  width:30px;
  height:30px;
  fill:none;
  stroke:currentColor;
  stroke-width:2.6;
  stroke-linecap:round;
  stroke-linejoin:round;
}

/* Split two-column stage */
.split-row{
  display:flex;
  justify-content:space-between;
  align-items:stretch;
  gap:32px;
  width:952px;
  height:700px;
  margin-top:32px;
}
.split-col{
  display:flex;
  flex-direction:column;
  flex:none;
}
.split-col--copy{
  width:460px;
}
.split-col--art{
  width:460px;
  justify-content:flex-end;
}

/* 3D cutout visual stages — never overlap text */
.art-stage{
  position:relative;
  display:flex;
  align-items:flex-end;
  justify-content:center;
  flex:none;
  padding-bottom:18px;
}
/* A flat contact shadow, so that the picture stands on the slide and does not float. */
.art-stage::after{
  content:"";
  position:absolute;
  left:50%;
  bottom:0;
  width:64%;
  height:36px;
  transform:translateX(-50%);
  border-radius:50%;
  background:rgba(0,0,0,0.2);
}
.art-stage--hero{
  width:952px;
  height:690px;
  margin-top:auto;
}
.art-stage--side{
  width:460px;
  height:680px;
}
.art-img{
  position:relative;
  z-index:1;
  width:100%;
  height:100%;
  object-fit:contain;
  object-position:center bottom;
  display:block;
}
/* The list cover: a big number, and the art of the later slides on cards in an arc (see src/templates/collage.ts). */
.fit--count{
  font-family:var(--font-display);
  font-weight:${pairing.displayWeight};
  letter-spacing:-0.04em;
  color:var(--ink);
  font-variant-numeric:lining-nums;
}
.collage{
  display:flex;
  justify-content:center;
  align-items:flex-start;
  width:952px;
  height:420px;
  margin-top:auto;
}
.collage-card{
  flex:none;
  width:212px;
  height:266px;
  margin:0 -26px;
  border:8px solid var(--card-bg);
  border-radius:var(--r-outer);
  box-shadow:0 18px 40px rgba(0,0,0,0.28);
  overflow:hidden;
  transform-origin:50% 100%;
}
.collage-card:has(img[src^="data:image/gif"]){
  display:none;
}
.collage-img{
  display:block;
  width:100%;
  height:100%;
  object-fit:contain;
  padding:14px;
}
.collage-card:nth-child(1){transform:translateY(58px) rotate(-14deg);z-index:1}
.collage-card:nth-child(2){transform:translateY(16px) rotate(-7deg);z-index:2}
.collage-card:nth-child(3){transform:rotate(0deg);z-index:3}
.collage-card:nth-child(4){transform:translateY(16px) rotate(7deg);z-index:2}
.collage-card:nth-child(5){transform:translateY(58px) rotate(14deg);z-index:1}
${COLLAGE_SLOTS.map((_name, i) => `.collage-card:nth-child(${i + 1}){background:${palette[(i + 1) % palette.length]!.ground}}`).join("\n")}
${photo ? PHOTO_CSS : ""}

/* On the point slides, the edge of the slide cuts a wide picture. */
.layout--cast_point .art-stage--side,
.layout--speech_bubble .art-stage--side{
  width:560px;
  margin-right:-100px;
}
.layout--cast_flip .art-stage--side{
  width:560px;
  margin-left:-100px;
}

/* Cards & speech bubble (no gradients, no thick side borders) */
.speech-card{
  position:relative;
  background:var(--card-bg);
  color:var(--card-ink);
  padding:28px 34px;
  border-radius:var(--r-outer);
}
.speech-card::after{
  content:"";
  position:absolute;
  left:44px;
  bottom:-22px;
  width:0;
  height:0;
  border-left:18px solid transparent;
  border-right:18px solid transparent;
  border-top:24px solid var(--card-bg);
}
.check-pill{
  background:var(--card-bg);
  color:var(--card-ink);
  padding:10px 28px;
  border-radius:var(--r-inner);
}
.sum-card{
  background:var(--card-bg);
  color:var(--card-ink);
  padding:32px 40px;
  border-radius:var(--r-outer);
  width:952px;
}
.sum-card--verdict{
  padding:20px 40px;
}
.compare-grid{
  display:flex;
  gap:28px;
  width:952px;
  height:700px;
}
.compare-card{
  width:462px;
  height:700px;
  background:var(--card-bg);
  color:var(--card-ink);
  padding:34px 34px;
  border-radius:var(--r-outer);
  display:flex;
  flex-direction:column;
}
.compare-card--muted{
  opacity:0.92;
}

/* Brand lockup on close slide */
.brand-lockup{
  display:flex;
  align-items:center;
  gap:22px;
}
.brand-lockup-img{
  width:88px;
  height:88px;
  object-fit:contain;
  border-radius:var(--r-inner);
}
.brand-lockup-tile{
  width:88px;
  height:88px;
  background:var(--card-bg);
  color:var(--card-ink);
  font-family:var(--font-display);
  font-weight:${pairing.displayWeight};
  font-size:38px;
  display:flex;
  align-items:center;
  justify-content:center;
  border-radius:var(--r-inner);
}
.brand-lockup-name{
  font-family:var(--font-display);
  font-weight:${pairing.displayWeight};
  font-size:44px;
  line-height:1.05;
}

/* Footer row on every slide (60px safe margins, no band behind it) */
.footer-bar{
  position:absolute;
  left:64px;
  right:64px;
  bottom:52px;
  height:44px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  font-family:var(--font-body);
  font-weight:${pairing.bodyBoldWeight};
  font-size:24px;
  color:var(--ink);
}
.footer-left{
  display:flex;
  align-items:center;
  gap:12px;
}
.brand-logo{
  width:34px;
  height:34px;
  object-fit:contain;
  border-radius:4px;
}
.brand-mark{
  width:34px;
  height:34px;
  background:var(--card-bg);
  color:var(--card-ink);
  font-family:var(--font-display);
  font-weight:${pairing.displayWeight};
  font-size:20px;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  border-radius:4px;
}
.footer-web{
  font-weight:${pairing.bodyBoldWeight};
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
${artLayoutsHtml}
${textLayoutsHtml}
  <footer class="footer-bar">
    <div class="footer-left">${logoMarkHtml}<span>${safeHandle}</span></div>
    ${safeWeb ? `<div class="footer-web">${safeWeb}</div>` : `<div></div>`}
    <div class="footer-right">
      <span class="swipe-cue--next">Swipe →</span>
      <span class="swipe-cue--end">{{slide_number}} / {{slide_count}}</span>
    </div>
  </footer>
</div>
</body>
</html>
`;
}

/** The words for the art of each art mode: in the style name, in the slide guidance and in the description. */
const EDITION_WORDS: Record<ArtMode, { editionName: string; medium: string; artLabel: string }> = {
  "3d_mascot": { editionName: "3D", medium: "3D", artLabel: "3D mascot" },
  "3d_object": { editionName: "3D", medium: "3D", artLabel: "3D objects" },
  "2d_object": { editionName: "2D", medium: "2D", artLabel: "2D illustrations" },
  photo: { editionName: "Photo", medium: "photo", artLabel: "AI photos" },
  shape_object: { editionName: "Shapes", medium: "flat shape", artLabel: "flat shape art" },
};

function buildRevibeSchema(params: {
  slug: string;
  input: BrandDirectionInput;
  pairing: FontPairingOption;
  palette: PaletteSwatch[];
  edition: DirectionEditionKey;
  hasCharacterSheet: boolean;
}): SlotSchema {
  const { slug, input, pairing, palette, edition, hasCharacterSheet } = params;
  const voice = buildVoicePrefix(input);

  const visualMode = artModeFor(input, edition);
  const { editionName, medium } = EDITION_WORDS[visualMode];
  const photo = visualMode === "photo";
  const mascotBrief = visualMode === "3d_mascot" ? input.characterBrief?.trim() ?? "" : "";
  const artGuidance =
    visualMode === "shape_object"
      ? `Pick the one shape id from this list that fits this slide's point best (return only the id): ${SHAPE_IDS.join(", ")}.`
      : visualMode === "photo"
        ? buildPhotoArtGuidance()
        : buildArtGuidance(visualMode === "2d_object" ? "flat 2D illustration" : "3D studio cutout", mascotBrief);

  const slots: Record<string, SlotDef> = {
    headline: {
      type: "short_text",
      soft_char_limit: 42,
      applies_to: "all_slides",
      guidance: `${voice} Big bold flyer headline (3 to 7 words). Sentence case, punchy, concrete. Never repeat an eyebrow label.`,
    },
    formula_lines: {
      type: "paragraph",
      soft_char_limit: 130,
      applies_to: "middle_slides",
      guidance:
        "3 to 4 short lines separated by newlines showing the real inputs, steps or costs (prefix lines after the first with '+ '). Real figures only — never invent a fake statistic.",
    },
    verdict: {
      type: "short_text",
      soft_char_limit: 38,
      applies_to: "middle_slides",
      guidance: "The result line of the worked sum, starting with '= ' (for example '= 1 honest loaf').",
    },
    takeaway: {
      type: "short_text",
      soft_char_limit: 68,
      applies_to: "middle_slides",
      guidance: "One crisp sentence under the sum explaining why that maths matters to the buyer or reader.",
    },
    left_title: {
      type: "short_text",
      soft_char_limit: 26,
      applies_to: "middle_slides",
      guidance: "Short label for the default, rushed or broken option (2 to 4 words).",
    },
    left_body: {
      type: "paragraph",
      soft_char_limit: 115,
      applies_to: "middle_slides",
      guidance: "Two concrete phrases naming what goes wrong with the default option.",
    },
    right_title: {
      type: "short_text",
      soft_char_limit: 26,
      applies_to: "middle_slides",
      guidance: `Short label for ${input.brandName.trim()}'s way or the sound principle (2 to 4 words).`,
    },
    right_body: {
      type: "paragraph",
      soft_char_limit: 115,
      applies_to: "middle_slides",
      guidance: "Two concrete phrases naming the real difference with specifics.",
    },
    offer: {
      type: "paragraph",
      soft_char_limit: 105,
      applies_to: "last_slide_only",
      guidance: "One or two short sentences stating the clear offer, next step or invitation.",
    },
    action_tag: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "last_slide_only",
      guidance: `2 to 5 words inside the highlighted ink slab — the exact action or destination${input.website ? ` (such as "${input.website}")` : ""}.`,
    },
    slide_number: {
      type: "auto",
      applies_to: "all_slides",
    },
    twist: {
      type: "short_text",
      soft_char_limit: 78,
      applies_to: "slide_1_only",
      guidance: "One short curiosity twist or contrast sentence under the Slide 1 hook (max 14 words).",
    },
    body: {
      type: "paragraph",
      soft_char_limit: 120,
      applies_to: "middle_slides",
      guidance: `${voice} One or two crisp sentences (under 22 words total). One idea per slide.`,
    },
    quote: {
      type: "short_text",
      soft_char_limit: 68,
      applies_to: "middle_slides",
      guidance: "A punchy quote, objection or character line wrapped in smart quotation marks (“…”).",
    },
    lead: {
      type: "short_text",
      soft_char_limit: 52,
      applies_to: "middle_slides",
      guidance: "One short sentence framing what the checklist proves.",
    },
    item_1: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "middle_slides",
      guidance: "Checklist row 1, prefixed with ✓ or ✗ (2 to 5 words).",
    },
    item_2: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "middle_slides",
      guidance: "Checklist row 2, prefixed with ✓ or ✗ (2 to 5 words).",
    },
    item_3: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "middle_slides",
      guidance: "Checklist row 3, prefixed with ✓ or ✗ (2 to 5 words).",
    },
    item_4: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "middle_slides",
      guidance: "Checklist row 4, prefixed with ✓ or ✗ (2 to 5 words).",
    },
    art: {
      type: "image",
      // The kind label ("portrait: ") takes about 10 characters of the brief.
      soft_char_limit: 150,
      applies_to: "all_slides",
      guidance: artGuidance,
    },
    count: {
      type: "short_text",
      soft_char_limit: 2,
      applies_to: "slide_1_only",
      guidance: "The number of things in the list, in digits only (for example \"7\"). It must equal the number of list slides that follow.",
    },
    ...Object.fromEntries(
      COLLAGE_SLOTS.map((name): [string, SlotDef] => [name, { type: "image", applies_to: "slide_1_only", collage: true }]),
    ),
  };

  const slideTypes: Record<string, SlideTypeDef> = {
    purple_cow: {
      slots: ["headline", "twist", "art"],
      guidance:
        `Slide 1 thumbnail ONLY. Make it a purple cow: a strange, scroll-stopping claim + unexpected ${medium} visual belonging to the topic. A plain title card is a failure.${mascotBrief ? " The art is the mascot." : ""} For a list idea, use list_cover instead.`,
      soft_char_limits: { headline: 44 },
    },
    list_cover: {
      slots: ["count", "headline", "twist", ...COLLAGE_SLOTS],
      guidance:
        "Slide 1 ONLY, in place of purple_cow, when the idea is a list: 3 to 7 things with one slide for each thing. The count is huge, so the headline names the things without the number (for example \"habits that keep a marriage strong\"). The cover shows the art of the later slides on small cards, so it has no art of its own.",
      soft_char_limits: { headline: 60 },
      first_only: true,
    },
    cast_point: {
      slots: ["headline", "body", "art"],
      guidance: photo
        ? "Single point in white text over the foot of a full-bleed photo."
        : `Single point with copy on the left and ${medium} visual on the right.`,
    },
    cast_flip: {
      slots: ["headline", "body", "art"],
      guidance: photo
        ? "Single point with a photo print between the headline and the copy. Alternate with cast_point so layouts vary."
        : `Single point with ${medium} visual on the left and copy on the right. Alternate with cast_point so layouts vary.`,
    },
    speech_bubble: {
      slots: ["headline", "quote", "body", "art"],
      guidance: `A quote or common myth in a speech bubble answered directly beside the ${medium} character/object.`,
    },
    checklist: {
      slots: ["headline", "lead", "item_1", "item_2", "item_3", "item_4", "art"],
      guidance: "Four crisp ✓ / ✗ items showing what goes in and what stays out.",
    },
    worked_sum: {
      slots: ["headline", "formula_lines", "verdict", "takeaway"],
      guidance: "Worked equation or breakdown on a solid card. Vary the carousel by mixing this with visual slides.",
    },
    comparison: {
      slots: ["headline", "left_title", "left_body", "right_title", "right_body"],
      guidance: "Side-by-side comparison cards contrasting the usual shortcut with the real thing.",
    },
    cta_close: {
      slots: ["headline", "offer", "action_tag"],
      guidance: "Final slide. Direct call to action, clear offer, and short highlighted action slab.",
      soft_char_limits: { headline: 36 },
    },
  };

  const { artLabel } = EDITION_WORDS[visualMode];

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Revibe ${editionName}`,
    group: input.brandName.trim(),
    direction: "revibe",
    description: `Revibe ${editionName} · ${pairing.displayFamily} · ${palette.length} colours · ${artLabel}.`,
    width: 1080,
    height: 1350,
    min_slides: 4,
    max_slides: 9,
    fonts: pairing.fonts,
    palette,
    visuals: {
      mode: visualMode,
      // Only the 3D Flyer can have a mascot, so 2D, Photo and Shapes never keep the character brief.
      ...((visualMode === "3d_mascot" || visualMode === "3d_object") && input.characterBrief?.trim()
        ? { character_brief: input.characterBrief.trim() }
        : {}),
      ...(hasCharacterSheet ? { character_sheet: "character-sheet.png" } : {}),
    },
    slide_types: slideTypes,
    slots,
  };
}

function buildOriginalCopy(
  input: BrandDirectionInput,
  edition: DirectionEditionKey,
): CompiledTemplateBundle["originalCopy"] {
  const brand = input.brandName.trim();
  const action = input.website.trim() || input.handle.trim() || `Try ${brand} →`;

  const mode = artModeFor(input, edition);
  const medium = EDITION_WORDS[mode].medium;
  // The sample shows the mix of art kinds that the writer makes (see buildArtGuidance and buildPhotoArtGuidance).
  const coverKind = mode === "3d_mascot" && input.characterBrief?.trim() ? "mascot" : mode === "photo" ? "scene" : "symbol";
  const artFor = (shapeId: string, desc: string, photoDesc = desc) =>
    mode === "shape_object" ? shapeId : mode === "photo" ? photoDesc : desc;
  const slides = [
    {
      slide_index: 1,
      type: "purple_cow",
      headline: "36 hours for one honest result.",
      twist: `Why ${brand} refuses the ten-minute shortcut. Swipe for the proof.`,
      art: artFor(
        "ball_card",
        `${coverKind}: ${medium} studio sculpture metaphor for ${brand}`,
        `scene: a maker at a workbench at dawn, absorbed in one careful piece of work for ${brand}`,
      ),
    },
    {
      slide_index: 2,
      type: "cast_point",
      headline: "Built by craft, not templates.",
      body: "Most defaults look identical in two seconds. Specific work earns trust before the second slide.",
      art: artFor(
        "compass",
        `scene: ${medium} hands at work on one careful piece of craft for ${brand}`,
        "scene: two hands sand the edge of a wooden bowl in a bright workshop",
      ),
    },
    {
      slide_index: 3,
      type: "cast_flip",
      headline: "Every part has one clear job.",
      body: "When nothing is filler, people read to the end and remember who made it.",
      art: artFor(
        "lightbulb",
        `diagram: ${medium} three gears in a row, each one turning the next`,
        "symbol: three brass gears on a workbench in warm window light",
      ),
    },
    {
      slide_index: 4,
      type: "speech_bubble",
      headline: "Zero rush jobs.",
      quote: "“Why not ship the default version today?”",
      body: "Because fixing generic work later costs twice as much as doing it right once.",
      art: artFor(
        "chat_bubbles",
        `portrait: ${medium} doubtful customer with one raised eyebrow`,
        "portrait: a doubtful customer with one raised eyebrow at a shop counter",
      ),
    },
    {
      slide_index: 5,
      type: "checklist",
      headline: "Just the real ingredients.",
      lead: "That is the whole recipe.",
      item_1: "✓ Real facts & figures",
      item_2: "✓ Clear point of view",
      item_3: "✗ Hype adjectives",
      item_4: "✗ Washed-out filler",
      art: artFor(
        "clipboard",
        `symbol: ${medium} studio checklist prop for ${brand}`,
        "symbol: a clipboard and a pencil on a pale oak table in soft daylight",
      ),
    },
    {
      slide_index: 6,
      type: "worked_sum",
      headline: "The maths.",
      formula_lines: "Clear brief\n+ sharp constraints\n+ patient craft",
      verdict: `= ${brand} standard`,
      takeaway: "You pay for substance, not noise.",
    },
    {
      slide_index: 7,
      type: "comparison",
      headline: "Shortcut vs. craft.",
      left_title: "Rushed default",
      left_body: "Same slogans as everyone else. Forgotten before the scroll stops.",
      right_title: `${brand} way`,
      right_body: "Concrete proof, unmistakable voice, built to last.",
    },
    {
      slide_index: 8,
      type: "cta_close",
      headline: "Start with one real step.",
      offer: `${input.brandBrief.trim() || `Built by ${brand} for people who notice the difference.`}`,
      action_tag: action,
    },
  ];
  return { slide_count: slides.length, slides };
}

export function compileRevibeDirection(
  input: BrandDirectionInput,
  slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
): CompiledTemplateBundle[] {
  const pairing = resolveFontPairing(input.fontPairingId);
  const palette = resolvePalette(input);
  const characterSheetBuffer =
    input.characterSheetBase64 && input.characterSheetBase64.trim()
      ? Buffer.from(input.characterSheetBase64.replace(/^data:[^;]+;base64,/, ""), "base64")
      : null;

  return input.editions.map((edition) => {
    const editionMeta = REVIBE_META.editions.find((e) => e.key === edition) ?? REVIBE_META.editions[0]!;
    const slug = slugForEdition(edition, editionMeta.suffix);
    const hasCharacterSheet =
      edition === "3d_flyer" &&
      input.visualMode === "3d_mascot" &&
      !!characterSheetBuffer &&
      characterSheetBuffer.byteLength > 0;

    const schema = buildRevibeSchema({
      slug,
      input,
      pairing,
      palette,
      edition,
      hasCharacterSheet,
    });

    const html = buildRevibeHtml({
      slug,
      brandName: input.brandName.trim(),
      handle: input.handle.trim(),
      website: input.website.trim(),
      logoDataUri: input.logoDataUri,
      surfaceTexture: input.surfaceTexture,
      roundedCorners: input.roundedCorners,
      pairing,
      palette,
      photo: schema.visuals?.mode === "photo",
    });

    return {
      slug,
      edition,
      schema,
      html,
      palette,
      originalCopy: buildOriginalCopy(input, edition),
      characterSheetBuffer: hasCharacterSheet ? characterSheetBuffer : null,
    };
  });
}
