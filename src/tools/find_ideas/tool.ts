import { config, usingMockLLM } from "../../config.js";
import { FIND_IDEAS_PROMPT } from "../../behaviour/prompts/ideas.js";
import { fillPrompt } from "../../llm/fill.js";
import { askIdeaFinder, archetypeList, ideaFields, readIdea, segmentBlock } from "../../llm/ideaParts.js";
import { SchemaViolation } from "../../llm/json.js";
import type { Segment } from "../../transcripts/parse.js";
import { failure, messageOf, type Failure } from "../contract.js";
import { findIdeasMock } from "./mock.js";
import type { Archetype, Idea } from "../../types.js";

/**
 * find_ideas: the separate ideas in a transcript, in the order of the
 * transcript. Each idea names its segments, a title, a summary, and the
 * archetype that suits it best with a reason.
 *
 * A reply that is not usable is asked for again once. Without a DeepSeek key,
 * the offline mock cuts the transcript into equal parts.
 */

export interface Input {
  segments: Segment[];
  /** The most ideas to find. The model finds fewer when the transcript holds fewer. */
  maxIdeas: number;
  /** The archetypes that the model can suggest. */
  archetypes: Archetype[];
}

export type Output =
  | { ok: true; ideas: Idea[] }
  /** bad_reply: the reply was not usable on each call. failed: the call itself failed. */
  | Failure<"bad_reply" | "failed">;

export function buildIdeasPrompt(segments: Segment[], maxIdeas: number, archetypes: Archetype[]): string {
  return fillPrompt(FIND_IDEAS_PROMPT, {
    segments: segmentBlock(segments),
    max_ideas: maxIdeas,
    idea_fields: ideaFields(),
    archetypes: archetypeList(archetypes),
  });
}

/**
 * Checks the reply of the idea finder. It drops an idea with bad ranges and
 * sets an unknown archetype key to null. It refuses a reply with no ideas.
 */
export function parseIdeas(raw: unknown, maxIdeas: number, archetypeKeys: string[], segments: Segment[]): Idea[] {
  const list = (raw as { ideas?: unknown })?.ideas;
  if (!Array.isArray(list)) throw new SchemaViolation(`the reply has no "ideas" array`);
  const keys = new Set(archetypeKeys);
  const ideas = list
    .slice(0, maxIdeas)
    .map((o) => readIdea((o ?? {}) as Record<string, unknown>, segments, keys))
    .filter((i): i is Idea => i !== null);
  if (ideas.length === 0) throw new SchemaViolation("the reply has no idea with good segment ranges");
  return ideas;
}

export async function run(input: Input): Promise<Output> {
  if (usingMockLLM) return { ok: true, ideas: findIdeasMock(input.segments, input.maxIdeas, input.archetypes) };

  const keys = input.archetypes.map((a) => a.key);
  try {
    const ideas = await askIdeaFinder(
      buildIdeasPrompt(input.segments, input.maxIdeas, input.archetypes),
      (raw) => parseIdeas(raw, input.maxIdeas, keys, input.segments),
      { tool: "find_ideas", temperature: config.temperatures.find_ideas },
    );
    return { ok: true, ideas };
  } catch (err) {
    return failure(err instanceof SchemaViolation ? "bad_reply" : "failed", messageOf(err));
  }
}
