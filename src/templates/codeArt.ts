import { parseChartData, renderChartDataUri } from "./chart.js";
import { nextShapeId, renderShapeDataUri, resolveShapeId, SHAPE_IDS } from "./shapes.js";
import type { CodeArtMode, PaletteSwatch } from "../types.js";

/**
 * The art that code draws (CODE_ART_MODES in src/types.ts): the flat shapes of Revibe Shapes and
 * the bar charts of Swiss Design. Each one comes from the brief of its slot at each render, with
 * no image model, so it is free and it follows the colours of the slide.
 */

/** The art of a slot as a data URI. */
export function renderCodeArtDataUri(mode: CodeArtMode, brief: string, swatch?: PaletteSwatch): string {
  return mode === "chart" ? renderChartDataUri(brief, swatch) : renderShapeDataUri(brief, swatch);
}

/** Why code cannot draw a brief, or null when it can. Any brief names a shape, so only a chart can fail. */
export function codeArtBriefError(mode: CodeArtMode, brief: string): string | null {
  if (mode !== "chart") return null;
  const parsed = parseChartData(brief);
  return parsed.ok ? null : parsed.error;
}

/** The text of a brief that holds the figures that the additions check reads: the values of a chart, and nothing of a shape. */
export function codeArtFigureText(mode: CodeArtMode, brief: string): string {
  if (mode !== "chart") return "";
  const parsed = parseChartData(brief);
  return parsed.ok ? parsed.bars.map((bar) => bar.valueText).join(" ") : brief;
}

export type RedrawnBrief = { ok: true; brief: string } | { ok: false; error: string };

/**
 * The brief of a slot that a person asks to draw again. A shape moves on to the shape that the new
 * brief names, or to the next shape. A chart draws the numbers of the new brief, so the new brief
 * must be chart data.
 */
export function redrawCodeArtBrief(mode: CodeArtMode, currentBrief: string, requestedBrief?: string): RedrawnBrief {
  const requested = requestedBrief?.trim() ?? "";
  if (mode === "chart") {
    const brief = requested || currentBrief.trim();
    const error = codeArtBriefError(mode, brief);
    return error ? { ok: false, error } : { ok: true, brief };
  }
  const currentShape = resolveShapeId(currentBrief);
  if (requested && requested !== currentBrief.trim()) {
    const matched = resolveShapeId(requested);
    return { ok: true, brief: matched === currentShape ? nextShapeId(currentShape) : matched };
  }
  return { ok: true, brief: nextShapeId(currentShape) };
}

/** Sample charts for the offline writer. Its numbers are not from the input text, so the additions check marks them. */
const MOCK_CHARTS = [
  "Mon = 1,000 | Tue = 720 | Wed = 420 | Thu = 260 | Fri = 150 | Sat = 90",
  "Week 1 = 12 | Week 2 = 19 | Week 3 = 31 | Week 4 = 44",
  "Before = 35% | After = 80%",
] as const;

/** The brief of the offline writer for the art of one slide: the shapes and the sample charts in turn. */
export function mockCodeArtBrief(mode: CodeArtMode, turn: number): string {
  return mode === "chart" ? MOCK_CHARTS[turn % MOCK_CHARTS.length]! : SHAPE_IDS[turn % SHAPE_IDS.length]!;
}
