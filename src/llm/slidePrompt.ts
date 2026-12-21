import { effectiveRange } from "../templates/archetype.js";
import { isTyped, isWritten, softLimitFor, usableGuidance } from "../templates/inject.js";
import {
  SLIDES_ARCHETYPE_BLOCK,
  SLIDES_FEEL_BLOCK,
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
  SLIDES_WRITING_STYLE_BLOCK,
} from "../behaviour/prompts/slides.js";
import { fillPrompt } from "./fill.js";
import type { Archetype, SlotSchema } from "../types.js";

/**
 * Builds the user prompt of the slide writer from a style's slot schema and
 * an archetype. The write_slides tool sends it. The rewrite_slot tool sends it
 * again as the context of a rewrite. The texts are in
 * src/behaviour/prompts/slides.ts.
 */

/** The model-written slots of a slide type. A slot with fixed text is not one of them. */
function writtenSlots(schema: SlotSchema, slots: string[]): string[] {
  return slots.filter((slot) => isWritten(schema.slots[slot]));
}

/** The guidance lines that a template author wrote in schema.json, or "". */
function guidanceBlock(schema: SlotSchema): string {
  const lines = Object.entries(schema.slots)
    .filter(([, def]) => isWritten(def) && usableGuidance(def.guidance))
    .map(([name, def]) => `- ${name}: ${usableGuidance(def.guidance)}`);

  if (lines.length === 0) return "";
  return fillPrompt(SLIDES_GUIDANCE_BLOCK, { guidance_lines: lines.join("\n") });
}

/** One line for each slide type of a typed template, with its slots and their limits. */
function slideTypesBlock(schema: SlotSchema): string {
  const lines = Object.entries(schema.slide_types!).map(([type, def]) => {
    const slots = writtenSlots(schema, def.slots)
      .map((slot) => `${slot} (~${softLimitFor(schema, slot, type)} chars)`)
      .join(", ");
    const guidance = usableGuidance(def.guidance) ? `\n    ${usableGuidance(def.guidance)}` : "";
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
      const slots = writtenSlots(schema, def.slots).map((slot) => `"${slot}": "..."`).join(", ");
      return `    { "slide_index": ${i + 1}, "type": "${type}", ${slots} }`;
    });

  return fillPrompt(SLIDES_TYPED_REPLY_SHAPE, { examples: examples.join(",\n") });
}

/**
 * The schema as the writer sees it. Design metadata is for the renderer and
 * the dashboard. A slot with fixed text is filled in by code, so the writer
 * does not see it. The quote flag is for the check of additions in code, and
 * no rule of the prompt names it. Placeholder guidance from the HTML import is
 * left out.
 */
function writerView(schema: SlotSchema): Record<string, unknown> {
  const { description: _look, palette: _palette, direction: _direction, visuals: _visuals, ...shown } = schema;
  const slots = Object.fromEntries(
    Object.entries(schema.slots)
      .filter(([, def]) => isWritten(def) || def.type === "auto")
      .map(([name, def]) => {
        const { guidance, quote: _quote, ...rest } = def;
        const usable = usableGuidance(guidance);
        return [name, usable ? { ...rest, guidance: usable } : rest];
      }),
  );
  const slideTypes = schema.slide_types
    ? Object.fromEntries(
        Object.entries(schema.slide_types).map(([type, def]) => {
          const { guidance, ...rest } = def;
          const usable = usableGuidance(guidance);
          const view = { ...rest, slots: writtenSlots(schema, def.slots) };
          return [type, usable ? { ...view, guidance: usable } : view];
        }),
      )
    : undefined;
  return { ...shown, slots, ...(slideTypes ? { slide_types: slideTypes } : {}) };
}

/** The extra inputs of a slide prompt. */
export interface SlidesPromptOptions {
  /** The writing style of the brand, or "" for none. */
  writingStyle?: string;
  /** How the person wants the carousel to feel, or "" for no wish. */
  feel?: string;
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
  options: SlidesPromptOptions = {},
): string {
  const typed = isTyped(schema);
  const fillRule = archetype?.steps && typed
    ? SLIDES_FILL_RULE_LOCKED
    : typed
      ? SLIDES_FILL_RULE_TYPED
      : SLIDES_FILL_RULE_ROLES;

  const writingStyle = options.writingStyle?.trim() ?? "";
  const feel = options.feel?.trim() ?? "";

  const base = fillPrompt(SLIDES_USER_PROMPT, {
    input_text: inputText,
    slot_schema: JSON.stringify(writerView(schema), null, 2),
    slide_types_block: typed ? slideTypesBlock(schema) : "",
    archetype_block: archetype ? archetypeBlock(schema, archetype) : "",
    guidance_block: guidanceBlock(schema),
    writing_style_block: writingStyle ? fillPrompt(SLIDES_WRITING_STYLE_BLOCK, { writing_style: writingStyle }) : "",
    feel_block: feel ? fillPrompt(SLIDES_FEEL_BLOCK, { feel }) : "",
    fill_rule: fillRule,
    reply_shape: typed ? typedShape(schema) : SLIDES_ROLE_REPLY_SHAPE,
  });

  if (variantIndex <= 0) return base;
  return base + fillPrompt(SLIDES_VARIANT_ANGLE, { take: variantIndex + 1 });
}
