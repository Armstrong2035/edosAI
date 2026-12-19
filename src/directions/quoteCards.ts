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
 * The "Quote / Post Cards" Design Direction.
 *
 * Crisp social-card frames centred on a calm studio canvas, with brand avatar/logo,
 * handle, verified-style accent mark, and punchy single-idea quotes, Q&A quote-posts,
 * short threads and contrasts pulled straight from a talk. Pure typography.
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
  { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-600-normal.woff2", weight: 600 as const },
];

export const QUOTE_CARDS_FONT_PAIRINGS: FontPairingOption[] = [
  {
    id: "geist_clean",
    label: "Geist (Clean Post)",
    note: "Sharp, ultra-legible modern post typography made for effortless mobile reading.",
    displayFamily: "Geist",
    displayWeight: 600,
    bodyFamily: "Geist",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    fonts: [...GEIST_FACES],
  },
  {
    id: "radio_clean",
    label: "Radio Canada Big",
    note: "Warm, punchy sans-serif with strong presence for short hooks and threads.",
    displayFamily: "Radio Canada Big",
    displayWeight: 700,
    bodyFamily: "Radio Canada Big",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    fonts: [...RADIO_CANADA_FACES],
  },
  {
    id: "garamond_geist",
    label: "EB Garamond + Geist",
    note: "Editorial serif pull-quotes framed inside a crisp modern social card.",
    displayFamily: "EB Garamond",
    displayWeight: 600,
    bodyFamily: "Geist",
    bodyWeight: 400,
    bodyBoldWeight: 600,
    fonts: [...EB_GARAMOND_FACES, ...GEIST_FACES],
  },
];

interface QuoteCardPreset extends PalettePreset {
  cardInk: string;
}

export const QUOTE_CARDS_PALETTE_PRESETS: QuoteCardPreset[] = [
  {
    id: "paper_clean",
    label: "Studio Paper & Ink",
    note: "Warm stone studio mat, crisp white post cards and charcoal ink.",
    grounds: ["#ECEAE4", "#FFFFFF", "#181614"],
    cardInk: "#151412",
  },
  {
    id: "slate_cobalt",
    label: "Soft Mist & Cobalt",
    note: "Cool mist backdrop, pure white cards and classic social cobalt.",
    grounds: ["#E7ECF5", "#FFFFFF", "#1D4ED8"],
    cardInk: "#111622",
  },
  {
    id: "sand_terracotta",
    label: "Warm Sand & Rust",
    note: "Warm sand canvas, crisp white cards and burnt terracotta accents.",
    grounds: ["#F1E8DD", "#FFFFFF", "#C2410C"],
    cardInk: "#1B1613",
  },
  {
    id: "night_card",
    label: "Night Mode & Sky",
    note: "Dark obsidian canvas, elevated charcoal post cards and crisp sky blue.",
    grounds: ["#0B0D12", "#161A23", "#38BDF8"],
    cardInk: "#F4F6FA",
  },
];

