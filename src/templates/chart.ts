import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import type { PaletteSwatch } from "../types.js";

/**
 * A bar chart that code draws from the numbers of the writer, for the "chart" art mode of Swiss
 * Design. A template cannot run a script, so the chart comes to the image slot as an SVG.
 *
 * The brief of the slot holds the data: one pair for each bar, a label, an equals sign and a
 * value, such as "Mon = 1,000 | Tue = 720 | Wed = 420". A star on a pair puts that bar in the
 * accent. With no star, the tallest bar gets the accent. The value keeps the words of the writer,
 * such as "72%" or "$4.5k", and the bar takes its height from the number in it.
 *
 * The chart fills the grid of Swiss Design: six columns of 136px with gutters of 24px. Each bar
 * spans whole columns and starts at the left, flush with the text of the slide.
 */

/** The bars of a chart: at least two to compare, and at most one for each column of the grid. */
export const MIN_CHART_BARS = 2;
export const CHART_COLUMNS = 6;
/** The longest label of a bar. A label shrinks to fit its bar, so a longer one gets too small. */
export const MAX_CHART_LABEL_CHARS = 14;

/** The width of a column of the grid, and of a gutter between two columns. Swiss Design builds its grid from them. */
export const CHART_COLUMN = 136;
export const CHART_GUTTER = 24;
export const CHART_WIDTH = CHART_COLUMNS * CHART_COLUMN + (CHART_COLUMNS - 1) * CHART_GUTTER;
export const CHART_HEIGHT = 640;

/** The sizes of the text of the chart, in px, and the smallest size that a long text shrinks to. */
const VALUE_SIZE = 54;
const VALUE_MIN_SIZE = 30;
const LABEL_SIZE = 30;
const LABEL_MIN_SIZE = 20;
/** The width of one character in em, an upper estimate for Inter. A text shrinks to fit with it. */
const VALUE_CHAR_EM = 0.62;
const LABEL_CHAR_EM = 0.56;
/** The room between a value and the top of its bar, and between the base line and a label. */
const VALUE_GAP = 16;
const LABEL_GAP = 18;
const BASELINE_STROKE = 3;
/** The y of the base line. Under it, the labels. Above it, the bars and their values. */
const BASELINE_Y = CHART_HEIGHT - LABEL_GAP - LABEL_SIZE - 14;
/** The tallest bar leaves room for its value above it. */
const MAX_BAR_HEIGHT = BASELINE_Y - VALUE_SIZE - VALUE_GAP - 4;
/** A bar with a value above zero shows at least this height, so that it never disappears. */
const MIN_BAR_HEIGHT = 4;

/** One bar of a chart. */
export interface ChartBar {
  label: string;
  /** The value in the words of the writer, such as "72%". */
  valueText: string;
  /** The number that sets the height of the bar. */
  value: number;
  /** True for a bar in the accent. */
  accent: boolean;
}

export type ChartParse = { ok: true; bars: ChartBar[] } | { ok: false; error: string };

const FORMAT_HINT = 'write each bar as a label, an equals sign and a number, with "|" between the bars, such as "Mon = 1,000 | Tue = 720 | Wed = 420"';

/** A number, with an optional sign, thousands commas and decimals. */
const NUMBER = /-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|-?\.\d+/;

/** The scale that a letter right after a number gives it, as in "4.5k" or "2M". */
const SCALES: Record<string, number> = { k: 1e3, m: 1e6, bn: 1e9, b: 1e9 };

/** A scale letter right after a number. It counts only when no other letter follows it, so the "m" of "20 min" is not a million. */
const SCALE_LETTER = /^\s*(bn|k|m|b)(?![a-z])/i;

/** The number of a value, such as 4500 for "$4.5k", and its unit, the words around the number, such as "$" or "%". */
export function readChartValue(valueText: string): { value: number; unit: string } | null {
  const match = NUMBER.exec(valueText);
  if (!match) return null;
  const base = Number.parseFloat(match[0].replace(/,/g, ""));
  let after = valueText.slice(match.index + match[0].length);
  const scale = SCALE_LETTER.exec(after);
  if (scale) after = after.slice(scale[0].length);
  const unit = `${valueText.slice(0, match.index)} ${after}`.trim().replace(/\s+/g, " ").toLowerCase();
  return { value: scale ? base * SCALES[scale[1]!.toLowerCase()]! : base, unit };
}

