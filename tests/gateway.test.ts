/**
 * The model gateway records every live DeepSeek and OpenAI call, gives each
 * tool its own temperature setting, estimates USD cost from token usage, and
 * persists reports into the `model_calls` table when the DB recorder is active.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import Database from "better-sqlite3";
import { estimateCostUsd } from "../src/llm/pricing.js";
import { setModelCallRecorder, type ModelCallReport } from "../src/llm/gateway.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-gateway-"));
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.DEEPSEEK_API_KEY = "stub-deepseek";
process.env.OPENAI_API_KEY = "stub-openai";
process.env.VISION_SAMPLE_RATE = "1";

const { config } = await import("../src/config.js");
const { closeDb } = await import("../src/db/index.js");
const { installModelCallRecorder, listModelCalls } = await import("../src/db/repo.js");
const { TOOLS } = await import("../src/tools/registry.js");
const { templateRecordFromDir } = await import("../src/templates/registry.js");
const { parseTranscript } = await import("../src/transcripts/parse.js");

const originalFetch = globalThis.fetch;

after(() => {
  globalThis.fetch = originalFetch;
  setModelCallRecorder(null);
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("pricing distinguishes model prefixes and discounts cached tokens", () => {
  // 1M uncached input ($0.75) + 1M output ($4.50) = $5.25 for gpt-5.4-mini.
  assert.equal(estimateCostUsd("gpt-5.4-mini", 1_000_000, 0, 1_000_000), 5.25);
  assert.equal(estimateCostUsd("gpt-5.4-mini-2026-03-01", 1_000_000, 0, 1_000_000), 5.25);
  // Must not fall into gpt-5.4-mini when the model is full gpt-5.4 ($2.50 + $15.00 = $17.50).
  assert.equal(estimateCostUsd("gpt-5.4", 1_000_000, 0, 1_000_000), 17.5);
  // The slide writer: 1M input ($1.00) + 1M output ($5.00) = $6.00 for gpt-6.1-terra.
  assert.equal(estimateCostUsd("gpt-6.1-terra", 1_000_000, 0, 1_000_000), 6);
  // DeepSeek cache hits: 800k cached ($0.006/1M) + 200k uncached ($0.30/1M) + 100k out ($1.20/1M).
  assert.equal(estimateCostUsd("deepseek-chat", 1_000_000, 800_000, 100_000), 0.1848);
  assert.equal(estimateCostUsd("unknown-custom-model", 1000, 0, 500), null);
  assert.equal(estimateCostUsd("deepseek-chat", null, null, null), null);
});

test("each tool sends its own temperature and reports tokens, retries and drift fields", async () => {
  const reports: ModelCallReport[] = [];
  const sentBodies: Array<{ url: string; body: Record<string, unknown> }> = [];
  setModelCallRecorder((call) => reports.push(call));

  let deepseekReplies: Array<{ content: string; model?: string; fp?: string }> = [];
  let openaiReplies: Array<{ content: string; model?: string; fp?: string }> = [];
  globalThis.fetch = (async (input: unknown, init?: { body?: unknown }) => {
    const url = typeof input === "string" ? input : String((input as { url?: string }).url ?? input);
    const parsedBody = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    sentBodies.push({ url, body: parsedBody });

    if (url.includes("openai")) {
      const next = openaiReplies.shift() ?? {
        content: '{"verdict":"pass","issues":[],"note":""}',
        model: "gpt-5.4-mini-2026-03-01",
        fp: "fp_openai_1",
      };
      return new Response(
        JSON.stringify({
          id: "chatcmpl-v1",
          object: "chat.completion",
          created: 0,
          model: next.model ?? "gpt-5.4-mini-2026-03-01",
          system_fingerprint: next.fp ?? "fp_openai_1",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: next.content, refusal: null },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: 1200,
            completion_tokens: 40,
            total_tokens: 1240,
            prompt_tokens_details: { cached_tokens: 200 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    const next = deepseekReplies.shift() ?? { content: "{}" };
    return new Response(
      JSON.stringify({
        model: next.model ?? "deepseek-flash",
        system_fingerprint: next.fp ?? "fp_ds_42",
        choices: [{ message: { content: next.content } }],
        usage: {
          prompt_tokens: 1000,
          completion_tokens: 250,
          prompt_cache_hit_tokens: 600,
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;

  const segments = parseTranscript("[0:00] First line of talk.\n[0:15] Second line of talk.").segments;
  const role = templateRecordFromDir(path.join(config.templatesDir, "bold-quote-v1"));
  const slideDir = path.join(config.templatesDir, "god-protocol-editorial-v1", "fixtures", "reference");
  const slideImage = path.join(slideDir, fs.readdirSync(slideDir).find((f) => f.endsWith(".png"))!);

  // 1. find_ideas (temperature 0.2)
  deepseekReplies = [{ content: JSON.stringify({ ideas: [{ title: "T", summary: "S", ranges: [[0, 0]] }] }) }];
  const found = await TOOLS.find_ideas({ segments, maxIdeas: 3, archetypes: [] });
  assert.equal(found.ok, true);
  assert.equal(sentBodies.at(-1)!.body.temperature, 0.2);

  // 2. refine_idea (temperature 0.3)
  deepseekReplies = [{ content: JSON.stringify({ title: "T2", summary: "S2", ranges: [[0, 0]] }) }];
  const refined = await TOOLS.refine_idea({
    segments,
    idea: { title: "T", summary: "S", ranges: [[0, 0]], archetype: null },
    otherRanges: [],
    note: "tighten",
    archetypes: [],
  });
  assert.equal(refined.ok, true);
  assert.equal(sentBodies.at(-1)!.body.temperature, 0.3);

  // 3. write_slides via the OpenAI slide writer with one schema retry (omits temperature for gpt-5 and later)
  openaiReplies = [
    { content: JSON.stringify({ slide_count: 99, slides: [] }), fp: "fp_try_1" },
    {
      content: JSON.stringify({
        slide_count: 3,
        slides: [
          { slide_index: 1, hook: "Hook" },
          { slide_index: 2, body: "Body" },
          { slide_index: 3, cta: "Close" },
        ],
      }),
      fp: "fp_try_2",
    },
  ];
  const slides = await TOOLS.write_slides({
    inputText: "Faith grows while you wait. Patience finishes its work.",
    schema: role.slot_schema,
    variantIndex: 0,
    archetype: null,
  });
  assert.equal(slides.ok, true);
  assert.equal("temperature" in sentBodies.at(-1)!.body, false);

  // 4. rewrite_slot via the OpenAI slide writer (omits temperature for gpt-5 and later)
  openaiReplies = [{ content: "Shorter line", fp: "fp_rewrite_1" }];
  const rewritten = await TOOLS.rewrite_slot({
    inputText: "Faith grows while you wait.",
    schema: role.slot_schema,
    archetype: null,
    slideIndex: 2,
    slotName: "body",
    currentText: "A much longer line than fits",
    targetChars: 14,
  });
  assert.equal(rewritten.ok, true);
  assert.equal("temperature" in sentBodies.at(-1)!.body, false);

  // 5. check_slide (OpenAI reasoning model: omits temperature by default)
  const checked = await TOOLS.check_slide({ imagePath: slideImage, slideIndex: 1 });
  assert.equal(checked.ok, true);
  assert.equal("temperature" in sentBodies.at(-1)!.body, false);

  assert.equal(reports.length, 6);
  const [rFind, rRefine, rTry1, rTry2, rRewrite, rVision] = reports;

  assert.equal(rFind!.tool, "find_ideas");
  assert.equal(rFind!.temperature, 0.2);
  assert.equal(rFind!.responseModel, "deepseek-flash");
  assert.equal(rFind!.systemFingerprint, "fp_ds_42");
  assert.equal(rFind!.inputTokens, 1000);
  assert.equal(rFind!.cachedTokens, 600);
  assert.equal(rFind!.outputTokens, 250);
  assert.ok(rFind!.costUsd !== null && rFind!.costUsd > 0);

  assert.equal(rRefine!.tool, "refine_idea");
  assert.equal(rRefine!.temperature, 0.3);

  assert.equal(rTry1!.tool, "write_slides");
  assert.equal(rTry1!.provider, "openai");
  assert.equal(rTry1!.attempt, 1);
  assert.equal(rTry1!.status, "bad_reply");
  assert.equal(rTry1!.systemFingerprint, "fp_try_1");
  assert.match(rTry1!.error ?? "", /outside allowed range/);
  assert.equal(rTry2!.tool, "write_slides");
  assert.equal(rTry2!.provider, "openai");
  assert.equal(rTry2!.attempt, 2);
  assert.equal(rTry2!.status, "ok");
  assert.equal(rTry2!.systemFingerprint, "fp_try_2");
  assert.equal(rTry1!.promptFingerprint, rTry2!.promptFingerprint);

  assert.equal(rRewrite!.tool, "rewrite_slot");
  assert.equal(rRewrite!.provider, "openai");
  assert.equal(rRewrite!.temperature, null);

  assert.equal(rVision!.tool, "check_slide");
  assert.equal(rVision!.provider, "openai");
  assert.equal(rVision!.temperature, null);
  assert.equal(rVision!.responseModel, "gpt-5.4-mini-2026-03-01");
  assert.equal(rVision!.systemFingerprint, "fp_openai_1");
  assert.equal(rVision!.cachedTokens, 200);
  assert.ok(rVision!.costUsd !== null && rVision!.costUsd > 0);
});

test("installModelCallRecorder persists calls into the model_calls table", async () => {
  installModelCallRecorder();
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        id: "chatcmpl-db-1",
        object: "chat.completion",
        created: 0,
        model: "gpt-5.4-mini-2026-03-01",
        system_fingerprint: "fp_db_1",
        choices: [{ index: 0, message: { role: "assistant", content: "Trimmed slot", refusal: null }, finish_reason: "stop" }],
        usage: {
          prompt_tokens: 500,
          completion_tokens: 20,
          total_tokens: 520,
          prompt_tokens_details: { cached_tokens: 400 },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )) as typeof fetch;

  const role = templateRecordFromDir(path.join(config.templatesDir, "bold-quote-v1"));
  const out = await TOOLS.rewrite_slot({
    inputText: "Faith grows while you wait.",
    schema: role.slot_schema,
    archetype: null,
    slideIndex: 2,
    slotName: "body",
    currentText: "Too long for the box",
    targetChars: 12,
  });
  assert.equal(out.ok, true);

  const rows = listModelCalls(10);
  assert.equal(rows.length, 1);
  const row = rows[0]!;
  assert.equal(row.tool, "rewrite_slot");
  assert.equal(row.provider, "openai");
  assert.equal(row.requested_model, config.writer.openaiModel);
  assert.equal(row.response_model, "gpt-5.4-mini-2026-03-01");
  assert.equal(row.system_fingerprint, "fp_db_1");
  assert.equal(row.temperature, null);
  assert.equal(row.attempt, 1);
  assert.equal(row.input_tokens, 500);
  assert.equal(row.cached_tokens, 400);
  assert.equal(row.output_tokens, 20);
  assert.equal(row.status, "ok");
  assert.equal(row.error, null);
  assert.ok(row.cost_usd !== null && row.cost_usd > 0);

  // Confirm schema.sql applies cleanly to a fresh in-memory database too.
  const mem = new Database(":memory:");
  mem.exec(fs.readFileSync(path.join(config.root, "src", "db", "schema.sql"), "utf8"));
  const cols = (mem.prepare(`PRAGMA table_info(model_calls)`).all() as Array<{ name: string }>).map((c) => c.name);
  assert.ok(cols.includes("cost_usd") && cols.includes("cached_tokens") && cols.includes("system_fingerprint"));
  mem.close();
});
