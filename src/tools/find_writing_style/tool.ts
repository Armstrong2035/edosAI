import { config, usingMockLLM } from "../../config.js";
import {
  MAX_STYLE_RULES,
  MIN_STYLE_CREATORS,
  MIN_STYLE_POSTS,
  STYLE_COPY_WORDS,
  STYLE_RULE_CHARS,
  WRITING_STYLE_MAX_OUTPUT_TOKENS,
} from "../../behaviour/limits.js";
import { WRITING_STYLE_SYSTEM_PROMPT, WRITING_STYLE_USER_PROMPT } from "../../behaviour/prompts/intel.js";
import { chatJson } from "../../llm/deepseek.js";
import { fillPrompt } from "../../llm/fill.js";
import { SchemaViolation } from "../../llm/json.js";
import { cleanText } from "../../llm/text.js";
import { failure, messageOf, type Failure } from "../contract.js";
import type {
  CarouselDeconstruction,
  RankedSocialPost,
  WritingStyle,
  WritingStyleKind,
  WritingStyleRule,
  WritingStyleStats,
} from "../../types.js";
import { writingStyleMockReply } from "./mock.js";

/**
 * find_writing_style: how the top posts of a Research report write their
 * slides, as rules that the slide writer can follow.
 *
 * The model names the patterns and the posts that show each one. Code counts
 * the creators behind each rule and drops a rule from fewer than
 * MIN_STYLE_CREATORS creators. It drops a rule that copies the words of a
 * post. It counts the words on the slides that were read from the images.
 */

/** One studied top post and its analysis. */
export interface StudiedPost {
  post: RankedSocialPost;
  analysis: CarouselDeconstruction;
}

export interface Input {
  posts: StudiedPost[];
  mock?: boolean;
}

export type Output =
  | { ok: true; style: WritingStyle }
  /** too_few_posts: the report has too few studied posts or creators for a rule. */
  | Failure<"too_few_posts" | "bad_reply" | "failed">;

const KINDS: readonly WritingStyleKind[] = ["hook", "story", "words", "ending"];

const creatorOf = (p: StudiedPost) => p.post.authorHandle.trim().toLowerCase();

/** The number of different creators among the posts. */
export function countCreators(posts: StudiedPost[]): number {
  return new Set(posts.map(creatorOf)).size;
}

/** One numbered post, without its creator, as the prompt shows it. */
function postBlock(p: StudiedPost, number: number): string {
  const a = p.analysis;
  const slides = a.slides
    .map((s) => `  ${s.slide_index} · ${s.role} · ${wordCountOf(s)} words: ${s.extracted_text}`)
    .join("\n");
  return [
    `POST ${number} (${p.post.platform} ${p.post.kind}, ${p.post.outlierMultiplier.toFixed(1)}x the creator's usual engagement, slides read: ${a.visual_inspected ? "yes" : "no"})`,
    `Hook: ${a.hook_text} — ${a.hook_mechanism}`,
    `Story: ${a.narrative_arc}`,
    `Ending: ${a.cta_mechanism}`,
    slides ? `Slides:\n${slides}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildWritingStylePrompt(posts: StudiedPost[]): string {
  return fillPrompt(WRITING_STYLE_USER_PROMPT, {
    post_count: posts.length,
    creator_count: countCreators(posts),
    posts: posts.map((p, i) => postBlock(p, i + 1)).join("\n\n"),
    max_rules: MAX_STYLE_RULES,
  });
}

// ------------------------------------------------------------- the rules --

const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[’‘'`]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Every run of STYLE_COPY_WORDS words in the texts of the posts. */
function copyRuns(posts: StudiedPost[]): Set<string> {
  const runs = new Set<string>();
  for (const p of posts) {
    for (const text of [p.analysis.hook_text, ...p.analysis.slides.map((s) => s.extracted_text)]) {
      const words = wordsOf(text);
      for (let i = 0; i + STYLE_COPY_WORDS <= words.length; i++) {
        runs.add(words.slice(i, i + STYLE_COPY_WORDS).join(" "));
      }
    }
  }
  return runs;
}

/** True when the rule repeats STYLE_COPY_WORDS words in a row from a post. */
function copiesAPost(rule: string, runs: Set<string>): boolean {
  const words = wordsOf(rule);
  for (let i = 0; i + STYLE_COPY_WORDS <= words.length; i++) {
    if (runs.has(words.slice(i, i + STYLE_COPY_WORDS).join(" "))) return true;
  }
  return false;
}

/**
 * Checks the rules of a reply and counts their evidence. It keeps a rule with
 * a known kind, posts from at least MIN_STYLE_CREATORS creators, and words of
 * its own. A reply with no such rule is asked for again, except on the last
 * attempt: then the style has no rules, which is an honest answer.
 */
export function readRules(raw: unknown, posts: StudiedPost[], lastAttempt = true): WritingStyleRule[] {
  const list = (raw as { rules?: unknown } | null)?.rules;
  if (!Array.isArray(list)) throw new SchemaViolation('the reply has no "rules" list');

  const runs = copyRuns(posts);
  const seen = new Set<string>();
  const rules: WritingStyleRule[] = [];
  for (const item of list) {
    const entry = (item ?? {}) as Record<string, unknown>;
    const kind = KINDS.find((k) => k === entry.kind);
    const text = cleanText(entry.rule, STYLE_RULE_CHARS);
    if (!kind || !text || seen.has(text.toLowerCase()) || copiesAPost(text, runs)) continue;
    const numbers = Array.isArray(entry.posts) ? entry.posts.map(Number) : [];
    const shown = [...new Set(numbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= posts.length))].map(
      (n) => posts[n - 1]!,
    );
    const creators = countCreators(shown);
    if (creators < MIN_STYLE_CREATORS) continue;
    seen.add(text.toLowerCase());
    rules.push({ kind, text, posts: shown.length, creators });
  }

  if (rules.length === 0 && !lastAttempt) {
    throw new SchemaViolation(`no rule names posts from ${MIN_STYLE_CREATORS} or more creators in words of its own`);
  }
  return rules
    .sort((a, b) => b.creators - a.creators || b.posts - a.posts)
    .slice(0, MAX_STYLE_RULES);
}

