import { IDEA_SUMMARY_CHARS } from "../../behaviour/limits.js";
import { cleanText } from "../../llm/text.js";
import type { Ranges, Segment } from "../../transcripts/parse.js";
import type { Idea } from "../../types.js";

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
    summary: cleanText(`Refined: ${note}`, IDEA_SUMMARY_CHARS),
    ranges,
    archetype: idea.archetype,
    archetype_reason: idea.archetype ? idea.suggested_reason || "" : "",
  };
}
