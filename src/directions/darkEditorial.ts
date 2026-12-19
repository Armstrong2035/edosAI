import { contrastRatio, hexToRgb, normalizeHex, relativeLuminance, rgbToHex, solveAccentOnGround } from "./contrast.js";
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
 * The "Dark Editorial" Design Direction.
 *
 * High-contrast obsidian grounds, warm bone ink, dramatic italic serif display
 * headlines paired with crisp sans body copy, architectural dark panels, and
 * one WCAG-verified luminous brand accent. Pure typography — zero image key needed.
 */

const GEIST_FACES = [
  { family: "Geist", file: "../_fonts/geist-sans-latin-400-normal.woff2", weight: 400 as const },
  { family: "Geist", file: "../_fonts/geist-sans-latin-600-normal.woff2", weight: 600 as const },
];

const RADIO_CANADA_FACES = [
  { family: "Radio Canada Big", file: "../_fonts/radio-canada-big-latin-400-normal.woff2", weight: 400 as const },
  { family: "Radio Canada Big", file: "../_fonts/radio-canada-big-latin-600-normal.woff2", weight: 600 as const },
  { family: "Radio Canada Big", file: "../_fonts/radio-canada-big-latin-700-normal.woff2", weight: 700 as const },
];

const EB_GARAMOND_FACES = [
  { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-400-normal.woff2", weight: 400 as const },
  { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-400-italic.woff2", weight: 400 as const, style: "italic" as const },
  { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-500-normal.woff2", weight: 500 as const },
  { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-500-italic.woff2", weight: 500 as const, style: "italic" as const },
  { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-600-normal.woff2", weight: 600 as const },
];

const BRICOLAGE_FACES = [
  { family: "Bricolage Grotesque", file: "../_fonts/bricolage-grotesque-latin-700-normal.woff2", weight: 700 as const },
  { family: "Bricolage Grotesque", file: "../_fonts/bricolage-grotesque-latin-800-normal.woff2", weight: 800 as const },
];

export const DARK_EDITORIAL_FONT_PAIRINGS: FontPairingOption[] = [
  {
    id: "garamond_geist",
    label: "EB Garamond Italic + Geist",
    note: "Dramatic italic serif display hooks paired with crisp modern sans body text.",
    displayFamily: "EB Garamond",
    displayWeight: 500,
    bodyFamily: "Geist",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    fonts: [...EB_GARAMOND_FACES, ...GEIST_FACES],
  },
  {
    id: "garamond_radio",
    label: "EB Garamond Italic + Radio Canada Big",
    note: "Editorial italic serif headlines with warm, readable sans body copy.",
    displayFamily: "EB Garamond",
    displayWeight: 500,
    bodyFamily: "Radio Canada Big",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    fonts: [...EB_GARAMOND_FACES, ...RADIO_CANADA_FACES],
  },
  {
    id: "bricolage_geist",
    label: "Bricolage Grotesque + Geist",
    note: "Heavy expressive display headlines for sharp frameworks and product talks.",
    displayFamily: "Bricolage Grotesque",
    displayWeight: 800,
    bodyFamily: "Geist",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    fonts: [...BRICOLAGE_FACES, ...GEIST_FACES],
  },
];

interface DarkPreset extends PalettePreset {
  cardBg: string;
}

export const DARK_EDITORIAL_PALETTE_PRESETS: DarkPreset[] = [
  {
    id: "obsidian_vermilion",
    label: "Obsidian & Vermilion",
    note: "Deep obsidian canvas, warm bone ink and a signal vermilion accent.",
    grounds: ["#0D0E12", "#F5F2EB", "#FF5A3C"],
    cardBg: "#171920",
  },
  {
    id: "midnight_gold",
    label: "Midnight & Gold",
    note: "Midnight slate canvas, warm ivory ink and a burnished gold accent.",
    grounds: ["#10131A", "#F6F3EA", "#EAB938"],
    cardBg: "#1A1F2A",
  },
  {
    id: "charcoal_emerald",
    label: "Charcoal & Emerald",
    note: "Deep charcoal ground, cool white type and a bright studio emerald accent.",
    grounds: ["#101413", "#F2F6F4", "#3AD6A3"],
    cardBg: "#19201E",
  },
  {
    id: "ink_cobalt",
    label: "Ink & Electric Blue",
    note: "Navy-black canvas, crisp white ink and an electric cobalt accent.",
    grounds: ["#0E111B", "#F4F6FA", "#6B9BFF"],
    cardBg: "#171D2D",
  },
];

export const DARK_EDITORIAL_META: DesignDirectionMeta = {
  id: "dark_editorial",
  name: "Dark Editorial",
  tagline: "Obsidian dark ground, giant italic serif hooks and one sharp brand accent.",
  description:
    "High-contrast dark editorial carousels with dramatic italic serif headlines, structured framework cards, proof stats and stacked comparisons. Pure typography — fast, free and needs no image key.",
  tier: "standard",
  usesImages: false,
  defaultTexture: "paper_grain",
  colorHint: "Pick a dark palette set, or choose your own dark ground and brand accent.",
  fontPairings: DARK_EDITORIAL_FONT_PAIRINGS,
  palettePresets: DARK_EDITORIAL_PALETTE_PRESETS,
  editions: [
    {
      key: "dark_editorial",
      label: "Dark Editorial",
      suffix: "dark-editorial",
      summary: "7 high-contrast dark slide types: cover hook, 3-pillar framework, statement, proof metric, spotlight quote, before/after and close.",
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
  return letters.toUpperCase() || "DE";
}

function resolveFontPairing(id?: string): FontPairingOption {
  return DARK_EDITORIAL_FONT_PAIRINGS.find((f) => f.id === id) ?? DARK_EDITORIAL_FONT_PAIRINGS[0]!;
}

/** Lifts a dark ground colour slightly to create a subtle elevated card surface. */
function elevateDarkCard(groundHex: string): string {
  const [r, g, b] = hexToRgb(groundHex);
  return rgbToHex(r + 12, g + 13, b + 16);
}

function resolveDarkPalette(input: BrandDirectionInput): PaletteSwatch[] {
  const preset =
    DARK_EDITORIAL_PALETTE_PRESETS.find((p) => p.id === input.palettePresetId) ?? DARK_EDITORIAL_PALETTE_PRESETS[0]!;
  const valid = input.colors.map((c) => normalizeHex(c)).filter((c): c is string => c !== null);

  let ground = preset.grounds[0]!;
  let ink = preset.grounds[1]!;
  let accent = preset.grounds[2]!;
  let cardBg = preset.cardBg;

  if (valid.length > 0) {
    const firstIsDark = relativeLuminance(valid[0]!) < 0.16;
    if (firstIsDark && valid.length >= 2) {
      ground = valid[0]!;
      accent = valid[1]!;
      cardBg = elevateDarkCard(ground);
    } else {
      ground = "#0D0E12";
      accent = valid[0]!;
      cardBg = "#171920";
    }
    ink = "#F5F2EB";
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
    "Write with crisp, authoritative keynote precision in sentence case — never ALL CAPS, never hype adjectives (ban Unlock, Elevate, Seamless, Empower, Supercharge, Game-changer). Favour sharp frameworks, concrete nouns and clean contrasts."
  );
}

function buildDarkEditorialHtml(params: {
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
  const accentInk = contrastRatio(sw.accent, "#111317") >= 4.5 ? "#111317" : "#FFFFFF";
  const hasItalic = pairing.fonts.some((f) => f.style === "italic");
  const hookStyle = hasItalic ? "italic" : "normal";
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
    ? `<img class="top-logo" src="${safeLogo}" alt="">`
    : `<span class="top-dot" aria-hidden="true"></span>`;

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
  --ink-muted:color-mix(in srgb,${sw.ink} 72%,${sw.ground});
  --ink-soft:color-mix(in srgb,${sw.ink} 46%,${sw.ground});
  --rule:color-mix(in srgb,${sw.ink} 14%,${sw.ground});
  --rule-strong:color-mix(in srgb,${sw.ink} 24%,${sw.ground});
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
  --hook-style:${hookStyle};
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
.cover-backdrop{
  display:none;
  position:absolute;
  inset:0;
  z-index:0;
  pointer-events:none;
  overflow:hidden;
}
body[data-type="hook_cover"] .cover-backdrop{display:block}
.cover-backdrop img{
  width:100%;
  height:100%;
  object-fit:cover;
  object-position:center 22%;
  filter:grayscale(100%) contrast(1.08);
  opacity:0.34;
}
.cover-backdrop::after{
  content:"";
  position:absolute;
  inset:0;
  background:linear-gradient(180deg,color-mix(in srgb,var(--ground) 52%,transparent) 0%,color-mix(in srgb,var(--ground) 82%,transparent) 58%,var(--ground) 100%);
}
.topbar,.stage,.foot{position:relative;z-index:2}

/* ---------- Top Bar & Footer ---------- */
.topbar{
  flex:none;
  height:48px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  padding-bottom:16px;
  border-bottom:1px solid var(--rule);
  margin-bottom:36px;
}
.top-left{
  display:flex;
  align-items:center;
  gap:14px;
  font-size:21px;
  font-weight:var(--body-bold);
  color:var(--ink-muted);
  letter-spacing:0.02em;
}
.top-logo{width:30px;height:30px;object-fit:contain;border-radius:var(--r-mark)}
.top-dot{width:12px;height:12px;border-radius:50%;background:var(--accent);flex:none}
.folio{
  font-size:20px;
  color:var(--ink-soft);
  letter-spacing:0.1em;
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
.foot-swipe{font-weight:var(--body-bold);color:var(--accent);letter-spacing:0.02em}
body[data-role="last"] .foot-swipe{visibility:hidden}

/* ---------- Stage & Auto-fit ---------- */
.stage{flex:1;min-height:0;display:flex;flex-direction:column}
.layout{display:none;flex:1;min-height:0;flex-direction:column}
body[data-type="hook_cover"]        .layout--hook_cover{display:flex}
body[data-type="framework_pillars"] .layout--framework_pillars{display:flex}
body[data-type="statement"]         .layout--statement{display:flex}
body[data-type="metric_proof"]      .layout--metric_proof{display:flex}
body[data-type="pull_quote"]        .layout--pull_quote{display:flex}
body[data-type="before_after"]      .layout--before_after{display:flex}
body[data-type="closing"]           .layout--closing{display:flex}

.fit{width:100%;overflow:hidden;display:flex;flex-direction:column;justify-content:center}
.fit--lines{overflow:clip;overflow-clip-margin:24px}
.fit--top{justify-content:flex-start}
.fit > *{margin:0;font-size:1em;font-weight:inherit;font-style:inherit;line-height:inherit;color:inherit}

.accent-bar{width:88px;height:5px;background:var(--accent);flex:none}
.accent-bar--sm{width:56px;height:4px;background:var(--accent);flex:none}
.hairline{width:100%;height:1px;background:var(--rule);flex:none}

/* ---------- 1. Hook Cover ---------- */
.layout--hook_cover{justify-content:center;gap:36px}
.hc-headline{
  height:360px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-style:var(--hook-style);
  font-size:108px;
  line-height:1.03;
  letter-spacing:-0.015em;
  color:var(--ink);
}
.hc-subtitle{
  height:164px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:35px;
  line-height:1.44;
  color:var(--ink-muted);
}

/* ---------- 2. Framework Pillars ---------- */
.layout--framework_pillars{justify-content:center;gap:30px}
.fp-headline{
  height:186px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-style:var(--hook-style);
  font-size:70px;
  line-height:1.06;
  color:var(--ink);
}
.fp-cards{display:flex;flex-direction:column;gap:20px}
.fp-card{
  background:var(--card-bg);
  border:1px solid var(--rule);
  border-left:5px solid var(--accent);
  border-radius:var(--r-card);
  padding:26px 32px;
  display:flex;
  align-items:center;
  gap:28px;
}
.fp-num{
  flex:none;
  width:56px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-style:var(--hook-style);
  font-size:48px;
  line-height:1;
  color:var(--accent);
}
.fp-item{
  flex:1;
  height:132px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:33px;
  line-height:1.36;
  color:var(--ink);
}

/* ---------- 3. Statement ---------- */
.layout--statement{justify-content:center;gap:32px}
.st-headline{
  height:220px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-style:var(--hook-style);
  font-size:78px;
  line-height:1.06;
  color:var(--ink);
}
.st-body{
  height:320px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:35px;
  line-height:1.5;
  color:var(--ink-muted);
}
.st-takeaway-box{
  background:var(--card-bg);
  border:1px solid var(--rule);
  border-left:5px solid var(--accent);
  border-radius:var(--r-card);
  padding:22px 30px;
}
.st-takeaway{
  height:98px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-style:var(--hook-style);
  font-size:38px;
  line-height:1.28;
  color:var(--accent);
}

/* ---------- 4. Metric Proof ---------- */
.layout--metric_proof{justify-content:center;gap:30px}
.mp-stat-card{
  background:var(--card-bg);
  border:1px solid var(--rule);
  border-top:5px solid var(--accent);
  border-radius:var(--r-card);
  padding:34px 40px;
}
.mp-stat{
  height:178px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-style:var(--hook-style);
  font-size:150px;
  line-height:0.96;
  color:var(--accent);
}
.mp-headline{
  height:176px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:60px;
  line-height:1.1;
  color:var(--ink);
}
.mp-body{
  height:256px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:34px;
  line-height:1.5;
  color:var(--ink-muted);
}

/* ---------- 5. Pull Quote ---------- */
.layout--pull_quote{justify-content:center;gap:28px}
.quote-glyph{width:76px;height:58px;fill:var(--accent);flex:none}
.pq-quote{
  height:400px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-style:var(--hook-style);
  font-size:70px;
  line-height:1.2;
  color:var(--ink);
}
.pq-note{
  height:132px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:31px;
  line-height:1.44;
  color:var(--ink-muted);
}

/* ---------- 6. Before / After (stacked horizontal architectural cards) ---------- */
.layout--before_after{justify-content:center;gap:26px}
.ba-headline{
  height:170px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-style:var(--hook-style);
  font-size:66px;
  line-height:1.08;
  color:var(--ink);
}
.ba-stack{display:flex;flex-direction:column;gap:22px}
.ba-panel{
  background:var(--card-bg);
  border:1px solid var(--rule);
  border-left:5px solid var(--rule-strong);
  border-radius:var(--r-card);
  padding:32px 36px;
  display:flex;
  flex-direction:column;
  gap:14px;
}
.ba-panel--after{
  border-color:color-mix(in srgb,var(--accent) 40%,var(--rule));
  border-left:5px solid var(--accent);
}
.ba-title{
  height:56px;
  font-family:var(--font-body);
  font-weight:var(--body-bold);
  font-size:28px;
  line-height:1.2;
  letter-spacing:0.03em;
  color:var(--ink-soft);
}
.ba-panel--after .ba-title{color:var(--accent)}
.ba-body{
  height:184px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:33px;
  line-height:1.42;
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
  background:var(--accent);
  color:var(--accent-ink);
  font-family:var(--font-display);
  font-weight:700;
  font-size:32px;
  display:flex;
  align-items:center;
  justify-content:center;
}
.close-name{
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:36px;
  line-height:1.12;
  color:var(--ink);
}
.close-handle{font-size:23px;color:var(--ink-soft);margin-top:4px}
.cl-headline{
  height:248px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-style:var(--hook-style);
  font-size:80px;
  line-height:1.05;
  color:var(--ink);
}
.cl-offer{
  height:172px;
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
  ${safeCoverPhoto ? `<div class="cover-backdrop" aria-hidden="true"><img src="${safeCoverPhoto}" alt=""></div>` : ""}
  <header class="topbar">
    <div class="top-left">${smallMarkHtml}<span>${safeHandle}</span></div>
    <div class="folio">{{slide_number}} / {{slide_count}}</div>
  </header>

  <main class="stage">
    <section class="layout layout--hook_cover">
      <div class="accent-bar"></div>
      <div class="fit fit--lines fit--top hc-headline" data-autofit data-slot="headline" data-fit-min="54" data-fit-measure="lines"><h1>{{headline}}</h1></div>
      <div class="hairline"></div>
      <div class="fit fit--top hc-subtitle" data-autofit data-slot="subtitle" data-fit-min="24"><p>{{subtitle}}</p></div>
    </section>

    <section class="layout layout--framework_pillars">
      <div class="fit fit--lines fit--top fp-headline" data-autofit data-slot="headline" data-fit-min="40" data-fit-measure="lines"><h2>{{headline}}</h2></div>
      <div class="fp-cards">
        <div class="fp-card"><span class="fp-num">01</span><div class="fit fp-item" data-autofit data-slot="pillar_1" data-fit-min="22"><p>{{pillar_1}}</p></div></div>
        <div class="fp-card"><span class="fp-num">02</span><div class="fit fp-item" data-autofit data-slot="pillar_2" data-fit-min="22"><p>{{pillar_2}}</p></div></div>
        <div class="fp-card"><span class="fp-num">03</span><div class="fit fp-item" data-autofit data-slot="pillar_3" data-fit-min="22"><p>{{pillar_3}}</p></div></div>
      </div>
    </section>

    <section class="layout layout--statement">
      <div class="accent-bar--sm"></div>
      <div class="fit fit--lines fit--top st-headline" data-autofit data-slot="headline" data-fit-min="44" data-fit-measure="lines"><h2>{{headline}}</h2></div>
      <div class="fit fit--top st-body" data-autofit data-slot="body" data-fit-min="24"><p>{{body}}</p></div>
      <div class="st-takeaway-box">
        <div class="fit st-takeaway" data-autofit data-slot="takeaway" data-fit-min="22"><p>{{takeaway}}</p></div>
      </div>
    </section>

    <section class="layout layout--metric_proof">
      <div class="mp-stat-card">
        <div class="fit fit--lines mp-stat" data-autofit data-slot="stat" data-fit-min="60" data-fit-measure="lines"><div>{{stat}}</div></div>
      </div>
      <div class="fit fit--lines fit--top mp-headline" data-autofit data-slot="headline" data-fit-min="36" data-fit-measure="lines"><h2>{{headline}}</h2></div>
      <div class="hairline"></div>
      <div class="fit fit--top mp-body" data-autofit data-slot="body" data-fit-min="24"><p>{{body}}</p></div>
    </section>

    <section class="layout layout--pull_quote">
      ${quoteMarkSvg}
      <div class="fit fit--lines pq-quote" data-autofit data-slot="quote" data-fit-min="34" data-fit-measure="lines"><blockquote>{{quote}}</blockquote></div>
      <div class="accent-bar--sm"></div>
      <div class="fit fit--top pq-note" data-autofit data-slot="note" data-fit-min="22"><p>{{note}}</p></div>
    </section>

    <section class="layout layout--before_after">
      <div class="fit fit--lines fit--top ba-headline" data-autofit data-slot="headline" data-fit-min="38" data-fit-measure="lines"><h2>{{headline}}</h2></div>
      <div class="ba-stack">
        <div class="ba-panel">
          <div class="fit ba-title" data-autofit data-slot="left_title" data-fit-min="22"><h3>{{left_title}}</h3></div>
          <div class="fit fit--top ba-body" data-autofit data-slot="left_body" data-fit-min="22"><p>{{left_body}}</p></div>
        </div>
        <div class="ba-panel ba-panel--after">
          <div class="fit ba-title" data-autofit data-slot="right_title" data-fit-min="22"><h3>{{right_title}}</h3></div>
          <div class="fit fit--top ba-body" data-autofit data-slot="right_body" data-fit-min="22"><p>{{right_body}}</p></div>
        </div>
      </div>
    </section>

    <section class="layout layout--closing">
      ${closeLockupHtml}
      <div class="fit fit--lines fit--top cl-headline" data-autofit data-slot="headline" data-fit-min="46" data-fit-measure="lines"><h2>{{headline}}</h2></div>
      <div class="fit fit--top cl-offer" data-autofit data-slot="offer" data-fit-min="24"><p>{{offer}}</p></div>
      <div class="cl-action-wrap">
        <div class="fit cl-action" data-autofit data-slot="action_tag" data-fit-min="20"><span>{{action_tag}}</span></div>
      </div>
    </section>
  </main>

  <footer class="foot">
    <span class="foot-brand">${safeBrand}</span>
    ${safeWeb ? `<span>${safeWeb}</span>` : ""}
    <span class="foot-swipe">Swipe &rarr;</span>
  </footer>
</div>
</body>
</html>
`;
}

function buildDarkEditorialSchema(params: {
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
      soft_char_limit: 48,
      applies_to: "all_slides",
      guidance: `${voice} Dramatic, memorable headline (3 to 8 words) in sentence case.`,
    },
    subtitle: {
      type: "paragraph",
      soft_char_limit: 105,
      applies_to: "slide_1_only",
      guidance: "One or two crisp sentences setting up the framework or talk lesson.",
    },
    body: {
      type: "paragraph",
      soft_char_limit: 185,
      applies_to: "middle_slides",
      guidance: `${voice} Two to three tight sentences unpacking one idea.`,
    },
    takeaway: {
      type: "short_text",
      soft_char_limit: 72,
      applies_to: "middle_slides",
      guidance: "One decisive rule or punchline highlighted inside the accent card.",
    },
    pillar_1: {
      type: "short_text",
      soft_char_limit: 82,
      applies_to: "middle_slides",
      guidance: "First pillar of the framework (one crisp sentence or rule).",
    },
    pillar_2: {
      type: "short_text",
      soft_char_limit: 82,
      applies_to: "middle_slides",
      guidance: "Second pillar of the framework (one crisp sentence or rule).",
    },
    pillar_3: {
      type: "short_text",
      soft_char_limit: 82,
      applies_to: "middle_slides",
      guidance: "Third pillar of the framework (one crisp sentence or rule).",
    },
    stat: {
      type: "short_text",
      soft_char_limit: 16,
      applies_to: "middle_slides",
      guidance: "One real number, ratio or short anchor phrase from the talk. Never invent a statistic.",
    },
    quote: {
      type: "paragraph",
      soft_char_limit: 140,
      applies_to: "middle_slides",
      guidance: "A verbatim or distilled line from the speaker (no outer quotation marks; the layout draws them).",
      quote: true,
    },
    note: {
      type: "short_text",
      soft_char_limit: 96,
      applies_to: "middle_slides",
      guidance: "Short context or speaker note underneath the quote.",
    },
    left_title: {
      type: "short_text",
      soft_char_limit: 28,
      applies_to: "middle_slides",
      guidance: "Short label for the broken or outdated habit (2 to 4 words).",
    },
    left_body: {
      type: "paragraph",
      soft_char_limit: 135,
      applies_to: "middle_slides",
      guidance: "One or two crisp sentences describing the cost of the old approach.",
    },
    right_title: {
      type: "short_text",
      soft_char_limit: 28,
      applies_to: "middle_slides",
      guidance: "Short label for the better model or operating rule (2 to 4 words).",
    },
    right_body: {
      type: "paragraph",
      soft_char_limit: 135,
      applies_to: "middle_slides",
      guidance: "One or two crisp sentences showing what changes under the better model.",
    },
    offer: {
      type: "paragraph",
      soft_char_limit: 115,
      applies_to: "last_slide_only",
      guidance: "One or two clear sentences stating what to do next or follow.",
    },
    action_tag: {
      type: "short_text",
      soft_char_limit: 34,
      applies_to: "last_slide_only",
      guidance: `2 to 5 words inside the accent button${input.website ? ` (such as "${input.website}")` : ""}.`,
    },
    slide_number: {
      type: "auto",
      applies_to: "all_slides",
    },
  };

  const slideTypes: Record<string, SlideTypeDef> = {
    hook_cover: {
      slots: ["headline", "subtitle"],
      guidance: "Slide 1 ONLY. High-contrast italic serif hook with a short standfirst.",
      soft_char_limits: { headline: 44 },
    },
    framework_pillars: {
      slots: ["headline", "pillar_1", "pillar_2", "pillar_3"],
      guidance: "Three stacked architectural framework cards with accent numerals.",
    },
    statement: {
      slots: ["headline", "body", "takeaway"],
      guidance: "Core thesis slide: dramatic headline, crisp body and an accent takeaway bar.",
    },
    metric_proof: {
      slots: ["stat", "headline", "body"],
      guidance: "One large real number or anchor phrase inside a framed card, explained below. Only use real figures from the talk.",
    },
    pull_quote: {
      slots: ["quote", "note"],
      guidance: "Spotlight quote from the speaker with brief context underneath.",
    },
    before_after: {
      slots: ["headline", "left_title", "left_body", "right_title", "right_body"],
      guidance: "Two stacked panels contrasting the broken default on top with the winning model underneath.",
    },
    closing: {
      slots: ["headline", "offer", "action_tag"],
      guidance: "Last slide ONLY. Sharp closing headline, clear invitation and accent button.",
      soft_char_limits: { headline: 42 },
    },
  };

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Dark Editorial`,
    group: input.brandName.trim(),
    direction: "dark_editorial",
    description: `Dark Editorial · ${pairing.displayFamily} + ${pairing.bodyFamily} · obsidian & accent · text-only.`,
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
  const action = input.website.trim() || input.handle.trim() || `Follow ${brand}`;

  const slides = [
    {
      slide_index: 1,
      type: "hook_cover",
      headline: "Strategy is what you refuse to build.",
      subtitle: `A 3-part operating framework from ${brand} for teams tired of shipping noise.`,
    },
    {
      slide_index: 2,
      type: "framework_pillars",
      headline: "The three-filter rule.",
      pillar_1: "Name the one bottleneck that actually moves the week.",
      pillar_2: "Delete every nice-to-have task competing for that same hour.",
      pillar_3: "Review outcomes every Friday instead of counting activity.",
    },
    {
      slide_index: 3,
      type: "statement",
      headline: "Busyness hides weak decisions.",
      body: "Teams rarely fail from moving too slowly. They stall because five decent priorities split the energy that one great bet needed.",
      takeaway: "Clarity feels ruthless right before it feels effortless.",
    },
    {
      slide_index: 4,
      type: "metric_proof",
      stat: "1 bet",
      headline: "Per quarter that everyone can repeat.",
      body: "If your team cannot name the main priority without opening a slide deck, you do not have a strategy yet.",
    },
    {
      slide_index: 5,
      type: "pull_quote",
      quote: "A roadmap with twelve top priorities is just a wishlist wearing a suit.",
      note: `From ${brand}'s leadership notes — cut the list in half, then cut it again.`,
    },
    {
      slide_index: 6,
      type: "before_after",
      headline: "Activity vs. leverage.",
      left_title: "THE OLD HABIT",
      left_body: "Say yes to every reasonable request, celebrate packed calendars and wonder why nothing compounds.",
      right_title: "THE OPERATING RULE",
      right_body: "Protect two deep blocks a day for the single bottleneck that makes the next ten tasks easier.",
    },
    {
      slide_index: 7,
      type: "closing",
      headline: "Cut half. Ship the half that counts.",
      offer: input.brandBrief.trim() || `Save this framework and follow ${brand} for the next breakdown.`,
      action_tag: action,
    },
  ];
  return { slide_count: slides.length, slides };
}

export function compileDarkEditorialDirection(
  input: BrandDirectionInput,
  slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
): CompiledTemplateBundle[] {
  const pairing = resolveFontPairing(input.fontPairingId);
  const palette = resolveDarkPalette(input);

  return input.editions.map((edition) => {
    const editionMeta =
      DARK_EDITORIAL_META.editions.find((e) => e.key === edition) ?? DARK_EDITORIAL_META.editions[0]!;
    const slug = slugForEdition(edition, editionMeta.suffix);

    const schema = buildDarkEditorialSchema({ slug, input, pairing, palette });
    const html = buildDarkEditorialHtml({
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
