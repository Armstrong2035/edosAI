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
 * carousels, YouTube Community posts and YouTube videos/Shorts. A failed actor
 * or a run that stops early becomes a warning, and the other actors go on.
 */

const APIFY_API = "https://api.apify.com/v2";
// The longest wait that Apify allows in one status request.
const APIFY_WAIT_SECONDS = 60;
const RUNNING_STATUSES = new Set(["READY", "RUNNING", "TIMING-OUT", "ABORTING"]);

export interface ActorRun {
  items: Record<string, unknown>[];
  /** Set when the run stopped before its end, so the items are only a part. */
  partial: string | null;
}

async function apifyRequest(url: string, token: string, init: { method?: string; body?: string } = {}): Promise<unknown> {
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}) },
    body: init.body,
    signal: AbortSignal.timeout((APIFY_WAIT_SECONDS + 30) * 1000),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`Apify HTTP ${res.status} at ${new URL(url).pathname}: ${raw.slice(0, 200)}`);
  return JSON.parse(raw) as unknown;
}

interface RunState {
  id: string;
  status: string;
  defaultDatasetId: string;
}

function readRunState(body: unknown): RunState {
  const data = (body as { data?: Record<string, unknown> } | null)?.data;
  const id = typeof data?.id === "string" ? data.id : "";
  const status = typeof data?.status === "string" ? data.status : "";
  const defaultDatasetId = typeof data?.defaultDatasetId === "string" ? data.defaultDatasetId : "";
  if (!id || !status || !defaultDatasetId) throw new Error("Apify returned a run with no id, status or dataset");
  return { id, status, defaultDatasetId };
}

/**
 * Starts one actor run, waits for its end, and reads its items. The sync
 * endpoint of Apify stops after 300 seconds, and a scan of a year of posts
 * takes longer, so this starts the run and asks for its status.
 *
 * At the config.intel.apifyTimeoutSeconds limit, it stops the run so that no
 * more credits go to it, and it keeps the items that the run read.
 */
export async function runApifyActor(
  actorId: string,
  payload: Record<string, unknown>,
  token: string,
): Promise<ActorRun> {
  const deadline = Date.now() + config.intel.apifyTimeoutSeconds * 1000;
  let run = readRunState(
    await apifyRequest(`${APIFY_API}/acts/${encodeURIComponent(actorId)}/runs`, token, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  );

  let partial: string | null = null;
  while (RUNNING_STATUSES.has(run.status)) {
    const left = Math.ceil((deadline - Date.now()) / 1000);
    if (left <= 0) {
      await apifyRequest(`${APIFY_API}/actor-runs/${run.id}/abort`, token, { method: "POST" });
      partial = `${actorId} did not finish in ${config.intel.apifyTimeoutSeconds} s, so the scan stopped it and kept the posts that it read`;
      break;
    }
    const wait = Math.min(APIFY_WAIT_SECONDS, left);
    run = readRunState(await apifyRequest(`${APIFY_API}/actor-runs/${run.id}?waitForFinish=${wait}`, token));
  }
  if (!partial && run.status !== "SUCCEEDED") {
    partial = `${actorId} run ${run.id} ended with ${run.status}`;
  }

  const items = await apifyRequest(`${APIFY_API}/datasets/${run.defaultDatasetId}/items?clean=true&format=json`, token);
  const list = Array.isArray(items) ? (items as Record<string, unknown>[]) : [];
  if (partial && list.length === 0) throw new Error(partial);
  return { items: list, partial };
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
  /** YYYY-MM-DD. Only the Instagram actor stops at this date. The tool drops older posts of the other actors. */
  newerThan: string | null;
  token: string;
}

export async function scanViaApify(
  params: LiveScanParams,
): Promise<{ posts: ScrapedSocialPost[]; warnings: string[]; attempted: number }> {
  const tasks: Array<{ label: string; job: () => Promise<{ posts: ScrapedSocialPost[]; partial: string | null }> }> = [];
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
          const run = await runApifyActor(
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
          return { posts: run.items.map(normalizeTikTokItem).filter((p): p is ScrapedSocialPost => p !== null), partial: run.partial };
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
          const run = await runApifyActor(
            config.intel.instagramActor,
            {
              directUrls,
              resultsType: "posts",
              resultsLimit: params.maxPerTarget,
              ...(params.newerThan ? { onlyPostsNewerThan: params.newerThan } : {}),
            },
            params.token,
          );
          return { posts: run.items.map(normalizeInstagramItem).filter((p): p is ScrapedSocialPost => p !== null), partial: run.partial };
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
          const run = await runApifyActor(
            config.intel.youtubeCommunityActor,
            {
              urls: channelUrls,
              channelUrls,
              maxPostsPerChannel: params.maxPerTarget,
            },
            params.token,
          );
          return { posts: run.items.map(normalizeYoutubeCommunityItem).filter((p): p is ScrapedSocialPost => p !== null), partial: run.partial };
        },
      });
    }

    const searchKeywords = params.queries.map((q) => q.trim()).filter(Boolean);
    if (channelUrls.length || searchKeywords.length) {
      tasks.push({
        label: "youtube_videos",
        job: async () => {
          const run = await runApifyActor(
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
          return { posts: run.items.map(normalizeYoutubeVideoItem).filter((p): p is ScrapedSocialPost => p !== null), partial: run.partial };
        },
      });
    }
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.job()));
  const posts: ScrapedSocialPost[] = [];
  const warnings: string[] = [];

  settled.forEach((res, idx) => {
    const label = tasks[idx]!.label;
    if (res.status === "fulfilled") {
      posts.push(...res.value.posts);
      if (res.value.partial) warnings.push(`${label}: ${res.value.partial}`);
    } else warnings.push(`${label}: ${res.reason instanceof Error ? res.reason.message : String(res.reason)}`);
  });

  return { posts: dedupePosts(posts), warnings, attempted: tasks.length };
}
