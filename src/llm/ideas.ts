import { usingMockLLM } from "../config.js";
import { chat } from "./deepseek.js";
import { SchemaViolation, parseJsonLoose } from "./validate.js";
import { type Ranges, type Segment, cleanRanges, formatTime } from "../transcripts/parse.js";
import type { Archetype, Idea } from "../types.js";

/**
 * Finds the separate ideas in a transcript, and refines one idea with a note.
 * The model names each idea by ranges of numbered segments. It does not copy
 * text, so the text and the timestamps of an idea come from the transcript.
 */

export const MAX_IDEAS = 10;
/** The longest transcript that the idea finder accepts, in characters. */
export const MAX_SOURCE_CHARS = 200_000;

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

function segmentBlock(segments: Segment[]): string {
  return segments
    .map((s, i) => `[${i}]${s.start === null ? "" : ` (${formatTime(s.start)})`} ${s.text}`)
    .join("\n");
}

function archetypeList(archetypes: Archetype[]): string {
  return archetypes.length
    ? archetypes.map((a) => `- ${a.key}: ${a.name}. ${a.description || a.instruction.slice(0, 160)}`).join("\n")
    : "(none)";
}

const IDEA_FIELDS = `- "title": a short name for the idea, at most 80 characters.
- "summary": one sentence that says the idea, at most 200 characters.
- "ranges": the segments that carry the idea, as a list of
  [first, last] segment numbers, both included. Use one range
  when the idea is in one place. Add a range only for a part
  that is far away.
- "archetype": the key of the narrative archetype that suits the
  idea best, or null when none suits it.
- "archetype_reason": one sentence, at most 160 characters, that
  says why this archetype suits this idea. Name what in the idea
  fits the archetype. Give "" when "archetype" is null.`;

export function buildIdeasPrompt(segments: Segment[], maxIdeas: number, archetypes: Archetype[]): string {
  return `TRANSCRIPT SEGMENTS:
${segmentBlock(segments)}

Find at most ${maxIdeas} separate ideas in the transcript. Find fewer when
it holds fewer strong ideas. Keep the order of the transcript.

For each idea, give:
${IDEA_FIELDS}

NARRATIVE ARCHETYPES:
${archetypeList(archetypes)}

Return JSON in this exact shape:
{"ideas": [{"title": "...", "summary": "...", "ranges": [[0, 4]], "archetype": "key or null", "archetype_reason": "..."}]}`;
}

export function buildRefinePrompt(
  segments: Segment[],
  idea: { title: string; summary: string; ranges: Ranges },
  others: Ranges[],
  note: string,
  archetypes: Archetype[],
): string {
  return `TRANSCRIPT SEGMENTS:
${segmentBlock(segments)}

ONE IDEA FROM THIS TRANSCRIPT:
${JSON.stringify(idea)}

THE RANGES OF THE OTHER IDEAS:
${others.length ? others.map((r) => JSON.stringify(r)).join("\n") : "(none)"}

The editor wants this change to the idea:
${note}

Change the idea to do what the editor asks. Keep what the editor
did not ask to change. Try not to use the segments of the other ideas.

Give the idea with these fields:
${IDEA_FIELDS}

NARRATIVE ARCHETYPES:
${archetypeList(archetypes)}

Return JSON in this exact shape:
{"title": "...", "summary": "...", "ranges": [[0, 4]], "archetype": "key or null", "archetype_reason": "..."}`;
}

const clean = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

function parseOne(o: Record<string, unknown>, segments: Segment[], keys: Set<string>): Idea | null {
  let ranges: Ranges;
  try {
    ranges = cleanRanges(o.ranges, segments.length);
  } catch {
    return null;
  }
  const first = segments[ranges[0]![0]]!.text;
  const archetype = typeof o.archetype === "string" && keys.has(o.archetype) ? o.archetype : null;
  return {
    title: clean(o.title, 80) || clean(first, 60),
    summary: clean(o.summary, 200),
    ranges,
    archetype,
    // A reason without an archetype means nothing, so it goes.
    archetype_reason: archetype ? clean(o.archetype_reason, 160) : "",
  };
}

/**
 * Checks the reply of the idea finder. It drops an idea with bad ranges and
 * sets an unknown archetype key to null. It refuses a reply with no ideas.
 */
