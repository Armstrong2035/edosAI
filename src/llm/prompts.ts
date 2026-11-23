import { effectiveRange } from "../templates/archetype.js";
import { isTyped, softLimitFor } from "../templates/inject.js";
import type { Archetype, SlotSchema } from "../types.js";

/** Fixed across every template — spec section 9, with slide-writing craft added. */
export const SYSTEM_PROMPT = `You are a content editor. You take one input text and turn it
into slide content for a fixed carousel template.

Rules:
- Do not invent new sections. Fill only the slots given to you.
- Stay near the soft character limit for each slot. Going over
  is allowed only if the text cannot be cut without losing
  meaning.
- Do not state a fact that is not in the input text. You may
  choose the angle, the order, and the emphasis. Choosing an
  angle is your job. Paraphrasing the text in order is not.
- Return valid JSON only. No text outside the JSON object.

How to write for a slide:
- The reader is scrolling and has not decided to care yet. Earn
  the next slide with every slide.
- Lead with the claim. Cut the setup, the background, and the
  throat-clearing. "In today's world" and "Let's talk about" are
  banned openings.
- Prefer a concrete noun to an abstraction. Name the thing that
  breaks, the person it costs, or the number that moves.
- Write one idea per slide. If a slide holds two ideas, split it
  or drop the weaker one.
- Use plain words. Do not use a long word where a short word
  carries the same meaning.`;

/** Renders the per-slot guidance that a template author wrote in schema.json. */
function guidanceBlock(schema: SlotSchema): string {
  const lines = Object.entries(schema.slots)
    .filter(([, def]) => def.type !== "auto" && def.guidance)
    .map(([name, def]) => `- ${name}: ${def.guidance}`);

  if (lines.length === 0) return "";

  return `

SLOT GUIDANCE:
This template asks for a specific job from each slot. Follow it.
${lines.join("\n")}`;
}

/**
 * Lists the slide types of a typed template, with the slots and the limits of
 * each one. The model picks one type per slide and fills only those slots.
 */
function slideTypesBlock(schema: SlotSchema): string {
  const lines = Object.entries(schema.slide_types!).map(([type, def]) => {
    const slots = def.slots
      .map((slot) => `${slot} (~${softLimitFor(schema, slot, type)} chars)`)
      .join(", ");
    const guidance = def.guidance ? `\n    ${def.guidance}` : "";
    return `- ${type}: ${slots}${guidance}`;
  });

  return `

SLIDE TYPES:
Give every slide a "type" from this list. Fill every slot of that type, and
no other slot. The types are listed in their usual order.
${lines.join("\n")}`;
}

/**
 * The narrative archetype the person picked: its instruction, the slide
 * count, and the locked order of slide types when it has one.
 */
function archetypeBlock(schema: SlotSchema, a: Archetype): string {
  const range = effectiveRange(schema, a);
  const count = range.min === range.max ? String(range.min) : `${range.min} to ${range.max}`;
  let out = `

NARRATIVE ARCHETYPE: ${a.name}
The person who started this run picked this narrative. Follow it. When it
names a kind of slide, use the slide type or the slot that does that job.
${a.instruction}
The set has ${count} slides.`;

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
    out += `
Use the slide types in exactly this order. Where a step allows a range,
choose the count from how much the input text supports.
${steps.join("\n")}`;
  }
  return out;
}

const ROLE_SHAPE = `{
  "slide_count": <int>,
  "slides": [
    { "slide_index": 1, "hook": "...", ... },
    { "slide_index": 2, "body": "...", ... }
  ]
}`;

/** An example reply in the typed shape, built from the template's own first types. */
function typedShape(schema: SlotSchema): string {
  const examples = Object.entries(schema.slide_types!)
    .slice(0, 2)
    .map(([type, def], i) => {
      const slots = def.slots.map((slot) => `"${slot}": "..."`).join(", ");
      return `    { "slide_index": ${i + 1}, "type": "${type}", ${slots} }`;
    });

  return `{
  "slide_count": <int>,
  "slides": [
${examples.join(",\n")},
    ...
  ]
}`;
}

/**
 * Built per call. `variantIndex` adds a short angle nudge, so independent
 * samples diverge instead of returning near-duplicates.
 */
export function buildUserPrompt(
  inputText: string,
  schema: SlotSchema,
  variantIndex: number,
  archetype?: Archetype | null,
): string {
  const typed = isTyped(schema);
  const fillRule = archetype?.steps && typed
    ? "Use the slide types in\nthe order of the archetype, then fill every slot of each type."
    : typed
      ? "Choose a type for\neach slide, then fill every slot of that type."
      : "Fill each\nslot for each slide per the schema.";

  // The description is for the person, not for the model.
  const { description: _look, ...shown } = schema;

  const base = `INPUT TEXT:
${inputText}

TEMPLATE SLOT SCHEMA:
${JSON.stringify(shown, null, 2)}${typed ? slideTypesBlock(schema) : ""}${
    archetype ? archetypeBlock(schema, archetype) : ""
  }${guidanceBlock(schema)}

Decide the slide count within the given min/max range. Base
this on how much content the input text supports. ${fillRule}
Return JSON in this exact shape:

${typed ? typedShape(schema) : ROLE_SHAPE}`;

  if (variantIndex <= 0) return base;

  return `${base}

This is alternative take #${variantIndex + 1}. Enter the same source
text from a different angle than an obvious first reading takes.
Change what you lead with, not only the wording. Do not state a
fact that is not in the input text.`;
}

/** Used only when a slot fails render validation — spec section 9. */
export function buildRetryPrompt(
  slideIndex: number,
  slotName: string,
  targetCharCount: number,
): string {
  return `Your previous output for slide ${slideIndex} was too long
for its box. Target length: ${targetCharCount} characters.
Rewrite this slot only. Keep the same meaning. Return the
updated text for this one slot as plain text, no JSON wrapper.

The slot being rewritten is "${slotName}".`;
}
