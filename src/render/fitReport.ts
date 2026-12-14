import type { FitMeasurement } from "./autofit.js";
import type { SlotFit } from "../types.js";

/** The fit of each text slot of a slide, in the shape that the database keeps. */
export function slotFits(measurements: FitMeasurement[]): SlotFit[] {
  return measurements.map((m) => ({
    slot: m.slot,
    startFontSize: m.startFontSize,
    finalFontSize: m.finalFontSize,
    minFontSize: m.minFontSize,
    fits: m.fits,
  }));
}

/**
 * The error of a variant whose slides overflow, such as "slide 3: title still
 * overflows at the 38px floor". The run page finds the slide numbers in it.
 */
export function overflowDetail(slides: Array<{ slide_index: number; fit: SlotFit[] }>): string {
  return slides
    .filter((s) => s.fit.some((f) => !f.fits))
    .map(
      (s) =>
        `slide ${s.slide_index}: ${s.fit
          .filter((f) => !f.fits)
          .map((f) => `${f.slot} still overflows at the ${f.finalFontSize}px floor`)
          .join("; ")}`,
    )
    .join(" | ");
}
