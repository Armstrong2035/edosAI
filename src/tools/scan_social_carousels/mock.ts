import type { IntelTargetAccount, ScrapedSocialPost, SocialPlatform } from "../../types.js";

/**
 * Deterministic offline sample dataset for `scan_social_carousels`. Includes
 * multiple posts per creator so baseline medians and outlier multipliers work
 * offline without an Apify key.
 */

export function scanMockPosts(
  platforms: SocialPlatform[],
  targets: IntelTargetAccount[],
  queries: string[],
): ScrapedSocialPost[] {
  const tag = queries[0] ? `#${queries[0].replace(/\s+/g, "")}` : "#faith";
  const ttAuthor = targets.find((t) => t.platform === "tiktok")?.handle || "gracechurchdaily";
  const igAuthor = targets.find((t) => t.platform === "instagram")?.handle || "thegodprotocol";
  const ytAuthor = targets.find((t) => t.platform === "youtube")?.handle || "bibleproject";

  const all: ScrapedSocialPost[] = [
    {
      platform: "tiktok",
      kind: "carousel",
      externalId: "tt-outlier-1",
      url: `https://www.tiktok.com/@${ttAuthor}/photo/7001`,
      authorHandle: ttAuthor,
      authorFollowers: 28_000,
      title: "Prayer is not begging a reluctant Father",
      caption: `Prayer is not begging a reluctant Father. 6 slides on boldness at the mercy seat. ${tag}`,
      publishedAt: "2026-12-05T14:00:00Z",
      slideUrls: ["mock://tt-1/1", "mock://tt-1/2", "mock://tt-1/3", "mock://tt-1/4", "mock://tt-1/5", "mock://tt-1/6"],
      metrics: { views: 184_000, likes: 19_200, comments: 640, shares: 3_800, saves: 6_400 },
    },
    {
      platform: "tiktok",
      kind: "carousel",
      externalId: "tt-base-2",
      url: `https://www.tiktok.com/@${ttAuthor}/photo/7002`,
      authorHandle: ttAuthor,
      authorFollowers: 28_000,
      title: "Three verses for anxious mornings",
      caption: `Three verses for anxious mornings ${tag}`,
      publishedAt: "2026-12-03T14:00:00Z",
      slideUrls: ["mock://tt-2/1", "mock://tt-2/2", "mock://tt-2/3", "mock://tt-2/4"],
      metrics: { views: 32_000, likes: 2_400, comments: 85, shares: 310, saves: 720 },
    },
    {
      platform: "tiktok",
      kind: "carousel",
      externalId: "tt-base-3",
      url: `https://www.tiktok.com/@${ttAuthor}/photo/7003`,
      authorHandle: ttAuthor,
      authorFollowers: 28_000,
      title: "Sunday recap notes",
      caption: "Notes from Sunday service.",
      publishedAt: "2026-12-01T14:00:00Z",
      slideUrls: ["mock://tt-3/1", "mock://tt-3/2", "mock://tt-3/3"],
      metrics: { views: 27_500, likes: 1_900, comments: 60, shares: 190, saves: 510 },
    },
    {
      platform: "instagram",
      kind: "carousel",
      externalId: "ig-outlier-1",
      url: "https://www.instagram.com/p/C9Outlier1/",
      authorHandle: igAuthor,
      authorFollowers: 41_000,
      title: "Forgiveness is not reconciliation",
      caption: `Forgiveness takes one person. Reconciliation takes two. Swipe for the biblical distinction. ${tag}`,
      publishedAt: "2026-12-06T17:00:00Z",
      slideUrls: ["mock://ig-1/1", "mock://ig-1/2", "mock://ig-1/3", "mock://ig-1/4", "mock://ig-1/5", "mock://ig-1/6", "mock://ig-1/7"],
      metrics: { views: null, likes: 9_850, comments: 410, shares: null, saves: null },
    },
    {
      platform: "instagram",
      kind: "carousel",
      externalId: "ig-base-2",
      url: "https://www.instagram.com/p/C9Base2/",
      authorHandle: igAuthor,
      authorFollowers: 41_000,
      title: "Why rest is a command, not a reward",
      caption: "Sabbath came before labor for Adam.",
      publishedAt: "2026-12-04T17:00:00Z",
      slideUrls: ["mock://ig-2/1", "mock://ig-2/2", "mock://ig-2/3", "mock://ig-2/4", "mock://ig-2/5"],
      metrics: { views: null, likes: 2_100, comments: 75, shares: null, saves: null },
    },
    {
      platform: "instagram",
      kind: "carousel",
      externalId: "ig-base-3",
      url: "https://www.instagram.com/p/C9Base3/",
      authorHandle: igAuthor,
      authorFollowers: 41_000,
      title: "Midweek study reminder",
      caption: "Join us Thursday evening.",
      publishedAt: "2026-12-02T17:00:00Z",
      slideUrls: ["mock://ig-3/1", "mock://ig-3/2"],
      metrics: { views: null, likes: 1_650, comments: 48, shares: null, saves: null },
    },
    {
      platform: "youtube",
      kind: "carousel",
      externalId: "community:yt-c1",
      url: "https://www.youtube.com/post/UgkxOutlier1",
      authorHandle: ytAuthor,
      authorFollowers: 190_000,
      title: "How to read an Old Testament narrative without moralizing it",
      caption: "4-slide visual guide: stop asking 'how do I be like David' first.",
      publishedAt: "2026-12-07T15:00:00Z",
      slideUrls: ["mock://yt-1/1", "mock://yt-1/2", "mock://yt-1/3", "mock://yt-1/4"],
      metrics: { views: null, likes: 14_200, comments: 530, shares: null, saves: null },
    },
    {
      platform: "youtube",
      kind: "video",
      externalId: "video:yt-v1",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      authorHandle: ytAuthor,
      authorFollowers: 190_000,
      title: "The hidden Hebrew word behind 'mercy seat' changes Hebrews 4",
      caption: "Kapporet is not furniture; it is the meeting place of justice and blood.",
      publishedAt: "2026-12-08T16:00:00Z",
      slideUrls: ["mock://yt-v1/thumb"],
      metrics: { views: 310_000, likes: 24_000, comments: 1_120, shares: null, saves: null },
    },
  ];

  const allowed = new Set(platforms);
  return all.filter((p) => allowed.has(p.platform));
}