export const QUOTE_CARDS_META: DesignDirectionMeta = {
  id: "quote_cards",
  name: "Quote / Post Cards",
  tagline: "Clean social-card frames with your handle, logo and single-idea quotes.",
  description:
    "Crisp post-card carousels featuring your avatar, brand name and handle on every frame — built for verbatim quotes, objection Q&As, short thread lists and sharp contrasts straight from a talk. Pure typography.",
  tier: "standard",
  usesImages: false,
  defaultTexture: "dot_grid",
  colorHint: "Pick a studio canvas and card look, or choose your own canvas and accent colour.",
  fontPairings: QUOTE_CARDS_FONT_PAIRINGS,
  palettePresets: QUOTE_CARDS_PALETTE_PRESETS,
  editions: [
    {
      key: "quote_cards",
      label: "Quote / Post Cards",
      suffix: "quote-cards",
      summary: "6 clean social-card layouts: hook card, single-idea quote card, thread list, quoted Q&A, split take and closing CTA.",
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
  return letters.toUpperCase() || "QC";
}

function resolveFontPairing(id?: string): FontPairingOption {
  return QUOTE_CARDS_FONT_PAIRINGS.find((f) => f.id === id) ?? QUOTE_CARDS_FONT_PAIRINGS[0]!;
}

function resolveCardPalette(input: BrandDirectionInput): PaletteSwatch[] {
  const preset =
    QUOTE_CARDS_PALETTE_PRESETS.find((p) => p.id === input.palettePresetId) ?? QUOTE_CARDS_PALETTE_PRESETS[0]!;
  const valid = input.colors.map((c) => normalizeHex(c)).filter((c): c is string => c !== null);

  let ground = preset.grounds[0]!;
  let cardBg = preset.grounds[1]!;
  let accent = preset.grounds[2]!;
  let cardInk = preset.cardInk;

  if (valid.length > 0) {
    if (valid.length >= 2) {
      ground = valid[0]!;
      accent = valid[1]!;
    } else {
      ground = "#ECEAE4";
      accent = valid[0]!;
    }
    const darkCanvas = relativeLuminance(ground) < 0.2;
    if (darkCanvas) {
      const [r, g, b] = hexToRgb(ground);
      cardBg = rgbToHex(r + 14, g + 16, b + 20);
      cardInk = "#F4F6FA";
    } else {
      cardBg = "#FFFFFF";
      cardInk = "#151412";
    }
  }

  const groundInk = contrastRatio(ground, "#FFFFFF") >= contrastRatio(ground, "#151412") ? "#F4F6FA" : "#151412";
  const safeAccent = solveAccentOnGround(accent, cardBg, 4.55);

  return [
    {
      ground,
      ink: groundInk,
      card_bg: cardBg,
      card_ink: cardInk,
      accent: safeAccent,
    },
  ];
}

function buildVoicePrefix(input: BrandDirectionInput): string {
  const brief = input.brandBrief.trim();
  const base = brief ? `Brand: ${input.brandName.trim()} (${brief}). ` : `Brand: ${input.brandName.trim()}. `;
  return (
    base +
    "Write like a sharp human posting one clear thought in sentence case — conversational, direct, zero hashtags, zero emojis, zero hype words (ban Unlock, Elevate, Seamless, Empower, Supercharge, Game-changer)."
  );
}

function buildQuoteCardsHtml(params: {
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
  const darkCard = relativeLuminance(sw.card_bg) < 0.2;
  const accentInk = contrastRatio(sw.accent, "#FFFFFF") >= 4.5 ? "#FFFFFF" : "#111317";
  const rCard = roundedCorners ? "32px" : "18px";
  const rInner = roundedCorners ? "18px" : "10px";
  const rPill = roundedCorners ? "999px" : "10px";
  const textureCss = buildSurfaceTextureCss(surfaceTexture, sw.ground);

  const safePhoto =
    coverPhotoDataUri && coverPhotoDataUri.startsWith("data:image/") ? escapeStaticHtml(coverPhotoDataUri) : null;
  const safeLogo = logoDataUri && logoDataUri.startsWith("data:image/") ? escapeStaticHtml(logoDataUri) : null;
  const safeBrand = escapeStaticHtml(brandName);
  const safeHandle = escapeStaticHtml(handle || brandName);
  const safeWeb = escapeStaticHtml(website);

  const avatarSrc = safePhoto || safeLogo;
  const avatarHtml = avatarSrc
    ? `<img class="pc-av-img" src="${avatarSrc}" alt="">`
    : `<div class="pc-av-init">${escapeStaticHtml(brandInitials(brandName))}</div>`;

  const badgeSvg = `<svg class="pc-badge" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="var(--accent)"/><path d="M7.5 12.2l3 3 6-6.4" fill="none" stroke="var(--accent-ink)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeStaticHtml(slug)}</title>
<style>
:root{
  --ground:${sw.ground};
  --ground-ink:${sw.ink};
  --card-bg:${sw.card_bg};
  --card-ink:${sw.card_ink};
  --card-muted:color-mix(in srgb,${sw.card_ink} 62%,${sw.card_bg});
  --card-soft:color-mix(in srgb,${sw.card_ink} 44%,${sw.card_bg});
  --card-inset:${darkCard ? "rgba(255,255,255,0.05)" : "rgba(18,20,24,0.04)"};
  --card-border:${darkCard ? "rgba(255,255,255,0.12)" : "rgba(18,20,24,0.10)"};
  --card-shadow:${darkCard ? "0 24px 60px rgba(0,0,0,0.45)" : "0 20px 54px rgba(18,20,24,0.09)"};
  --accent:${sw.accent};
  --accent-ink:${accentInk};
  --r-card:${rCard};
  --r-inner:${rInner};
  --r-pill:${rPill};
  --font-display:'${pairing.displayFamily}',system-ui,-apple-system,sans-serif;
  --font-body:'${pairing.bodyFamily}',system-ui,-apple-system,sans-serif;
  --display-weight:${pairing.displayWeight};
  --body-weight:${pairing.bodyWeight};
  --body-bold:${pairing.bodyBoldWeight};
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden}
body{
  background:var(--ground);
  color:var(--card-ink);
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  -webkit-font-smoothing:antialiased;
  text-rendering:optimizeLegibility;
}
.slide{
  width:1080px;
  height:1350px;
  padding:82px 72px;
  display:flex;
  flex-direction:column;
  justify-content:center;
  background:var(--ground);
}
${textureCss}

/* ---------- The elevated post card ---------- */
.post-card{
  width:100%;
  height:100%;
  background:var(--card-bg);
  color:var(--card-ink);
  border:1px solid var(--card-border);
  border-radius:var(--r-card);
  box-shadow:var(--card-shadow);
  padding:60px 62px 52px;
  display:flex;
  flex-direction:column;
}

.pc-header{
  flex:none;
  display:flex;
  align-items:center;
  gap:20px;
  padding-bottom:32px;
  border-bottom:1px solid var(--card-border);
  margin-bottom:38px;
}
.pc-av-img{
  width:72px;
  height:72px;
  border-radius:50%;
  object-fit:cover;
  object-position:center 20%;
  border:1px solid var(--card-border);
  flex:none;
}
.pc-av-init{
  width:72px;
  height:72px;
  border-radius:50%;
  background:var(--accent);
  color:var(--accent-ink);
  font-family:var(--font-display);
  font-weight:700;
  font-size:28px;
  display:flex;
  align-items:center;
  justify-content:center;
  flex:none;
}
.pc-author{display:flex;flex-direction:column;gap:4px;min-width:0}
.pc-name-row{display:flex;align-items:center;gap:10px}
.pc-name{
  font-size:29px;
  font-weight:var(--body-bold);
  color:var(--card-ink);
  line-height:1.15;
}
.pc-badge{width:24px;height:24px;flex:none}
.pc-handle{
  font-size:23px;
  color:var(--card-soft);
  line-height:1.2;
}
.pc-count{
  margin-left:auto;
  font-size:21px;
  font-weight:var(--body-bold);
  color:var(--card-soft);
  letter-spacing:0.06em;
  flex:none;
}

.pc-footer{
  flex:none;
  display:flex;
  align-items:center;
  justify-content:space-between;
  padding-top:28px;
  border-top:1px solid var(--card-border);
  margin-top:34px;
  font-size:21px;
  color:var(--card-soft);
}
.pc-swipe{font-weight:var(--body-bold);color:var(--accent)}
body[data-role="last"] .pc-swipe{visibility:hidden}

/* ---------- Stage & Auto-fit ---------- */
.stage{flex:1;min-height:0;display:flex;flex-direction:column}
.layout{display:none;flex:1;min-height:0;flex-direction:column}
body[data-type="hook_card"]   .layout--hook_card{display:flex}
body[data-type="quote_card"]  .layout--quote_card{display:flex}
body[data-type="thread_list"] .layout--thread_list{display:flex}
body[data-type="qa_card"]     .layout--qa_card{display:flex}
body[data-type="split_take"]  .layout--split_take{display:flex}
body[data-type="cta_card"]    .layout--cta_card{display:flex}

.fit{width:100%;overflow:hidden;display:flex;flex-direction:column;justify-content:center}
.fit--lines{overflow:clip;overflow-clip-margin:20px}
.fit--top{justify-content:flex-start}
.fit > *{margin:0;font-size:1em;font-weight:inherit;font-style:inherit;line-height:inherit;color:inherit}

/* ---------- 1. Hook Card ---------- */
.layout--hook_card{justify-content:center;gap:34px}
.hk-headline{
  height:360px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:78px;
  line-height:1.1;
  letter-spacing:-0.02em;
  color:var(--card-ink);
}
.hk-accent-line{width:72px;height:5px;border-radius:3px;background:var(--accent);flex:none}
.hk-subtitle{
  height:190px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:36px;
  line-height:1.44;
  color:var(--card-muted);
}

/* ---------- 2. Quote Card ---------- */
.layout--quote_card{justify-content:center;gap:36px}
.qc-body{
  height:470px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:56px;
  line-height:1.3;
  letter-spacing:-0.015em;
  color:var(--card-ink);
}
.qc-punch{
  height:140px;
  font-family:var(--font-body);
  font-weight:var(--body-bold);
  font-size:34px;
  line-height:1.38;
  color:var(--accent);
}

/* ---------- 3. Thread List ---------- */
.layout--thread_list{justify-content:center;gap:28px}
.tl-headline{
  height:148px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:52px;
  line-height:1.14;
  letter-spacing:-0.015em;
  color:var(--card-ink);
}
.tl-items{display:flex;flex-direction:column;gap:20px}
.tl-row{
  background:var(--card-inset);
  border:1px solid var(--card-border);
  border-radius:var(--r-inner);
  padding:22px 28px;
  display:flex;
  align-items:center;
  gap:22px;
}
.tl-num{
  flex:none;
  width:42px;
  height:42px;
  border-radius:50%;
  background:var(--accent);
  color:var(--accent-ink);
  font-size:22px;
  font-weight:var(--body-bold);
  display:flex;
  align-items:center;
  justify-content:center;
}
.tl-text{
  flex:1;
  height:122px;
  font-family:var(--font-body);
  font-weight:var(--body-weight);
  font-size:32px;
  line-height:1.36;
  color:var(--card-ink);
}

/* ---------- 4. Q&A Quote-Post Card ---------- */
.layout--qa_card{justify-content:center;gap:34px}
.qa-box{
  position:relative;
  overflow:hidden;
  background:var(--card-inset);
  border:1px solid var(--card-border);
  border-radius:var(--r-inner);
  padding:28px 32px 28px 36px;
}
.qa-box::before{content:"";position:absolute;left:0;top:0;bottom:0;width:5px;background:var(--accent)}
.qa-question{
  height:178px;
  font-family:var(--font-body);
  font-weight:var(--body-bold);
  font-size:34px;
  line-height:1.38;
  color:var(--card-muted);
}
.qa-answer{
  height:370px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:48px;
  line-height:1.32;
  letter-spacing:-0.01em;
  color:var(--card-ink);
}

/* ---------- 5. Split Take ---------- */
.layout--split_take{justify-content:center;gap:26px}
.sp-headline{
  height:142px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:50px;
  line-height:1.14;
  color:var(--card-ink);
}
.sp-box{
  background:var(--card-inset);
  border:1px solid var(--card-border);
  border-radius:var(--r-inner);
  padding:26px 30px;
  display:flex;
  flex-direction:column;
  gap:10px;
}
.sp-box--good{
  position:relative;
  overflow:hidden;
  border-color:color-mix(in srgb,var(--accent) 45%,var(--card-border));
  padding-left:34px;
}
.sp-box--good::before{content:"";position:absolute;left:0;top:0;bottom:0;width:5px;background:var(--accent)}
.sp-title{
  height:44px;
  font-size:25px;
  font-weight:var(--body-bold);
  color:var(--card-soft);
}
.sp-box--good .sp-title{color:var(--accent)}
.sp-body{
  height:152px;
  font-size:31px;
  line-height:1.4;
  color:var(--card-ink);
}

/* ---------- 6. CTA Card ---------- */
.layout--cta_card{justify-content:center;gap:32px}
.ct-headline{
  height:240px;
  font-family:var(--font-display);
  font-weight:var(--display-weight);
  font-size:64px;
  line-height:1.12;
  letter-spacing:-0.02em;
  color:var(--card-ink);
}
.ct-offer{
  height:186px;
  font-size:34px;
  line-height:1.46;
  color:var(--card-muted);
}
.ct-btn-wrap{
  display:inline-flex;
  align-self:flex-start;
  background:var(--accent);
  color:var(--accent-ink);
  border-radius:var(--r-pill);
  padding:16px 36px;
  max-width:100%;
}
.ct-btn{
  height:48px;
  width:auto;
  min-width:160px;
  max-width:720px;
  font-size:28px;
  font-weight:var(--body-bold);
  line-height:1.15;
  color:var(--accent-ink);
}
</style>
</head>
<body data-role="{{slide_role}}" data-type="{{slide_type}}" data-palette="{{slide_palette}}">
<div class="slide">
  <article class="post-card">
    <header class="pc-header">
      ${avatarHtml}
      <div class="pc-author">
        <div class="pc-name-row"><span class="pc-name">${safeBrand}</span>${badgeSvg}</div>
        <span class="pc-handle">${safeHandle}</span>
      </div>
      <span class="pc-count">{{slide_number}} / {{slide_count}}</span>
    </header>

    <main class="stage">
      <section class="layout layout--hook_card">
        <div class="fit fit--lines fit--top hk-headline" data-autofit data-slot="headline" data-fit-min="46" data-fit-measure="lines"><h1>{{headline}}</h1></div>
        <div class="hk-accent-line"></div>
        <div class="fit fit--top hk-subtitle" data-autofit data-slot="subtitle" data-fit-min="24"><p>{{subtitle}}</p></div>
      </section>

      <section class="layout layout--quote_card">
        <div class="fit fit--lines qc-body" data-autofit data-slot="body" data-fit-min="30" data-fit-measure="lines"><p>{{body}}</p></div>
        <div class="fit fit--top qc-punch" data-autofit data-slot="punchline" data-fit-min="22"><p>{{punchline}}</p></div>
      </section>

      <section class="layout layout--thread_list">
        <div class="fit fit--lines fit--top tl-headline" data-autofit data-slot="headline" data-fit-min="32" data-fit-measure="lines"><h2>{{headline}}</h2></div>
        <div class="tl-items">
          <div class="tl-row"><span class="tl-num">1</span><div class="fit tl-text" data-autofit data-slot="item_1" data-fit-min="22"><p>{{item_1}}</p></div></div>
          <div class="tl-row"><span class="tl-num">2</span><div class="fit tl-text" data-autofit data-slot="item_2" data-fit-min="22"><p>{{item_2}}</p></div></div>
          <div class="tl-row"><span class="tl-num">3</span><div class="fit tl-text" data-autofit data-slot="item_3" data-fit-min="22"><p>{{item_3}}</p></div></div>
        </div>
      </section>

      <section class="layout layout--qa_card">
        <div class="qa-box">
          <div class="fit qa-question" data-autofit data-slot="question" data-fit-min="22"><p>{{question}}</p></div>
        </div>
        <div class="fit fit--lines fit--top qa-answer" data-autofit data-slot="answer" data-fit-min="28" data-fit-measure="lines"><p>{{answer}}</p></div>
      </section>

      <section class="layout layout--split_take">
        <div class="fit fit--lines fit--top sp-headline" data-autofit data-slot="headline" data-fit-min="32" data-fit-measure="lines"><h2>{{headline}}</h2></div>
        <div class="sp-box">
          <div class="fit sp-title" data-autofit data-slot="left_title" data-fit-min="20"><h3>{{left_title}}</h3></div>
          <div class="fit fit--top sp-body" data-autofit data-slot="left_body" data-fit-min="22"><p>{{left_body}}</p></div>
        </div>
        <div class="sp-box sp-box--good">
          <div class="fit sp-title" data-autofit data-slot="right_title" data-fit-min="20"><h3>{{right_title}}</h3></div>
          <div class="fit fit--top sp-body" data-autofit data-slot="right_body" data-fit-min="22"><p>{{right_body}}</p></div>
        </div>
      </section>

      <section class="layout layout--cta_card">
        <div class="fit fit--lines fit--top ct-headline" data-autofit data-slot="headline" data-fit-min="40" data-fit-measure="lines"><h2>{{headline}}</h2></div>
        <div class="fit fit--top ct-offer" data-autofit data-slot="offer" data-fit-min="24"><p>{{offer}}</p></div>
        <div class="ct-btn-wrap">
          <div class="fit ct-btn" data-autofit data-slot="action_tag" data-fit-min="20"><span>{{action_tag}}</span></div>
        </div>
      </section>
    </main>

    <footer class="pc-footer">
      <span>${safeWeb || safeHandle}</span>
      <span class="pc-swipe">Swipe &rarr;</span>
    </footer>
  </article>
</div>
</body>
</html>
`;
}

function buildQuoteCardsSchema(params: {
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
      soft_char_limit: 58,
      applies_to: "all_slides",
      guidance: `${voice} Sharp, conversational post opener (5 to 11 words).`,
    },
    subtitle: {
      type: "paragraph",
      soft_char_limit: 115,
      applies_to: "slide_1_only",
      guidance: "One or two short sentences explaining why this thread is worth reading.",
    },
    body: {
      type: "paragraph",
      soft_char_limit: 185,
      applies_to: "middle_slides",
      guidance: `${voice} One crisp standalone social post or verbatim quote (2 to 3 short sentences).`,
      quote: true,
    },
    punchline: {
      type: "short_text",
      soft_char_limit: 80,
      applies_to: "middle_slides",
      guidance: "Short bold closing line that lands the thought.",
    },
    item_1: {
      type: "short_text",
      soft_char_limit: 78,
      applies_to: "middle_slides",
      guidance: "First thread point (one direct sentence).",
    },
    item_2: {
      type: "short_text",
      soft_char_limit: 78,
      applies_to: "middle_slides",
      guidance: "Second thread point (one direct sentence).",
    },
    item_3: {
      type: "short_text",
      soft_char_limit: 78,
      applies_to: "middle_slides",
      guidance: "Third thread point (one direct sentence).",
    },
    question: {
      type: "short_text",
      soft_char_limit: 96,
      applies_to: "middle_slides",
      guidance: "A real objection, myth or audience question in quotation marks.",
    },
    answer: {
      type: "paragraph",
      soft_char_limit: 170,
      applies_to: "middle_slides",
      guidance: "Direct, calm two-sentence reply that reframes the question.",
    },
    left_title: {
      type: "short_text",
      soft_char_limit: 28,
      applies_to: "middle_slides",
      guidance: "Short label for the common misconception (2 to 4 words).",
    },
    left_body: {
      type: "paragraph",
      soft_char_limit: 120,
      applies_to: "middle_slides",
      guidance: "One or two sentences showing what most people get wrong.",
    },
    right_title: {
      type: "short_text",
      soft_char_limit: 28,
      applies_to: "middle_slides",
      guidance: "Short label for the real insight (2 to 4 words).",
    },
    right_body: {
      type: "paragraph",
      soft_char_limit: 120,
      applies_to: "middle_slides",
      guidance: "One or two sentences showing what actually works.",
    },
    offer: {
      type: "paragraph",
      soft_char_limit: 115,
      applies_to: "last_slide_only",
      guidance: "One or two short sentences inviting a save, reply or follow.",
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
    hook_card: {
      slots: ["headline", "subtitle"],
      guidance: "Slide 1 ONLY. Scroll-stopping opening post card with a crisp setup line.",
      soft_char_limits: { headline: 56 },
    },
    quote_card: {
      slots: ["body", "punchline"],
      guidance: "Single-idea post card with one sharp thought or quote and a highlighted closing line.",
    },
    thread_list: {
      slots: ["headline", "item_1", "item_2", "item_3"],
      guidance: "Three crisp numbered takeaways inside a single post card.",
    },
    qa_card: {
      slots: ["question", "answer"],
      guidance: "Quoted objection or audience question in an inset card, answered plainly underneath.",
    },
    split_take: {
      slots: ["headline", "left_title", "left_body", "right_title", "right_body"],
      guidance: "Two stacked inset blocks inside the post card contrasting the common myth with the truth.",
    },
    cta_card: {
      slots: ["headline", "offer", "action_tag"],
      guidance: "Last slide ONLY. Clean closing post card with an invitation and accent button.",
      soft_char_limits: { headline: 48 },
    },
  };

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Quote Cards`,
    group: input.brandName.trim(),
    direction: "quote_cards",
    description: `Quote / Post Cards · ${pairing.displayFamily} · social card frames · text-only.`,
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
      type: "hook_card",
      headline: "Good advice sounds boring until the day it saves you.",
      subtitle: `Short notes from ${brand} on the habits people only notice after a year.`,
    },
    {
      slide_index: 2,
      type: "quote_card",
      body: "Most people do not have a motivation problem. They have an unclear next step disguised as a big goal.",
      punchline: "Make the next step small enough to finish before noon.",
    },
    {
      slide_index: 3,
      type: "qa_card",
      question: "“How do you find time to write every week when work is already full?”",
      answer: "Stop inventing topics from scratch. Record the questions people already ask you and answer one plainly.",
    },
    {
      slide_index: 4,
      type: "thread_list",
      headline: "Three signs a note is worth sharing:",
      item_1: "You had to explain it twice in the same week.",
      item_2: "It took you years to learn, but fits in four lines.",
      item_3: "Someone would actually text it to a friend.",
    },
    {
      slide_index: 5,
      type: "split_take",
      headline: "Trying to sound smart vs. being useful.",
      left_title: "Sounding smart",
      left_body: "Long words, abstract claims and safe opinions nobody remembers five minutes later.",
      right_title: "Being useful",
      right_body: "Plain language, one real example and a takeaway someone can apply today.",
    },
    {
      slide_index: 6,
      type: "cta_card",
      headline: "Save this for the next blank page.",
      offer: input.brandBrief.trim() || `Follow ${brand} for more short notes distilled from long talks.`,
      action_tag: action,
    },
  ];
  return { slide_count: slides.length, slides };
}

export function compileQuoteCardsDirection(
  input: BrandDirectionInput,
  slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
): CompiledTemplateBundle[] {
  const pairing = resolveFontPairing(input.fontPairingId);
  const palette = resolveCardPalette(input);

  return input.editions.map((edition) => {
    const editionMeta =
      QUOTE_CARDS_META.editions.find((e) => e.key === edition) ?? QUOTE_CARDS_META.editions[0]!;
    const slug = slugForEdition(edition, editionMeta.suffix);

    const schema = buildQuoteCardsSchema({ slug, input, pairing, palette });
    const html = buildQuoteCardsHtml({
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
