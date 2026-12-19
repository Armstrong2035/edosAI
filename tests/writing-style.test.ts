/**
 * The writing style of a Research report. Code keeps a rule only when two or
 * more creators show it, and drops a rule that copies the words of a post.
 * The counts come from the slides that were read from the images. A person
 * saves the style to a brand, and can change the text of the brand later.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import express from "express";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-writing-style-"));
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.TEMPLATES_DIR = path.join(tmpDir, "templates");
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";
process.env.APIFY_TOKEN = "";
// The Research API is locked by default. This test saves a report to a brand, so it opens Research.
process.env.ENABLE_RESEARCH = "1";

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { readRules, run, styleStats } = await import("../src/tools/find_writing_style/tool.js");
const { SchemaViolation } = await import("../src/llm/json.js");
const { writingStyleText } = await import("../src/intel/writingStyle.js");
const { executeStudy } = await import("../src/intel/runner.js");
const { createStudy, getStudy } = await import("../src/intel/store.js");
const service = await import("../src/brands/service.js");
const { intelApi } = await import("../src/server/intelRoutes.js");
const { brandApi } = await import("../src/server/brandRoutes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

const ws = createWorkspace("Writing style test", null);

type StudiedPost = Parameters<typeof styleStats>[0][number];

after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/** A studied top post. Each text is one slide. `total` is the slide count of the post, when only some slides were read. */
function studied(n: number, author: string, texts: string[], options: { read?: boolean; total?: number } = {}): StudiedPost {
  const total = options.total ?? texts.length;
  return {
    post: {
      platform: "instagram",
      kind: "carousel",
      externalId: `p${n}`,
      url: `https://example.com/p/${n}`,
      authorHandle: author,
      authorFollowers: 10_000,
      title: "",
      caption: "",
      publishedAt: null,
      slideUrls: Array.from({ length: total }, (_, i) => `https://example.com/p/${n}/${i + 1}.jpg`),
      metrics: { views: null, likes: 900, comments: 40, shares: null, saves: null },
      engagementValue: 1_000,
      outlierMultiplier: 4,
      outlierScore: 2,
      outlierReason: "4x the usual",
    },
    analysis: {
      visual_inspected: options.read ?? true,
      hook_text: texts[0] ?? "",
      hook_mechanism: "A claim against what the reader expects.",
      narrative_arc: "Problem, then answer.",
      visual_style: "Dark ground, white words.",
      cta_mechanism: "Asks for a save.",
      why_it_performed: "It is useful.",
      slides: texts.map((t, i) => ({ slide_index: i + 1, role: i === 0 ? "hook" : "point", extracted_text: t, word_count: t.split(/\s+/).length })),
    },
  };
}

const POSTS: StudiedPost[] = [
  studied(1, "anna", ["Prayer is not a wish list for heaven", "One two three", "One two three four five", "Save this"]),
  studied(2, "Anna", ["Your quiet time can be loud", "One two", "One two three four", "One two three four five six", "Share it"]),
  studied(3, "ben", ["Rest is an act of trust", "One two three four", "One two three", "Follow for more"]),
  studied(4, "cara", ["Grace is not a reward", "One", "One two three four five six seven"], { total: 5 }),
];

// ------------------------------------------------------------- the rules --

test("a rule stays only when posts from two or more creators show it", () => {
  const rules = readRules(
    {
      rules: [
        { kind: "hook", rule: "Open with a short claim against what the reader expects.", posts: [1, 3, 4] },
        { kind: "story", rule: "Give each middle slide one point.", posts: [1, 2] },
        { kind: "words", rule: "Speak to the reader as you.", posts: [1, 3, 99, "x"] },
        { kind: "ending", rule: "End with a request to save the post.", posts: [1] },
        { kind: "colour", rule: "Use dark grounds.", posts: [1, 3] },
        { kind: "hook", rule: "  open with a short claim against what the reader expects. ", posts: [2, 3] },
        { kind: "hook", rule: "Write: prayer is not a wish list for heaven.", posts: [1, 3] },
      ],
    },
    POSTS,
  );
  assert.deepEqual(rules, [
    { kind: "hook", text: "Open with a short claim against what the reader expects.", posts: 3, creators: 3 },
    { kind: "words", text: "Speak to the reader as you.", posts: 2, creators: 2 },
  ]);
});

test("a reply with no usable rule is asked for again, and the last attempt gives no rules", () => {
  const weak = { rules: [{ kind: "hook", rule: "Open with a question.", posts: [1, 2] }] };
  assert.throws(() => readRules(weak, POSTS, false), SchemaViolation);
  assert.deepEqual(readRules(weak, POSTS, true), []);
  assert.throws(() => readRules({ ideas: [] }, POSTS), SchemaViolation);
});

// ------------------------------------------------------------ the counts --