/** Reads the data of a chart from the brief of its slot. */
export function parseChartData(brief: string): ChartParse {
  const pairs = brief
    .split(/[|\n;]/)
    .map((pair) => pair.trim())
    .filter(Boolean);
  if (pairs.length < MIN_CHART_BARS || pairs.length > CHART_COLUMNS) {
    return { ok: false, error: `the chart has ${pairs.length} bars, and it needs ${MIN_CHART_BARS} to ${CHART_COLUMNS}: ${FORMAT_HINT}` };
  }

  const bars: ChartBar[] = [];
  const units = new Set<string>();
  for (const pair of pairs) {
    const accent = pair.includes("*");
    const clean = pair.replace(/\*/g, "").trim();
    // A label can hold a colon, as in "9:00", so "=" wins over ":".
    const cut = clean.includes("=") ? clean.lastIndexOf("=") : clean.lastIndexOf(":");
    const label = cut > 0 ? clean.slice(0, cut).trim() : "";
    const valueText = cut > 0 ? clean.slice(cut + 1).trim() : "";
    const read = readChartValue(valueText);
    if (!label || read === null) {
      return { ok: false, error: `the bar "${pair}" has no label or no number: ${FORMAT_HINT}` };
    }
    const { value, unit } = read;
    units.add(unit);
    if (value < 0) return { ok: false, error: `the bar "${pair}" is below zero, and the bars of a chart start at zero` };
    if (label.length > MAX_CHART_LABEL_CHARS) {
      return { ok: false, error: `the label "${label}" is longer than ${MAX_CHART_LABEL_CHARS} characters` };
    }
    bars.push({ label, valueText, value, accent });
  }

  // The heights compare the numbers, so "4 h" against "20 min" would draw a lie.
  if (units.size > 1) {
    return { ok: false, error: `the bars use different units (${[...units].map((u) => u || "none").join(", ")}): give every bar the same unit` };
  }
  if (!bars.some((bar) => bar.value > 0)) return { ok: false, error: "every bar of the chart is zero" };
  if (!bars.some((bar) => bar.accent)) {
    const tallest = bars.reduce((best, bar) => (bar.value > best.value ? bar : best), bars[0]!);
    tallest.accent = true;
  }
  return { ok: true, bars };
}

/** The Inter faces that the chart embeds. An SVG in an image cannot use the fonts of the page. */
const CHART_FONT_FILES = { 700: "inter-latin-700-normal.woff2", 500: "inter-latin-500-normal.woff2" } as const;

let fontFaceCss: string | null = null;

/** The @font-face rules of the chart, read once from the shared fonts of the templates. */
function chartFontFaceCss(): string {
  fontFaceCss ??= Object.entries(CHART_FONT_FILES)
    .map(([weight, file]) => {
      const data = fs.readFileSync(path.join(config.templatesDir, "_fonts", file)).toString("base64");
      return `@font-face{font-family:"Edos Chart";font-weight:${weight};src:url(data:font/woff2;base64,${data}) format("woff2")}`;
    })
    .join("");
  return fontFaceCss;
}

function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** The size at which a text fits a width, from its base size down to its smallest size. */
function fittedSize(text: string, width: number, size: number, minSize: number, charEm: number): number {
  const fit = Math.floor(width / (Math.max(1, text.length) * charEm));
  return Math.max(minSize, Math.min(size, fit));
}

/** The SVG of a chart, in the ink and the accent of the swatch, on a clear ground. */
export function renderChartSvg(bars: ChartBar[], swatch?: PaletteSwatch): string {
  const ink = swatch?.ink ?? "#111111";
  const accent = swatch?.accent ?? "#E3241B";
  const span = Math.floor(CHART_COLUMNS / bars.length);
  const barWidth = span * CHART_COLUMN + (span - 1) * CHART_GUTTER;
  // A text may run into the gutter after its bar, but never into the next bar.
  const textWidth = barWidth + CHART_GUTTER - 6;
  const max = Math.max(...bars.map((bar) => bar.value));

  const marks = bars.map((bar, i) => {
    const x = i * span * (CHART_COLUMN + CHART_GUTTER);
    const height = bar.value > 0 ? Math.max(MIN_BAR_HEIGHT, Math.round((bar.value / max) * MAX_BAR_HEIGHT)) : 0;
    const top = BASELINE_Y - height;
    const fill = bar.accent ? accent : ink;
    const valueSize = fittedSize(bar.valueText, textWidth, VALUE_SIZE, VALUE_MIN_SIZE, VALUE_CHAR_EM);
    const labelSize = fittedSize(bar.label, textWidth, LABEL_SIZE, LABEL_MIN_SIZE, LABEL_CHAR_EM);
    return [
      height > 0 ? `<rect x="${x}" y="${top}" width="${barWidth}" height="${height}" fill="${fill}"/>` : "",
      `<text class="v" x="${x}" y="${top - VALUE_GAP}" font-size="${valueSize}" letter-spacing="${(-0.02 * valueSize).toFixed(2)}" fill="${fill}">${escapeXml(bar.valueText)}</text>`,
      `<text class="l" x="${x}" y="${BASELINE_Y + LABEL_GAP + LABEL_SIZE * 0.78}" font-size="${labelSize}" fill="${ink}" fill-opacity="0.72">${escapeXml(bar.label)}</text>`,
    ].join("");
  });

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CHART_WIDTH}" height="${CHART_HEIGHT}" viewBox="0 0 ${CHART_WIDTH} ${CHART_HEIGHT}">` +
    `<style>${chartFontFaceCss()}.v{font-family:"Edos Chart",Inter,Arial,sans-serif;font-weight:700}.l{font-family:"Edos Chart",Inter,Arial,sans-serif;font-weight:500}</style>` +
    `<rect x="0" y="${BASELINE_Y}" width="${CHART_WIDTH}" height="${BASELINE_STROKE}" fill="${ink}"/>` +
    marks.join("") +
    `</svg>`
  );
}

/** A chart as a data URI for an image slot. A brief that is not chart data draws an empty base line. */
export function renderChartDataUri(brief: string, swatch?: PaletteSwatch): string {
  const parsed = parseChartData(brief);
  const svg = parsed.ok
    ? renderChartSvg(parsed.bars, swatch)
    : `<svg xmlns="http://www.w3.org/2000/svg" width="${CHART_WIDTH}" height="${CHART_HEIGHT}"><rect x="0" y="${BASELINE_Y}" width="${CHART_WIDTH}" height="${BASELINE_STROKE}" fill="${swatch?.ink ?? "#111111"}"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}
