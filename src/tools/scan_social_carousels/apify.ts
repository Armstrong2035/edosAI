import { config } from "../../config.js";
import type { IntelTargetAccount, ScrapedSocialPost, SocialPlatform } from "../../types.js";
import {
  cleanHandle,
  dedupePosts,
  normalizeInstagramItem,
  normalizeTikTokItem,
  normalizeYoutubeCommunityItem,
  normalizeYoutubeVideoItem,
} from "./normalize.js";

/**
 * Calls the configured Apify actors for TikTok Photo Mode, Instagram Sidecar
 * carousels, YouTube Community posts and YouTube videos/Shorts.
 */

export async function runApifyActor(
  actorId: string,
  payload: Record<string, unknown>,
  token: string,
): Promise<Record<string, unknown>[]> {
  const url = `https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/run-sync-get-dataset-items?token=${encodeURIComponent(token)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(config.intel.apifyTimeoutSeconds * 1000),
  });
  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`Apify ${actorId} HTTP ${res.status}: ${raw.slice(0, 200)}`);
  }
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : [];
}

function youtubeChannelUrl(handle: string): string {
  const h = cleanHandle(handle, "youtube");
  if (!h) return "";
  return h.startsWith("UC") && h.length >= 20
    ? `https://www.youtube.com/channel/${h}`
    : `https://www.youtube.com/@${h}`;
}

export interface LiveScanParams {
  platforms: SocialPlatform[];
  targets: IntelTargetAccount[];
  queries: string[];
  maxPerTarget: number;
  token: string;
}

export async function scanViaApify(
  params: LiveScanParams,
): Promise<{ posts: ScrapedSocialPost[]; warnings: string[]; attempted: number }> {
  const tasks: Array<{ label: string; job: () => Promise<ScrapedSocialPost[]> }> = [];
  const handlesFor = (p: SocialPlatform) =>
    params.targets
      .filter((t) => t.platform === p)
      .map((t) => cleanHandle(t.handle, p))
      .filter(Boolean);

  const hashtags = params.queries.map((q) => q.replace(/^#/, "").trim()).filter(Boolean);

  if (params.platforms.includes("tiktok")) {
    const profiles = handlesFor("tiktok");
    const tags = hashtags.filter((q) => !q.includes(" "));
    const searches = params.queries.map((q) => q.trim()).filter(Boolean);
    if (profiles.length || tags.length || searches.length) {
      tasks.push({
        label: "tiktok",
        job: async () => {
          const items = await runApifyActor(
            config.intel.tiktokActor,
            {
              ...(profiles.length ? { profiles } : {}),
              ...(tags.length ? { hashtags: tags } : {}),
              ...(searches.length ? { searchQueries: searches } : {}),
              resultsPerPage: params.maxPerTarget,
              shouldDownloadVideos: false,
              shouldDownloadSlideshowImages: false,
            },
            params.token,
          );
          return items.map(normalizeTikTokItem).filter((p): p is ScrapedSocialPost => p !== null);
        },
      });
    }
  }

  if (params.platforms.includes("instagram")) {
    const profiles = handlesFor("instagram").map((h) => `https://www.instagram.com/${h}/`);
    const tagUrls = hashtags
      .map((q) => q.replace(/\s+/g, "").toLowerCase())
      .filter(Boolean)
      .map((t) => `https://www.instagram.com/explore/tags/${encodeURIComponent(t)}/`);
    const directUrls = [...new Set([...profiles, ...tagUrls])];
    if (directUrls.length) {
      tasks.push({
        label: "instagram",
        job: async () => {
          const items = await runApifyActor(
            config.intel.instagramActor,
            {
              directUrls,
              resultsType: "posts",
              resultsLimit: params.maxPerTarget,
            },
            params.token,
          );
          return items.map(normalizeInstagramItem).filter((p): p is ScrapedSocialPost => p !== null);
        },
      });
    }
  }

  if (params.platforms.includes("youtube")) {
    const channelUrls = handlesFor("youtube").map(youtubeChannelUrl).filter(Boolean);
    if (channelUrls.length) {
      tasks.push({
        label: "youtube_community",
        job: async () => {
          const items = await runApifyActor(
            config.intel.youtubeCommunityActor,
            {
              urls: channelUrls,
              channelUrls,
              maxPostsPerChannel: params.maxPerTarget,
            },
            params.token,
          );
          return items.map(normalizeYoutubeCommunityItem).filter((p): p is ScrapedSocialPost => p !== null);
        },
      });
    }

    const searchKeywords = params.queries.map((q) => q.trim()).filter(Boolean);
    if (channelUrls.length || searchKeywords.length) {
      tasks.push({
        label: "youtube_videos",
        job: async () => {
          const items = await runApifyActor(
            config.intel.youtubeActor,
            {
              ...(channelUrls.length ? { startUrls: channelUrls.map((url) => ({ url })) } : {}),
              ...(searchKeywords.length ? { searchKeywords } : {}),
              maxResults: params.maxPerTarget,
              maxResultsShorts: params.maxPerTarget,
              maxResultStreams: 0,
            },
            params.token,
          );
          return items.map(normalizeYoutubeVideoItem).filter((p): p is ScrapedSocialPost => p !== null);
        },
      });
    }
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.job()));
  const posts: ScrapedSocialPost[] = [];
  const warnings: string[] = [];

  settled.forEach((res, idx) => {
    const label = tasks[idx]!.label;
    if (res.status === "fulfilled") posts.push(...res.value);
    else warnings.push(`${label}: ${res.reason instanceof Error ? res.reason.message : String(res.reason)}`);
  });

  return { posts: dedupePosts(posts), warnings, attempted: tasks.length };
}
