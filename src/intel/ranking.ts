import type { RankedSocialPost, ScrapedSocialPost, SocialMetrics } from "../types.js";

/**
 * Outlier ranking for scraped carousels and videos.
 *
 * Raw engagement counts favor accounts with huge audiences. Instead, we weight
 * high-intent actions (saves and shares where reported, comments over likes),
 * measure each post against its creator's own median when the scan holds 3+
 * posts from that creator (or against the platform cohort median otherwise),
 * and multiply by log interaction volume so tiny-sample flukes do not win.
 */

export function computeEngagementValue(metrics: SocialMetrics): number {
  const likes = Math.max(0, metrics.likes);
  const comments = Math.max(0, metrics.comments);
  const shares = Math.max(0, metrics.shares ?? 0);
  const saves = Math.max(0, metrics.saves ?? 0);
  return likes + comments * 3 + shares * 4 + saves * 5;
}

function median(values: number[]): number {
  if (values.length === 0) return 1;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function followerAdjusted(engagement: number, followers: number | null): number {
  if (!followers || followers <= 0) return engagement;
  return engagement / Math.pow(Math.max(100, followers), 0.72);
}

export function formatMetricsSummary(metrics: SocialMetrics): string {
  const parts: string[] = [];
  if (metrics.views !== null) parts.push(`${metrics.views.toLocaleString("en-US")} views`);
  parts.push(`${metrics.likes.toLocaleString("en-US")} likes`);
  parts.push(`${metrics.comments.toLocaleString("en-US")} comments`);
  if (metrics.shares !== null) parts.push(`${metrics.shares.toLocaleString("en-US")} shares`);
  if (metrics.saves !== null) parts.push(`${metrics.saves.toLocaleString("en-US")} saves`);
  return parts.join(" · ");
}

export function rankSocialPosts(posts: ScrapedSocialPost[]): RankedSocialPost[] {
  if (posts.length === 0) return [];

  const withEngagement = posts.map((post) => ({
    post,
    engagementValue: computeEngagementValue(post.metrics),
  }));

  const byAuthor = new Map<string, number[]>();
  const byPlatformAdjusted = new Map<string, number[]>();
  const byPlatformRaw = new Map<string, number[]>();

  for (const { post, engagementValue } of withEngagement) {
    const authorKey = `${post.platform}:${post.authorHandle.toLowerCase()}`;
    byAuthor.set(authorKey, [...(byAuthor.get(authorKey) ?? []), engagementValue]);

    const platKey = `${post.platform}:${post.kind}`;
    byPlatformRaw.set(platKey, [...(byPlatformRaw.get(platKey) ?? []), engagementValue]);
    byPlatformAdjusted.set(platKey, [
      ...(byPlatformAdjusted.get(platKey) ?? []),
      followerAdjusted(engagementValue, post.authorFollowers),
    ]);
  }

  const ranked: RankedSocialPost[] = withEngagement.map(({ post, engagementValue }) => {
    const authorKey = `${post.platform}:${post.authorHandle.toLowerCase()}`;
    const platKey = `${post.platform}:${post.kind}`;
    const authorHistory = byAuthor.get(authorKey) ?? [];

    let outlierMultiplier = 1;
    let baselineLabel = "cohort median";

    if (authorHistory.length >= 3) {
      const base = Math.max(1, median(authorHistory));
      outlierMultiplier = engagementValue / base;
      baselineLabel = "creator median";
    } else if (post.authorFollowers && post.authorFollowers > 0) {
      const adjBase = Math.max(0.0001, median(byPlatformAdjusted.get(platKey) ?? [1]));
      outlierMultiplier = followerAdjusted(engagementValue, post.authorFollowers) / adjBase;
      baselineLabel = "follower-adjusted median";
    } else {
      const rawBase = Math.max(1, median(byPlatformRaw.get(platKey) ?? [1]));
      outlierMultiplier = engagementValue / rawBase;
    }

    const clampedMultiplier = Number(Math.max(0.05, outlierMultiplier).toFixed(2));
    // Carousels get a slight tie-break boost over reference videos in carousel studies.
    const kindWeight = post.kind === "carousel" ? 1.15 : 1.0;
    const volumeFactor = Math.log10(10 + engagementValue);
    const outlierScore = Number((clampedMultiplier * volumeFactor * kindWeight).toFixed(4));
    const outlierReason = `${clampedMultiplier.toFixed(1)}× ${baselineLabel}`;

    return {
      ...post,
      engagementValue,
      outlierMultiplier: clampedMultiplier,
      outlierScore,
      outlierReason,
    };
  });

  return ranked.sort((a, b) => b.outlierScore - a.outlierScore || b.engagementValue - a.engagementValue);
}