export function parseIdeas(raw: unknown, maxIdeas: number, archetypeKeys: string[], segments: Segment[]): Idea[] {
  const list = (raw as { ideas?: unknown })?.ideas;
  if (!Array.isArray(list)) throw new SchemaViolation(`the reply has no "ideas" array`);
  const keys = new Set(archetypeKeys);
  const ideas = list
    .slice(0, maxIdeas)
    .map((o) => parseOne((o ?? {}) as Record<string, unknown>, segments, keys))
    .filter((i): i is Idea => i !== null);
  if (ideas.length === 0) throw new SchemaViolation("the reply has no idea with good segment ranges");
  return ideas;
}

/** Checks the reply of a refine call. */
export function parseRefined(raw: unknown, archetypeKeys: string[], segments: Segment[]): Idea {
  const idea = parseOne((raw ?? {}) as Record<string, unknown>, segments, new Set(archetypeKeys));
  if (!idea) throw new SchemaViolation("the reply has no good segment ranges");
  return idea;
}

/**
 * Offline stand-in for the idea finder. It cuts the segments into groups of
 * about the same size, in order.
 */
export function findIdeasMock(segments: Segment[], maxIdeas: number, archetypes: Archetype[] = []): Idea[] {
  const n = Math.max(1, Math.min(maxIdeas, segments.length));
  const ideas: Idea[] = [];
  for (let k = 0; k < n; k++) {
    const a = Math.round((k * segments.length) / n);
    const b = Math.round(((k + 1) * segments.length) / n) - 1;
    const first = segments[a]!.text.split(/(?<=[.!?])\s+/)[0] ?? segments[a]!.text;
    // The mock suggests the archetypes in turn, so that the review screen has suggestions to show.
    const a1 = archetypes.length ? archetypes[k % archetypes.length]! : null;
    ideas.push({
      title: clean(first, 60),
      summary: clean(first, 200),
      ranges: [[a, b]],
      archetype: a1 ? a1.key : null,
      archetype_reason: a1 ? `Mock reason: ${a1.name} is next in the list.` : "",
    });
  }
  return ideas;
}

/** Offline stand-in for a refine call. "shorter" drops a segment and "longer" adds one. */
export function refineMock(
  segments: Segment[],
  idea: { title: string; ranges: Ranges; archetype: string | null; suggested_reason?: string },
  note: string,
): Idea {
  const ranges = idea.ranges.map((r) => [...r] as [number, number]);
  const last = ranges[ranges.length - 1]!;
  if (/short/i.test(note) && last[1] > last[0]) last[1]--;
  if (/long/i.test(note) && last[1] < segments.length - 1) last[1]++;
  return {
    title: idea.title,
    summary: clean(`Refined: ${note}`, 200),
    ranges,
    archetype: idea.archetype,
    archetype_reason: idea.archetype ? idea.suggested_reason || "" : "",
  };
}

async function ask<T>(prompt: string, parse: (raw: unknown) => T, tag: string): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reply = await chat(
        [
          { role: "system", content: IDEAS_SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
        true,
        4000,
      );
      return parse(parseJsonLoose(reply));
    } catch (err) {
      lastError = err;
      if (!(err instanceof SchemaViolation)) break;
      console.warn(`[${tag}] unusable reply on attempt ${attempt + 1}: ${(err as Error).message}`);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/** Finds the ideas in a transcript. It retries once when the reply is not usable. */
export function findIdeas(segments: Segment[], maxIdeas: number, archetypes: Archetype[]): Promise<Idea[]> {
  if (usingMockLLM) return Promise.resolve(findIdeasMock(segments, maxIdeas, archetypes));
  const keys = archetypes.map((a) => a.key);
  return ask(buildIdeasPrompt(segments, maxIdeas, archetypes), (raw) => parseIdeas(raw, maxIdeas, keys, segments), "ideas");
}

/** Changes one idea as the note asks. */
export function refineIdea(
  segments: Segment[],
  idea: { title: string; summary: string; ranges: Ranges; archetype: string | null; suggested_reason?: string },
  others: Ranges[],
  note: string,
  archetypes: Archetype[],
): Promise<Idea> {
  if (usingMockLLM) return Promise.resolve(refineMock(segments, idea, note));
  const keys = archetypes.map((a) => a.key);
  return ask(
    buildRefinePrompt(segments, { title: idea.title, summary: idea.summary, ranges: idea.ranges }, others, note, archetypes),
    (raw) => parseRefined(raw, keys, segments),
    "refine",
  );
}