// ------------------------------------------------------------- the counts --

/** The word count of a slide: the analysis count, or a count of its words. */
function wordCountOf(slide: CarouselDeconstruction["slides"][number]): number {
  return Number.isInteger(slide.word_count) && slide.word_count >= 0
    ? slide.word_count
    : wordsOf(slide.extracted_text).length;
}

/** The value at a share of the sorted values, by linear interpolation, rounded. */
function quantile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * share;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return Math.round(sorted[low]! + (sorted[high]! - sorted[low]!) * (at - low));
}

const quartiles = (values: number[]): [number, number, number] => [
  quantile(values, 0.25),
  quantile(values, 0.5),
  quantile(values, 0.75),
];

/**
 * The counts from the posts whose slide images were read. A post can have
 * more slides than were read. Then its last slide was not read, and each
 * read slide after the first counts as a middle slide.
 */
export function styleStats(posts: StudiedPost[]): WritingStyleStats | null {
  const read = posts.filter((p) => p.analysis.visual_inspected && p.analysis.slides.length >= 2);
  if (read.length < MIN_STYLE_POSTS) return null;

  const slideCounts: number[] = [];
  const firstWords: number[] = [];
  const middleWords: number[] = [];
  const lastWords: number[] = [];
  for (const p of read) {
    const slides = [...p.analysis.slides].sort((a, b) => a.slide_index - b.slide_index);
    const total = Math.max(p.post.slideUrls.length, slides.length);
    slideCounts.push(total);
    for (const s of slides) {
      if (s.slide_index === 1) firstWords.push(wordCountOf(s));
      else if (s.slide_index === total) lastWords.push(wordCountOf(s));
      else middleWords.push(wordCountOf(s));
    }
  }
  if (!firstWords.length || !middleWords.length) return null;
  return {
    posts: read.length,
    slides: quartiles(slideCounts),
    first_slide_words: quantile(firstWords, 0.5),
    middle_slide_words: quartiles(middleWords),
    last_slide_words: lastWords.length ? quantile(lastWords, 0.5) : null,
  };
}

/** The writing style from its rules and the posts. */
export function styleOf(rules: WritingStyleRule[], posts: StudiedPost[]): WritingStyle {
  return { rules, stats: styleStats(posts), post_count: posts.length, creator_count: countCreators(posts) };
}

export async function run(input: Input): Promise<Output> {
  const posts = input.posts;
  const creators = countCreators(posts);
  if (posts.length < MIN_STYLE_POSTS || creators < MIN_STYLE_CREATORS) {
    const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
    return failure(
      "too_few_posts",
      `The report studied ${count(posts.length, "top post")} from ${count(creators, "creator")}. ` +
        `A writing style needs at least ${MIN_STYLE_POSTS} posts from ${MIN_STYLE_CREATORS} creators.`,
    );
  }
  if (input.mock || usingMockLLM) {
    return { ok: true, style: styleOf(readRules(writingStyleMockReply(posts.length), posts), posts) };
  }

  try {
    const rules = await chatJson(
      [
        { role: "system", content: WRITING_STYLE_SYSTEM_PROMPT },
        { role: "user", content: buildWritingStylePrompt(posts) },
      ],
      (raw, lastAttempt) => readRules(raw, posts, lastAttempt),
      {
        tool: "find_writing_style",
        temperature: config.temperatures.find_writing_style,
        maxTokens: WRITING_STYLE_MAX_OUTPUT_TOKENS,
      },
    );
    return { ok: true, style: styleOf(rules, posts) };
  } catch (err) {
    return failure(err instanceof SchemaViolation ? "bad_reply" : "failed", messageOf(err));
  }
}
