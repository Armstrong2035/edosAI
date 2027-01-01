import fs from "node:fs/promises";
import { config, usingMockLLM } from "../../config.js";
import { MATCH_CAPTION_CHARS, MATCH_POST_MAX_OUTPUT_TOKENS, MATCH_SLIDES_PER_POST } from "../../behaviour/limits.js";
import {
  MATCH_POST_SCHEMA,
  MATCH_POST_SCHEMA_NAME,
  MATCH_POST_TEXT_PROMPT,
  MATCH_POST_TEXT_SYSTEM_PROMPT,
  MATCH_POST_VISION_PROMPT,
} from "../../behaviour/prompts/intel.js";
import { chatJson, visionChatJson } from "../../llm/deepseek.js";
import { fillPrompt } from "../../llm/fill.js";
import { SchemaViolation } from "../../llm/json.js";
import { visionJson } from "../../llm/openai.js";
import { cleanText } from "../../llm/text.js";
import { failure, messageOf, type Failure } from "../contract.js";
import type { MatchConfidence, PostMatch } from "../../types.js";
import { matchPostMock } from "./mock.js";

/**
 * match_post: decides if one social post is what a research request looks
 * for, such as "sermon recaps".
 *
 * With local copies of the first slides, a vision model reads the slides and
 * the caption. MATCH_POST_VISION picks the model: DeepSeek (DEEPSEEK_VISION_MODEL)
 * or OpenAI (VISION_MODEL), and it needs the key of that provider. Otherwise
 * DeepSeek reads the caption only, and the answer says so (slidesRead: false).
 */

export interface Input {
  /** What the researcher looks for, in plain words. */
  request: string;
  authorHandle: string;
  caption: string;
  totalSlides: number;
  /** Local copies of the first slides, in slide order. */
  imagePaths: string[];
  mock?: boolean;
}

export type Output = { ok: true; verdict: PostMatch } | Failure<"bad_input" | "bad_reply" | "failed">;

const CONFIDENCES: readonly MatchConfidence[] = ["high", "medium", "low"];

/** Checks a model reply and turns it into a PostMatch. Throws SchemaViolation on a bad reply. */
export function parseMatch(raw: unknown, slidesRead: boolean): PostMatch {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SchemaViolation("the match reply is not an object");
  }
  const r = raw as Record<string, unknown>;
  if (typeof r.match !== "boolean") throw new SchemaViolation("the match reply has no true or false match");
  const confidence = CONFIDENCES.find((c) => c === r.confidence);
  if (!confidence) throw new SchemaViolation(`the match reply has an unknown confidence: ${String(r.confidence)}`);
  const reason = cleanText(r.reason, 300);
  if (!reason) throw new SchemaViolation("the match reply has no reason");
  return {
    match: r.match,
    confidence,
    reason,
    coverText: slidesRead ? cleanText(r.cover_text, 300) : "",
    slidesRead,
  };
}

type SlideReader = "openai" | "deepseek";

/** The provider that reads the slides, or null when the chosen provider has no key. */
function slideReader(): SlideReader | null {
  if (config.intel.matchVision === "deepseek") return config.deepseek.apiKey !== "" ? "deepseek" : null;
  return config.vision.apiKey !== "" ? "openai" : null;
}

async function matchFromSlides(
  reader: SlideReader,
  input: Input,
  paths: string[],
  caption: string,
): Promise<PostMatch> {
  const imagesBase64 = await Promise.all(paths.map(async (p) => (await fs.readFile(p)).toString("base64")));
  const prompt = fillPrompt(MATCH_POST_VISION_PROMPT, {
    request: input.request,
    author: `@${input.authorHandle}`,
    total_slides: Math.max(paths.length, input.totalSlides),
    shown_slides: paths.length,
    caption,
  });
  if (reader === "deepseek") {
    return visionChatJson(imagesBase64, prompt, (raw) => parseMatch(raw, true), {
      tool: "match_post",
      model: config.deepseek.visionModel,
      thinking: config.intel.matchThinking,
      temperature: config.temperatures.match_post_deepseek,
      maxTokens: MATCH_POST_MAX_OUTPUT_TOKENS,
    });
  }
  const reply = await visionJson<unknown>({
    tool: "match_post",
    imagesBase64,
    detail: config.vision.detail,
    prompt,
    schemaName: MATCH_POST_SCHEMA_NAME,
    schema: MATCH_POST_SCHEMA,
    maxOutputTokens: MATCH_POST_MAX_OUTPUT_TOKENS,
    temperature: config.temperatures.match_post,
  });
  if (!reply.ok) throw new Error(`the vision model did not answer (${reply.code}): ${reply.message}`);
  return parseMatch(reply.data, true);
}

/**
 * The slides were there, but the vision model did not read them (for example,
 * the account of the provider had no credits). A caption cannot show what the slides
 * look like, so the answer is a guess: its confidence becomes "low", and its
 * reason names the error, so that a person checks the post.
 */
export function fromCaptionAfterFailedSlides(verdict: PostMatch, visionError: string): PostMatch {
  const reason = `The slides were not read (${cleanText(visionError, 90)}). From the caption: ${verdict.reason}`;
  return { ...verdict, confidence: "low", reason: cleanText(reason, 300) };
}

async function matchFromCaption(input: Input, caption: string): Promise<PostMatch> {
  const userPrompt = fillPrompt(MATCH_POST_TEXT_PROMPT, {
    request: input.request,
    author: `@${input.authorHandle}`,
    total_slides: Math.max(1, input.totalSlides),
    caption,
  });
  return chatJson(
    [
      { role: "system", content: MATCH_POST_TEXT_SYSTEM_PROMPT },
      { role: "user", content: userPrompt },
    ],
    (raw) => parseMatch(raw, false),
    { tool: "match_post", temperature: config.temperatures.match_post_deepseek, maxTokens: MATCH_POST_MAX_OUTPUT_TOKENS },
  );
}

export async function run(input: Input): Promise<Output> {
  const request = input.request.trim();
  if (!request) return failure("bad_input", "say what the research looks for");
  const reader = slideReader();
  if (input.mock || (usingMockLLM && reader === null)) {
    return { ok: true, verdict: matchPostMock({ ...input, request }) };
  }

  const caption = input.caption.slice(0, MATCH_CAPTION_CHARS) || "(no caption)";
  const paths = input.imagePaths.slice(0, MATCH_SLIDES_PER_POST);
  let visionError: string | null = null;

  if (reader !== null && paths.length > 0) {
    try {
      return { ok: true, verdict: await matchFromSlides(reader, { ...input, request }, paths, caption) };
    } catch (err) {
      visionError = messageOf(err);
    }
  }

  // The caption is the second source. With no DeepSeek key there is no second source.
  if (usingMockLLM) return failure("failed", visionError ?? "no model can read this post");
  try {
    const verdict = await matchFromCaption({ ...input, request }, caption);
    return { ok: true, verdict: visionError ? fromCaptionAfterFailedSlides(verdict, visionError) : verdict };
  } catch (err) {
    const code = err instanceof SchemaViolation ? "bad_reply" : "failed";
    const before = visionError ? `The slides failed (${visionError}), then the caption failed: ` : "";
    return failure(code, before + messageOf(err));
  }
}
