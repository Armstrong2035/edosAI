/**
 * The time limit of the YouTube transcript tool. Cloudflare ends a request to the app after
 * 100 seconds, and then the person sees no reason. So the tool answers before its limit:
 * - each backend stops at the limit with the code "timeout",
 * - the library backend gives "blocked" at once when its next retry ends after the limit.
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

process.env.YT_FETCH_LIMIT_SECONDS = "1";
process.env.APIFY_TOKEN = "test-token";

const { run } = await import("../src/tools/fetch_youtube_transcript/tool.js");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/**
 * A server that never answers. A request ends only when its signal stops it. The timer of
 * AbortSignal.timeout does not keep Node running, so the request keeps a timer open, as a
 * real connection keeps its socket open.
 */
const silentServer = (async (_input: unknown, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal;
    if (!signal) {
      reject(new Error("the request has no time limit"));
      return;
    }
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const connection = setInterval(() => undefined, 60_000);
    signal.addEventListener(
      "abort",
      () => {
        clearInterval(connection);
        reject(signal.reason);
      },
      { once: true },
    );
  })) as typeof fetch;

/** YouTube as it answers a server that it blocks: a captcha page with status 429. */
const blockingYouTube = (async () =>
  new Response('<html><div class="g-recaptcha"></div></html>', { status: 429 })) as typeof fetch;

test("the apify backend stops at the time limit with the code timeout", async () => {
  globalThis.fetch = silentServer;
  const started = Date.now();
  const out = await run({ link: "https://youtu.be/dQw4w9WgXcQ", backend: "apify" });
  const seconds = (Date.now() - started) / 1000;
  assert.equal(out.ok ? "ok" : out.error.code, "timeout");
  assert.ok(seconds < 3, `the fetch took ${seconds} s with a limit of 1 s`);
});

test("the library backend stops at the time limit with the code timeout", async () => {
  globalThis.fetch = silentServer;
  const started = Date.now();
  const out = await run({ link: "dQw4w9WgXcQ", backend: "library" });
  const seconds = (Date.now() - started) / 1000;
  assert.equal(out.ok ? "ok" : out.error.code, "timeout");
  assert.ok(seconds < 3, `the fetch took ${seconds} s with a limit of 1 s`);
});

test("the library backend gives blocked at once when its next retry ends after the time limit", async () => {
  globalThis.fetch = blockingYouTube;
  const started = Date.now();
  const out = await run({ link: "dQw4w9WgXcQ", backend: "library" });
  const seconds = (Date.now() - started) / 1000;
  assert.equal(out.ok ? "ok" : out.error.code, "blocked");
  assert.ok(seconds < 1, `the fetch took ${seconds} s, so it waited for a retry`);
});
