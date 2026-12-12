import {
  ARCHETYPE_EXCERPT_CHARS,
  IDEAS_MAX_OUTPUT_TOKENS,
  IDEA_FALLBACK_TITLE_CHARS,
  IDEA_REASON_CHARS,
  IDEA_SUMMARY_CHARS,
  IDEA_TITLE_CHARS,
} from "../behaviour/limits.js";
import { IDEAS_EMPTY_LIST, IDEAS_SYSTEM_PROMPT, IDEA_FIELDS } from "../behaviour/prompts/ideas.js";
import { type Ranges, type Segment, cleanRanges, formatTime } from "../transcripts/parse.js";
import { chatJson } from "./deepseek.js";
import { fillPrompt } from "./fill.js";
import { cleanText } from "./text.js";
import type { Archetype, Idea } from "../types.js";

/**
 * The parts of the idea finder that the find_ideas and refine_idea tools
 * share: the blocks of the prompt, the reading of one idea in a reply, and
 * the call. The texts are in src/behaviour/prompts/ideas.ts.
 */

/** The transcript as numbered segments, with the start time of each one when it has one. */
export function segmentBlock(segments: Segment[]): string {
  return segments
    .map((s, i) => `[${i}]${s.start === null ? "" : ` (${formatTime(s.start)})`} ${s.text}`)
    .join("\n");
}

/** One line for each archetype that the model can suggest. */
export function archetypeList(archetypes: Archetype[]): string {
  return archetypes.length
    ? archetypes
        .map((a) => `- ${a.key}: ${a.name}. ${a.description || a.instruction.slice(0, ARCHETYPE_EXCERPT_CHARS)}`)
        .join("\n")
    : IDEAS_EMPTY_LIST;
}

/** The fields of one idea, with the limits filled in. */
export function ideaFields(): string {
  return fillPrompt(IDEA_FIELDS, {
    title_chars: IDEA_TITLE_CHARS,
    summary_chars: IDEA_SUMMARY_CHARS,
    reason_chars: IDEA_REASON_CHARS,
  });
}

/**
 * Reads one idea of a reply. Returns null when its ranges are not good. An
 * unknown archetype key becomes null.
 */
export function readIdea(o: Record<string, unknown>, segments: Segment[], archetypeKeys: Set<string>): Idea | null {
  let ranges: Ranges;
  try {
    ranges = cleanRanges(o.ranges, segments.length);
  } catch {
    return null;
  }
  const first = segments[ranges[0]![0]]!.text;
  const archetype = typeof o.archetype === "string" && archetypeKeys.has(o.archetype) ? o.archetype : null;
  return {
    title: cleanText(o.title, IDEA_TITLE_CHARS) || cleanText(first, IDEA_FALLBACK_TITLE_CHARS),
    summary: cleanText(o.summary, IDEA_SUMMARY_CHARS),
    ranges,
    archetype,
    // A reason without an archetype means nothing, so it goes.
    archetype_reason: archetype ? cleanText(o.archetype_reason, IDEA_REASON_CHARS) : "",
  };
}

/** Sends one prompt to the idea finder. It calls again once when the reply is not usable. */
export function askIdeaFinder<T>(
  prompt: string,
  parse: (raw: unknown) => T,
  options: { tool: "find_ideas" | "refine_idea"; temperature: number },
): Promise<T> {
  return chatJson(
    [
      { role: "system", content: IDEAS_SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ],
    parse,
    { tool: options.tool, temperature: options.temperature, maxTokens: IDEAS_MAX_OUTPUT_TOKENS },
  );
}
