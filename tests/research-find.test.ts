/**
 * The research finder (npm run research):
 * - the scan keeps only the posts in the time range,
 * - an Apify run that takes long is polled, and stopped at the time limit with the posts that it read,
 * - the finder checks each carousel, newest first, and the report sorts sure and unsure matches.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { MATCH_SLIDES_PER_POST } from "../src/behaviour/limits.js";
import type { ScrapedSocialPost } from "../src/types.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-research-"));
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.DB_PATH = path.join(tmpDir, "research.db");
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";
process.env.APIFY_TOKEN = "";
process.env.INTEL_APIFY_TIMEOUT_SECONDS = "600";

const { isCalendarDate, keepNewerThan } = await import("../src/tools/scan_social_carousels/normalize.js");
const { runApifyActor } = await import("../src/tools/scan_social_carousels/apify.js");
const { TOOLS } = await import("../src/tools/registry.js");
const { findPosts, monthsBefore } = await import("../src/intel/finder.js");
const { renderFindMarkdown, sortFind } = await import("../src/intel/findReport.js");

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function post(id: string, publishedAt: string | null): ScrapedSocialPost {
  return {
    platform: "instagram",
    kind: "carousel",
    externalId: id,
    url: `https://www.instagram.com/p/${id}/`,
    authorHandle: "church",
    authorFollowers: null,
    title: id,
    caption: "",
    publishedAt,
    slideUrls: ["a", "b"],
    metrics: { views: null, likes: 1, comments: 0, shares: null, saves: null },
  };
}

test("only real calendar dates count as a start date", () => {
  assert.ok(isCalendarDate("2026-01-31"));
  assert.ok(!isCalendarDate("2026-02-30"));
  assert.ok(!isCalendarDate("12 months"));
});

test("the scan keeps the posts from the start date on, and the posts with no date", () => {
  const kept = keepNewerThan(
    [post("old", "2025-12-30T23:59:59Z"), post("first-day", "2025-12-31T00:00:00Z"), post("new", "2026-06-01T10:00:00Z"), post("no-date", null)],
    "2025-12-31",
  );
  assert.deepEqual(kept.map((p) => p.externalId), ["first-day", "new", "no-date"]);
});

test("the scan refuses a start date that is not a date", async () => {
  const scanned = await TOOLS.scan_social_carousels({
    platforms: ["instagram"],
    targets: [{ platform: "instagram", handle: "church" }],
    queries: [],
    maxPerTarget: 10,
    newerThan: "last year",
    mock: true,
  });
  assert.ok(!scanned.ok && scanned.error.code === "bad_input");
});

test("the start of a time range is that many months back", () => {
  assert.equal(monthsBefore(new Date("2026-12-31T15:00:00Z"), 12), "2025-12-31");
  assert.equal(monthsBefore(new Date("2026-03-15T00:00:00Z"), 6), "2025-09-15");
});

/** Replaces fetch with a list of Apify answers, and records each request. */
function stubApify(answer: (url: string, method: string) => unknown): Array<{ url: string; method: string; auth: string }> {
  const calls: Array<{ url: string; method: string; auth: string }> = [];
  globalThis.fetch = (async (input: unknown, init?: { method?: string; headers?: Record<string, string> }) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method, auth: init?.headers?.authorization ?? "" });
    return new Response(JSON.stringify(answer(url, method)), { status: 200 });
  }) as typeof fetch;
  return calls;
}

const run = (status: string) => ({ data: { id: "run1", status, defaultDatasetId: "set1" } });

test("a long Apify run is polled until it ends, and the token stays out of the links", async () => {
  const realFetch = globalThis.fetch;
  let polls = 0;
  const calls = stubApify((url, method) => {
    if (method === "POST") return run("RUNNING");
    if (url.includes("/actor-runs/")) return run(++polls < 2 ? "RUNNING" : "SUCCEEDED");
    return [{ id: "a" }, { id: "b" }];
  });
  try {
    const result = await runApifyActor("apify~instagram-scraper", { resultsLimit: 5 }, "secret-token");
    assert.equal(result.items.length, 2);
    assert.equal(result.partial, null);
    assert.equal(polls, 2);
    assert.ok(calls.every((c) => !c.url.includes("secret-token") && c.auth === "Bearer secret-token"));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("at the time limit the run stops, and the scan keeps the posts that it read", async () => {
  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  let skip = 0;
  Date.now = () => realNow() + skip;
  const calls = stubApify((url, method) => {
    if (method === "POST" && url.endsWith("/runs")) {
      skip = 10_000_000; // The run starts, then the time limit passes.
      return run("RUNNING");
    }
    if (url.endsWith("/abort")) return run("ABORTING");
    return [{ id: "a" }];
  });
  try {
    const result = await runApifyActor("apify~instagram-scraper", {}, "t");
    assert.equal(result.items.length, 1);
    assert.match(result.partial ?? "", /did not finish/);
    assert.ok(calls.some((c) => c.url.endsWith("/actor-runs/run1/abort") && c.method === "POST"));
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
  }
});

test("a failed run with no posts is an error", async () => {
  const realFetch = globalThis.fetch;
  stubApify((_url, method) => (method === "POST" ? run("FAILED") : []));
  try {
    await assert.rejects(runApifyActor("apify~instagram-scraper", {}, "t"), /ended with FAILED/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the finder checks each carousel in the time range, newest first, and the report lists the matches", async () => {
  const dir = path.join(tmpDir, "find");
  const targets = [{ platform: "instagram" as const, handle: "church" }];
  const found = await findPosts(
    { request: "forgiveness or sabbath", targets, newerThan: "2026-12-03", maxPerTarget: 50 },
    { dir, mock: true },
  );
  assert.ok(found.ok);
  const { checked } = found.result;
  // The sample has three Instagram carousels. The one from 2026-12-02 is before the range.
  assert.deepEqual(checked.map((c) => c.post.externalId), ["ig-outlier-1", "ig-base-2"]);
  assert.ok(checked.every((c) => c.verdict?.match), "both captions have a word of the request");
  assert.ok(
    checked.every((c) => c.slidePaths.length === Math.min(MATCH_SLIDES_PER_POST, c.post.slideUrls.length)),
    "the first slides of each carousel are cached",
  );

  const markdown = renderFindMarkdown({ request: "forgiveness or sabbath", targets, newerThan: "2026-12-03", createdAt: new Date("2026-12-31"), result: found.result });
  assert.match(markdown, /## Matches \(2\)/);
  assert.match(markdown, /\[open\]\(https:\/\/www\.instagram\.com\/p\/C9Outlier1\/\)/);
  assert.match(markdown, /Offline sample data/);
});

test("an unsure match and a post that the model could not check go to the check by hand", () => {
  const verdict = (match: boolean, confidence: "high" | "medium" | "low") => ({ match, confidence, reason: "r", coverText: "", slidesRead: true });
  const sorted = sortFind([
    { post: post("sure", null), slidePaths: [], verdict: verdict(true, "high"), error: null },
    { post: post("unsure", null), slidePaths: [], verdict: verdict(true, "low"), error: null },
    { post: post("no", null), slidePaths: [], verdict: verdict(false, "high"), error: null },
    { post: post("failed", null), slidePaths: [], verdict: null, error: "timeout" },
  ]);
  assert.deepEqual(sorted.matches.map((c) => c.post.externalId), ["sure"]);
  assert.deepEqual(sorted.checkByHand.map((c) => c.post.externalId), ["unsure", "failed"]);
});
