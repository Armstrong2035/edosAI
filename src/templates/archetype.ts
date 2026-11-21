import type { ArchetypeDef, SlotSchema } from "../types.js";

/**
 * Archetypes: named slide-type sequences.
 *
 * An archetype such as "cover, scripture, 1 to 3 points, reflection, close"
 * fixes the order of the slide types in a set. The model still writes every
 * word and picks the count inside each range.
 */

export interface Step {
  type: string;
  min: number;
  max: number;
}

/** Turns the schema form of the steps into steps with a min and a max. */
export function stepsOf(def: ArchetypeDef): Step[] {
  return def.steps.map((raw) => {
    if (typeof raw === "string") return { type: raw, min: 1, max: 1 };
    const min = raw.min ?? 1;
    return { type: raw.type, min, max: raw.max ?? Math.max(min, 1) };
  });
}

/** The smallest and the largest slide count the archetype allows. */
export function archetypeRange(def: ArchetypeDef): { min: number; max: number } {
  const steps = stepsOf(def);
  return {
    min: steps.reduce((sum, s) => sum + s.min, 0),
    max: steps.reduce((sum, s) => sum + s.max, 0),
  };
}

/**
 * The slide counts that a run with this archetype can have: the archetype's
 * range inside the template's min_slides and max_slides.
 */
export function allowedCount(schema: SlotSchema, def: ArchetypeDef): { min: number; max: number } {
  const range = archetypeRange(def);
  return {
    min: Math.max(range.min, schema.min_slides),
    max: Math.min(range.max, schema.max_slides),
  };
}

/** True when the list of slide types follows the steps, in order. */
export function followsArchetype(types: string[], def: ArchetypeDef): boolean {
  const steps = stepsOf(def);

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

/** One step in words: "point ×1–3", "teaching ×0–1", or "cover". */
export function describeStep(s: Step): string {
  if (s.min === 1 && s.max === 1) return s.type;
  if (s.min === s.max) return `${s.type} ×${s.min}`;
  return `${s.type} ×${s.min}–${s.max}`;
}

export function describeArchetype(def: ArchetypeDef): string {
  return stepsOf(def).map(describeStep).join(", ");
}

/**
 * A list of slide types that follows the archetype and has about `wanted`
 * slides. Each step starts at its minimum. The extra slides go to the steps
 * that can repeat, in order. The mock content generator uses it.
 */
export function planTypes(def: ArchetypeDef, wanted: number): string[] {
  const steps = stepsOf(def);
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

/**
 * Checks the `archetypes` block of a schema. Returns a message, or null when
 * it is valid.
 */
export function archetypeProblem(schema: Partial<SlotSchema>): string | null {
  if (schema.archetypes === undefined) return null;
  if (!schema.slide_types) return "archetypes need slide_types, because each step is a slide type";
  if (typeof schema.archetypes !== "object" || Array.isArray(schema.archetypes)) {
    return "archetypes must be an object of { <name>: { steps: [...] } }";
  }

  for (const [name, def] of Object.entries(schema.archetypes)) {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) {
      return `archetype "${name}" must be lowercase letters, digits and "_", from a letter`;
    }
    if (!def || !Array.isArray(def.steps) || def.steps.length === 0) {
      return `archetype "${name}" needs a non-empty "steps" array`;
    }
    for (const raw of def.steps) {
      const type = typeof raw === "string" ? raw : raw?.type;
      if (typeof type !== "string" || !schema.slide_types[type]) {
        return `archetype "${name}" uses slide type "${String(type)}", which is not in slide_types`;
      }
      if (typeof raw !== "string") {
        const { min, max } = raw;
        if (min !== undefined && (!Number.isInteger(min) || min < 0)) {
          return `archetype "${name}", step "${type}": min must be a whole number of 0 or more`;
        }
        if (max !== undefined && (!Number.isInteger(max) || max < Math.max(min ?? 1, 1))) {
          return `archetype "${name}", step "${type}": max must be a whole number, at least min and at least 1`;
        }
      }
    }
    const range = archetypeRange(def);
    if (range.max === 0) return `archetype "${name}" allows no slides`;
    if (range.min > (schema.max_slides ?? Infinity) || range.max < (schema.min_slides ?? 0)) {
      return (
        `archetype "${name}" makes ${range.min}–${range.max} slides, which is outside ` +
        `min_slides ${schema.min_slides} to max_slides ${schema.max_slides}`
      );
    }
  }
  return null;
}
