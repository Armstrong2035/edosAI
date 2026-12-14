import { config, usingMockLLM } from "../../config.js";
import {
  ARC_IDEA_CHARS,
  ARC_MAX_MINUTES,
  ARC_MAX_WORDS,
  ARC_MIN_MINUTES,
  ARC_MIN_WORDS,
  ARC_TITLE_CHARS,
  ARCS_MAX_OUTPUT_TOKENS,
  MAX_ARCS,
  MAX_MEDIAN_ARC_WORDS,
  SECTION_LABEL_CHARS,
} from "../../behaviour/limits.js";
import { ARCS_SYSTEM_PROMPT, FIND_ARCS_PROMPT } from "../../behaviour/prompts/arcs.js";
import { chatJson } from "../../llm/deepseek.js";
import { fillPrompt } from "../../llm/fill.js";
import { segmentBlock } from "../../llm/ideaParts.js";
import { SchemaViolation } from "../../llm/json.js";
import { cleanText } from "../../llm/text.js";
import { cleanRanges, type Ranges, type Segment } from "../../transcripts/parse.js";
import { failure, messageOf, type Failure } from "../contract.js";
import { findArcsMock } from "./mock.js";
import type { Arc, TranscriptSection } from "../../types.js";

/**
 * find_arcs: the narrative arcs of a transcript. The model first maps the
 * whole transcript into sections, teaching or not. Then it gives every arc:
 * a title, a central idea, the primary segments and the context segments.
 *
 * The map must reach the last segment, so a reply that stops early is not
 * usable. A reply that is not usable is asked for again once. Without a
 * DeepSeek key, the offline mock cuts the transcript into equal parts.
 */

export interface Input {
  segments: Segment[];
}

export type Output =
  | { ok: true; sections: TranscriptSection[]; arcs: Arc[] }
  /** bad_reply: the reply was not usable on each call. failed: the call itself failed. */
  | Failure<"bad_reply" | "failed">;

export function buildArcsPrompt(segments: Segment[]): string {
  return fillPrompt(FIND_ARCS_PROMPT, {
    segments: segmentBlock(segments),
    last: segments.length - 1,
    label_chars: SECTION_LABEL_CHARS,
    title_chars: ARC_TITLE_CHARS,
    idea_chars: ARC_IDEA_CHARS,
    min_minutes: ARC_MIN_MINUTES,
    max_minutes: ARC_MAX_MINUTES,
    min_words: ARC_MIN_WORDS,
    max_words: ARC_MAX_WORDS,
  });
}

const isWhole = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

/**
 * Checks the map. The sections must follow each other with no gap and no
 * overlap, from segment 0 to the last segment. A map that stops early shows
 * that the model did not read to the end, so the reply is not usable.
 */
export function readSections(raw: unknown, count: number): TranscriptSection[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new SchemaViolation(`the reply has no "sections" map`);
  let next = 0;
  const sections = raw.map((item: unknown) => {
    const o = (item ?? {}) as Record<string, unknown>;
    if (!isWhole(o.first) || !isWhole(o.last) || o.last < o.first) {
      throw new SchemaViolation(`a section of the map has no good "first" and "last"`);
    }
    if (o.first !== next) {
      throw new SchemaViolation(`the map has a section that starts at segment ${o.first}, where segment ${next} is next`);
    }
    next = o.last + 1;
    return { first: o.first, last: o.last, teaching: o.teaching !== false, label: cleanText(o.label, SECTION_LABEL_CHARS) };
  });
  if (next !== count) throw new SchemaViolation(`the map ends at segment ${next - 1}, not at the last segment ${count - 1}`);
  return sections;
}

function rangesOrNull(raw: unknown, count: number): Ranges | null {
  try {
    return cleanRanges(raw, count);
  } catch {
    return null;
  }
}

/**
 * Reads one arc of a reply. Returns null when its primary ranges are not
 * good, or when it has no central idea, because an arc is its central idea.
 * Bad context ranges become [], because the arc is good without them.
 */
export function readArc(o: Record<string, unknown>, count: number): Arc | null {
  const primary = rangesOrNull(o.primary, count);
  const centralIdea = cleanText(o.central_idea, ARC_IDEA_CHARS);
  if (!primary || !centralIdea) return null;
  const context = Array.isArray(o.context) && o.context.length ? (rangesOrNull(o.context, count) ?? []) : [];
  return {
    title: cleanText(o.title, ARC_TITLE_CHARS) || cleanText(centralIdea, ARC_TITLE_CHARS),
    central_idea: centralIdea,
    primary,
    context,
  };
}

/** The median length of the arcs, in words of their primary segments. */
export function medianArcWords(arcs: Arc[], segments: Segment[]): number {
  const words = (i: number) => segments[i]!.text.split(/\s+/).filter(Boolean).length;
  const sizes = arcs
    .map((a) => a.primary.reduce((sum, [first, last]) => {
      for (let i = first; i <= last; i++) sum += words(i);
      return sum;
    }, 0))
    .sort((x, y) => x - y);
  return sizes[Math.floor((sizes.length - 1) / 2)] ?? 0;
}

/**
 * Checks the reply of the arc finder. It refuses a reply with no usable arc.
 * Before the last attempt, it also refuses arcs that are too long, because
 * the model sometimes cuts a talk into big parts. A reply like that is still
 * usable, so the last attempt keeps it.
 */
export function parseArcs(
  raw: unknown,
  segments: Segment[],
  lastAttempt = true,
): { sections: TranscriptSection[]; arcs: Arc[] } {
  const reply = (raw ?? {}) as { sections?: unknown; arcs?: unknown };
  const sections = readSections(reply.sections, segments.length);
  if (!Array.isArray(reply.arcs)) throw new SchemaViolation(`the reply has no "arcs" array`);
  const arcs = reply.arcs
    .map((o: unknown) => readArc((o ?? {}) as Record<string, unknown>, segments.length))
    .filter((a): a is Arc => a !== null)
    .sort((a, b) => a.primary[0]![0] - b.primary[0]![0])
    .slice(0, MAX_ARCS);
  if (arcs.length === 0) throw new SchemaViolation("the reply has no arc with good segment ranges and a central idea");
  const median = medianArcWords(arcs, segments);
  if (!lastAttempt && median > MAX_MEDIAN_ARC_WORDS) {
    throw new SchemaViolation(`the arcs are too long: the median arc has ${median} words, more than ${MAX_MEDIAN_ARC_WORDS}`);
  }
  return { sections, arcs };
}

export async function run(input: Input): Promise<Output> {
  if (usingMockLLM) return { ok: true, ...findArcsMock(input.segments) };

  try {
    const found = await chatJson(
      [
        { role: "system", content: ARCS_SYSTEM_PROMPT },
        { role: "user", content: buildArcsPrompt(input.segments) },
      ],
      (raw, lastAttempt) => parseArcs(raw, input.segments, lastAttempt),
      { tool: "find_arcs", temperature: config.temperatures.find_arcs, maxTokens: ARCS_MAX_OUTPUT_TOKENS },
    );
    return { ok: true, ...found };
  } catch (err) {
    return failure(err instanceof SchemaViolation ? "bad_reply" : "failed", messageOf(err));
  }
}
