/**
 * The transcript parser reads the timestamp forms of real transcripts.
 *
 * A sermon of 108 minutes came with times such as "107:51". The parser read
 * only two digits of minutes, so it put the last 8 minutes and their
 * timestamps into one segment.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTranscript } from "../src/transcripts/parse.js";

/** A YouTube copy: a timestamp line before each caption line, every 2 seconds. */
function youtubeCopy(fromSeconds: number, toSeconds: number): string {
  const lines: string[] = [];
  for (let t = fromSeconds; t <= toSeconds; t += 2) {
    const stamp = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
    lines.push(`${stamp} words at second ${t} of the sermon go on here`, "");
  }
  return lines.join("\n");
}

test("a minute count above 99 is a timestamp, not text", () => {
  const { timed, segments } = parseTranscript(youtubeCopy(99 * 60, 102 * 60));

  assert.equal(timed, true);
  for (const s of segments) assert.doesNotMatch(s.text, /\b\d{2,3}:\d{2}\b/, `a timestamp leaked into: ${s.text}`);
  assert.equal(segments[segments.length - 1]!.start! >= 100 * 60, true, "no segment starts after 100 minutes");
});

test("a time with hours still reads as hours", () => {
  const { segments } = parseTranscript("1:02:03 first line of the talk\n1:02:09 second line of the talk\n");

  assert.equal(segments[0]!.start, 3723);
  assert.equal(segments[0]!.end, 3729);
});
