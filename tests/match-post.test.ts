/**
 * match_post with both models on (the network is stubbed):
 * - by default, DeepSeek reads the slides, with the images in the request and
 *   the reasoning off,
 * - with MATCH_POST_VISION=openai, OpenAI reads the slides,
 * - when the slide read fails (for example, no credits), the caption answer is
 *   a guess: its confidence is "low", and its reason names the error.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-match-"));
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.DB_PATH = path.join(tmpDir, "match.db");
process.env.DEEPSEEK_API_KEY = "stub";
process.env.OPENAI_API_KEY = "stub";

const { TOOLS } = await import("../src/tools/registry.js");
const { config } = await import("../src/config.js");

// A 1x1 PNG: the tool only reads the file and sends it on.
const slide = path.join(tmpDir, "slide.png");
fs.writeFileSync(slide, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const captionReply = { match: true, confidence: "medium", reason: "The caption sums up a sermon." };
const slidesReply = { match: true, confidence: "high", reason: "Slide 2 lists the sermon points.", cover_text: "SERMON EXCERPT" };

const deepseekAnswer = (reply: object): Response =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }), { status: 200 });

const openaiAnswer = (reply: object): Response =>
  new Response(
    JSON.stringify({
      id: "x",
      object: "chat.completion",
      created: 0,
      model: "stub",
      choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(reply), refusal: null }, finish_reason: "stop" }],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );

const noCredits = (status: number, message: string): Response =>
  new Response(JSON.stringify({ error: { message, type: "invalid_request_error" } }), {
    status,
    headers: { "content-type": "application/json" },
  });

interface SentRequest {
  provider: "openai" | "deepseek";
  body: Record<string, unknown>;
}

interface Answers {
  /** The answer to a DeepSeek call with images. */
  deepseekSlides?: () => Response;
  /** The answer to an OpenAI call. */
  openai?: () => Response;
}

/**
 * Stubs the network for one test and keeps each request. A DeepSeek call with
 * the vision model gets `deepseekSlides`. Other DeepSeek calls get the caption reply.
 */
async function withModels(answers: Answers, check: (sent: SentRequest[]) => Promise<void>): Promise<void> {
  const realFetch = globalThis.fetch;
  const sent: SentRequest[] = [];
  globalThis.fetch = (async (input: unknown, init?: { body?: unknown }) => {
    const url = typeof input === "string" ? input : String((input as { url?: string }).url ?? input);
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    if (url.includes("openai")) {
      sent.push({ provider: "openai", body });
      return answers.openai ? answers.openai() : noCredits(500, "no OpenAI answer in this test");
    }
    sent.push({ provider: "deepseek", body });
    if (body.model === config.deepseek.visionModel && answers.deepseekSlides) return answers.deepseekSlides();
    return deepseekAnswer(captionReply);
  }) as typeof fetch;
  try {
    await check(sent);
  } finally {
    globalThis.fetch = realFetch;
  }
}

/** Sets MATCH_POST_VISION for one test. */
async function withSlideReader(reader: "openai" | "deepseek", check: () => Promise<void>): Promise<void> {
  const intel = config.intel as { matchVision: "openai" | "deepseek" };
  const before = intel.matchVision;
  intel.matchVision = reader;
  try {
    await check();
  } finally {
    intel.matchVision = before;
  }
}

const input = {
  request: "sermon recaps written on the slides",
  authorHandle: "church",
  caption: "Here are the points from Sunday's sermon.",
  totalSlides: 6,
  imagePaths: [slide, slide],
};

test("by default, DeepSeek reads the slides with the reasoning off", async () => {
  await withModels({ deepseekSlides: () => deepseekAnswer(slidesReply) }, async (sent) => {
    const answer = await TOOLS.match_post(input);
    assert.ok(answer.ok);
    assert.equal(answer.verdict.slidesRead, true);
    assert.equal(answer.verdict.confidence, "high");
    assert.equal(answer.verdict.coverText, "SERMON EXCERPT");

    assert.deepEqual(
      sent.map((r) => r.provider),
      ["deepseek"],
    );
    const body = sent[0].body;
    assert.equal(body.model, config.deepseek.visionModel);
    assert.deepEqual(body.thinking, { type: "disabled" });
    const messages = body.messages as { role: string; content: { type: string; image_url?: { url: string }; text?: string }[] }[];
    const parts = messages[0].content;
    assert.deepEqual(
      parts.map((p) => p.type),
      ["image_url", "image_url", "text"],
    );
    assert.match(parts[0].image_url?.url ?? "", /^data:image\/png;base64,iVBOR/);
    assert.match(parts[2].text ?? "", /sermon recaps written on the slides/);
  });
});

test("the other DeepSeek tools keep their model and send no thinking switch", async () => {
  await withModels({}, async (sent) => {
    await withSlideReader("openai", async () => {
      // OpenAI fails here, so the caption call is the only DeepSeek call.
      const answer = await TOOLS.match_post(input);
      assert.ok(answer.ok);
    });
    const deepseek = sent.filter((r) => r.provider === "deepseek");
    assert.equal(deepseek.length, 1);
    assert.equal(deepseek[0].body.model, config.deepseek.model);
    assert.equal("thinking" in deepseek[0].body, false);
  });
});

test("with MATCH_POST_VISION=openai, OpenAI reads the slides", async () => {
  await withSlideReader("openai", async () => {
    await withModels({ openai: () => openaiAnswer(slidesReply) }, async (sent) => {
      const answer = await TOOLS.match_post(input);
      assert.ok(answer.ok);
      assert.equal(answer.verdict.slidesRead, true);
      assert.equal(answer.verdict.coverText, "SERMON EXCERPT");
      assert.deepEqual(
        sent.map((r) => r.provider),
        ["openai"],
      );
    });
  });
});

test("after a failed slide read, the caption answer is a guess with low confidence", async () => {
  await withModels({ deepseekSlides: () => noCredits(402, "Insufficient Balance") }, async () => {
    const answer = await TOOLS.match_post(input);
    assert.ok(answer.ok);
    assert.equal(answer.verdict.slidesRead, false);
    assert.equal(answer.verdict.confidence, "low");
    assert.match(answer.verdict.reason, /The slides were not read \(.*Insufficient Balance.*\)\. From the caption: The caption sums up a sermon\./);
  });
});
