/**
 * The try on the landing page (/api/try): a visitor with no account finds the
 * ideas of a YouTube talk, and a new account claims them as its first transcript.
 * The tools here use no network: the test gives the route its own YouTube and
 * arc-finder tools. The tests run in order, because the daily limits count every try.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-try-"));
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.TEMPLATES_DIR = path.join(tmpDir, "templates");
process.env.DB_PATH = path.join(tmpDir, "storage", "carousel.db");
process.env.DEEPSEEK_API_KEY = "";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-with-at-least-32-chars";
process.env.ENABLE_TRY = "1";
process.env.TRY_PER_VISITOR_PER_DAY = "2";
process.env.TRY_MODEL_CALLS_PER_DAY = "3";
fs.mkdirSync(process.env.TEMPLATES_DIR, { recursive: true });

const express = (await import("express")).default;
const { closeDb } = await import("../src/db/index.js");
const { authHandler, ensureAuth } = await import("../src/server/auth.js");
const { createTryApi } = await import("../src/server/tryRoutes.js");
const { getTranscript, listIdeas } = await import("../src/transcripts/store.js");

/** A talk of 24 timed lines, 5 seconds apart. The parser joins them into 5 segments of about 25 seconds. */
const talkText = Array.from(
  { length: 24 },
  (_, k) =>
    `[${Math.floor((k * 5) / 60)}:${String((k * 5) % 60).padStart(2, "0")}] Line ${k + 1} of the talk says one clear thing about posting less and saying more.`,
).join("\n");

let arcCalls = 0;
let arcWaitMs = 0;
const tools = {
  fetch_youtube_transcript: async ({ link }: { link: string }) => {
    const videoId = link.slice(-11);
    if (videoId === "noCaptions1") return { ok: false, error: { code: "no_captions", message: "the video has no captions" } };
    return { ok: true, transcript: { videoId, title: `Talk ${videoId}`, text: talkText, segments: [] } };
  },
  find_arcs: async ({ segments }: { segments: Array<unknown> }) => {
    arcCalls++;
    if (arcWaitMs) await new Promise((r) => setTimeout(r, arcWaitMs));
    return {
      ok: true,
      sections: [{ first: 0, last: segments.length - 1, teaching: true, label: "The talk" }],
      arcs: [
        { title: "Post less", central_idea: "Three posts a week beat seven.", primary: [[0, 1]], context: [] },
        { title: "Say more", central_idea: "One idea in each post.", primary: [[2, 3]], context: [[4, 4]] },
      ],
    };
  },
};

await ensureAuth();
const app = express();
app.all("/api/auth/*", authHandler);
app.use(express.json());
app.use("/api/try", createTryApi(tools as never));
const server = app.listen(0);
let base = "";

before(() => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

type TryAnswer = { token?: string; title?: string; ideas?: Array<{ title: string; central_idea: string; time_text: string }>; code?: string };

/** One try from one visitor. The visitor is an IP address in CF-Connecting-IP. */
async function tryVideo(visitor: string, url: string): Promise<{ status: number; body: TryAnswer }> {
  const res = await fetch(`${base}/api/try`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": visitor },
    body: JSON.stringify({ url }),
  });
  return { status: res.status, body: (await res.json()) as TryAnswer };
}

