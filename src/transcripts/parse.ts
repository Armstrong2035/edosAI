/**
 * Cuts a transcript into numbered segments, with a start and an end time when
 * the transcript has timestamps. The idea finder names ideas by segment
 * ranges, so the text and the times of an idea come from the transcript
 * exactly.
 *
 * It reads these forms:
 * - SRT and WebVTT cues ("00:01:02,500 --> 00:01:05,000").
 * - A timestamp at the start of a line ("[01:02] text", "1:02:03 text", or a
 *   timestamp alone on its line, as in a YouTube copy).
 * - A speaker line that ends with a timestamp ("Pastor James  1:02").
 * Other text has no times. It is cut into paragraphs.
 *
 * A form counts only when at least two lines use it and the times go up. Thus
 * a Bible reference such as "John 3:16" is not a timestamp.
 */

export interface Segment {
  /** Seconds from the start, or null when the transcript has no times. */
  start: number | null;
  end: number | null;
  text: string;
}

export interface ParsedTranscript {
  timed: boolean;
  segments: Segment[];
}

/** A segment grows to about this length before a new one starts. */
const TARGET_CHARS = 450;

// The minutes have up to three digits, because some copies of a long video
// write "107:51" and not "1:47:51".
const TS = String.raw`(\d{1,2}:)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?`;

function seconds(m: RegExpMatchArray, at: number): number {
  const h = m[at] ? Number(m[at]!.slice(0, -1)) : 0;
  return h * 3600 + Number(m[at + 1]) * 60 + Number(m[at + 2]) + (m[at + 3] ? Number(`0.${m[at + 3]}`) : 0);
}

