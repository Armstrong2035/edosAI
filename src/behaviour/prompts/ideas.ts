/**
 * The prompts of the idea finder (DeepSeek). It finds the separate ideas in a
 * transcript, and it refines one idea with a note from the editor.
 *
 * The model names each idea by ranges of numbered segments. It does not copy
 * text, so the text and the timestamps of an idea come from the transcript.
 * src/llm/ideaParts.ts fills in the {names}.
 */

export const IDEAS_SYSTEM_PROMPT = `You are a content editor. You read the transcript of a talk
and find the separate ideas in it. Each idea must be strong
enough to carry one social media carousel on its own.

Rules:
- An idea is one claim, lesson, story or argument. Two ideas
  must not cover the same point.
- Skip greetings, announcements, sponsor reads and housekeeping.
- Name the parts of an idea by segment numbers only. Do not copy
  the text.
- Return valid JSON only. No text outside the JSON object.`;

/** The fields of one idea. The {names} are the limits in limits.ts. */
export const IDEA_FIELDS = `- "title": a short name for the idea, at most {title_chars} characters.
- "summary": one sentence that says the idea, at most {summary_chars} characters.
- "ranges": the segments that carry the idea, as a list of
  [first, last] segment numbers, both included. Use one range
  when the idea is in one place. Add a range only for a part
  that is far away.
- "archetype": the key of the narrative archetype that suits the
  idea best, or null when none suits it.
- "archetype_reason": one sentence, at most {reason_chars} characters, that
  says why this archetype suits this idea. Name what in the idea
  fits the archetype. Give "" when "archetype" is null.`;

export const FIND_IDEAS_PROMPT = `TRANSCRIPT SEGMENTS:
{segments}

Find at most {max_ideas} separate ideas in the transcript. Find fewer when
it holds fewer strong ideas. Keep the order of the transcript.

For each idea, give:
{idea_fields}

NARRATIVE ARCHETYPES:
{archetypes}

Return JSON in this exact shape:
{"ideas": [{"title": "...", "summary": "...", "ranges": [[0, 4]], "archetype": "key or null", "archetype_reason": "..."}]}`;

export const REFINE_IDEA_PROMPT = `TRANSCRIPT SEGMENTS:
{segments}

ONE IDEA FROM THIS TRANSCRIPT:
{idea}

THE RANGES OF THE OTHER IDEAS:
{other_ranges}

The editor wants this change to the idea:
{note}

Change the idea to do what the editor asks. Keep what the editor
did not ask to change. Try not to use the segments of the other ideas.

Give the idea with these fields:
{idea_fields}

NARRATIVE ARCHETYPES:
{archetypes}

Return JSON in this exact shape:
{"title": "...", "summary": "...", "ranges": [[0, 4]], "archetype": "key or null", "archetype_reason": "..."}`;

/** Takes the place of an empty list of archetypes or of other ranges. */
export const IDEAS_EMPTY_LIST = "(none)";
