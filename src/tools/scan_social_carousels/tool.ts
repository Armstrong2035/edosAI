import { config, usingMockLLM } from "../../config.js";
import { SCAN_POSTS_PER_TARGET_MAX } from "../../behaviour/limits.js";
import { failure, messageOf, type Failure } from "../contract.js";
import type { IntelTargetAccount, ScrapedSocialPost, SocialPlatform } from "../../types.js";
import { scanViaApify } from "./apify.js";
import { scanMockPosts } from "./mock.js";
import { isCalendarDate, keepNewerThan } from "./normalize.js";

/**
 * scan_social_carousels: harvests carousels (TikTok Photo Mode, Instagram
 * Sidecars, YouTube Community image posts) and YouTube Shorts/video topic
 * signals from tracked accounts and search keywords/hashtags via Apify.
 */

export interface Input {
  platforms: SocialPlatform[];
  targets: IntelTargetAccount[];
  queries: string[];
  maxPerTarget: number;
  /** YYYY-MM-DD. When set, the scan keeps only the posts from this date on. */
  newerThan?: string;
  /** Forces offline sample data in tests and verification. */
  mock?: boolean;
}

export type ScanErrorCode = "bad_input" | "no_token" | "no_posts" | "failed";

export type Output =
  | { ok: true; posts: ScrapedSocialPost[]; warnings: string[]; mocked: boolean }
  | Failure<ScanErrorCode>;

export async function run(input: Input): Promise<Output> {
  if (input.platforms.length === 0) {
    return failure("bad_input", "select at least one platform to scan");
  }
  if (input.targets.length === 0 && input.queries.length === 0) {
    return failure("bad_input", "give at least one watchlist account, handle, or search keyword/hashtag");
  }
  const newerThan = input.newerThan ?? null;
  if (newerThan !== null && !isCalendarDate(newerThan)) {
    return failure("bad_input", `the start date must be a date in the form YYYY-MM-DD, not "${newerThan}"`);
  }
  const maxPerTarget = Math.min(SCAN_POSTS_PER_TARGET_MAX, Math.max(1, Math.round(input.maxPerTarget)));
  const inRange = (posts: ScrapedSocialPost[]) => (newerThan ? keepNewerThan(posts, newerThan) : posts);

  if (input.mock || (usingMockLLM && !config.intel.apifyToken)) {
    const posts = inRange(scanMockPosts(input.platforms, input.targets, input.queries));
    return posts.length
      ? { ok: true, posts, warnings: [], mocked: true }
      : failure("no_posts", "no posts matched the selected platforms");
  }

  if (!config.intel.apifyToken) {
    return failure("no_token", "APIFY_TOKEN is not set in .env. Add it to scan TikTok, Instagram and YouTube.");
  }

  try {
    const { posts, warnings, attempted } = await scanViaApify({
      platforms: input.platforms,
      targets: input.targets,
      queries: input.queries,
      maxPerTarget,
      newerThan,
      token: config.intel.apifyToken,
    });
    if (attempted === 0) {
      return failure("bad_input", "none of the targets or keywords apply to the selected platforms");
    }
    const kept = inRange(posts);
    if (kept.length === 0) {
      const detail = warnings.length ? ` (${warnings.join("; ")})` : "";
      return failure("no_posts", `the scan returned no carousels or videos${detail}`);
    }
    return { ok: true, posts: kept, warnings, mocked: false };
  } catch (err) {
    return failure("failed", messageOf(err));
  }
}
