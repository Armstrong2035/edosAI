import { TOOLS } from "../tools/registry.js";
import type { AnalyzedOutlierInput } from "../tools/write_carousel_study/tool.js";
import type { IntelPostRecord, IntelStudyConfig, IntelStudyRecord, RankedSocialPost } from "../types.js";
import { cachePostSlides } from "./images.js";
import { renderStudyMarkdown } from "./markdown.js";
import { formatMetricsSummary, rankSocialPosts } from "./ranking.js";
import { createStudy, getStudy, listPostsForStudy, saveRankedPosts, setPostAnalysis, updateStudy } from "./store.js";

/**
 * Orchestrates a full Carousel Intelligence Study:
 *   1. scan_social_carousels (Apify across TikTok, Instagram, YouTube)
 *   2. rankSocialPosts (outlier multiplier vs creator/cohort baseline)
 *   3. cachePostSlides + analyze_carousel on top N outlier carousels
 *   4. find_writing_style on the analyzed posts
 *   5. write_carousel_study + Markdown export
 */

function toRanked(record: IntelPostRecord): RankedSocialPost {
  return {
    platform: record.platform,
    kind: record.kind,
    externalId: record.external_id,
    url: record.url,
    authorHandle: record.author_handle,
    authorFollowers: record.author_followers,
    title: record.title,
    caption: record.caption,
    publishedAt: record.published_at,
    slideUrls: record.slide_urls,
    metrics: record.metrics,
    engagementValue: record.engagement_value,
    outlierMultiplier: record.outlier_multiplier,
    outlierScore: record.outlier_score,
    outlierReason: record.outlier_reason,
  };
}

export async function executeStudy(studyId: number, options: { mock?: boolean } = {}): Promise<IntelStudyRecord> {
  const study = getStudy(studyId);
  if (!study) throw new Error(`study ${studyId} not found`);

  try {
    updateStudy(studyId, {
      status: "running",
      step: `Scanning ${study.config.platforms.join(", ")}…`,
      error: null,
    });

    const scanned = await TOOLS.scan_social_carousels({
      platforms: study.config.platforms,
      targets: study.config.targets,
      queries: study.config.queries,
      maxPerTarget: study.config.maxPerTarget,
      mock: options.mock,
    });

    if (!scanned.ok) {
      updateStudy(studyId, { status: "failed", step: "Scan failed", error: scanned.error.message, completed: true });
      return getStudy(studyId)!;
    }

    updateStudy(studyId, { step: `Ranking ${scanned.posts.length} posts…` });
    const ranked = rankSocialPosts(scanned.posts);
    const savedPosts = saveRankedPosts(studyId, ranked);
    updateStudy(studyId, { post_count: savedPosts.length });

    // Prioritize carousels for visual slide deconstruction; fill remaining slots with videos if fewer carousels exist.
    const carouselsFirst = [
      ...savedPosts.filter((p) => p.kind === "carousel"),
      ...savedPosts.filter((p) => p.kind !== "carousel"),
    ];
    const toInspect = carouselsFirst.slice(0, study.config.topOutliers);
    const deconstructed: AnalyzedOutlierInput[] = [];

    for (let i = 0; i < toInspect.length; i++) {
      const post = toInspect[i]!;
      updateStudy(studyId, {
        step: `Studying top post ${i + 1} of ${toInspect.length} (@${post.author_handle})…`,
      });

      const cached = await cachePostSlides(studyId, post.id, post.slide_urls);
      const analyzed = await TOOLS.analyze_carousel({
        platform: post.platform,
        kind: post.kind,
        authorHandle: post.author_handle,
        outlierReason: post.outlier_reason,
        metricsSummary: formatMetricsSummary(post.metrics),
        caption: post.caption || post.title,
        totalSlides: Math.max(1, post.slide_urls.length),
        imagePaths: cached.absolutePaths,
        mock: options.mock,
      });

      if (analyzed.ok) {
        setPostAnalysis(post.id, cached.storagePaths, analyzed.analysis);
        deconstructed.push({ post: toRanked(post), analysis: analyzed.analysis });
        updateStudy(studyId, { analyzed_count: deconstructed.length });
      } else {
        setPostAnalysis(post.id, cached.storagePaths, null);
        console.warn(`[intel] study ${studyId} post ${post.id} analysis failed: ${analyzed.error.message}`);
      }
    }

    // A report without a writing style is still a report, so a failure here only leaves the reason.
    updateStudy(studyId, { step: "Finding the writing style…" });
    const style = await TOOLS.find_writing_style({ posts: deconstructed, mock: options.mock });
    const writingStyle = style.ok ? style.style : null;
    const writingStyleError = style.ok ? null : style.error.message;
    updateStudy(studyId, { writing_style: writingStyle, writing_style_error: writingStyleError });

    updateStudy(studyId, { step: "Writing the report…" });
    const synthesized = await TOOLS.write_carousel_study({
      studyTitle: study.title,
      posts: ranked,
      deconstructed,
      mock: options.mock,
    });

    if (!synthesized.ok) {
      updateStudy(studyId, {
        status: "failed",
        step: "The report failed",
        error: synthesized.error.message,
        completed: true,
      });
      return getStudy(studyId)!;
    }

    const refreshedPosts = listPostsForStudy(studyId);
    const markdown = renderStudyMarkdown({
      title: study.title,
      createdAt: study.created_at,
      config: study.config,
      report: synthesized.report,
      posts: refreshedPosts,
      writingStyle,
      writingStyleError,
    });

    updateStudy(studyId, {
      status: "complete",
      step: "Done",
      summary: synthesized.report,
      markdown,
      analyzed_count: deconstructed.length,
      error: null,
      completed: true,
    });
    return getStudy(studyId)!;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    updateStudy(studyId, { status: "failed", step: "Failed", error: message, completed: true });
    return getStudy(studyId)!;
  }
}

export function startStudy(workspaceId: number, title: string, studyConfig: IntelStudyConfig): IntelStudyRecord {
  const study = createStudy(workspaceId, title, studyConfig);
  void executeStudy(study.id);
  return study;
}
