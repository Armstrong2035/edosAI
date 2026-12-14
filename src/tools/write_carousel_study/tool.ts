import { config, usingMockLLM } from "../../config.js";
import { CAROUSEL_STUDY_SYSTEM_PROMPT, CAROUSEL_STUDY_USER_PROMPT } from "../../behaviour/prompts/intel.js";
import { chatJson } from "../../llm/deepseek.js";
import { fillPrompt } from "../../llm/fill.js";
import { SchemaViolation } from "../../llm/json.js";
import { cleanText } from "../../llm/text.js";
import { failure, messageOf, type Failure } from "../contract.js";
import type {
  CarouselDeconstruction,
  CarouselStudyReport,
  HookPattern,
  ProposedArchetype,
  RankedSocialPost,
} from "../../types.js";
import { writeStudyMock } from "./mock.js";

/**
 * write_carousel_study: synthesizes a ranked multi-platform cohort and its
 * visually deconstructed top outliers into an actionable Carousel Study plus
 * ready-to-save Edos Narrative Archetypes.
 */

export interface AnalyzedOutlierInput {
  post: RankedSocialPost;
  analysis: CarouselDeconstruction;
}

export interface Input {
  studyTitle: string;
  posts: RankedSocialPost[];
  deconstructed: AnalyzedOutlierInput[];
  mock?: boolean;
}

export type Output =
  | { ok: true; report: CarouselStudyReport }
  | Failure<"bad_reply" | "failed">;

function formatMetrics(p: RankedSocialPost): string {
  const parts: string[] = [];
  if (p.metrics.views !== null) parts.push(`${p.metrics.views.toLocaleString("en-US")} views`);
  parts.push(`${p.metrics.likes.toLocaleString("en-US")} likes`);
  parts.push(`${p.metrics.comments.toLocaleString("en-US")} comments`);
  if (p.metrics.shares !== null) parts.push(`${p.metrics.shares.toLocaleString("en-US")} shares`);
  if (p.metrics.saves !== null) parts.push(`${p.metrics.saves.toLocaleString("en-US")} saves`);
  return parts.join(", ");
}

function buildCohortOverview(posts: RankedSocialPost[]): string {
  const byPlatform = new Map<string, number>();
  for (const p of posts) {
    const key = `${p.platform} (${p.kind})`;
    byPlatform.set(key, (byPlatform.get(key) ?? 0) + 1);
  }
  const counts = [...byPlatform.entries()].map(([k, n]) => `${k}: ${n}`).join(" | ");
  return `Total ranked posts: ${posts.length} (${counts})`;
}

