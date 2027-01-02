import {
  YoutubeTranscript,
  YoutubeTranscriptNotAvailableLanguageError,
  YoutubeTranscriptTooManyRequestError,
} from "youtube-transcript";
import { config } from "../../config.js";
import type { Segment } from "../../transcripts/parse.js";

/**
 * The two ways to get the captions of a video, as in the poysis worker:
 * - "library": the youtube-transcript package. The default. It works from a
 *   home IP, and YouTube often blocks it from a datacenter IP.
 * - "apify": the karamelo full-channel transcript actor. It fetches captions
 *   through the Apify proxy pool, so it works where the library is blocked.
 *   It needs the APIFY_TOKEN environment variable.
 *
 * Both throw on a failure. The tool turns the error into its Output.
 *
 * Each function gets the deadline of the whole fetch, in milliseconds since
 * 1970. A request that is still open at the deadline stops with a TimeoutError.
 */

/** A signal that stops a request at the deadline. */
function untilDeadline(deadline: number): AbortSignal {
  return AbortSignal.timeout(Math.max(0, deadline - Date.now()));
}

/** The captions in config.youtube.captionLanguage, or the first captions when the video has none in that language. */
async function captionRows(videoId: string, fetchFn: typeof fetch) {
  try {
    return await YoutubeTranscript.fetchTranscript(videoId, { lang: config.youtube.captionLanguage, fetch: fetchFn });
  } catch (err) {
    if (!(err instanceof YoutubeTranscriptNotAvailableLanguageError)) throw err;
    return YoutubeTranscript.fetchTranscript(videoId, { fetch: fetchFn });
  }
}

/**
 * The library backend. On a 429 it waits and tries again, once for each wait
 * in config.youtube.retryWaitSeconds. The package gives offsets and durations
 * in milliseconds; the app uses seconds.
 */
export async function viaLibrary(videoId: string, deadline: number): Promise<Segment[]> {
  const waits = config.youtube.retryWaitSeconds;
  const fetchUntilDeadline: typeof fetch = (url, init) => fetch(url, { ...init, signal: untilDeadline(deadline) });
  for (let attempt = 0; ; attempt++) {
    try {
      const rows = await captionRows(videoId, fetchUntilDeadline);
      return rows.map((r) => {
        const start = r.offset / 1000;
        return {
          start,
          end: start + r.duration / 1000,
          text: r.text.replace(/\s+/g, " ").trim(),
        };
      });
    } catch (err) {
      const wait = waits[attempt];
      if (!(err instanceof YoutubeTranscriptTooManyRequestError) || wait === undefined) throw err;
      // A retry after the deadline comes too late, so the person gets the 429 now.
      if (Date.now() + wait * 1000 >= deadline) throw err;
      console.log(`[youtube] 429 — waiting ${wait}s before retry ${attempt + 1}/${waits.length}`);
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    }
  }
}

/**
 * The Apify backend. One actor run per video. It maps the json3 events to
 * segments the same way the poysis connector does: start and duration from
 * tStartMs and dDurationMs, the text from the utf8 fields of the segs.
 */
export async function viaApify(videoUrl: string, videoId: string, deadline: number): Promise<Segment[]> {
  const token = process.env.APIFY_TOKEN?.trim();
  if (!token) throw new Error("APIFY_TOKEN is not set. The apify backend needs it.");
  const endpoint =
    "https://api.apify.com/v2/acts/karamelo~youtube-full-channel-transcripts-extractor" +
    "/run-sync-get-dataset-items";
  // Apify also stops the run at the deadline, so a run that comes too late costs no more.
  const runSeconds = Math.max(1, Math.floor((deadline - Date.now()) / 1000));
  const res = await fetch(`${endpoint}?token=${encodeURIComponent(token)}&timeout=${runSeconds}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ urls: [videoUrl], outputFormat: "json3", maxVideos: 1, maxRetries: 5 }),
    signal: untilDeadline(deadline),
  });
  const raw = await res.text();
  let items: unknown;
  try {
    items = JSON.parse(raw);
  } catch {
    throw new Error(`apify answered HTTP ${res.status} without JSON: ${raw.slice(0, 200)}`);
  }
  if (!res.ok) throw new Error(`apify answered HTTP ${res.status}`);
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error(`no captions for video ${videoId} (apify): empty result`);
  }
  const first = items[0] as { status?: string; reason?: string; captions?: string };
  if (first.status !== "OK") {
    throw new Error(`no captions for video ${videoId} (apify): ${first.reason ?? "the run failed"}`);
  }
  const events = (JSON.parse(first.captions ?? "{}") as { events?: unknown }).events;
  if (!Array.isArray(events)) {
    throw new Error(`no captions for video ${videoId} (apify): empty events`);
  }
  const segments: Segment[] = [];
  for (const rawEvent of events) {
    const ev = rawEvent as { tStartMs?: number; dDurationMs?: number; segs?: Array<{ utf8?: string }> };
    const text = (ev.segs ?? []).map((s) => s.utf8 ?? "").join("").trim();
    if (!text) continue;
    const start = (ev.tStartMs ?? 0) / 1000;
    segments.push({
      start,
      end: start + (ev.dDurationMs ?? 0) / 1000,
      text,
    });
  }
  if (segments.length === 0) {
    throw new Error(`no captions for video ${videoId} (apify): empty events`);
  }
  return segments;
}

/** The video title from YouTube oEmbed. No key. Empty when it fails, because the title is optional. */
export async function videoTitle(videoId: string, deadline: number): Promise<string> {
  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`,
    )}&format=json`;
    const res = await fetch(url, { signal: untilDeadline(deadline) });
    if (!res.ok) return "";
    const data = (await res.json()) as { title?: unknown };
    return typeof data.title === "string" ? data.title : "";
  } catch {
    return "";
  }
}
