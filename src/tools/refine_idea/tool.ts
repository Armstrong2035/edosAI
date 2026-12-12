import { config, usingMockLLM } from "../../config.js";
import { IDEAS_EMPTY_LIST, REFINE_IDEA_PROMPT } from "../../behaviour/prompts/ideas.js";
import { fillPrompt } from "../../llm/fill.js";
import { askIdeaFinder, archetypeList, ideaFields, readIdea, segmentBlock } from "../../llm/ideaParts.js";
import { SchemaViolation } from "../../llm/json.js";
import type { Ranges, Segment } from "../../transcripts/parse.js";
import { failure, messageOf, type Failure } from "../contract.js";
import { refineMock } from "./mock.js";
import type { Archetype, Idea } from "../../types.js";

/**
 * refine_idea: one idea of a transcript, changed as the editor's note asks.
 *
 * The model keeps what the note does not ask to change, and tries not to use
 * the segments of the other ideas. A reply that is not usable is asked for
 * again once. Without a DeepSeek key, the offline mock follows "shorter" and
 * "longer".
 */

/** The idea as it is now. */
export interface IdeaDraft {
  title: string;
  summary: string;
  ranges: Ranges;
  archetype: string | null;
  /** The reason of the current suggestion. The mock keeps it. */
  suggested_reason?: string;
}

export interface Input {
  segments: Segment[];
  idea: IdeaDraft;
  /** The ranges of each other idea that is not rejected. */
  otherRanges: Ranges[];
  /** What the editor wants to change. */
  note: string;
  /** The archetypes that the model can suggest. */
  archetypes: Archetype[];
}

export type Output =
  | { ok: true; idea: Idea }
  /** bad_reply: the reply was not usable on each call. failed: the call itself failed. */
  | Failure<"bad_reply" | "failed">;

export function buildRefinePrompt(input: Input): string {
  const { title, summary, ranges } = input.idea;
  return fillPrompt(REFINE_IDEA_PROMPT, {
    segments: segmentBlock(input.segments),
    idea: JSON.stringify({ title, summary, ranges }),
    other_ranges: input.otherRanges.length
      ? input.otherRanges.map((r) => JSON.stringify(r)).join("\n")
      : IDEAS_EMPTY_LIST,
    note: input.note,
    idea_fields: ideaFields(),
    archetypes: archetypeList(input.archetypes),
  });
}

/** Checks the reply of a refine call. */
export function parseRefined(raw: unknown, archetypeKeys: string[], segments: Segment[]): Idea {
  const idea = readIdea((raw ?? {}) as Record<string, unknown>, segments, new Set(archetypeKeys));
  if (!idea) throw new SchemaViolation("the reply has no good segment ranges");
  return idea;
}

export async function run(input: Input): Promise<Output> {
  if (usingMockLLM) return { ok: true, idea: refineMock(input.segments, input.idea, input.note) };

  const keys = input.archetypes.map((a) => a.key);
  try {
    const idea = await askIdeaFinder(
      buildRefinePrompt(input),
      (raw) => parseRefined(raw, keys, input.segments),
      { tool: "refine_idea", temperature: config.temperatures.refine_idea },
    );
    return { ok: true, idea };
  } catch (err) {
    return failure(err instanceof SchemaViolation ? "bad_reply" : "failed", messageOf(err));
  }
}
