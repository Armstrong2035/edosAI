/**
 * Carousel Intelligence tests:
 * - Apify payload normalization across TikTok Photo Mode, Instagram Sidecars,
 *   YouTube Community image posts and YouTube Shorts/videos,
 * - creator-relative outlier ranking math,
 * - MIME detection for JPEG/WEBP/PNG scraped slide images in OpenAI vision,
 * - end-to-end study execution, Markdown generation, and one-click saving of
 *   proposed Edos Narrative Archetypes into the `archetypes` table.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { rankSocialPosts } from "../src/intel/ranking.js";
import {
  cleanHandle,
  normalizeInstagramItem,
  normalizeTikTokItem,
  normalizeYoutubeCommunityItem,
  normalizeYoutubeVideoItem,
  parseCount,
} from "../src/tools/scan_social_carousels/normalize.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-intel-"));
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.DB_PATH = path.join(tmpDir, "intel.db");
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";
process.env.APIFY_TOKEN = "";

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { toImageDataUrl } = await import("../src/llm/openai.js");
const { createArchetype, getArchetype, parseArchetypeInput } = await import("../src/archetypes/store.js");
const { executeStudy } = await import("../src/intel/runner.js");
const { addWatchlistItem, createStudy, deleteStudy, listPostsForStudy, listWatchlist } = await import(
  "../src/intel/store.js"
);
const { parseExtraTargets } = await import("../src/server/intelRoutes.js");

const ws = createWorkspace("Intel test", null);

after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("normalizers parse TikTok Photo Mode, Instagram Sidecars, and YouTube posts", () => {
  assert.equal(cleanHandle("https://www.instagram.com/thegodprotocol/", "instagram"), "thegodprotocol");
  assert.equal(cleanHandle("https://www.youtube.com/@bibleproject/posts", "youtube"), "bibleproject");
  assert.equal(parseCount("14.2K"), 14_200);
  assert.equal(parseCount("1.5M"), 1_500_000);

  // Single-video TikTok without >=2 slide images is ignored.
  assert.equal(normalizeTikTokItem({ id: "v1", playCount: 5000 }), null);

  const tt = normalizeTikTokItem({
    id: "73991",
    text: "Boldness at the mercy seat\nSwipe through",
    playCount: 150_000,
    diggCount: 12_000,
    commentCount: 300,
    shareCount: 2_100,
    collectCount: 4_500,
    authorMeta: { name: "gracechurch", fans: 18_000 },
    slideshowImageLinks: [
      { downloadLink: "https://cdn.example.com/tt1.webp" },
      { downloadLink: "https://cdn.example.com/tt2.webp" },
      { downloadLink: "https://cdn.example.com/tt3.webp" },
    ],
  });
  assert.ok(tt);
  assert.equal(tt.platform, "tiktok");
  assert.equal(tt.kind, "carousel");
  assert.equal(tt.slideUrls.length, 3);
  assert.equal(tt.metrics.saves, 4_500);
  assert.equal(tt.metrics.shares, 2_100);

  // Single-image Instagram post is ignored; Sidecar with 2+ childPosts is kept.
  assert.equal(normalizeInstagramItem({ id: "1", type: "Image", images: ["https://cdn.example.com/one.jpg"] }), null);
  const ig = normalizeInstagramItem({
    id: "99",
    shortCode: "C9Abc",
    type: "Sidecar",
    ownerUsername: "thegodprotocol",
    caption: "Forgiveness is not reconciliation.",
    likesCount: 4_200,
    commentsCount: 180,
    childPosts: [
      { displayUrl: "https://cdn.example.com/ig1.jpg" },
      { displayUrl: "https://cdn.example.com/ig2.jpg" },
    ],
  });
  assert.ok(ig);
  assert.equal(ig.slideUrls.length, 2);
  assert.equal(ig.url, "https://www.instagram.com/p/C9Abc/");

  const ytComm = normalizeYoutubeCommunityItem({
    postId: "Ugk123",
    channelHandle: "@bibleproject",
    text: "How to read Hebrew narrative",
    likes: "8.4K",
    comments: "310",
    images: ["https://yt3.ggpht.com/s1.jpg", "https://yt3.ggpht.com/s2.jpg"],
  });
  assert.ok(ytComm);
  assert.equal(ytComm.kind, "carousel");
  assert.equal(ytComm.metrics.likes, 8_400);

  const ytVid = normalizeYoutubeVideoItem({
    id: "abc123xyz00",
    title: "What mercy seat means in Hebrews",
    channelUsername: "@bibleproject",
    viewCount: 240_000,
    likes: 15_000,
    commentsCount: 620,
  });
  assert.ok(ytVid);
  assert.equal(ytVid.kind, "video");
  assert.equal(ytVid.metrics.views, 240_000);
});

test("outlier ranking prioritizes breakout performance over raw audience size", () => {
  const posts = [
    // Small creator with 3 posts: median engagement ~1,000, breakout post ~6,000 (6x creator median!)
    {
      platform: "instagram" as const,
      kind: "carousel" as const,
      externalId: "small-breakout",
      url: "https://instagram.com/p/1",
      authorHandle: "smallchurch",
      authorFollowers: 4_000,
      title: "Breakout",
      caption: "Breakout",
      publishedAt: null,
      slideUrls: ["https://e.com/1.jpg", "https://e.com/2.jpg"],
      metrics: { views: null, likes: 5_400, comments: 200, shares: null, saves: null },
    },
    {
      platform: "instagram" as const,
      kind: "carousel" as const,
      externalId: "small-base-1",
      url: "https://instagram.com/p/2",
      authorHandle: "smallchurch",
      authorFollowers: 4_000,
      title: "Base 1",
      caption: "Base 1",
      publishedAt: null,
      slideUrls: ["https://e.com/3.jpg", "https://e.com/4.jpg"],
      metrics: { views: null, likes: 910, comments: 30, shares: null, saves: null },
    },
    {
      platform: "instagram" as const,
      kind: "carousel" as const,
      externalId: "small-base-2",
      url: "https://instagram.com/p/3",
      authorHandle: "smallchurch",
      authorFollowers: 4_000,
      title: "Base 2",
      caption: "Base 2",
      publishedAt: null,
      slideUrls: ["https://e.com/5.jpg", "https://e.com/6.jpg"],
      metrics: { views: null, likes: 850, comments: 25, shares: null, saves: null },
    },
    // Huge creator underperforming their 10,000 median with 8,000 (0.8x creator median)
    ... [8_000, 10_000, 12_000].map((likes, idx) => ({
      platform: "instagram" as const,
      kind: "carousel" as const,
      externalId: `mega-${idx}`,
      url: `https://instagram.com/p/m${idx}`,
      authorHandle: "megapage",
      authorFollowers: 900_000,
      title: `Mega ${idx}`,
      caption: `Mega ${idx}`,
      publishedAt: null,
      slideUrls: ["https://e.com/a.jpg", "https://e.com/b.jpg"],
      metrics: { views: null, likes, comments: 50, shares: null, saves: null },
    })),
  ];

  const ranked = rankSocialPosts(posts);
  assert.equal(ranked[0]!.externalId, "small-breakout");
  assert.equal(ranked[0]!.outlierMultiplier, 6);
  assert.match(ranked[0]!.outlierReason, /6\.0× creator median/);
});

test("toImageDataUrl detects JPEG, WEBP and PNG magic bytes for OpenAI vision", () => {
  const jpegB64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString("base64");
  const webpB64 = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPvp8 ")]).toString("base64");
  const pngB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]).toString("base64");

  assert.ok(toImageDataUrl(jpegB64).startsWith("data:image/jpeg;base64,"));
  assert.ok(toImageDataUrl(webpB64).startsWith("data:image/webp;base64,"));
  assert.ok(toImageDataUrl(pngB64).startsWith("data:image/png;base64,"));
});

test("full study flow ranks posts, caches slides, writes Markdown, and saves valid Edos archetypes", async () => {
  const wl = addWatchlistItem(ws, { platform: "instagram", handle: "https://instagram.com/thegodprotocol/", label: "Main" });
  assert.equal(wl.handle, "thegodprotocol");
  assert.equal(listWatchlist(ws).length, 1);

  const parsed = parseExtraTargets("tiktok:@gracechurch, https://youtube.com/@bibleproject", ["tiktok", "youtube"]);
  assert.deepEqual(parsed, [
    { platform: "tiktok", handle: "gracechurch" },
    { platform: "youtube", handle: "bibleproject" },
  ]);

  const study = createStudy(ws, "December Faith Carousel Study", {
    platforms: ["tiktok", "instagram", "youtube"],
    useWatchlist: true,
    targets: [{ platform: "instagram", handle: "thegodprotocol" }, ...parsed],
    queries: ["mercy seat"],
    maxPerTarget: 10,
    topOutliers: 4,
  });

  const finished = await executeStudy(study.id, { mock: true });
  assert.equal(finished.status, "complete");
  assert.ok(finished.post_count >= 6);
  assert.equal(finished.analyzed_count, 4);
  assert.ok(finished.summary);
  assert.ok(finished.markdown?.includes("## Winning Hook Formulas"));
  assert.ok(finished.markdown?.includes("## Proposed Edos Narrative Archetypes"));

  const posts = listPostsForStudy(study.id);
  const withAnalysis = posts.filter((p) => p.analysis !== null);
  assert.equal(withAnalysis.length, 4);
  assert.ok(withAnalysis[0]!.local_slides.length >= 1, "top outlier slides were cached locally");

  // Every proposed archetype must satisfy parseArchetypeInput and insert cleanly into archetypes.
  for (const proposed of finished.summary.proposed_archetypes) {
    const validated = parseArchetypeInput({
      name: proposed.name,
      description: proposed.description,
      instruction: proposed.instruction,
      min_slides: proposed.min_slides,
      max_slides: proposed.max_slides,
      steps: null,
    });
    const saved = createArchetype(ws, validated);
    assert.ok(getArchetype(ws, saved.key));
  }

  assert.equal(deleteStudy(study.id), true);
});
