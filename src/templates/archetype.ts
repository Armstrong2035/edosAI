import type { Archetype, ArchetypeStep, SlotSchema } from "../types.js";

/**
 * Archetypes: shared narrative instructions.
 *
 * An archetype tells the model how to tell the story, for example "open with
 * a belief most people hold, then correct it". Archetypes are not part of a
 * style, so every style can use every archetype. The style gives the look
 * and the slide types. The archetype gives the narrative.
 *
 * An archetype can also set a slide range, and it can lock an order of slide
 * types. A locked order fits only a style that has each of those types.
 */

/** A slide count range. */
export interface Range {
  min: number;
  max: number;
}

/** One step in words: "point ×1–3", "teaching ×0–1", or "cover". */
export function describeStep(s: ArchetypeStep): string {
  if (s.min === 1 && s.max === 1) return s.type;
  if (s.min === s.max) return `${s.type} ×${s.min}`;
  return `${s.type} ×${s.min}–${s.max}`;
}

export function describeSteps(steps: ArchetypeStep[]): string {
  return steps.map(describeStep).join(", ");
}

/**
 * The slide counts that a run with this archetype can have in this style:
 * the style's range, inside the archetype's range and its locked steps.
 * min is larger than max when the two do not overlap.
 */
export function effectiveRange(schema: SlotSchema, a: Archetype): Range {
  let min = schema.min_slides;
  let max = schema.max_slides;
  if (a.min_slides !== null) min = Math.max(min, a.min_slides);
  if (a.max_slides !== null) max = Math.min(max, a.max_slides);
  if (a.steps) {
    min = Math.max(min, a.steps.reduce((n, s) => n + s.min, 0));
    max = Math.min(max, a.steps.reduce((n, s) => n + s.max, 0));
  }
  return { min, max };
}

/**
 * Why the archetype cannot be used with this style, or null when it can.
 * The message names the style, so it can go to the person as it is.
 */
export function fitProblem(schema: SlotSchema, styleName: string, a: Archetype): string | null {
  if (a.steps) {
    if (!schema.slide_types) {
      return `"${a.name}" locks an order of slide types, and ${styleName} has fixed roles, not slide types.`;
    }
    const missing = [...new Set(a.steps.map((s) => s.type))].filter((t) => !schema.slide_types![t]);
    if (missing.length) {
      return `"${a.name}" locks the slide ${missing.length === 1 ? "type" : "types"} ${missing.join(", ")}, which ${styleName} does not have.`;
    }
  }
  const r = effectiveRange(schema, a);
  if (r.min > r.max) {
    return `"${a.name}" needs ${slideRangeText(a)} slides, and ${styleName} allows ${schema.min_slides}–${schema.max_slides}.`;
  }
  return null;
}

/** The archetype's own slide range in words, from its range and its locked steps. */
export function slideRangeText(a: Archetype): string {
  let min = a.min_slides ?? 1;
  let max = a.max_slides ?? Infinity;
  if (a.steps) {
    min = Math.max(min, a.steps.reduce((n, s) => n + s.min, 0));
    max = Math.min(max, a.steps.reduce((n, s) => n + s.max, 0));
  }
  if (max === Infinity) return `${min} or more`;
  return min === max ? String(min) : `${min}–${max}`;
}

/** True when the list of slide types follows the locked steps, in order. */
export function followsSteps(types: string[], steps: ArchetypeStep[]): boolean {
  // Two steps in a row can have the same type, so a greedy match can fail on a
  // valid list. Try each count of each step instead. The lists are short.
  const match = (at: number, step: number): boolean => {
    if (step === steps.length) return at === types.length;
    const s = steps[step]!;
    // The first `min` slides must all have the step's type.
    for (let k = 0; k < s.min; k++) if (types[at + k] !== s.type) return false;
    for (let n = s.min; n <= s.max; n++) {
      if (n > s.min && types[at + n - 1] !== s.type) break;
      if (match(at + n, step + 1)) return true;
    }
    return false;
  };
  return match(0, 0);
}

/**
 * A list of slide types that follows the locked steps and has about `wanted`
 * slides. Each step starts at its minimum. The extra slides go to the steps
 * that can repeat, in order. The mock content generator uses it.
 */
export function planTypes(steps: ArchetypeStep[], wanted: number): string[] {
  const counts = steps.map((s) => s.min);
  let extra = wanted - counts.reduce((a, b) => a + b, 0);

  while (extra > 0) {
    let added = false;
    for (let i = 0; i < steps.length && extra > 0; i++) {
      if (counts[i]! < steps[i]!.max) {
        counts[i]! += 1;
        extra -= 1;
        added = true;
      }
    }
    if (!added) break;
  }

  return steps.flatMap((s, i) => Array<string>(counts[i]!).fill(s.type));
}