test("the counts come only from the posts whose slides were read", () => {
  const stats = styleStats([...POSTS, studied(5, "dan", ["Ten words here and here and here and here now", "x", "y"], { read: false })]);
  assert.deepEqual(stats, {
    posts: 4,
    slides: [4, 5, 5],
    first_slide_words: 6,
    middle_slide_words: [3, 4, 5],
    last_slide_words: 2,
  });
  assert.equal(styleStats(POSTS.slice(0, 2)), null, "two read posts are too few");
});

test("a report with too few posts or creators gets no writing style", async () => {
  const fromOne = await run({ posts: [POSTS[0]!, POSTS[1]!, studied(9, "anna", ["a", "b"])], mock: true });
  assert.equal(fromOne.ok, false);
  assert.equal(!fromOne.ok && fromOne.error.code, "too_few_posts");
  const two = await run({ posts: POSTS.slice(2), mock: true });
  assert.equal(!two.ok && two.error.code, "too_few_posts");
});

test("the text that a brand keeps lists the rules by kind, then the counts", () => {
  const text = writingStyleText({
    rules: [
      { kind: "ending", text: "Ask for a save.", posts: 3, creators: 2 },
      { kind: "hook", text: "Open with a claim.", posts: 4, creators: 3 },
    ],
    stats: { posts: 4, slides: [4, 5, 6], first_slide_words: 7, middle_slide_words: [12, 12, 12], last_slide_words: null },
    post_count: 4,
    creator_count: 3,
  });
  assert.equal(
    text,
    [
      "- First slide: Open with a claim.",
      "- Last slide: Ask for a save.",
      "- Slides in a post: 4 to 6 (median 5).",
      "- Words on the first slide: about 7.",
      "- Words on a middle slide: 12.",
    ].join("\n"),
  );
});

// --------------------------------------------- the report and the brand --

test("a report keeps its writing style, and a person saves it to a brand and changes it there", async () => {
  const study = createStudy(ws, "Writing style study", {
    platforms: ["tiktok", "instagram", "youtube"],
    useWatchlist: false,
    targets: [
      { platform: "instagram", handle: "thegodprotocol" },
      { platform: "tiktok", handle: "gracechurch" },
    ],
    queries: [],
    maxPerTarget: 10,
    topOutliers: 4,
  });
  const finished = await executeStudy(study.id, { mock: true });
  assert.equal(finished.status, "complete");
  const style = getStudy(study.id)!.writing_style;
  assert.ok(style, `no writing style: ${getStudy(study.id)!.writing_style_error}`);
  assert.ok(style.rules.length > 0);
  assert.ok(style.rules.every((r) => r.creators >= 2));
  assert.ok(finished.markdown?.includes("## Writing Style"));

  const brand = service.createBrand(ws, { name: "Quiet Hours", handle: "", website: "", brief: "", colors: [] });
  const app = express();
  app.use(express.json());
  app.use("/api/intel", withWorkspace(ws), intelApi);
  app.use("/api/brands", withWorkspace(ws), brandApi);
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const send = async (method: string, url: string, body: unknown) => {
    const res = await fetch(`${base}${url}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };

  try {
    const saved = await send("POST", `/intel/studies/${study.id}/writing-style/save`, { brand_id: brand.id });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    assert.equal(saved.json.writing_style, writingStyleText(style));
    assert.match(String(saved.json.writing_style_source), /^Research report "Writing style study", \d{4}-\d{2}-\d{2}$/);

    const edited = await send("PUT", `/brands/${brand.id}/writing-style`, { writing_style: "- Story: One point on each slide." });
    assert.equal(edited.status, 200);
    assert.equal(edited.json.writing_style, "- Story: One point on each slide.");
    assert.equal(edited.json.writing_style_source, saved.json.writing_style_source, "a hand change keeps the source");

    const cleared = await send("PUT", `/brands/${brand.id}/writing-style`, { writing_style: "   " });
    assert.equal(cleared.json.writing_style, "");
    assert.equal(cleared.json.writing_style_source, "");

    assert.equal((await send("PUT", `/brands/${brand.id}/writing-style`, { writing_style: "x".repeat(5_000) })).status, 400);
    assert.equal((await send("PUT", `/brands/${brand.id}/writing-style`, { writing_style: 7 })).status, 400);
    assert.equal((await send("PUT", `/brands/9999/writing-style`, { writing_style: "x" })).status, 404);
    assert.equal((await send("POST", `/intel/studies/${study.id}/writing-style/save`, {})).status, 400);
    assert.equal((await send("POST", `/intel/studies/${study.id}/writing-style/save`, { brand_id: 9999 })).status, 404);
    assert.equal((await send("POST", `/intel/studies/9999/writing-style/save`, { brand_id: brand.id })).status, 404);
  } finally {
    server.close();
  }
});
