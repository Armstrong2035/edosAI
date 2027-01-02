import type { YoutubeErrorCode } from "../tools/fetch_youtube_transcript/tool.js";

/** The HTTP status for each error of the YouTube tool. The create form and the try on the landing page use it. */
export const YOUTUBE_STATUS: Record<YoutubeErrorCode, number> = {
  bad_link: 400,
  blocked: 429,
  captions_off: 422,
  unavailable: 422,
  no_captions: 422,
  timeout: 504,
  failed: 502,
};
