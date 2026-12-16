import type { CarouselStudyReport, IntelPostRecord, IntelStudyConfig, WritingStyle } from "../types.js";
import { formatMetricsSummary } from "./ranking.js";
import { writingStyleText } from "./writingStyle.js";

/** The writing style section: each rule with its evidence, or why there is none. */
function writingStyleSection(style: WritingStyle | null, problem: string | null): string[] {
  const lines = ["## Writing Style", ""];
  if (!style) return [...lines, problem ?? "No writing style.", ""];
  lines.push(
    `From ${style.post_count} top posts by ${style.creator_count} creators. Each rule shows how many posts and creators share it.`,
    "",
    ...style.rules.map((r) => `- **${r.kind}:** ${r.text} _(${r.posts} posts, ${r.creators} creators)_`),
    "",
    "**As a brand keeps it:**",
    "",
    "```",
    writingStyleText(style),
    "```",
    "",
  );
  return lines;
}

/** Renders a finished Carousel Intelligence Study as shareable Markdown. */
export function renderStudyMarkdown(input: {
  title: string;
  createdAt: string;
  config: IntelStudyConfig;
  report: CarouselStudyReport;
  posts: IntelPostRecord[];
  writingStyle: WritingStyle | null;
  writingStyleError: string | null;
}): string {
  const { title, createdAt, config, report, posts } = input;
  const analyzed = posts.filter((p) => p.analysis !== null);
  const lines: string[] = [
    `# ${title}`,
    "",
    `> **Headline:** ${report.headline}`,
    "",
    `- **Generated:** ${createdAt}`,
    `- **Platforms:** ${config.platforms.join(", ")}`,
    `- **Ranked posts:** ${posts.length} (${analyzed.length} visually/deeply deconstructed)`,
    "",
    "## Executive Summary",
    "",
    report.executive_summary,
    "",
    "## Winning Hook Formulas",
    "",
    ...report.hook_patterns.flatMap((h) => [
      `### ${h.name}`,
      `- **Formula:** \`${h.formula}\``,
      `- **Why it works:** ${h.why_it_works}`,
      ...(h.examples.length ? [`- **Examples:** ${h.examples.join(" · ")}`] : []),
      "",
    ]),
    "## Pacing & Structure",
    "",
    `- **Ideal slide range:** ${report.pacing_and_structure.ideal_slide_range[0]}–${report.pacing_and_structure.ideal_slide_range[1]} slides`,
    `- **Word-density rule:** ${report.pacing_and_structure.density_rule}`,
    "",
    "**Progression patterns:**",
    ...report.pacing_and_structure.progression_patterns.map((p) => `- ${p}`),
    "",
    "**Closing / CTA patterns:**",
    ...report.pacing_and_structure.cta_patterns.map((c) => `- ${c}`),
    "",
    ...writingStyleSection(input.writingStyle, input.writingStyleError),
    "## Visual Principles",
    "",
    ...report.visual_principles.map((v) => `- ${v}`),
    "",
    "## Cross-Platform Topic & Angle Signals",
    "",
    ...report.topic_and_angle_signals.map((t) => `- ${t}`),
    "",
    "## Proposed Edos Narrative Archetypes",
    "",
    ...report.proposed_archetypes.flatMap((a) => [
      `### ${a.name} (${a.min_slides}–${a.max_slides} slides)`,
      `_${a.description}_`,
      "",
      a.instruction,
      "",
    ]),
    "## Top Outlier Posts",
    "",
    "| # | Platform | Creator | Outlier | Metrics | Opening / Title |",
    "|---|---|---|---|---|---|",
    ...posts.slice(0, 20).map((p, idx) => {
      const cleanTitle = (p.analysis?.hook_text || p.title).replace(/\|/g, "\\|").replace(/\s+/g, " ").slice(0, 80);
      return `| ${idx + 1} | ${p.platform} (${p.kind}) | @${p.author_handle} | ${p.outlier_reason} | ${formatMetricsSummary(p.metrics)} | [${cleanTitle}](${p.url}) |`;
    }),
    "",
  ];

  if (analyzed.length > 0) {
    lines.push("## Deep Deconstructions", "");
    for (const p of analyzed) {
      const a = p.analysis!;
      lines.push(
        `### @${p.author_handle} (${p.platform} · ${p.outlier_reason})`,
        `- **Link:** ${p.url}`,
        `- **Metrics:** ${formatMetricsSummary(p.metrics)}`,
        `- **Hook:** "${a.hook_text}"`,
        `- **Hook mechanism:** ${a.hook_mechanism}`,
        `- **Narrative arc:** ${a.narrative_arc}`,
        `- **Visual style:** ${a.visual_style}`,
        `- **CTA:** ${a.cta_mechanism}`,
        `- **Why it performed:** ${a.why_it_performed}`,
        "",
      );
    }
  }

  return lines.join("\n");
}
