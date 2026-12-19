import { contrastRatio, normalizeHex, relativeLuminance, solveAccentOnGround } from "./contrast.js";
import { buildSurfaceTextureCss } from "./textures.js";
import type {
  BrandDirectionInput,
  CompiledTemplateBundle,
  DesignDirectionMeta,
  DirectionEditionKey,
  FontPairingOption,
  PalettePreset,
  SurfaceTextureId,
} from "./types.js";
import type { PaletteSwatch, SlideTypeDef, SlotDef, SlotSchema } from "../types.js";

/**
 * The "Editorial Paper" Design Direction.
 *
 * Calm archival paper grounds, dark editorial ink, classic serif display paired
 * with crisp sans body copy, and one WCAG-verified brand accent colour. Pure
 * typography — fast, free, and needs no image model key.
 */

const RADIO_CANADA_FACES = [
  { family: "Radio Canada Big", file: "../_fonts/radio-canada-big-latin-400-normal.woff2", weight: 400 as const },
  { family: "Radio Canada Big", file: "../_fonts/radio-canada-big-latin-600-normal.woff2", weight: 600 as const },
  { family: "Radio Canada Big", file: "../_fonts/radio-canada-big-latin-700-normal.woff2", weight: 700 as const },
];

const GEIST_FACES = [
  { family: "Geist", file: "../_fonts/geist-sans-latin-400-normal.woff2", weight: 400 as const },
  { family: "Geist", file: "../_fonts/geist-sans-latin-600-normal.woff2", weight: 600 as const },
];

