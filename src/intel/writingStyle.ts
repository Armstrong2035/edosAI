import type { WritingStyle, WritingStyleKind } from "../types.js";

/**
 * The writing style of a report as text that a brand keeps. The slide writer
 * reads this text, and a person can edit it on the Brands screen. The
 * evidence of each rule stays in the report.
 */

const KIND_LABEL: Record<WritingStyleKind, string> = {
  hook: "First slide",
  story: "Story",
  words: "Wording",
  ending: "Last slide",
};

const KIND_ORDER: WritingStyleKind[] = ["hook", "story", "words", "ending"];

/** A count as text: "8", or "6 to 9" for a range of the lower and the upper quartile. */
function spread([low, median, high]: [number, number, number]): string {
  return low === high ? `${median}` : `${low} to ${high} (median ${median})`;
}

export function writingStyleText(style: WritingStyle): string {
  const lines: string[] = [];
  for (const kind of KIND_ORDER) {
    for (const rule of style.rules.filter((r) => r.kind === kind)) lines.push(`- ${KIND_LABEL[kind]}: ${rule.text}`);
  }
  const stats = style.stats;
  if (stats) {
    lines.push(`- Slides in a post: ${spread(stats.slides)}.`);
    lines.push(`- Words on the first slide: about ${stats.first_slide_words}.`);
    lines.push(`- Words on a middle slide: ${spread(stats.middle_slide_words)}.`);
    if (stats.last_slide_words !== null) lines.push(`- Words on the last slide: about ${stats.last_slide_words}.`);
  }
  return lines.join("\n");
}
