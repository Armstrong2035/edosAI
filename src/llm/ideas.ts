import { usingMockLLM } from "../config.js";
import { chat } from "./deepseek.js";
import { SchemaViolation, parseJsonLoose } from "./validate.js";
import type { Archetype, Idea } from "../types.js";

/**
 * Splits one long text, such as a talk transcript, into separate ideas. Each
 * idea carries the part of the source that it comes from, so that each idea
 * can start its own run with the normal pipeline.
 */

export const MAX_IDEAS = 10;
/** The longest source text that the idea finder accepts, in characters. */
export const MAX_SOURCE_CHARS = 200_000;
/** The shortest idea text that can start a run. The run form has the same limit. */
const MIN_IDEA_CHARS = 40;
const MAX_IDEA_CHARS = 4000;

export const IDEAS_SYSTEM_PROMPT = `You are a content editor. You read one long text, such as the
transcript of a talk, and find the separate ideas in it. Each
idea must be strong enough to carry one social media carousel
on its own.

Rules:
- An idea is one claim, lesson, story or argument. Two ideas
  must not cover the same point.
- Skip greetings, announcements, sponsor reads and housekeeping.
- Do not state a fact that is not in the text.
- Return valid JSON only. No text outside the JSON object.`;

export function buildIdeasPrompt(text: string, maxIdeas: number, archetypes: Archetype[]): string {
  const list = archetypes.length
    ? archetypes.map((a) => `- ${a.key}: ${a.name}. ${a.description || a.instruction.slice(0, 160)}`).join("\n")
    : "(none)";
  return `SOURCE TEXT:
${text}

Find at most ${maxIdeas} separate ideas in the source text. Find fewer when
the text holds fewer strong ideas. Keep the order of the source.

For each idea, give:
- "title": a short name for the idea, at most 80 characters.
- "summary": one sentence that says the idea, at most 200 characters.
- "text": the parts of the source text that carry this idea, copied
  word for word. Join parts that are far apart with " … ". Give
  300 to 2500 characters. Remove filler words such as "um" and "you know".
- "archetype": the key of the narrative archetype that suits the
  idea best, or null when none suits it.

NARRATIVE ARCHETYPES:
${list}

Return JSON in this exact shape:
{"ideas": [{"title": "...", "summary": "...", "text": "...", "archetype": "key or null"}]}`;
}

const clean = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

/**
 * Checks a reply from the model. It drops an idea without a usable text, and
 * sets an unknown archetype key to null. It refuses a reply with no ideas.
 */
export function parseIdeas(raw: unknown, maxIdeas: number, archetypeKeys: string[]): Idea[] {
  const list = (raw as { ideas?: unknown })?.ideas;
  if (!Array.isArray(list)) throw new SchemaViolation(`the reply has no "ideas" array`);
  const keys = new Set(archetypeKeys);
  const ideas: Idea[] = [];
  for (const item of list.slice(0, maxIdeas)) {
    const o = (item ?? {}) as Record<string, unknown>;
    const text = typeof o.text === "string" ? o.text.trim().slice(0, MAX_IDEA_CHARS) : "";
    if (text.length < MIN_IDEA_CHARS) continue;
    const title = clean(o.title, 80) || clean(text, 60);
    const key = typeof o.archetype === "string" && keys.has(o.archetype) ? o.archetype : null;
    ideas.push({ title, summary: clean(o.summary, 200), text, archetype: key });
  }
  if (ideas.length === 0) throw new SchemaViolation("the reply has no idea with enough text");
  return ideas;
}

/**
 * Offline stand-in for the model. Each paragraph is an idea. A text with one
 * paragraph is cut into parts of about the same length.
 */
export function findIdeasMock(text: string, maxIdeas: number): Idea[] {
  let parts = text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length >= MIN_IDEA_CHARS);
  if (parts.length < 2) {
    const sentences = text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).filter(Boolean);
    const n = Math.max(1, Math.min(maxIdeas, Math.floor(text.length / 400)));
    const per = Math.ceil(sentences.length / n);
    parts = [];
    for (let i = 0; i < sentences.length; i += per) parts.push(sentences.slice(i, i + per).join(" "));
    parts = parts.filter((p) => p.length >= MIN_IDEA_CHARS);
  }
  if (parts.length === 0) parts = [text.replace(/\s+/g, " ").trim()];
  return parts.slice(0, maxIdeas).map((p) => {
    const first = p.split(/(?<=[.!?])\s+/)[0] ?? p;
    return {
      title: clean(first, 60),
      summary: clean(first, 200),
      text: p.slice(0, MAX_IDEA_CHARS),
      archetype: null,
    };
  });
}

/** Finds the ideas in a long text. It retries once when the reply is not usable. */
export async function findIdeas(text: string, maxIdeas: number, archetypes: Archetype[]): Promise<Idea[]> {
  if (usingMockLLM) return findIdeasMock(text, maxIdeas);
  const prompt = buildIdeasPrompt(text, maxIdeas, archetypes);
  const keys = archetypes.map((a) => a.key);
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reply = await chat(
        [
          { role: "system", content: IDEAS_SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
        true,
        8000,
      );
      return parseIdeas(parseJsonLoose(reply), maxIdeas, keys);
    } catch (err) {
      lastError = err;
      if (!(err instanceof SchemaViolation)) break;
      console.warn(`[ideas] unusable reply on attempt ${attempt + 1}: ${(err as Error).message}`);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