/** A new account. It returns the cookie of its session. */
async function signUp(name: string): Promise<string> {
  const res = await fetch(`${base}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ name, email: `${name}@example.com`, password: "a-long-password" }),
  });
  assert.equal(res.status, 200, `the sign-up of ${name} failed`);
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

async function claim(token: string, cookie: string | null): Promise<{ status: number; id?: number }> {
  const res = await fetch(`${base}/api/try/${token}/claim`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base, ...(cookie ? { cookie } : {}) },
    body: "{}",
  });
  const body = (await res.json()) as { id?: number };
  return { status: res.status, id: body.id };
}

let firstToken = "";

test("a visitor sees the ideas of a talk, and a second visitor of the same video costs no model call", async () => {
  const one = await tryVideo("10.0.0.1", "https://youtu.be/talkAAAAAAA");
  assert.equal(one.status, 200);
  assert.equal(one.body.title, "Talk talkAAAAAAA");
  assert.deepEqual(
    one.body.ideas?.map((i) => [i.title, i.time_text]),
    [
      ["Post less", "0:00–0:50"],
      ["Say more", "0:50–1:40"],
    ],
  );
  assert.ok(one.body.token && one.body.token.length >= 20, "the try has no token");
  firstToken = one.body.token!;

  const two = await tryVideo("10.0.0.2", "https://www.youtube.com/watch?v=talkAAAAAAA");
  assert.equal(two.status, 200);
  assert.notEqual(two.body.token, firstToken, "two visitors share one token");
  assert.equal(arcCalls, 1, "the second try of the video called the arc finder again");
});

test("two visitors who paste a new video at the same time share one model call", async () => {
  arcWaitMs = 150;
  const [a, b] = await Promise.all([
    tryVideo("10.0.0.3", "https://youtu.be/talkBBBBBBB"),
    tryVideo("10.0.0.4", "https://youtu.be/talkBBBBBBB"),
  ]);
  arcWaitMs = 0;
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(arcCalls, 2);
});

test("a link that is not a video, and a video with no captions, get an error that says so", async () => {
  const notVideo = await tryVideo("10.0.0.5", "https://vimeo.com/123456789");
  assert.equal(notVideo.status, 400);
  assert.equal(notVideo.body.code, "bad_link");

  const silent = await tryVideo("10.0.0.5", "https://youtu.be/noCaptions1");
  assert.equal(silent.status, 422);
  assert.equal(silent.body.code, "no_captions");
  assert.equal(arcCalls, 2, "a video with no captions called the arc finder");
});

test("each visitor has a daily limit, and the arc finder has a daily limit for all visitors", async () => {
  // A failed try does not count, so visitor 10.0.0.5 still has both tries.
  assert.equal((await tryVideo("10.0.0.5", "https://youtu.be/talkAAAAAAA")).status, 200);
  assert.equal((await tryVideo("10.0.0.5", "https://youtu.be/talkAAAAAAA")).status, 200);
  const third = await tryVideo("10.0.0.5", "https://youtu.be/talkAAAAAAA");
  assert.equal(third.status, 429);
  assert.equal(third.body.code, "try_limit");

  // The limit is 3 model calls a day. The calls so far: talkAAAAAAA and talkBBBBBBB.
  assert.equal((await tryVideo("10.0.0.6", "https://youtu.be/talkCCCCCCC")).status, 200);
  const closed = await tryVideo("10.0.0.7", "https://youtu.be/talkDDDDDDD");
  assert.equal(closed.status, 503);
  assert.equal(closed.body.code, "try_closed");
  assert.equal(arcCalls, 3);
  // A video that a visitor tried before needs no model call, so it still works.
  assert.equal((await tryVideo("10.0.0.7", "https://youtu.be/talkCCCCCCC")).status, 200);
});

test("a new account claims a try once, as a transcript with its ideas, and no other account can", async () => {
  assert.equal((await claim(firstToken, null)).status, 401);

  const ada = await signUp("ada");
  const first = await claim(firstToken, ada);
  assert.equal(first.status, 201);
  const transcript = getTranscript(first.id!);
  assert.ok(transcript, "the claim made no transcript");
  assert.equal(transcript.title, "Talk talkAAAAAAA");
  assert.equal(transcript.timed, true);
  assert.deepEqual(
    listIdeas(first.id!).map((i) => [i.kind, i.status, i.title, i.summary]),
    [
      ["arc", "draft", "Post less", "Three posts a week beat seven."],
      ["arc", "draft", "Say more", "One idea in each post."],
    ],
  );

  const again = await claim(firstToken, ada);
  assert.equal(again.status, 200);
  assert.equal(again.id, first.id, "a second claim made a second transcript");

  const ben = await signUp("ben");
  assert.equal((await claim(firstToken, ben)).status, 409);
  assert.equal((await claim("no-such-token-of-any-try", ben)).status, 404);
});
