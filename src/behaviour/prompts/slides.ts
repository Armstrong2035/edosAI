/**
 * The prompts of the slide writer (DeepSeek). It writes the slides of one
 * variant, and it rewrites a slot that overflows its box.
 *
 * src/llm/slidePrompt.ts fills in the {names}.
 */

/**
 * Fixed across every template — spec section 9, with slide-writing craft added.
 *
 * History: until 2026-12-15 the rule was "Do not state a fact that is not in
 * the input text." The writer broke it anyway: in runs 17 to 20 it quoted
 * Matthew 16:3 from memory, gave "Matthew 16:26" for a line that the speaker
 * did not tie to a verse, and invented a wrong belief for each myth_truth
 * slide. The user decided that such additions are allowed, on one condition:
 * Edos shows each one. So the writer now lists them in "additions", and a
 * check in code (src/llm/additions.ts) marks a quotation or a
 * Bible reference that is not in the input text and that the writer did not
 * list.
 */
export const SLIDES_SYSTEM_PROMPT = `You are a content editor. You take one input text and turn it
into slide content for a fixed carousel template.

Rules:
- Do not invent new sections. Fill only the slots given to you.
- Stay near the soft character limit for each slot. Going over
  is allowed only if the text cannot be cut without losing
  meaning.
- Prefer what the input text says. You may choose the angle,
  the order, and the emphasis. Choosing an angle is your job.
  Paraphrasing the text in order is not.
- You may add something that the input text does not say, such
  as a verse that the speaker named but did not read, or a
  belief that the speaker's point answers. List every addition
  in "additions", with the slide, the slot and a short note.
  Never present an addition as the speaker's own words. When
  you add nothing, "additions" is an empty list.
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
  carries the same meaning.
- Sound like the speaker, not like an AI summary:
  * Pull the speaker's distinctive words, concrete images,
    metaphors, and memorable turns of phrase into the slides,
    then tighten and simplify the sentence around them.
  * Do not copy long spoken sentences word for word — trim
    filler and shorten the grammar so each slide reads cleanly
    in 2–3 seconds.
  * Never flatten the speaker's words into generic AI clichés
    ("unlock", "delve", "navigate", "resonate", "elevate",
    "transformative", "game-changer", "shift your mindset",
    "embrace the journey", or "it's not just X, it's Y")
    unless the speaker literally used that exact phrase.`;

/**
 * Built per call. {slide_types_block}, {archetype_block}, {guidance_block}
 * and {writing_style_block} are empty when they do not apply.
 */
export const SLIDES_USER_PROMPT = `INPUT TEXT:
{input_text}

TEMPLATE SLOT SCHEMA:
{slot_schema}{slide_types_block}{archetype_block}{guidance_block}{writing_style_block}{feel_block}

Decide the slide count within the given min/max range. Base
this on how much content the input text supports. {fill_rule}
Return JSON in this exact shape:

{reply_shape}`;

/** The {fill_rule} when an archetype locks the order of the slide types. */
export const SLIDES_FILL_RULE_LOCKED = `Use the slide types in
the order of the archetype, then fill every slot of each type.`;

/** The {fill_rule} for a typed template. */
export const SLIDES_FILL_RULE_TYPED = `Choose a type for
each slide, then fill every slot of that type.`;

/** The {fill_rule} for a template with slide roles. */
export const SLIDES_FILL_RULE_ROLES = `Fill each
slot for each slide per the schema.`;

/**
 * Lists the slide types of a typed template, with the slots and the limits of
 * each one. The model picks one type per slide and fills only those slots.
 */
export const SLIDES_TYPES_BLOCK = `

SLIDE TYPES:
Give every slide a "type" from this list. Fill every slot of that type, and
no other slot. The types are listed in their usual order.
{type_lines}`;

/**
 * The narrative archetype the person picked: its instruction and the slide
 * count.
 */
export const SLIDES_ARCHETYPE_BLOCK = `

NARRATIVE ARCHETYPE: {name}
The person who started this run picked this narrative. Follow it. When it
names a kind of slide, use the slide type or the slot that does that job.
{instruction}
The set has {slide_count} slides.`;

/** Added to the archetype block when the archetype locks an order of slide types. */
export const SLIDES_LOCKED_ORDER_BLOCK = `
Use the slide types in exactly this order. Where a step allows a range,
choose the count from how much the input text supports.
{steps}`;

/** Renders the per-slot guidance that a template author wrote in schema.json. */
export const SLIDES_GUIDANCE_BLOCK = `

SLOT GUIDANCE:
This template asks for a specific job from each slot. Follow it.
{guidance_lines}`;

/**
 * The voice and tone instructions for the slide writer: built from a preset
 * tone or custom workspace tone, plus optional brand context and fine-tuning
 * rules. Slot limits and truthfulness rules above still come first.
 */
export const SLIDES_WRITING_STYLE_BLOCK = `

WRITING STYLE:
Match this voice, tone, and reading level closely. If the input text is dense,
formal, or wordy, actively simplify the sentence structure while keeping the
speaker's own vivid words and key phrases. Slot limits and truthfulness rules
above still come first.
{writing_style}`;

/**
 * The feel that the person asked for: one sentence about how the carousel must
 * feel, such as "calm and hopeful" or "hard to scroll past". Added 2026-12-21,
 * after the Revibe creator's lesson: give the AI the goal, not the camera settings.
 */
export const SLIDES_FEEL_BLOCK = `

FEEL:
The person wants this carousel to feel like this: {feel}
Let the feel shape the hook, the word choice and every art brief (the light,
the colours, the setting and the expressions). Never name the feel in a slide.
Slot limits and truthfulness rules above still come first.`;

/** The {reply_shape} for a template with slide roles. */
export const SLIDES_ROLE_REPLY_SHAPE = `{
  "slide_count": <int>,
  "slides": [
    { "slide_index": 1, "hook": "...", ... },
    { "slide_index": 2, "body": "...", ... }
  ],
  "additions": [
    { "slide_index": 2, "slot": "body", "note": "What you added that the input text does not say" }
  ]
}`;

/** The {reply_shape} for a typed template, with examples from its own first types. */
export const SLIDES_TYPED_REPLY_SHAPE = `{
  "slide_count": <int>,
  "slides": [
{examples},
    ...
  ],
  "additions": [
    { "slide_index": 2, "slot": "...", "note": "What you added that the input text does not say" }
  ]
}`;

/**
 * Added for every variant after the first, so independent samples diverge
 * instead of returning near-duplicates.
 *
 * History: until 2026-12-15 it ended with "Do not state a fact that is not in
 * the input text." The additions rule of SLIDES_SYSTEM_PROMPT replaced it.
 */
export const SLIDES_VARIANT_ANGLE = `

This is alternative take #{take}. Enter the same source
text from a different angle than an obvious first reading takes.
Change what you lead with, not only the wording. List each
addition in "additions", as for the first take.`;

/** Used only when a slot fails render validation — spec section 9. */
export const REWRITE_SLOT_PROMPT = `Your previous output for slide {slide_index} was too long
for its box. Target length: {target_chars} characters.
Rewrite this slot only. Keep the same meaning. Return the
updated text for this one slot as plain text, no JSON wrapper.

The slot being rewritten is "{slot_name}".`;
