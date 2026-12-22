import type { PaletteSwatch } from "../types.js";

/**
 * Deterministic WCAG 2.2 contrast solver for Design Directions.
 *
 * Unvibe rule 7 and Flyer Carousel contrast rule: every text/ground pair must
 * meet at least 4.5:1 by calculation, never by eye. If a user supplies a
 * mid-tone brand hex where neither white nor near-black reaches 4.5:1, we
 * darken or lighten the ground minimally until it passes cleanly.
 */

const LIGHT_INK = "#FFFFFF";
const DARK_INK = "#111317";
const MIN_CONTRAST = 4.55;

export function normalizeHex(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const [r, g, b] = cleaned.split("");
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return null;
}

export function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHex(hex) ?? "#111317";
  const n = Number.parseInt(norm.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

function channelLuminance(c8: number): number {
  const s = c8 / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** WCAG 2.2 relative luminance in [0, 1]. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

/** Exact WCAG 2.2 contrast ratio between two hex colours, in [1, 21]. */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): string {
  return rgbToHex(
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  );
}

/**
 * Ensures a ground colour passes >= 4.55:1 against either `#FFFFFF` or `#111317`,
 * nudging muddy mid-tones just enough to pass while preserving hue.
 */
export function solveAccessibleGround(rawHex: string): { ground: string; ink: string; ratio: number } {
  const base = normalizeHex(rawHex) ?? "#1D4ED8";
  const whiteRatio = contrastRatio(base, LIGHT_INK);
  const darkRatio = contrastRatio(base, DARK_INK);

  if (whiteRatio >= MIN_CONTRAST || darkRatio >= MIN_CONTRAST) {
    return whiteRatio >= darkRatio
      ? { ground: base, ink: LIGHT_INK, ratio: Number(whiteRatio.toFixed(2)) }
      : { ground: base, ink: DARK_INK, ratio: Number(darkRatio.toFixed(2)) };
  }

  // Nudge toward black if white is closer, else toward pure bright tint for dark ink.
  const rgb = hexToRgb(base);
  const target: [number, number, number] = whiteRatio >= darkRatio ? [10, 12, 16] : [248, 250, 252];
  const ink = whiteRatio >= darkRatio ? LIGHT_INK : DARK_INK;

  for (let step = 1; step <= 20; step++) {
    const candidate = mixRgb(rgb, target, step / 20);
    const ratio = contrastRatio(candidate, ink);
    if (ratio >= MIN_CONTRAST) {
      return { ground: candidate, ink, ratio: Number(ratio.toFixed(2)) };
    }
  }

  return { ground: "#111317", ink: LIGHT_INK, ratio: Number(contrastRatio("#111317", LIGHT_INK).toFixed(2)) };
}

/**
 * Ensures an accent colour passes >= 4.55:1 against a fixed ground (such as warm paper),
 * darkening or lightening minimally while preserving its hue.
 *
 * A light ground darkens the accent, and a dark ground lightens it. On a mid-tone ground, such
 * as the kraft paper of Scrapbook, one way cannot reach the contrast, so the accent then goes
 * the other way.
 */
export function solveAccentOnGround(rawAccent: string, ground: string, minContrast = MIN_CONTRAST): string {
  const accent = normalizeHex(rawAccent) ?? "#B84A27";
  const bg = normalizeHex(ground) ?? "#F7F3EC";
  if (contrastRatio(accent, bg) >= minContrast) return accent;

  const dark: [number, number, number] = [16, 14, 12];
  const light: [number, number, number] = [250, 248, 244];
  const rgb = hexToRgb(accent);
  const mixToward = (target: [number, number, number]): string | null => {
    for (let step = 1; step <= 24; step++) {
      const candidate = mixRgb(rgb, target, step / 24);
      if (contrastRatio(candidate, bg) >= minContrast) return candidate;
    }
    return null;
  };
  const bgLight = relativeLuminance(bg) > 0.45;
  const [first, second] = bgLight ? [dark, light] : [light, dark];
  return mixToward(first) ?? mixToward(second) ?? (bgLight ? "#181614" : "#FAF8F4");
}

/**
 * Builds a rotating list of WCAG-verified slide swatches from 1..8 brand colours.
 * When a user gives only 1 or 2 colours, complements them with vibrant neutral
 * anchors so adjacent slides still change ground cleanly.
 */
export function buildPaletteSwatches(rawColors: string[], fallbackGrounds: readonly string[]): PaletteSwatch[] {
  const valid = rawColors
    .map((c) => normalizeHex(c))
    .filter((c): c is string => c !== null);

  const seedGrounds = valid.length > 0 ? [...valid] : [...fallbackGrounds];
  if (seedGrounds.length === 1) {
    seedGrounds.push("#111317", "#1849C6");
  } else if (seedGrounds.length === 2) {
    seedGrounds.push("#111317");
  }

  return seedGrounds.slice(0, 8).map((hex, i) => {
    const solved = solveAccessibleGround(hex);
    const cardBg = solved.ink === LIGHT_INK ? "#FFFFFF" : "#111317";
    const cardInk = solved.ink === LIGHT_INK ? "#111317" : "#FFFFFF";
    const nextRaw = seedGrounds[(i + 1) % seedGrounds.length]!;
    const accent = solveAccessibleGround(nextRaw).ground;

    return {
      ground: solved.ground,
      ink: solved.ink,
      card_bg: cardBg,
      card_ink: cardInk,
      accent,
    };
  });
}
