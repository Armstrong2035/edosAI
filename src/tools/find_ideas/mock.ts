import { IDEA_FALLBACK_TITLE_CHARS, IDEA_SUMMARY_CHARS } from "../../behaviour/limits.js";
import { cleanText } from "../../llm/text.js";
import type { Segment } from "../../transcripts/parse.js";
import type { Archetype, Idea } from "../../types.js";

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
      title: cleanText(first, IDEA_FALLBACK_TITLE_CHARS),
      summary: cleanText(first, IDEA_SUMMARY_CHARS),
      ranges: [[a, b]],
      archetype: a1 ? a1.key : null,
      archetype_reason: a1 ? `Mock reason: ${a1.name} is next in the list.` : "",
    });
  }
  return ideas;
}
