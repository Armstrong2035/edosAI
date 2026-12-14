import type { CarouselStudyReport, RankedSocialPost } from "../../types.js";

/** Offline mock synthesis for `write_carousel_study`. */
export function writeStudyMock(studyTitle: string, posts: RankedSocialPost[]): CarouselStudyReport {
  const top = posts[0];
  const topExample = top
    ? `@${top.authorHandle} — "${top.title.slice(0, 55)}" (${top.outlierMultiplier.toFixed(1)}x baseline)`
    : "@creator — contrarian distinction hook";

  return {
    headline: `${studyTitle}: sharp two-concept distinctions and 6-slide proof arcs led saves and shares.`,
    executive_summary: [
      `Across ${posts.length} scanned post(s), carousels that opened with a direct conceptual distinction outperformed creator baselines far more consistently than general encouragement or announcements.`,
      "Top outliers kept slide 1 under ten words, developed one proof or scripture lens per middle slide, and closed with an actionable reflection worth bookmarking.",
    ].join("\n\n"),
    hook_patterns: [
      {
        name: "Conceptual Distinction",
        formula: "[Familiar word] is not [common assumption].",
        why_it_works: "Creates immediate cognitive friction in eight words so readers swipe to test the claim.",
        examples: [topExample],
      },
      {
        name: "Textual Reframe",
        formula: "The overlooked meaning of [familiar phrase] changes [outcome].",
        why_it_works: "Promises fresh insight inside something the audience already values.",
        examples: posts.slice(1, 3).map((p) => `@${p.authorHandle} — "${p.title.slice(0, 50)}"`),
      },
    ],
    pacing_and_structure: {
      ideal_slide_range: [5, 7],
      density_rule: "6 to 10 words on slide 1, 18 to 32 words per middle slide, and one short closing prompt.",
      progression_patterns: [
        "Slide 1 tension claim -> Slide 2 definition -> Slides 3-5 single proof per frame -> Final slide reflection.",
      ],
      cta_patterns: [
        "Save-oriented summary line rather than generic 'follow for more'.",
      ],
    },
    visual_principles: [
      "Strong figure-ground contrast with one dominant serif or bold sans focal block per frame.",
      "Consistent outer margins and uncrowded middle slides keep swipe completion high.",
    ],
    topic_and_angle_signals: [
      "Clarifying misunderstood spiritual habits (prayer, forgiveness, rest) outperforms broad topical summaries.",
      "High-performing YouTube teaching hooks around key biblical terms translate cleanly into 6-slide word studies.",
    ],
    proposed_archetypes: [
      {
        name: "Sharp Distinction",
        description: "Separates two often-confused ideas and proves why the difference matters.",
        instruction: [
          "Open slide 1 with a short, flat claim contrasting what the concept is NOT versus what it IS.",
          "Use the next slide to state the stakes of confusing the two.",
          "Give one middle slide each to the core proof, example or passage.",
          "Close with one practical diagnostic question the reader can save.",
        ].join(" "),
        min_slides: 5,
        max_slides: 7,
      },
      {
        name: "Key Term Unpacked",
        description: "Takes one familiar phrase, reveals its deeper meaning, and applies it.",
        instruction: [
          "Open slide 1 by naming the familiar term and signaling what readers miss in it.",
          "Dedicate the early middle slides to unpacking the source text or definition.",
          "Use the late middle slides to show what changes in practice.",
          "Land the last slide with a concise takeaway statement.",
        ].join(" "),
        min_slides: 5,
        max_slides: 8,
      },
    ],
  };
}
