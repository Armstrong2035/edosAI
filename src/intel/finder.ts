import path from "node:path";
import { config } from "../config.js";
import { MATCH_POST_CONCURRENCY, MATCH_SLIDES_PER_POST } from "../behaviour/limits.js";
import { TOOLS } from "../tools/registry.js";
import type { IntelTargetAccount, PostMatch, ScrapedSocialPost, SocialPlatform } from "../types.js";
import { cacheSlides } from "./images.js";

/**
 * The research finder finds the carousels of some accounts that are what a
 * research request looks for, such as "sermon recaps":
 *
 *   1. scan_social_carousels reads the posts of the accounts from a date on.
 *   2. The finder keeps the carousels and caches their first slides.
 *   3. match_post decides for each carousel.
 *
 * It saves nothing in the database. The caller writes the report.
 */

export interface FindRequest {
  /** What the research looks for, in plain words. */
  request: string;
  targets: IntelTargetAccount[];
  /** YYYY-MM-DD: the first day of the time range. */
  newerThan: string;
  maxPerTarget: number;
}

export interface CheckedPost {
  post: ScrapedSocialPost;
  /** The cached slides, relative to the storage folder. */
  slidePaths: string[];
  verdict: PostMatch | null;
  /** Why match_post gave no answer. Null when it answered. */
  error: string | null;
}

export interface FindResult {
  /** The posts in the time range, carousels or not. */
  postsRead: number;
  /** The carousels, newest first. */
  checked: CheckedPost[];
  warnings: string[];
  mocked: boolean;
}

export type FindOutcome = { ok: true; result: FindResult } | { ok: false; message: string };

export interface FindOptions {
  /** The folder for the cached slides of this find. */
  dir: string;
  mock?: boolean;
  onProgress?: (line: string) => void;
}

/** The folder for one find: storage/intel/finds/<time stamp>/. */
export function newFindDir(now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  return path.join(config.storageDir, "intel", "finds", stamp);
}

/** The date `months` months before `now`, as YYYY-MM-DD (UTC). */
export function monthsBefore(now: Date, months: number): string {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, now.getUTCDate()));
  return start.toISOString().slice(0, 10);
}

const newestFirst = (a: ScrapedSocialPost, b: ScrapedSocialPost) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "");

function folderName(index: number, post: ScrapedSocialPost): string {
  const id = post.externalId.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 60);
  return `${String(index + 1).padStart(4, "0")}-${id}`;
}

async function checkPost(request: string, post: ScrapedSocialPost, dir: string, mock: boolean | undefined): Promise<CheckedPost> {
  const slides = await cacheSlides(dir, post.slideUrls, MATCH_SLIDES_PER_POST);
  const answer = await TOOLS.match_post({
    request,
    authorHandle: post.authorHandle,
    caption: post.caption || post.title,
    totalSlides: post.slideUrls.length,
    imagePaths: slides.absolutePaths,
    mock,
  });
  return answer.ok
    ? { post, slidePaths: slides.storagePaths, verdict: answer.verdict, error: null }
    : { post, slidePaths: slides.storagePaths, verdict: null, error: answer.error.message };
}

/** Checks each carousel of `posts`, newest first. Posts of other kinds are left out. */
export async function checkPosts(request: string, posts: ScrapedSocialPost[], options: FindOptions): Promise<CheckedPost[]> {
  const say = options.onProgress ?? (() => {});
  const carousels = posts.filter((p) => p.kind === "carousel").sort(newestFirst);
  const checked: CheckedPost[] = new Array(carousels.length);
  let next = 0;
  let done = 0;
  // Each worker takes the next carousel, so at most MATCH_POST_CONCURRENCY model calls run at one time.
  const worker = async () => {
    while (next < carousels.length) {
      const index = next++;
      const post = carousels[index]!;
      checked[index] = await checkPost(request, post, path.join(options.dir, folderName(index, post)), options.mock);
      done++;
      if (done % 10 === 0 || done === carousels.length) say(`Checked ${done} of ${carousels.length} carousels.`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(MATCH_POST_CONCURRENCY, carousels.length) }, worker));
  return checked;
}

export async function findPosts(req: FindRequest, options: FindOptions): Promise<FindOutcome> {
  const say = options.onProgress ?? (() => {});
  const platforms = [...new Set(req.targets.map((t) => t.platform))] as SocialPlatform[];
  const accounts = req.targets.map((t) => `${t.platform}:@${t.handle}`).join(", ");
  say(`Reading the posts of ${accounts} from ${req.newerThan} on…`);

  const scanned = await TOOLS.scan_social_carousels({
    platforms,
    targets: req.targets,
    queries: [],
    maxPerTarget: req.maxPerTarget,
    newerThan: req.newerThan,
    mock: options.mock,
  });
  if (!scanned.ok) return { ok: false, message: `The scan failed: ${scanned.error.message}` };

  say(`Read ${scanned.posts.length} posts. Checking the carousels…`);
  const checked = await checkPosts(req.request, scanned.posts, options);
  return {
    ok: true,
    result: { postsRead: scanned.posts.length, checked, warnings: scanned.warnings, mocked: scanned.mocked },
  };
}
