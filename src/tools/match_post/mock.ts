import type { PostMatch } from "../../types.js";

/**
 * The offline answer of `match_post`. A post matches when its caption has a
 * word of the request with four or more letters. The same input always gives
 * the same answer, so the tests can depend on it.
 */
export function matchPostMock(input: { request: string; caption: string }): PostMatch {
  const words = input.request.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  const caption = input.caption.toLowerCase();
  const found = words.filter((w) => caption.includes(w));
  return {
    match: found.length > 0,
    confidence: "medium",
    reason: found.length
      ? `Offline sample: the caption has the words ${found.join(", ")}.`
      : "Offline sample: the caption has no word of the request.",
    coverText: "",
    slidesRead: false,
  };
}
