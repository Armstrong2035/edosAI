import { ARC_IDEA_CHARS, ARC_TITLE_CHARS } from "../../behaviour/limits.js";
import { cleanText } from "../../llm/text.js";
import type { Segment } from "../../transcripts/parse.js";
import type { Arc, TranscriptSection } from "../../types.js";

/** The mock makes one arc for about this many segments. */
const SEGMENTS_PER_MOCK_ARC = 8;

/**
 * Offline stand-in for the arc finder. It maps the whole transcript as one
 * teaching section, and it cuts the segments into arcs of about the same
 * size, in order. npm run eval -- --tool find_arcs --mock scores it as a floor.
 */
export function findArcsMock(segments: Segment[]): { sections: TranscriptSection[]; arcs: Arc[] } {
  const n = Math.max(1, Math.ceil(segments.length / SEGMENTS_PER_MOCK_ARC));
  const arcs: Arc[] = [];
  for (let k = 0; k < n; k++) {
    const a = Math.round((k * segments.length) / n);
    const b = Math.round(((k + 1) * segments.length) / n) - 1;
    const first = segments[a]!.text.split(/(?<=[.!?])\s+/)[0] ?? segments[a]!.text;
    arcs.push({
      title: cleanText(first, ARC_TITLE_CHARS),
      central_idea: cleanText(first, ARC_IDEA_CHARS),
      primary: [[a, b]],
      context: [],
    });
  }
  return {
    sections: [{ first: 0, last: segments.length - 1, teaching: true, label: "Mock: the whole transcript" }],
    arcs,
  };
}
