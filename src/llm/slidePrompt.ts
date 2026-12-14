import { effectiveRange } from "../templates/archetype.js";
import { isTyped, softLimitFor } from "../templates/inject.js";
import {
  SLIDES_ARCHETYPE_BLOCK,
  SLIDES_FILL_RULE_LOCKED,
  SLIDES_FILL_RULE_ROLES,
  SLIDES_FILL_RULE_TYPED,
  SLIDES_GUIDANCE_BLOCK,
  SLIDES_LOCKED_ORDER_BLOCK,
  SLIDES_ROLE_REPLY_SHAPE,
  SLIDES_TYPED_REPLY_SHAPE,
  SLIDES_TYPES_BLOCK,
  SLIDES_USER_PROMPT,
  SLIDES_VARIANT_ANGLE,
} from "../behaviour/prompts/slides.js";
import { fillPrompt } from "./fill.js";
import type { Archetype, SlotSchema } from "../types.js";

/**
 * Builds the user prompt of the slide writer from a style's slot schema and
 * an archetype. The write_slides tool sends it. The rewrite_slot tool sends it
 * again as the context of a rewrite. The texts are in
 * src/behaviour/prompts/slides.ts.
 */

/** The guidance lines that a template author wrote in schema.json, or "". */
function guidanceBlock(schema: SlotSchema): string {
  const lines = Object.entries(schema.slots)
    .filter(([, def]) => def.type !== "auto" && def.guidance)
    .map(([name, def]) => `- ${name}: ${def.guidance}`);

  if (lines.length === 0) return "";
  return fillPrompt(SLIDES_GUIDANCE_BLOCK, { guidance_lines: lines.join("\n") });
}

/** One line for each slide type of a typed template, with its slots and their limits. */
function slideTypesBlock(schema: SlotSchema): string {
  const lines = Object.entries(schema.slide_types!).map(([type, def]) => {
    const slots = def.slots
      .map((slot) => `${slot} (~${softLimitFor(schema, slot, type)} chars)`)
      .join(", ");
    const guidance = def.guidance ? `\n    ${def.guidance}` : "";
    return `- ${type}: ${slots}${guidance}`;
  });

  return fillPrompt(SLIDES_TYPES_BLOCK, { type_lines: lines.join("\n") });
}

/** The archetype's instruction and slide count, and its locked order of slide types when it has one. */
function archetypeBlock(schema: SlotSchema, a: Archetype): string {
  const range = effectiveRange(schema, a);
  const count = range.min === range.max ? String(range.min) : `${range.min} to ${range.max}`;
  let out = fillPrompt(SLIDES_ARCHETYPE_BLOCK, { name: a.name, instruction: a.instruction, slide_count: count });

  if (a.steps && isTyped(schema)) {
    const steps = a.steps.map((s, i) => {
      const n =
        s.min === s.max
          ? s.min === 1
            ? "1 slide"
            : `${s.min} slides`
          : `${s.min} to ${s.max} slides${s.min === 0 ? " (optional)" : ""}`;
      return `${i + 1}. ${s.type}: ${n}`;
    });
    out += fillPrompt(SLIDES_LOCKED_ORDER_BLOCK, { steps: steps.join("\n") });
  }
  return out;
}

/** An example reply in the typed shape, built from the template's own first types. */
function typedShape(schema: SlotSchema): string {
  const examples = Object.entries(schema.slide_types!)
    .slice(0, 2)
    .map(([type, def], i) => {
      const slots = def.slots.map((slot) => `"${slot}": "..."`).join(", ");
      return `    { "slide_index": ${i + 1}, "type": "${type}", ${slots} }`;
    });

  return fillPrompt(SLIDES_TYPED_REPLY_SHAPE, { examples: examples.join(",\n") });
}

/**
 * Built per call. `variantIndex` adds a short angle nudge, so independent
 * samples diverge instead of returning near-duplicates.
 */
export function buildSlidesPrompt(
  inputText: string,
  schema: SlotSchema,
  variantIndex: number,
  archetype?: Archetype | null,
): string {
  const typed = isTyped(schema);
  const fillRule = archetype?.steps && typed
    ? SLIDES_FILL_RULE_LOCKED
    : typed
      ? SLIDES_FILL_RULE_TYPED
      : SLIDES_FILL_RULE_ROLES;

  // Visual design metadata is for the renderer and dashboard, not for the writer.
  const { description: _look, palette: _palette, direction: _direction, visuals: _visuals, ...shown } = schema;

  const base = fillPrompt(SLIDES_USER_PROMPT, {
    input_text: inputText,
    slot_schema: JSON.stringify(shown, null, 2),
    slide_types_block: typed ? slideTypesBlock(schema) : "",
    archetype_block: archetype ? archetypeBlock(schema, archetype) : "",
    guidance_block: guidanceBlock(schema),
    fill_rule: fillRule,
    reply_shape: typed ? typedShape(schema) : SLIDES_ROLE_REPLY_SHAPE,
  });

  if (variantIndex <= 0) return base;
  return base + fillPrompt(SLIDES_VARIANT_ANGLE, { take: variantIndex + 1 });
}
