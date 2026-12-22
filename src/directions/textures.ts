import { relativeLuminance } from "./contrast.js";
import type { SurfaceTextureId } from "./types.js";

/**
 * Offline procedural surface textures for Edos themes.
 *
 * Every texture compiles into a tiny self-contained SVG data URI embedded right
 * inside the template's `<style>` block — zero network calls, zero extra image
 * API cost, and crisp at 1080x1350 retina resolution.
 */

export interface SurfaceTextureOption {
  id: SurfaceTextureId;
  label: string;
  note: string;
}

export const SURFACE_TEXTURES: readonly SurfaceTextureOption[] = [
  { id: "none", label: "Clean", note: "Flat solid background with no surface grain." },
  { id: "paper_grain", label: "Paper grain", note: "Subtle tactile paper or analog film grain." },
  { id: "dot_grid", label: "Dot grid", note: "Crisp architectural micro-dot drafting pattern." },
  { id: "editorial_grid", label: "Print grid", note: "Quiet editorial hairline grid for frameworks and essays." },
];

export function normalizeSurfaceTexture(raw: unknown, fallback: SurfaceTextureId = "none"): SurfaceTextureId {
  if (raw === "none" || raw === "paper_grain" || raw === "dot_grid" || raw === "editorial_grid") {
    return raw;
  }
  return fallback;
}

/** An SVG as a data URI for a CSS background. Scrapbook draws its torn paper edges with it. */
export function svgDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

/** A 220px tile of grey noise. The paper grain and the film grain of Cinematic use it. */
const NOISE_TILE_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220" viewBox="0 0 220 220">` +
  `<filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.82" numOctaves="3" stitchTiles="stitch"/>` +
  `<feColorMatrix type="saturate" values="0"/></filter>` +
  `<rect width="220" height="220" filter="url(#g)" opacity="1"/></svg>`;

/** The noise tile as a data URI, for a CSS background with `background-size: 220px 220px`. */
export function noiseTileDataUri(): string {
  return svgDataUri(NOISE_TILE_SVG);
}

/**
 * Returns CSS rules for `.slide::before` (and stacking `.slide > *` above it)
 * so any theme gets a tactile surface overlay without blocking text or clicks.
 */
export function buildSurfaceTextureCss(texture: SurfaceTextureId, groundHex: string): string {
  if (texture === "none") return "";

  const isDark = relativeLuminance(groundHex) < 0.25;
  const strokeColor = isDark ? "#FFFFFF" : "#181614";

  if (texture === "paper_grain") {
    const opacity = isDark ? "0.065" : "0.075";
    const blend = isDark ? "screen" : "multiply";
    return [
      `.slide{position:relative;isolation:isolate}`,
      `.slide>*{position:relative;z-index:1}`,
      `.slide::before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;background-image:url("${noiseTileDataUri()}");background-size:220px 220px;opacity:${opacity};mix-blend-mode:${blend}}`,
    ].join("\n");
  }

  if (texture === "dot_grid") {
    const opacity = isDark ? "0.14" : "0.11";
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">` +
      `<circle cx="14" cy="14" r="1.6" fill="${strokeColor}" fill-opacity="${opacity}"/></svg>`;
    return [
      `.slide{position:relative;isolation:isolate}`,
      `.slide>*{position:relative;z-index:1}`,
      `.slide::before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;background-image:url("${svgDataUri(svg)}");background-size:28px 28px}`,
    ].join("\n");
  }

  // editorial_grid
  const opacity = isDark ? "0.065" : "0.055";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">` +
    `<path d="M64 0H0V64" fill="none" stroke="${strokeColor}" stroke-width="1" stroke-opacity="${opacity}"/></svg>`;
  return [
    `.slide{position:relative;isolation:isolate}`,
    `.slide>*{position:relative;z-index:1}`,
    `.slide::before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;background-image:url("${svgDataUri(svg)}");background-size:64px 64px}`,
  ].join("\n");
}
