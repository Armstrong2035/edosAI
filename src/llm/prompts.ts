import type { SlotSchema } from "../types.js";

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
 * Built per call. `variantIndex` adds a short angle nudge, so independent
 * samples diverge instead of returning near-duplicates.
 */
export function buildUserPrompt(
  inputText: string,
  schema: SlotSchema,
  variantIndex: number,
): string {
  const base = `INPUT TEXT:
${inputText}

TEMPLATE SLOT SCHEMA:
${JSON.stringify(schema, null, 2)}${guidanceBlock(schema)}

Decide the slide count within the given min/max range. Base
this on how much content the input text supports. Fill each
slot for each slide per the schema. Return JSON in this exact
shape:

{
  "slide_count": <int>,
  "slides": [
    { "slide_index": 1, "hook": "...", ... },
    { "slide_index": 2, "body": "...", ... }
  ]
}`;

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
