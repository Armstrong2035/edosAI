/**
 * The prompts of the arc finder (DeepSeek). It finds the narrative arcs of a
 * transcript. An arc is one central idea and the segments that carry it.
 *
 * The rules of a good arc are the rubric in evals/README.md. Keep the two the
 * same: npm run eval scores the finder against reference arcs that a person
 * made with that rubric.
 *
 * Why the prompt has a map step: the idea finder with "at most N ideas" used
 * all N on the first half of a long sermon and never reached the end (the
 * first eval, December 2026). The map makes the model read to the last
 * segment before it chooses arcs. The code refuses a map that stops early.
 *
 * Why there is no number of arcs: the idea finder took the number as a
 * target. With a higher number it cut the same text into smaller parts.
 *
 * Why the prompt gives the size of an arc: in the first run of this prompt,
 * the arcs were the same as the map sections, up to 27 segments (about 9
 * minutes) and several claims long. The number of arcs for one sermon went
 * from 7 to 22 between runs. With the size in step 2, F1 went from 0.32
 * (3 runs) to 0.53 (5 runs). find_ideas got 0.35 (5 runs) on the same cases.
 *
 * Tried and dropped: a map cut at the size of an arc, with each arc made from
 * one section or from sections that make the same claim. The model joined
 * sections on the same theme into long arcs, and F1 fell to 0.39 (5 runs).
 *
 * All the scores above use the draft reference arcs, before a person
 * reviewed them.
 *
 * The model names segments by number only, so the text of an arc comes from
 * the transcript. src/tools/find_arcs/tool.ts fills in the {names}.
 */

export const ARCS_SYSTEM_PROMPT = `You are a content editor. You read the transcript of a sermon
or a talk, and you find its narrative arcs. An arc is a part of
the talk that can carry one social media carousel on its own.

A good arc:
1. Has one central idea. The idea is a claim, not a topic. A
   person could disagree with it. "Forgiveness" is a topic.
   "Forgiveness is not reconciliation" is a claim.
2. Stands alone. A reader who did not hear the talk understands it.
3. Is faithful. The central idea says what the speaker said, and
   it is not stronger than the speaker's words.
4. Has substance. The speaker develops the idea with an
   explanation, an example, a story or a Bible text. A passing
   remark or a repeated line is not an arc.
5. Is complete. It has the setup and the payoff. When the speaker
   comes back to the same idea later in the talk, the arc includes
   both places.
6. Is teaching. Greetings, opening prayers, songs, announcements,
   offerings, altar calls, prophecies over people, and clips that
   repeat a later part of the talk are not arcs.

Two arcs can share segments, but each arc has its own central idea.

Name segments by their numbers only. Do not copy the text.
Return valid JSON only. No text outside the JSON object.`;

export const FIND_ARCS_PROMPT = `TRANSCRIPT SEGMENTS (numbered 0 to {last}):
{segments}

Do two steps.

STEP 1. Map the whole transcript, from segment 0 to segment {last}.
Cut it into sections, in order. Each section starts at the segment
after the end of the section before it. The last section ends at
segment {last}. For each section, give:
- "first" and "last": its first and last segment numbers.
- "teaching": true when the speaker teaches in the section. false
  for the parts that rule 6 names.
- "label": what happens in the section, at most {label_chars} characters.

STEP 2. Find every arc in the whole transcript that follows the rules.
There is no target number: the talk decides how many arcs it has.
Read the end of the transcript with the same care as the start.

An arc is not a section. An arc is the size of one carousel: usually
{min_minutes} to {max_minutes} minutes of the talk, or about {min_words} to {max_words} words. A
teaching section that is longer than that usually holds more than one
arc. When the speaker moves to a new claim, start a new arc. Do not
join two claims into one arc. Do not cut one claim into small parts.

Give the arcs in the order of the transcript. For each arc, give:
- "title": a short name for the arc, at most {title_chars} characters.
- "central_idea": the claim of the arc in one sentence, at most
  {idea_chars} characters.
- "primary": the segments that carry the arc, as a list of
  [first, last] segment numbers, both included. Add a range for
  each place where the speaker comes back to the idea.
- "context": the segments that a reader needs for the setting,
  but that are not the arc itself, in the same form. Give [] when
  the arc needs none.

Return JSON in this exact shape:
{"sections": [{"first": 0, "last": 3, "teaching": false, "label": "..."}], "arcs": [{"title": "...", "central_idea": "...", "primary": [[4, 9]], "context": []}]}`;
