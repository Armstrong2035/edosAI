import { buildPaletteSwatches } from "./contrast.js";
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
 * The "Revibe" Design Direction (built from Koladele Olaitan's Unvibe + Flyer Carousel kit).
 *
 * Compiles a Brand Profile into standard Edos HTML templates (`template.html` +
 * `schema.json`) that obey every rule of TEMPLATE-CONTRACT.md:
 * - Solid vibrant rotating per-slide grounds (`data-palette="{{slide_palette}}"`)
 * - Pre-calculated WCAG >= 4.55:1 contrast for every ground/ink and card pair
 * - Heavy characterful display faces + Radio Canada Big body face (no banned default fonts)
 * - No gradients, no eyebrow kickers, no middot pills, no decorative 01/02/03 numbers
 * - 60px safe margins, concentric or square corners, swiped ink-slab highlight motif
 * - Dedicated non-overlapping 3D cutout stages (`[data-image-slot="art"]`) in the 3D edition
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
    note: "Punchy poster display headlines with a crisp, voiceful sans for body copy.",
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
    note: "Expressive editorial display curves with sharp rhythm on numbers and quotes.",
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
    note: "Ultra-heavy street-flyer impact for loud consumer brands, food, culture and launches.",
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
  tagline: "Bold anti-slop flyer carousels with rotating flat grounds, WCAG contrast math, and 3D studio cutouts.",
  description:
    "Adapted from Unvibe + Flyer Carousel. Every slide changes its vibrant flat ground, bans gradients/eyebrows/AI clichés, keeps 60px safe margins, and mixes 3D visual metaphors with worked sums, checklists and comparisons.",
  rulesSummary: [
    "Solid vibrant per-slide grounds — zero gradients, zero beige pastels",
    "Calculated WCAG >= 4.5:1 ink on every slide and card",
    "Heavy characterful display type + Radio Canada Big (never Inter/Poppins/Playfair)",
    "Purple-cow visual hook on Slide 1 + varied slide mechanics + ink-slab highlight",
  ],
  fontPairings: REVIBE_FONT_PAIRINGS,
  palettePresets: REVIBE_PALETTE_PRESETS,
  editions: [
    {
      key: "3d_flyer",
      label: "Revibe 3D Flyer",
      suffix: "revibe-3d",
      summary: "8 slide types mixing 3D studio cutouts (purple cow, alternating cast points, speech bubble, checklist) with worked sums and side-by-side comparisons.",
      uses3dVisuals: true,
    },
    {
      key: "bold_type",
      label: "Revibe Bold Type",
      suffix: "revibe-type",
      summary: "6 pure typographic & card slide types with rotating grounds and swiped ink-slab highlights. Instant batch runs with zero image API calls.",
      uses3dVisuals: false,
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

function buildPaletteCss(palette: PaletteSwatch[]): string {
  return palette
    .map(
      (sw, idx) =>
        `body[data-palette="${idx}"]{--ground:${sw.ground};--ink:${sw.ink};--card-bg:${sw.card_bg};--card-ink:${sw.card_ink};--accent:${sw.accent}}`,
    )
    .join("\n");
}

function buildRevibeHtml(params: {
  slug: string;
  brandName: string;
  handle: string;
  website: string;
  logoDataUri?: string | null;
  roundedCorners: boolean;
  pairing: FontPairingOption;
  palette: PaletteSwatch[];
  edition: DirectionEditionKey;
}): string {
  const {
    slug,
    brandName,
    handle,
    website,
    logoDataUri,
    roundedCorners,
    pairing,
    palette,
    edition,
  } = params;

  const rOuter = roundedCorners ? "24px" : "0px";
  const rInner = roundedCorners ? "12px" : "0px";
  const def = palette[0]!;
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
      : `<div class="brand-lockup-tile">${escapeStaticHtml(brandName.trim().slice(0, 2).toUpperCase() || "RV")}</div>`
  }<div class="brand-lockup-meta"><div class="brand-lockup-name">${safeBrand}</div>${
    safeWeb ? `<div class="brand-lockup-sub">${safeWeb}</div>` : ""
  }</div></div>`;

  const visualLayoutsHtml =
    edition === "3d_flyer"
      ? `
  <!-- 1. purple_cow: Slide 1 thumbnail hero -->
  <section class="layout layout--purple_cow">
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="50" style="height:290px;font-size:92px;line-height:1.02">
      <h1>{{headline}}</h1>
    </div>
    <div class="fit fit--body" data-autofit data-slot="twist" data-fit-min="26" style="height:120px;font-size:38px;line-height:1.24;margin-top:20px;max-width:860px">
      <p>{{twist}}</p>
    </div>
    <div class="art-stage art-stage--hero">
      <img class="art-img" data-image-slot="art" src="{{art}}" alt="">
    </div>
  </section>

  <!-- 2. cast_point: headline top, copy left, 3D cutout right -->
  <section class="layout layout--cast_point">
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:230px;font-size:80px;line-height:1.03">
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
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:230px;font-size:80px;line-height:1.03">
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

  <!-- 4. speech_bubble: headline + speech card + copy left, 3D cutout right -->
  <section class="layout layout--speech_bubble">
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:210px;font-size:78px;line-height:1.03">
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
        <div class="art-stage art-stage--side">
          <img class="art-img" data-image-slot="art" src="{{art}}" alt="">
        </div>
      </div>
    </div>
  </section>

  <!-- 5. checklist: headline top, lead + 3D cutout left, 4 check items right -->
  <section class="layout layout--checklist">
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:200px;font-size:78px;line-height:1.03">
      <h2>{{headline}}</h2>
    </div>
    <div class="split-row" style="margin-top:24px">
      <div class="split-col" style="width:430px;gap:20px">
        <div class="fit fit--body-bold" data-autofit data-slot="lead" data-fit-min="24" style="height:150px;font-size:36px;line-height:1.22;justify-content:flex-start">
          <p>{{lead}}</p>
        </div>
        <div class="art-stage" style="width:430px;height:520px">
          <img class="art-img" data-image-slot="art" src="{{art}}" alt="">
        </div>
      </div>
      <div class="split-col" style="width:490px;gap:18px;justify-content:center">
        <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_1" data-fit-min="24" style="height:106px;font-size:34px;line-height:1.2;justify-content:center"><p>{{item_1}}</p></div></div>
        <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_2" data-fit-min="24" style="height:106px;font-size:34px;line-height:1.2;justify-content:center"><p>{{item_2}}</p></div></div>
        <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_3" data-fit-min="24" style="height:106px;font-size:34px;line-height:1.2;justify-content:center"><p>{{item_3}}</p></div></div>
        <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_4" data-fit-min="24" style="height:106px;font-size:34px;line-height:1.2;justify-content:center"><p>{{item_4}}</p></div></div>
      </div>
    </div>
  </section>`
      : `
  <!-- 1. hook_poster: pure typographic Slide 1 hook -->
  <section class="layout layout--hook_poster">
    <div class="ink-slab" style="margin-bottom:36px">
      <div class="fit fit--slab" data-autofit data-slot="stat_tag" data-fit-min="24" style="height:66px;width:540px;font-size:34px;line-height:1.15;justify-content:center">
        <p>{{stat_tag}}</p>
      </div>
    </div>
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="54" style="height:520px;font-size:108px;line-height:1.01;justify-content:center">
      <h1>{{headline}}</h1>
    </div>
    <div class="fit fit--body" data-autofit data-slot="twist" data-fit-min="26" style="height:190px;font-size:42px;line-height:1.26;margin-top:32px;max-width:880px">
      <p>{{twist}}</p>
    </div>
  </section>

  <!-- 2. big_statement: bold claim + concrete proof + ink-slab punchline -->
  <section class="layout layout--big_statement">
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="48" style="height:320px;font-size:88px;line-height:1.03">
      <h2>{{headline}}</h2>
    </div>
    <div class="fit fit--body" data-autofit data-slot="body" data-fit-min="26" style="height:360px;font-size:44px;line-height:1.28;margin-top:32px;justify-content:flex-start">
      <p>{{body}}</p>
    </div>
    <div class="ink-slab" style="margin-top:auto">
      <div class="fit fit--slab" data-autofit data-slot="highlight_line" data-fit-min="24" style="height:96px;width:880px;font-size:36px;line-height:1.2;justify-content:center">
        <p>{{highlight_line}}</p>
      </div>
    </div>
  </section>

  <!-- 3. checklist_card: full-width ledger checklist -->
  <section class="layout layout--checklist_card">
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:210px;font-size:80px;line-height:1.03">
      <h2>{{headline}}</h2>
    </div>
    <div class="fit fit--body" data-autofit data-slot="lead" data-fit-min="24" style="height:110px;font-size:36px;line-height:1.25;margin-top:16px">
      <p>{{lead}}</p>
    </div>
    <div style="display:flex;flex-direction:column;gap:20px;margin-top:28px">
      <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_1" data-fit-min="24" style="height:110px;font-size:36px;line-height:1.2;justify-content:center"><p>{{item_1}}</p></div></div>
      <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_2" data-fit-min="24" style="height:110px;font-size:36px;line-height:1.2;justify-content:center"><p>{{item_2}}</p></div></div>
      <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_3" data-fit-min="24" style="height:110px;font-size:36px;line-height:1.2;justify-content:center"><p>{{item_3}}</p></div></div>
      <div class="check-pill"><div class="fit fit--card-row" data-autofit data-slot="item_4" data-fit-min="24" style="height:110px;font-size:36px;line-height:1.2;justify-content:center"><p>{{item_4}}</p></div></div>
    </div>
  </section>`;

  const sharedLayoutsHtml = `
  <!-- worked_sum: equation / cost breakdown card -->
  <section class="layout layout--worked_sum">
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:210px;font-size:80px;line-height:1.03">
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
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="46" style="height:220px;font-size:80px;line-height:1.03">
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

  <!-- cta_close: final offer + swiped ink-slab action + brand lockup -->
  <section class="layout layout--cta_close">
    <div class="fit fit--display" data-autofit data-fit-measure="lines" data-slot="headline" data-fit-min="52" style="height:360px;font-size:100px;line-height:1.01">
      <h2>{{headline}}</h2>
    </div>
    <div class="fit fit--body" data-autofit data-slot="offer" data-fit-min="26" style="height:220px;font-size:42px;line-height:1.28;margin-top:28px;max-width:860px;justify-content:flex-start">
      <p>{{offer}}</p>
    </div>
    <div class="ink-slab" style="margin-top:36px">
      <div class="fit fit--slab" data-autofit data-slot="action_tag" data-fit-min="24" style="height:88px;width:680px;font-size:40px;line-height:1.15;justify-content:center">
        <p>{{action_tag}}</p>
      </div>
    </div>
    <div style="margin-top:auto">
      ${closeBrandHtml}
    </div>
  </section>`;

  const allTypes =
    edition === "3d_flyer"
      ? ["purple_cow", "cast_point", "cast_flip", "speech_bubble", "checklist", "worked_sum", "comparison", "cta_close"]
      : ["hook_poster", "big_statement", "checklist_card", "worked_sum", "comparison", "cta_close"];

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
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden}
body{
  background:var(--ground);
  color:var(--ink);
  font-family:var(--font-body);
  font-weight:${pairing.bodyWeight};
  -webkit-font-smoothing:antialiased;
  font-variant-numeric:tabular-nums;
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

/* Unvibe creative highlight: a solid slab of ink swiped behind a key phrase. */
.ink-slab{
  display:inline-flex;
  align-self:flex-start;
  background:var(--card-bg);
  color:var(--card-ink);
  padding:14px 30px;
  border-radius:var(--r-inner);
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
  overflow:hidden;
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
  width:100%;
  height:100%;
  object-fit:contain;
  object-position:center bottom;
  display:block;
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
.brand-lockup-sub{
  font-size:28px;
  font-weight:${pairing.bodyBoldWeight};
  margin-top:4px;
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
${visualLayoutsHtml}
${sharedLayoutsHtml}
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

  const sharedSlots: Record<string, SlotDef> = {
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
  };

  if (edition === "3d_flyer") {
    const mascotContext =
      input.visualMode === "3d_mascot" && input.characterBrief?.trim()
        ? `Feature the recurring 3D mascot (${input.characterBrief.trim()}) acting out the point with physical props.`
        : "Describe one bold, physical 3D studio object or visual metaphor with zero text inside the illustration.";

    const slots: Record<string, SlotDef> = {
      ...sharedSlots,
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
        soft_char_limit: 135,
        applies_to: "all_slides",
        guidance: `1-sentence 3D studio cutout scene prompt. ${mascotContext} Never ask for text, labels or background boxes in the image.`,
      },
    };

    const slideTypes: Record<string, SlideTypeDef> = {
      purple_cow: {
        slots: ["headline", "twist", "art"],
        guidance:
          "Slide 1 thumbnail ONLY. Make it a purple cow: a strange, scroll-stopping claim + unexpected 3D visual metaphor belonging to the topic. A plain title card is a failure.",
        soft_char_limits: { headline: 44 },
      },
      cast_point: {
        slots: ["headline", "body", "art"],
        guidance: "Single point with copy on the left and 3D visual on the right.",
      },
      cast_flip: {
        slots: ["headline", "body", "art"],
        guidance: "Single point with 3D visual on the left and copy on the right. Alternate with cast_point so layouts vary.",
      },
      speech_bubble: {
        slots: ["headline", "quote", "body", "art"],
        guidance: "A quote or common myth in a speech bubble answered directly beside the 3D character/object.",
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

    const visualMode = input.visualMode === "3d_mascot" ? "3d_mascot" : "3d_object";

    return {
      template_id: slug,
      name: `${input.brandName.trim()} — Revibe 3D`,
      group: input.brandName.trim(),
      direction: "revibe",
      description: `Revibe 3D Flyer (${pairing.displayFamily}, ${palette.length} rotating WCAG grounds, ${visualMode === "3d_mascot" ? "recurring 3D mascot" : "3D studio objects"}).`,
      width: 1080,
      height: 1350,
      min_slides: 4,
      max_slides: 9,
      fonts: pairing.fonts,
      palette,
      visuals: {
        mode: visualMode,
        ...(input.characterBrief?.trim() ? { character_brief: input.characterBrief.trim() } : {}),
        ...(hasCharacterSheet ? { character_sheet: "character-sheet.png" } : {}),
      },
      slide_types: slideTypes,
      slots,
    };
  }

  // bold_type edition (zero image slots)
  const slots: Record<string, SlotDef> = {
    ...sharedSlots,
    stat_tag: {
      type: "short_text",
      soft_char_limit: 32,
      applies_to: "slide_1_only",
      guidance: "Short 2 to 5 word concrete tension or figure inside the top ink slab (not a generic eyebrow like 'INTRODUCTION').",
    },
    twist: {
      type: "short_text",
      soft_char_limit: 90,
      applies_to: "slide_1_only",
      guidance: "One punchy twist sentence underneath the Slide 1 poster headline.",
    },
    body: {
      type: "paragraph",
      soft_char_limit: 145,
      applies_to: "middle_slides",
      guidance: `${voice} Two concrete sentences (under 25 words).`,
    },
    highlight_line: {
      type: "short_text",
      soft_char_limit: 56,
      applies_to: "middle_slides",
      guidance: "One memorable takeaway phrase inside the bottom swiped ink slab.",
    },
    lead: {
      type: "short_text",
      soft_char_limit: 68,
      applies_to: "middle_slides",
      guidance: "One short sentence framing the checklist.",
    },
    item_1: {
      type: "short_text",
      soft_char_limit: 44,
      applies_to: "middle_slides",
      guidance: "Checklist row 1, prefixed with ✓ or ✗.",
    },
    item_2: {
      type: "short_text",
      soft_char_limit: 44,
      applies_to: "middle_slides",
      guidance: "Checklist row 2, prefixed with ✓ or ✗.",
    },
    item_3: {
      type: "short_text",
      soft_char_limit: 44,
      applies_to: "middle_slides",
      guidance: "Checklist row 3, prefixed with ✓ or ✗.",
    },
    item_4: {
      type: "short_text",
      soft_char_limit: 44,
      applies_to: "middle_slides",
      guidance: "Checklist row 4, prefixed with ✓ or ✗.",
    },
  };

  const slideTypes: Record<string, SlideTypeDef> = {
    hook_poster: {
      slots: ["stat_tag", "headline", "twist"],
      guidance: "Slide 1 poster hook. Open with a surprising concrete claim that stops the scroll.",
      soft_char_limits: { headline: 48 },
    },
    big_statement: {
      slots: ["headline", "body", "highlight_line"],
      guidance: "Single bold claim backed by a concrete fact and a swiped ink-slab takeaway.",
    },
    checklist_card: {
      slots: ["headline", "lead", "item_1", "item_2", "item_3", "item_4"],
      guidance: "Four crisp ✓ / ✗ rows contrasting what works and what gets cut.",
    },
    worked_sum: {
      slots: ["headline", "formula_lines", "verdict", "takeaway"],
      guidance: "Worked equation or breakdown on a solid card.",
    },
    comparison: {
      slots: ["headline", "left_title", "left_body", "right_title", "right_body"],
      guidance: "Side-by-side comparison cards.",
    },
    cta_close: {
      slots: ["headline", "offer", "action_tag"],
      guidance: "Final slide. Direct call to action, clear offer, and highlighted action slab.",
      soft_char_limits: { headline: 36 },
    },
  };

  return {
    template_id: slug,
    name: `${input.brandName.trim()} — Revibe Type`,
    group: input.brandName.trim(),
    direction: "revibe",
    description: `Revibe Bold Type (${pairing.displayFamily}, ${palette.length} rotating WCAG grounds, instant zero-image batch edition).`,
    width: 1080,
    height: 1350,
    min_slides: 4,
    max_slides: 9,
    fonts: pairing.fonts,
    palette,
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

  if (edition === "3d_flyer") {
    const slides = [
      {
        slide_index: 1,
        type: "purple_cow",
        headline: "36 hours for one honest result.",
        twist: `Why ${brand} refuses the ten-minute shortcut. Swipe for the proof.`,
        art: `3D studio sculpture metaphor for ${brand}`,
      },
      {
        slide_index: 2,
        type: "cast_point",
        headline: "Built by craft, not templates.",
        body: "Most defaults look identical in two seconds. Specific work earns trust before the second slide.",
        art: `3D studio scene showing hands-on craft for ${brand}`,
      },
      {
        slide_index: 3,
        type: "cast_flip",
        headline: "Every part has one clear job.",
        body: "When nothing is filler, people read to the end and remember who made it.",
        art: `3D precision mechanism cutout for ${brand}`,
      },
      {
        slide_index: 4,
        type: "speech_bubble",
        headline: "Zero rush jobs.",
        quote: "“Why not ship the default version today?”",
        body: "Because fixing generic work later costs twice as much as doing it right once.",
        art: `3D character reacting beside speech bubble for ${brand}`,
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
        art: `3D studio checklist prop for ${brand}`,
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

  const slides = [
    {
      slide_index: 1,
      type: "hook_poster",
      stat_tag: `${brand} · House standard`,
      headline: "Stop sounding like every default.",
      twist: "One specific claim beats three polite adjectives every single time.",
    },
    {
      slide_index: 2,
      type: "big_statement",
      headline: "Say what happens next.",
      body: "People scroll past vague promises. Give them the real figure, the real time and the real trade-off.",
      highlight_line: "Show quality — never claim it.",
    },
    {
      slide_index: 3,
      type: "checklist_card",
      headline: "What stays in.",
      lead: "Cut everything that does no work.",
      item_1: "✓ Concrete nouns and real numbers",
      item_2: "✓ Contrast calculated, never eyeballed",
      item_3: "✗ Purple gradients and hype words",
      item_4: "✗ Fake 01 / 02 / 03 decoration",
    },
    {
      slide_index: 4,
      type: "worked_sum",
      headline: "The maths.",
      formula_lines: "Real brief\n+ sharp constraints\n+ honest numbers",
      verdict: `= ${brand} clarity`,
      takeaway: "Every line earns its space on the slide.",
    },
    {
      slide_index: 5,
      type: "comparison",
      headline: "Noise vs. signal.",
      left_title: "Generic copy",
      left_body: "Three buzzwords in bubbles that anyone could paste.",
      right_title: `${brand}`,
      right_body: "One sentence that only you could stand behind.",
    },
    {
      slide_index: 6,
      type: "cta_close",
      headline: "Ready when you are.",
      offer: `${input.brandBrief.trim() || `See how ${brand} puts it to work.`}`,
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
      roundedCorners: input.roundedCorners,
      pairing,
      palette,
      edition,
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