function buildDeconstructedBlock(items: AnalyzedOutlierInput[]): string {
  if (items.length === 0) return "(none)";
  return items
    .map(({ post, analysis }, idx) => {
      const slides = analysis.slides
        .map((s) => `  [${s.slide_index} · ${s.role} · ${s.word_count}w] ${s.extracted_text}`)
        .join("\n");
      return [
        `${idx + 1}. [${post.platform.toUpperCase()} ${post.kind}] @${post.authorHandle} — ${post.outlierReason}`,
        `   Metrics: ${formatMetrics(post)} | Slides: ${post.slideUrls.length} | Visual inspected: ${analysis.visual_inspected ? "yes" : "no"}`,
        `   Hook text: "${analysis.hook_text}"`,
        `   Hook mechanism: ${analysis.hook_mechanism}`,
        `   Narrative arc: ${analysis.narrative_arc}`,
        `   Visual style: ${analysis.visual_style}`,
        `   CTA mechanism: ${analysis.cta_mechanism}`,
        `   Why it performed: ${analysis.why_it_performed}`,
        slides ? `   Slides:\n${slides}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");
}

function buildSignalsBlock(posts: RankedSocialPost[], analyzedUrls: Set<string>): string {
  const rest = posts.filter((p) => !analyzedUrls.has(p.url)).slice(0, 18);
  if (rest.length === 0) return "(none)";
  return rest
    .map(
      (p) =>
        `- [${p.platform} ${p.kind}] @${p.authorHandle} (${p.outlierReason}, ${formatMetrics(p)}): "${p.title.slice(0, 120)}"`,
    )
    .join("\n");
}

const strList = (v: unknown, maxItemChars: number, maxItems = 10): string[] =>
  Array.isArray(v)
    ? v.map((x) => cleanText(x, maxItemChars)).filter(Boolean).slice(0, maxItems)
    : [];

export function parseStudyReport(raw: unknown): CarouselStudyReport {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SchemaViolation("study reply is not an object");
  }
  const r = raw as Record<string, unknown>;
  const headline = cleanText(r.headline, 240);
  const executive_summary = typeof r.executive_summary === "string" ? r.executive_summary.trim().slice(0, 3000) : "";
  if (!headline || !executive_summary) {
    throw new SchemaViolation("study reply is missing headline or executive_summary");
  }

  const hook_patterns: HookPattern[] = (Array.isArray(r.hook_patterns) ? r.hook_patterns : [])
    .map((h) => {
      const o = (h ?? {}) as Record<string, unknown>;
      return {
        name: cleanText(o.name, 80),
        formula: cleanText(o.formula, 220),
        why_it_works: cleanText(o.why_it_works, 320),
        examples: strList(o.examples, 200, 5),
      };
    })
    .filter((h) => h.name && h.formula)
    .slice(0, 8);

  if (hook_patterns.length === 0) {
    throw new SchemaViolation("study reply has no valid hook_patterns");
  }

  const p = (r.pacing_and_structure ?? {}) as Record<string, unknown>;
  const rangeRaw = Array.isArray(p.ideal_slide_range) ? p.ideal_slide_range : [5, 8];
  const lo = Math.max(2, Math.min(15, Math.round(Number(rangeRaw[0]) || 5)));
  const hi = Math.max(lo, Math.min(20, Math.round(Number(rangeRaw[1]) || Math.max(lo, 8))));

  const proposed_archetypes: ProposedArchetype[] = (Array.isArray(r.proposed_archetypes) ? r.proposed_archetypes : [])
    .map((a) => {
      const o = (a ?? {}) as Record<string, unknown>;
      const minS = Math.max(2, Math.min(15, Math.round(Number(o.min_slides) || lo)));
      const maxS = Math.max(minS, Math.min(15, Math.round(Number(o.max_slides) || hi)));
      return {
        name: cleanText(o.name, 60),
        description: cleanText(o.description, 200),
        instruction: cleanText(o.instruction, 1800),
        min_slides: minS,
        max_slides: maxS,
      };
    })
    .filter((a) => a.name.length > 0 && a.instruction.length > 0)
    .slice(0, 5);

  if (proposed_archetypes.length === 0) {
    throw new SchemaViolation("study reply has no valid proposed_archetypes");
  }

  return {
    headline,
    executive_summary,
    hook_patterns,
    pacing_and_structure: {
      ideal_slide_range: [lo, hi],
      density_rule: cleanText(p.density_rule, 400) || "Keep slide 1 brief and unpack one point per middle slide.",
      progression_patterns: strList(p.progression_patterns, 300, 8),
      cta_patterns: strList(p.cta_patterns, 300, 8),
    },
    visual_principles: strList(r.visual_principles, 300, 10),
    topic_and_angle_signals: strList(r.topic_and_angle_signals, 300, 10),
    proposed_archetypes,
  };
}

export async function run(input: Input): Promise<Output> {
  if (input.mock || usingMockLLM) {
    return { ok: true, report: writeStudyMock(input.studyTitle, input.posts) };
  }

  const analyzedUrls = new Set(input.deconstructed.map((d) => d.post.url));
  const userPrompt = fillPrompt(CAROUSEL_STUDY_USER_PROMPT, {
    study_title: input.studyTitle,
    cohort_overview: buildCohortOverview(input.posts),
    deconstructed_outliers: buildDeconstructedBlock(input.deconstructed),
    additional_signals: buildSignalsBlock(input.posts, analyzedUrls),
  });

  try {
    const report = await chatJson(
      [
        { role: "system", content: CAROUSEL_STUDY_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      parseStudyReport,
      {
        tool: "write_carousel_study",
        temperature: config.temperatures.write_carousel_study,
        maxTokens: config.intel.studyMaxOutputTokens,
      },
    );
    return { ok: true, report };
  } catch (err) {
    return failure(err instanceof SchemaViolation ? "bad_reply" : "failed", messageOf(err));
  }
}