const EB_GARAMOND_FACES = [
  { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-400-normal.woff2", weight: 400 as const },
  { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-400-italic.woff2", weight: 400 as const, style: "italic" as const },
  { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-500-normal.woff2", weight: 500 as const },
  { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-500-italic.woff2", weight: 500 as const, style: "italic" as const },
  { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-600-normal.woff2", weight: 600 as const },
];

const CINZEL_FACES = [
  { family: "Cinzel", file: "../_fonts/cinzel-latin-500-normal.woff2", weight: 500 as const },
  { family: "Cinzel", file: "../_fonts/cinzel-latin-600-normal.woff2", weight: 600 as const },
  { family: "Cinzel", file: "../_fonts/cinzel-latin-700-normal.woff2", weight: 700 as const },
];

export const EDITORIAL_PAPER_FONT_PAIRINGS: FontPairingOption[] = [
  {
    id: "garamond_radio",
    label: "EB Garamond + Radio Canada Big",
    note: "Classic book serif headlines and italic pull quotes with warm, easy body copy.",
    displayFamily: "EB Garamond",
    displayWeight: 600,
    bodyFamily: "Radio Canada Big",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    fonts: [...EB_GARAMOND_FACES, ...RADIO_CANADA_FACES],
  },
  {
    id: "garamond_geist",
    label: "EB Garamond + Geist",
    note: "Refined editorial serif headlines paired with crisp modern sans body text.",
    displayFamily: "EB Garamond",
    displayWeight: 600,
    bodyFamily: "Geist",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    fonts: [...EB_GARAMOND_FACES, ...GEIST_FACES],
  },
  {
    id: "cinzel_radio",
    label: "Cinzel + Radio Canada Big",
    note: "Sculpted display serif titles for essays, talks and leadership notes.",
    displayFamily: "Cinzel",
    displayWeight: 600,
    bodyFamily: "Radio Canada Big",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    fonts: [...CINZEL_FACES, ...RADIO_CANADA_FACES],
  },
];

interface PaperPreset extends PalettePreset {
  cardBg: string;
}

export const EDITORIAL_PAPER_PALETTE_PRESETS: PaperPreset[] = [
  {
    id: "warm_rust",
    label: "Warm Paper & Rust",
    note: "Archival cream paper, deep charcoal ink and a burnt terracotta accent.",
    grounds: ["#F7F3EC", "#181614", "#B84A27"],
    cardBg: "#EFE9DF",
  },
  {
    id: "newsprint_forest",
    label: "Newsprint & Forest",
    note: "Crisp off-white newsprint, slate charcoal ink and a deep forest green accent.",
    grounds: ["#F4F4EF", "#141816", "#1D5C43"],
    cardBg: "#EAECE6",
  },
  {
    id: "ivory_cobalt",
    label: "Ivory & Editorial Blue",
    note: "Soft ivory stock, ink black type and a classic magazine cobalt accent.",
    grounds: ["#FBF9F4", "#12151C", "#1E4699"],
    cardBg: "#F1EEE6",
  },
  {
    id: "stone_oxblood",
    label: "Stone & Oxblood",
    note: "Warm stone cotton stock, dark umber ink and an oxblood burgundy accent.",
    grounds: ["#EFECE6", "#1B1817", "#8C1D30"],
    cardBg: "#E6E1D8",
  },
];

export const EDITORIAL_PAPER_META: DesignDirectionMeta = {
  id: "editorial_paper",
  name: "Editorial Paper",
  tagline: "Calm warm-paper essays with serif headlines, pull quotes and one crisp accent.",
  description:
    "Magazine-grade editorial carousels on warm paper with serif headlines, italic pull quotes, numbered lists, anchor numbers and side-by-side contrasts. Pure typography — fast, free and needs no image key.",
  tier: "standard",
  usesImages: false,
  defaultTexture: "paper_grain",
  colorHint: "Pick a paper and accent set, or use your own brand accent colour.",
  fontPairings: EDITORIAL_PAPER_FONT_PAIRINGS,
  palettePresets: EDITORIAL_PAPER_PALETTE_PRESETS,
  editions: [
    {
      key: "paper_editorial",
      label: "Editorial Paper",
      suffix: "editorial-paper",
      summary: "7 clean editorial slide types: cover, thesis, pull quote, numbered list, proof stat, contrast and closing note.",
      tokenTier: "standard",
    },
  ],
};

function escapeStaticHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function brandInitials(brandName: string): string {
  const words = brandName.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0]!.charAt(0)}${words[1]!.charAt(0)}` : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase() || "EP";
}

function resolveFontPairing(id?: string): FontPairingOption {
  return EDITORIAL_PAPER_FONT_PAIRINGS.find((f) => f.id === id) ?? EDITORIAL_PAPER_FONT_PAIRINGS[0]!;
}

/**
 * Resolves the paper, ink and accent swatch.
 *
 * When a user supplies custom brand colours, a very light colour becomes the paper
 * ground (or warm cream #F7F3EC by default), and the strongest non-paper colour becomes
 * the WCAG-verified editorial accent on that paper.
 */
function resolvePaperPalette(input: BrandDirectionInput): PaletteSwatch[] {
  const preset =
    EDITORIAL_PAPER_PALETTE_PRESETS.find((p) => p.id === input.palettePresetId) ?? EDITORIAL_PAPER_PALETTE_PRESETS[0]!;
  const valid = input.colors.map((c) => normalizeHex(c)).filter((c): c is string => c !== null);

  let ground = preset.grounds[0]!;
  let ink = preset.grounds[1]!;
  let accent = preset.grounds[2]!;
  let cardBg = preset.cardBg;

  if (valid.length > 0) {
    const firstIsLightPaper = relativeLuminance(valid[0]!) > 0.78;
    if (firstIsLightPaper && valid.length >= 2) {
      ground = valid[0]!;
      accent = valid[1]!;
      cardBg = "#EFEAE0";
    } else {
      ground = "#F7F3EC";
      accent = valid[0]!;
      cardBg = "#EFE9DF";
    }
    ink = contrastRatio(ground, "#181614") >= 7 ? "#181614" : "#111317";
  }

  const safeAccent = solveAccentOnGround(accent, ground, 4.55);
  return [
    {
      ground,
      ink,
      card_bg: cardBg,
      card_ink: ink,
      accent: safeAccent,
    },
  ];
}

function buildVoicePrefix(input: BrandDirectionInput): string {
  const brief = input.brandBrief.trim();
  const base = brief ? `Brand: ${input.brandName.trim()} (${brief}). ` : `Brand: ${input.brandName.trim()}. `;
  return (
    base +
    "Write in calm, lucid editorial prose in sentence case — never ALL CAPS, never hype adjectives (ban Unlock, Elevate, Seamless, Empower, Supercharge, Game-changer). Prefer specific observations, concrete nouns and clean cadence."
  );
}

function buildEditorialPaperHtml(params: {
  slug: string;
  brandName: string;
  handle: string;
  website: string;
  logoDataUri?: string | null;
  coverPhotoDataUri?: string | null;
  surfaceTexture: SurfaceTextureId;
  roundedCorners: boolean;
  pairing: FontPairingOption;
  palette: PaletteSwatch[];
}): string {
  const {
    slug,
    brandName,
    handle,
    website,
    logoDataUri,
    coverPhotoDataUri,
    surfaceTexture,
    roundedCorners,
    pairing,
    palette,
  } = params;
  const sw = palette[0]!;
  const accentInk = contrastRatio(sw.accent, "#FFFFFF") >= 4.5 ? "#FFFFFF" : "#111317";
  const hasItalic = pairing.fonts.some((f) => f.style === "italic");
  const quoteStyle = hasItalic ? "italic" : "normal";
  const rCard = roundedCorners ? "16px" : "2px";
  const rPill = roundedCorners ? "999px" : "2px";
  const rMark = roundedCorners ? "8px" : "2px";
  const textureCss = buildSurfaceTextureCss(surfaceTexture, sw.ground);

  const safeLogo = logoDataUri && logoDataUri.startsWith("data:image/") ? escapeStaticHtml(logoDataUri) : null;
  const safeCoverPhoto =
    coverPhotoDataUri && coverPhotoDataUri.startsWith("data:image/") ? escapeStaticHtml(coverPhotoDataUri) : null;
  const safeBrand = escapeStaticHtml(brandName);
  const safeHandle = escapeStaticHtml(handle || brandName);
  const safeWeb = escapeStaticHtml(website);

  const smallMarkHtml = safeLogo
    ? `<img class="masthead-logo" src="${safeLogo}" alt="">`
    : `<span class="masthead-monogram">${escapeStaticHtml(brandInitials(brandName))}</span>`;

  const closeLockupHtml = `<div class="close-brand">${
    safeLogo
      ? `<img class="close-logo" src="${safeLogo}" alt="">`
      : `<div class="close-monogram">${escapeStaticHtml(brandInitials(brandName))}</div>`
  }<div class="close-meta"><div class="close-name">${safeBrand}</div><div class="close-handle">${safeHandle}</div></div></div>`;

  const quoteMarkSvg = `<svg class="quote-glyph" viewBox="0 0 88 68" aria-hidden="true"><path d="M22.4 0C9.8 6.8 1.6 19.6 1.6 36.2c0 17.4 10.6 29.8 25.4 29.8 12.2 0 21.4-8.8 21.4-20.4 0-11-8.2-19.2-19.2-19.2-3.4 0-6.2.8-8.2 2 1.4-10.2 7.2-18.2 16.4-22.8L22.4 0Zm44.2 0C54 6.8 45.8 19.6 45.8 36.2c0 17.4 10.6 29.8 25.4 29.8 12.2 0 21.4-8.8 21.4-20.4 0-11-8.2-19.2-19.2-19.2-3.4 0-6.2.8-8.2 2 1.4-10.2 7.2-18.2 16.4-22.8L66.6 0Z"/></svg>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeStaticHtml(slug)}</title>
<style>
:root{
  --ground:${sw.ground};
  --ink:${sw.ink};
  --ink-muted:color-mix(in srgb,${sw.ink} 68%,${sw.ground});
  --ink-soft:color-mix(in srgb,${sw.ink} 50%,${sw.ground});
  --rule:color-mix(in srgb,${sw.ink} 15%,${sw.ground});
  --card-bg:${sw.card_bg};
  --card-ink:${sw.card_ink};
  --accent:${sw.accent};
  --accent-ink:${accentInk};
  --r-card:${rCard};
  --r-pill:${rPill};
  --r-mark:${rMark};
  --font-display:'${pairing.displayFamily}',Georgia,'Times New Roman',serif;
  --font-body:'${pairing.bodyFamily}',system-ui,-apple-system,sans-serif;
  --display-weight:${pairing.displayWeight};
  --body-weight:${pairing.bodyWeight};
  --body-bold:${pairing.bodyBoldWeight};
  --quote-style:${quoteStyle};
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden}
body{
  background:var(--ground);
  color:var(--ink);
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  -webkit-font-smoothing:antialiased;
  text-rendering:optimizeLegibility;
}
.slide{
  position:relative;
  width:1080px;
  height:1350px;
  padding:64px 78px 60px;
  display:flex;
  flex-direction:column;
  background:var(--ground);
}
${textureCss}

/* ---------- Masthead & Footer ---------- */
.masthead{
  flex:none;
  height:48px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  padding-bottom:16px;
  border-bottom:1px solid var(--rule);
  margin-bottom:36px;
}
.masthead-left{
  display:flex;
  align-items:center;
  gap:14px;
  font-size:22px;
  font-weight:var(--body-bold);
  color:var(--ink-muted);
  letter-spacing:0.01em;
}
.masthead-logo{
  width:32px;
  height:32px;
  object-fit:contain;
  border-radius:var(--r-mark);
}
.masthead-monogram{
  width:32px;
  height:32px;
  border-radius:var(--r-mark);
  background:var(--ink);
  color:var(--ground);
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:15px;
  letter-spacing:0.04em;
  display:inline-flex;
  align-items:center;
  justify-content:center;
}
.folio{
  font-size:21px;
  font-weight:var(--body-weight);
  color:var(--ink-soft);
  letter-spacing:0.08em;
}

.foot{
  flex:none;
  height:48px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  padding-top:16px;
  border-top:1px solid var(--rule);
  margin-top:32px;
  font-size:21px;
  color:var(--ink-soft);
}
.foot-brand{font-weight:var(--body-bold);color:var(--ink-muted)}
.foot-web{color:var(--ink-soft)}
.foot-swipe{font-weight:var(--body-bold);color:var(--accent);letter-spacing:0.02em}
body[data-role="last"] .foot-swipe{visibility:hidden}

/* ---------- Auto-fit boxes ---------- */
.stage{
  flex:1;
  min-height:0;
  display:flex;
  flex-direction:column;
}
.layout{display:none;flex:1;min-height:0;flex-direction:column}
body[data-type="cover"]         .layout--cover{display:flex}
body[data-type="thesis"]        .layout--thesis{display:flex}
body[data-type="pull_quote"]    .layout--pull_quote{display:flex}
body[data-type="numbered_list"] .layout--numbered_list{display:flex}
body[data-type="stat_call"]     .layout--stat_call{display:flex}
body[data-type="contrast"]      .layout--contrast{display:flex}
body[data-type="closing"]       .layout--closing{display:flex}

.fit{
  width:100%;
  overflow:hidden;
  display:flex;
  flex-direction:column;
  justify-content:center;
}
.fit--lines{
  overflow:clip;
  overflow-clip-margin:22px;
}
.fit--top{justify-content:flex-start}
.fit > *{margin:0;font-size:1em;font-weight:inherit;font-style:inherit;line-height:inherit;color:inherit}

.accent-rule{width:76px;height:5px;background:var(--accent);flex:none}
.accent-rule--sm{width:56px;height:4px;background:var(--accent);flex:none}
.hairline{width:100%;height:1px;background:var(--rule);flex:none}

/* ---------- 1. Cover ---------- */
.layout--cover{justify-content:center;gap:34px}
.layout--cover.has-photo{justify-content:flex-start;gap:26px;padding-top:10px}
.cover-headline{
  height:320px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:102px;
  line-height:1.04;
  letter-spacing:-0.015em;
  color:var(--ink);
}
.layout--cover.has-photo .cover-headline{height:248px;font-size:88px}
.cover-subtitle{
  height:164px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:36px;
  line-height:1.42;
  color:var(--ink-muted);
}
.layout--cover.has-photo .cover-subtitle{height:112px;font-size:32px}
.cover-photo-frame{
  margin-top:6px;
  width:100%;
  height:420px;
  border-radius:var(--r-card);
  border:1px solid var(--rule);
  overflow:hidden;
  background:var(--card-bg);
  flex:none;
}
.cover-photo-frame img{
  width:100%;
  height:100%;
  object-fit:cover;
  object-position:center 22%;
  display:block;
}

/* ---------- 2. Thesis ---------- */
.layout--thesis{justify-content:center;gap:32px}
.thesis-headline{
  height:210px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:76px;
  line-height:1.08;
  letter-spacing:-0.01em;
}
.thesis-body{
  height:330px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:36px;
  line-height:1.52;
  color:var(--ink-muted);
}
.thesis-takeaway-wrap{
  border-left:5px solid var(--accent);
  padding:4px 0 4px 28px;
}
.thesis-takeaway{
  height:96px;
  font-family:var(--font-display);
  font-weight:500;
  font-style:var(--quote-style);
  font-size:36px;
  line-height:1.3;
  color:var(--accent);
}

/* ---------- 3. Pull Quote ---------- */
.layout--pull_quote{justify-content:center;gap:28px}
.quote-glyph{width:76px;height:58px;fill:var(--accent);flex:none}
.pq-quote{
  height:390px;
  font-family:var(--font-display);
  font-weight:500;
  font-style:var(--quote-style);
  font-size:68px;
  line-height:1.22;
  color:var(--ink);
}
.pq-note{
  height:136px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:31px;
  line-height:1.44;
  color:var(--ink-muted);
}

/* ---------- 4. Numbered List ---------- */
.layout--numbered_list{justify-content:center;gap:32px}
.nl-headline{
  height:208px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:66px;
  line-height:1.08;
}
.nl-rows{display:flex;flex-direction:column}
.nl-row{
  display:flex;
  align-items:center;
  gap:32px;
  padding:22px 0;
  border-top:1px solid var(--rule);
}
.nl-row:last-child{border-bottom:1px solid var(--rule)}
.nl-num{
  flex:none;
  width:56px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-style:var(--quote-style);
  font-size:52px;
  line-height:1;
  color:var(--accent);
}
.nl-item{
  flex:1;
  height:142px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:34px;
  line-height:1.36;
  color:var(--ink);
}

/* ---------- 5. Stat Call ---------- */
.layout--stat_call{justify-content:center;gap:28px}
.sc-stat{
  height:196px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:146px;
  line-height:0.98;
  letter-spacing:-0.02em;
  color:var(--accent);
}
.sc-headline{
  height:186px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:60px;
  line-height:1.12;
  color:var(--ink);
}
.sc-body{
  height:268px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:34px;
  line-height:1.5;
  color:var(--ink-muted);
}

/* ---------- 6. Contrast ---------- */
.layout--contrast{justify-content:center;gap:34px}
.ct-headline{
  height:188px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:62px;
  line-height:1.1;
}
.ct-grid{
  display:grid;
  grid-template-columns:1fr 1fr;
  gap:28px;
  height:676px;
}
.ct-card{
  background:var(--card-bg);
  color:var(--card-ink);
  border:1px solid var(--rule);
  border-top:6px solid var(--rule);
  border-radius:var(--r-card);
  padding:36px 34px;
  display:flex;
  flex-direction:column;
  gap:22px;
}
.ct-card--accent{
  border-top:6px solid var(--accent);
  background:var(--ground);
}
.ct-title{
  height:108px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:38px;
  line-height:1.16;
  color:var(--ink-muted);
}
.ct-card--accent .ct-title{color:var(--accent)}
.ct-body{
  height:426px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:31px;
  line-height:1.48;
  color:var(--ink);
}

/* ---------- 7. Closing ---------- */
.layout--closing{justify-content:center;gap:34px}
.close-brand{display:flex;align-items:center;gap:20px}
.close-logo{width:76px;height:76px;object-fit:contain;border-radius:var(--r-card)}
.close-monogram{
  width:76px;
  height:76px;
  border-radius:var(--r-card);
  background:var(--ink);
  color:var(--ground);
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:32px;
  letter-spacing:0.04em;
  display:flex;
  align-items:center;
  justify-content:center;
}
.close-name{
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:34px;
  line-height:1.15;
  color:var(--ink);
}
.close-handle{
  font-size:23px;
  color:var(--ink-soft);
  margin-top:4px;
}
.cl-headline{
  height:256px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:76px;
  line-height:1.06;
  color:var(--ink);
}
.cl-offer{
  height:178px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:34px;
  line-height:1.48;
  color:var(--ink-muted);
}
.cl-action-wrap{
  display:inline-flex;
  align-self:flex-start;
  background:var(--accent);
  color:var(--accent-ink);
  border-radius:var(--r-pill);
  padding:14px 36px;
  max-width:100%;
}
.cl-action{
  height:52px;
  width:auto;
  min-width:160px;
  max-width:780px;
  font-family:var(--font-body);
  font-weight:var(--body-bold);
  font-size:28px;
  line-height:1.15;
  color:var(--accent-ink);
}
</style>
</head>
<body data-role="{{slide_role}}" data-type="{{slide_type}}" data-palette="{{slide_palette}}">
<div class="slide">
  <header class="masthead">
    <div class="masthead-left">${smallMarkHtml}<span>${safeHandle}</span></div>
    <div class="folio">{{slide_number}} / {{slide_count}}</div>
  </header>

  <main class="stage">
    <section class="layout layout--cover${safeCoverPhoto ? " has-photo" : ""}">
      <div class="accent-rule"></div>
      <div class="fit fit--lines fit--top cover-headline" data-autofit data-slot="headline" data-fit-min="50" data-fit-measure="lines"><h1>{{headline}}</h1></div>
      <div class="hairline"></div>
      <div class="fit fit--top cover-subtitle" data-autofit data-slot="subtitle" data-fit-min="24"><p>{{subtitle}}</p></div>
      ${safeCoverPhoto ? `<div class="cover-photo-frame"><img src="${safeCoverPhoto}" alt=""></div>` : ""}
    </section>

    <section class="layout layout--thesis">
      <div class="accent-rule--sm"></div>
      <div class="fit fit--lines fit--top thesis-headline" data-autofit data-slot="headline" data-fit-min="42" data-fit-measure="lines"><h2>{{headline}}</h2></div>
      <div class="fit fit--top thesis-body" data-autofit data-slot="body" data-fit-min="24"><p>{{body}}</p></div>
      <div class="thesis-takeaway-wrap">
        <div class="fit thesis-takeaway" data-autofit data-slot="takeaway" data-fit-min="22"><p>{{takeaway}}</p></div>
      </div>
    </section>

    <section class="layout layout--pull_quote">
      ${quoteMarkSvg}
      <div class="fit fit--lines pq-quote" data-autofit data-slot="quote" data-fit-min="34" data-fit-measure="lines"><blockquote>{{quote}}</blockquote></div>
      <div class="accent-rule--sm"></div>
      <div class="fit fit--top pq-note" data-autofit data-slot="note" data-fit-min="22"><p>{{note}}</p></div>
    </section>

    <section class="layout layout--numbered_list">
      <div class="fit fit--lines fit--top nl-headline" data-autofit data-slot="headline" data-fit-min="38" data-fit-measure="lines"><h2>{{headline}}</h2></div>
      <div class="nl-rows">
        <div class="nl-row"><span class="nl-num">01</span><div class="fit nl-item" data-autofit data-slot="item_1" data-fit-min="22"><p>{{item_1}}</p></div></div>
        <div class="nl-row"><span class="nl-num">02</span><div class="fit nl-item" data-autofit data-slot="item_2" data-fit-min="22"><p>{{item_2}}</p></div></div>
        <div class="nl-row"><span class="nl-num">03</span><div class="fit nl-item" data-autofit data-slot="item_3" data-fit-min="22"><p>{{item_3}}</p></div></div>
      </div>
    </section>

    <section class="layout layout--stat_call">
      <div class="fit fit--lines sc-stat" data-autofit data-slot="stat" data-fit-min="58" data-fit-measure="lines"><div>{{stat}}</div></div>
      <div class="fit fit--lines fit--top sc-headline" data-autofit data-slot="headline" data-fit-min="36" data-fit-measure="lines"><h2>{{headline}}</h2></div>
      <div class="hairline"></div>
      <div class="fit fit--top sc-body" data-autofit data-slot="body" data-fit-min="24"><p>{{body}}</p></div>
    </section>

    <section class="layout layout--contrast">
      <div class="fit fit--lines fit--top ct-headline" data-autofit data-slot="headline" data-fit-min="36" data-fit-measure="lines"><h2>{{headline}}</h2></div>
      <div class="ct-grid">
        <div class="ct-card">
          <div class="fit fit--lines ct-title" data-autofit data-slot="left_title" data-fit-min="24" data-fit-measure="lines"><h3>{{left_title}}</h3></div>
          <div class="hairline"></div>
          <div class="fit fit--top ct-body" data-autofit data-slot="left_body" data-fit-min="22"><p>{{left_body}}</p></div>
        </div>
        <div class="ct-card ct-card--accent">
          <div class="fit fit--lines ct-title" data-autofit data-slot="right_title" data-fit-min="24" data-fit-measure="lines"><h3>{{right_title}}</h3></div>
          <div class="hairline"></div>
          <div class="fit fit--top ct-body" data-autofit data-slot="right_body" data-fit-min="22"><p>{{right_body}}</p></div>
        </div>
      </div>
    </section>

    <section class="layout layout--closing">
      ${closeLockupHtml}
      <div class="fit fit--lines fit--top cl-headline" data-autofit data-slot="headline" data-fit-min="44" data-fit-measure="lines"><h2>{{headline}}</h2></div>
      <div class="fit fit--top cl-offer" data-autofit data-slot="offer" data-fit-min="24"><p>{{offer}}</p></div>
      <div class="cl-action-wrap">
        <div class="fit cl-action" data-autofit data-slot="action_tag" data-fit-min="20"><span>{{action_tag}}</span></div>
      </div>
    </section>
  </main>

  <footer class="foot">
    <span class="foot-brand">${safeBrand}</span>
    ${safeWeb ? `<span class="foot-web">${safeWeb}</span>` : ""}
    <span class="foot-swipe">Swipe &rarr;</span>
  </footer>
</div>
</body>
</html>
`;
}

function buildEditorialPaperSchema(params: {
  slug: string;
  input: BrandDirectionInput;
  pairing: FontPairingOption;
  palette: PaletteSwatch[];
}): SlotSchema {
  const { slug, input, pairing, palette } = params;
  const voice = buildVoicePrefix(input);

  const slots: Record<string, SlotDef> = {
    headline: {
      type: "short_text",
      soft_char_limit: 52,
      applies_to: "all_slides",
      guidance: `${voice} Crisp editorial headline (4 to 9 words) in sentence case.`,
    },
    subtitle: {
      type: "paragraph",
      soft_char_limit: 105,
      applies_to: "slide_1_only",
      guidance: "One or two calm sentences under the cover headline framing the argument or talk.",
    },
    body: {
      type: "paragraph",
      soft_char_limit: 195,
      applies_to: "middle_slides",
      guidance: `${voice} Two to three clear sentences developing one single point.`,
    },
    takeaway: {
      type: "short_text",
      soft_char_limit: 74,
      applies_to: "middle_slides",
      guidance: "One memorable closing line that crystallises the slide's point.",
    },
    quote: {
      type: "paragraph",
      soft_char_limit: 145,
      applies_to: "middle_slides",
      guidance: "A strong verbatim or distilled pull quote from the talk (no outer quotation marks; the layout draws them).",
      quote: true,
    },
    note: {
      type: "short_text",
      soft_char_limit: 96,
      applies_to: "middle_slides",
      guidance: "Short context or attribution line sitting below the pull quote.",
    },
    item_1: {
      type: "short_text",
      soft_char_limit: 82,
      applies_to: "middle_slides",
      guidance: "First concise numbered point (one crisp sentence or phrase).",
    },
    item_2: {
      type: "short_text",
      soft_char_limit: 82,
      applies_to: "middle_slides",
      guidance: "Second concise numbered point (one crisp sentence or phrase).",
    },
    item_3: {
      type: "short_text",
      soft_char_limit: 82,
      applies_to: "middle_slides",
      guidance: "Third concise numbered point (one crisp sentence or phrase).",
    },
    stat: {
      type: "short_text",
      soft_char_limit: 16,
      applies_to: "middle_slides",
      guidance: "One real figure, timeframe or short anchor phrase from the talk (for example '3 posts', '40 min', '80%'). Never invent a statistic.",
    },
    left_title: {
      type: "short_text",
      soft_char_limit: 30,
      applies_to: "middle_slides",
      guidance: "Short label for the usual habit or mistaken approach (2 to 5 words).",
    },
    left_body: {
      type: "paragraph",
      soft_char_limit: 140,
      applies_to: "middle_slides",
      guidance: "Two concise sentences showing why the usual approach breaks down.",
    },
    right_title: {
      type: "short_text",
      soft_char_limit: 30,
      applies_to: "middle_slides",
      guidance: "Short label for the better approach or core principle (2 to 5 words).",
    },
    right_body: {
      type: "paragraph",
      soft_char_limit: 140,
      applies_to: "middle_slides",
      guidance: "Two concise sentences showing what works instead.",
    },
    offer: {
      type: "paragraph",
      soft_char_limit: 115,
      applies_to: "last_slide_only",
      guidance: "One or two calm sentences inviting the reader to reflect, save, or follow the next piece.",
    },
    action_tag: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "last_slide_only",
      guidance: `2 to 5 words for the accent button${input.website ? ` (such as "${input.website}")` : ""}.`,
    },
    slide_number: {
      type: "auto",
      applies_to: "all_slides",
    },
  };

  const slideTypes: Record<string, SlideTypeDef> = {
    cover: {
      slots: ["headline", "subtitle"],
      guidance: "Slide 1 ONLY. Commanding serif headline with a clear standfirst underneath.",
      soft_char_limits: { headline: 48 },
    },
    thesis: {
      slots: ["headline", "body", "takeaway"],
      guidance: "Core essay slide: one clear heading, developed body paragraph, and an italicised accent takeaway line.",
    },
    pull_quote: {
      slots: ["quote", "note"],
      guidance: "Magazine pull-quote slide highlighting one sharp line from the speaker, with brief context underneath.",
    },
    numbered_list: {
      slots: ["headline", "item_1", "item_2", "item_3"],
      guidance: "Three clean numbered points separated by hairline rules.",
    },
    stat_call: {
      slots: ["stat", "headline", "body"],
      guidance: "One large real number or short anchor phrase from the talk, explained below. Only use when the talk gives a real figure.",
    },
    contrast: {
      slots: ["headline", "left_title", "left_body", "right_title", "right_body"],
      guidance: "Two side-by-side editorial cards contrasting the common habit with the sound principle.",
    },
    closing: {
      slots: ["headline", "offer", "action_tag"],
      guidance: "Last slide ONLY. Calm closing headline, short invitation, and clean accent button.",
      soft_char_limits: { headline: 44 },
    },
  };

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Editorial Paper`,
    group: input.brandName.trim(),
    direction: "editorial_paper",
    description: `Editorial Paper · ${pairing.displayFamily} + ${pairing.bodyFamily} · warm paper & accent · text-only.`,
    width: 1080,
    height: 1350,
    min_slides: 4,
    max_slides: 9,
    slide_number_pad: 2,
    fonts: pairing.fonts,
    palette,
    slide_types: slideTypes,
    slots,
  };
}

function buildOriginalCopy(input: BrandDirectionInput): CompiledTemplateBundle["originalCopy"] {
  const brand = input.brandName.trim();
  const action = input.website.trim() || input.handle.trim() || `Read more from ${brand}`;

  const slides = [
    {
      slide_index: 1,
      type: "cover",
      headline: "Quiet clarity outlasts loud volume.",
      subtitle: `Notes from ${brand} on writing ideas people actually save and return to.`,
    },
    {
      slide_index: 2,
      type: "thesis",
      headline: "Say one thing well before saying ten.",
      body: "Most posts try to cover a whole chapter in six slides. When a reader has to work out what the piece is about, they scroll past before the second frame.",
      takeaway: "One sharp claim earns more trust than a crowded list.",
    },
    {
      slide_index: 3,
      type: "pull_quote",
      quote: "The sentence people underline is almost always the one you nearly cut for being too simple.",
      note: `Editorial rule from ${brand} — keep the plain line.`,
    },
    {
      slide_index: 4,
      type: "numbered_list",
      headline: "Three checks before you publish.",
      item_1: "Name the single claim a reader should remember tomorrow.",
      item_2: "Cut every opener that only warms up the room.",
      item_3: "End on a concrete question or next step, not a slogan.",
    },
    {
      slide_index: 5,
      type: "stat_call",
      stat: "15 min",
      headline: "The edit that saves an entire piece.",
      body: "Step away from the draft, read each slide out loud once, and remove every sentence that repeats the heading.",
    },
    {
      slide_index: 6,
      type: "contrast",
      headline: "Filler vs. editorial craft.",
      left_title: "Daily filler",
      left_body: "Written to satisfy a calendar slot. Forgettable phrasing, thin claims, and zero reason to bookmark.",
      right_title: "Editorial clarity",
      right_body: "Built around one real argument. Calm pacing, crisp words, and ideas worth sharing with a colleague.",
    },
    {
      slide_index: 7,
      type: "closing",
      headline: "Keep the ideas worth keeping.",
      offer: input.brandBrief.trim() || `Follow ${brand} for more essays and distilled notes from long talks.`,
      action_tag: action,
    },
  ];
  return { slide_count: slides.length, slides };
}

export function compileEditorialPaperDirection(
  input: BrandDirectionInput,
  slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
): CompiledTemplateBundle[] {
  const pairing = resolveFontPairing(input.fontPairingId);
  const palette = resolvePaperPalette(input);

  return input.editions.map((edition) => {
    const editionMeta =
      EDITORIAL_PAPER_META.editions.find((e) => e.key === edition) ?? EDITORIAL_PAPER_META.editions[0]!;
    const slug = slugForEdition(edition, editionMeta.suffix);

    const schema = buildEditorialPaperSchema({ slug, input, pairing, palette });
    const html = buildEditorialPaperHtml({
      slug,
      brandName: input.brandName.trim(),
      handle: input.handle.trim(),
      website: input.website.trim(),
      logoDataUri: input.logoDataUri,
      coverPhotoDataUri: input.coverPhotoDataUri,
      surfaceTexture: input.surfaceTexture,
      roundedCorners: input.roundedCorners,
      pairing,
      palette,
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
