/**
 * The cover options (write_cover_options). The model reads them after the slide prompt of
 * src/behaviour/prompts/slides.ts and its own first carousel, so the slot schema and the
 * truthfulness and additions rules of the slide writer apply here too.
 *
 * History: added on 2026-12-21, after the masterclass of the Revibe creator. The creator makes
 * a few covers for one carousel and posts the strongest, because the cover decides if a person
 * swipes at all.
 */

/** The request for the other covers. {type_rule} is COVER_TYPE_RULE for a typed template, else "". */
export const COVER_OPTIONS_PROMPT = `Write {option_count} other versions of slide 1, the cover of the carousel above.
The other slides stay as they are.

Give each version its own angle, in this order:
1. A bold claim that goes against what most people believe.
2. A question or an open loop that the slides answer.
3. A concrete detail from the input text: a number, a name, a place or a short scene.

Rules:
- {type_rule}Write each of these slots: {slot_list}. Follow the guidance and the length of each slot in the schema above.
- Make each version clearly different from the current cover and from the other versions.
- A cover promises only what the slides give. A number on the cover must match the slides.
- In an image slot, write a new art brief that fits the new angle, in the form that its guidance asks for.
- The truthfulness rules and the additions rule above still apply. List the additions of a version in its own "additions".

Return JSON only:
{
  "options": [
    {reply_example}
  ]
}`;

/** The first rule of COVER_OPTIONS_PROMPT in a typed template. */
export const COVER_TYPE_RULE = `Keep slide type "{slide_type}". `;
