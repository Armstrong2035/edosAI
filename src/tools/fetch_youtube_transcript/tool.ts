import {
  YoutubeTranscriptDisabledError,
  YoutubeTranscriptNotAvailableError,
  YoutubeTranscriptNotAvailableLanguageError,
  YoutubeTranscriptTooManyRequestError,
  YoutubeTranscriptVideoUnavailableError,
} from "youtube-transcript";
import { config } from "../../config.js";
import { formatTime, type Segment } from "../../transcripts/parse.js";
import { failure, messageOf, type Failure } from "../contract.js";
import { videoTitle, viaApify, viaLibrary } from "./backends.js";

/**
 * fetch_youtube_transcript: the captions of a YouTube video, from a pasted
 * link or a bare video id.
 *
 * It returns the captions as transcript text with [mm:ss] timestamps.
 * parseTranscript in src/transcripts/parse.ts reads the same form, so the
 * timing survives into the segments. backends.ts says how each backend works.
 */

export interface Input {
  /** A watch, youtu.be, shorts, embed or live link, or an 11-character video id. */
  link: string;
  /** The default is config.youtube.captionsBackend. */
  backend?: "library" | "apify";
}

export interface YoutubeTranscript {
  videoId: string;
  title: string;
  /** The captions as [mm:ss] text lines. parseTranscript keeps the timing. */
  text: string;
  segments: Segment[];
}

export type YoutubeErrorCode =
  | "bad_link"
  | "blocked"
  | "captions_off"
  | "unavailable"
  | "no_captions"
  | "timeout"
  | "failed";

export type Output = { ok: true; transcript: YoutubeTranscript } | Failure<YoutubeErrorCode>;

/** Returns the 11-character video id of a YouTube link, or null. */
export function parseVideoId(input: string): string | null {
  const bare = input.trim();
  if (/^[\w-]{11}$/.test(bare)) return bare;
  let u: URL;
  try {
    u = new URL(input.includes("://") ? input : `https://${input}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  if (host === "youtu.be") {
    const id = u.pathname.slice(1).split("/")[0];
    return /^[\w-]{11}$/.test(id ?? "") ? (id ?? null) : null;
  }
  if (host !== "youtube.com" && !host.endsWith(".youtube.com")) return null;
  const v = u.searchParams.get("v");
  if (v && /^[\w-]{11}$/.test(v)) return v;
  const m = u.pathname.match(/\/(?:shorts|embed|live)\/([\w-]{11})/);
  return m?.[1] ?? null;
}

/** Turns an error of a backend into the Failure of this tool. */
function failureOf(err: unknown): Failure<YoutubeErrorCode> {
  if (err instanceof YoutubeTranscriptTooManyRequestError) {
    return failure(
      "blocked",
      "YouTube blocks this IP for now. Try again in a few minutes, or set YT_CAPTIONS_BACKEND=apify on the server.",
    );
  }
  if (err instanceof YoutubeTranscriptDisabledError) return failure("captions_off", "captions are off for this video");
  if (err instanceof YoutubeTranscriptVideoUnavailableError) return failure("unavailable", "the video is unavailable");
  if (err instanceof YoutubeTranscriptNotAvailableError || err instanceof YoutubeTranscriptNotAvailableLanguageError) {
    return failure("no_captions", "the video has no captions");
  }
  // The signals of backends.ts stop a request at the deadline with this error.
  if (err instanceof Error && err.name === "TimeoutError") {
    return failure(
      "timeout",
      `the captions did not arrive in ${config.youtube.fetchLimitSeconds} seconds. Try again in a minute`,
    );
  }
  return failure("failed", messageOf(err));
}

export async function run(input: Input): Promise<Output> {
  const videoId = parseVideoId(input.link);
  if (!videoId) return failure("bad_link", `"${input.link}" is not a YouTube link`);

  const backend = input.backend ?? config.youtube.captionsBackend;
  const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const deadline = Date.now() + config.youtube.fetchLimitSeconds * 1000;
  try {
    const segments =
      backend === "apify" ? await viaApify(videoUrl, videoId, deadline) : await viaLibrary(videoId, deadline);
    const text = segments.map((s) => `[${formatTime(s.start)}] ${s.text}`).join("\n");
    return { ok: true, transcript: { videoId, title: await videoTitle(videoId, deadline), text, segments } };
  } catch (err) {
    return failureOf(err);
  }
}