/** Formats seconds as m:ss, or h:mm:ss from one hour. */
export function formatTime(s: number | null): string {
  if (s === null || !Number.isFinite(s)) return "";
  const t = Math.floor(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

const tidy = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

/** True when most of the times go up. A few steps down are allowed. */
function rising(times: number[]): boolean {
  let down = 0;
  for (let i = 1; i < times.length; i++) if (times[i]! < times[i - 1]!) down++;
  return down <= Math.max(0, Math.floor(times.length * 0.1));
}

interface Mark {
  line: number;
  time: number;
  end: number | null;
  /** Text on the same line as the mark. */
  rest: string;
}

function cueMarks(lines: string[]): Mark[] {
  const re = new RegExp(String.raw`^\s*${TS}\s*-->\s*${TS}`);
  const marks: Mark[] = [];
  lines.forEach((l, i) => {
    const m = l.match(re);
    if (m) marks.push({ line: i, time: seconds(m, 1), end: seconds(m, 5), rest: "" });
  });
  return marks;
}

function startMarks(lines: string[]): Mark[] {
  const re = new RegExp(String.raw`^\s*[\[(]?${TS}[\])]?(?:\s+|\s*[-–—:]\s*|$)(.*)$`);
  const marks: Mark[] = [];
  lines.forEach((l, i) => {
    const m = l.match(re);
    if (m) marks.push({ line: i, time: seconds(m, 1), end: null, rest: m[5] ?? "" });
  });
  return marks;
}

function speakerMarks(lines: string[]): Mark[] {
  const re = new RegExp(String.raw`^\s*\S.{0,40}?\s+[\[(]?${TS}[\])]?\s*$`);
  const marks: Mark[] = [];
  lines.forEach((l, i) => {
    const m = l.match(re);
    if (m && l.trim().split(/\s+/).length <= 6) marks.push({ line: i, time: seconds(m, 1), end: null, rest: "" });
  });
  return marks;
}

/** Turns marks into segments. The text of a mark runs to the next mark. */
function fromMarks(lines: string[], marks: Mark[], cues: boolean): Segment[] {
  const out: Segment[] = [];
  marks.forEach((mk, k) => {
    const stop = k + 1 < marks.length ? marks[k + 1]!.line : lines.length;
    let body = lines.slice(mk.line + 1, stop);
    // An SRT cue number sits on the line before the next time line.
    if (cues && k + 1 < marks.length && /^\s*\d+\s*$/.test(body[body.length - 1] ?? "")) body = body.slice(0, -1);
    const text = tidy([mk.rest, ...body].join(" ").replace(/^WEBVTT.*$/m, ""));
    if (text) out.push({ start: mk.time, end: mk.end, text });
  });
  // A segment without an end time ends where the next one starts.
  out.forEach((s, i) => {
    if (s.end === null) s.end = out[i + 1]?.start ?? s.start;
  });
  return out;
}

/** Joins short neighbours, so that a cue file does not give a thousand segments. */
function merge(segs: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of segs) {
    const last = out[out.length - 1];
    if (last && last.text.length + s.text.length + 1 <= TARGET_CHARS) {
      last.text = `${last.text} ${s.text}`;
      last.end = s.end;
    } else {
      out.push({ ...s });
    }
  }
  return out;
}

/** Cuts text without times into paragraphs, and long paragraphs into sentence groups. */
function untimed(text: string): Segment[] {
  const out: Segment[] = [];
  for (const para of text.split(/\n\s*\n/).map(tidy).filter(Boolean)) {
    if (para.length <= TARGET_CHARS * 1.5) {
      out.push({ start: null, end: null, text: para });
      continue;
    }
    let cur = "";
    for (const sentence of para.split(/(?<=[.!?])\s+/)) {
      if (cur && cur.length + sentence.length + 1 > TARGET_CHARS) {
        out.push({ start: null, end: null, text: cur });
        cur = sentence;
      } else {
        cur = cur ? `${cur} ${sentence}` : sentence;
      }
    }
    if (cur) out.push({ start: null, end: null, text: cur });
  }
  return merge(out);
}

export function parseTranscript(text: string): ParsedTranscript {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const forms: Array<[Mark[], boolean]> = [
    [cueMarks(lines), true],
    [startMarks(lines), false],
    [speakerMarks(lines), false],
  ];
  for (const [marks, cues] of forms) {
    if (marks.length >= 2 && rising(marks.map((m) => m.time))) {
      const segments = merge(fromMarks(lines, marks, cues));
      if (segments.length) return { timed: true, segments };
    }
  }
  return { timed: false, segments: untimed(text) };
}

/** A list of inclusive segment ranges, such as [[3, 7], [12, 12]]. 0-based. */
export type Ranges = Array<[number, number]>;

/** The text of the segments in the ranges. Ranges that are apart are joined with " … ". */
export function textOf(segments: Segment[], ranges: Ranges): string {
  return ranges
    .map(([a, b]) => segments.slice(a, b + 1).map((s) => s.text).join(" "))
    .join(" … ");
}

/** The times of a part of a talk as one line, such as "12:24–15:12", or "" without times. */
export const timeText = (t: { start: number | null; end: number | null }): string =>
  t.start === null ? "" : `${formatTime(t.start)}–${formatTime(t.end)}`;

/** The first start and the last end of the ranges, or nulls without times. */
export function timesOf(segments: Segment[], ranges: Ranges): { start: number | null; end: number | null } {
  if (!ranges.length) return { start: null, end: null };
  return { start: segments[ranges[0]![0]]?.start ?? null, end: segments[ranges[ranges.length - 1]![1]]?.end ?? null };
}

/**
 * Checks ranges from the model or the browser. It sorts them, joins the ones
 * that touch, and refuses a range outside the transcript.
 */
export function cleanRanges(raw: unknown, count: number): Ranges {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("ranges must be a list of [first, last] segment numbers");
  const list: Ranges = raw.map((r) => {
    if (!Array.isArray(r) || r.length !== 2) throw new Error("each range must be [first, last]");
    const [a, b] = r.map(Number) as [number, number];
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < a || b >= count) {
      throw new Error(`the range [${String(r[0])}, ${String(r[1])}] is outside segments 0 to ${count - 1}`);
    }
    return [a, b];
  });
  list.sort((x, y) => x[0] - y[0]);
  const out: Ranges = [];
  for (const r of list) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
    else out.push([...r]);
  }
  return out;
}
