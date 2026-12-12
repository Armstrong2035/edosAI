import fs from "node:fs/promises";
import { config, visionEnabled } from "../../config.js";
import { VISION_PROMPT, VISION_VERDICT_SCHEMA, VISION_VERDICT_SCHEMA_NAME } from "../../behaviour/prompts/vision.js";
import { visionJson } from "../../llm/openai.js";
import { failure, messageOf, type Failure } from "../contract.js";
import type { VisionVerdict } from "../../types.js";

/**
 * check_slide: the layout checker's verdict on one rendered slide.
 *
 * Spec section 4, bottom row: it catches what the DOM cannot — orphans,
 * crowding, and visual imbalance. DeepSeek has no vision model, so this tool
 * runs on OpenAI through src/llm/openai.ts. It advises only: the pipeline
 * never fails a variant on its verdict. Without an OPENAI_API_KEY, or with a
 * VISION_SAMPLE_RATE of 0, the check is off.
 */

export interface Input {
  /** The PNG of the rendered slide. */
  imagePath: string;
  /** 1-based. */
  slideIndex: number;
}

export type Output =
  | { ok: true; verdict: VisionVerdict }
  /**
   * off: the check is off. refused: the model declined. too_long: the reply hit
   * the token limit. empty: the reply had no content. failed: the call failed.
   */
  | Failure<"off" | "refused" | "too_long" | "empty" | "failed">;

interface RawVerdict {
  verdict: "pass" | "fail";
  issues: string[];
  note: string;
}

export async function run(input: Input): Promise<Output> {
  if (!visionEnabled) return failure("off", "the vision check is off");

  let imageBase64: string;
  try {
    imageBase64 = (await fs.readFile(input.imagePath)).toString("base64");
  } catch (err) {
    return failure("failed", messageOf(err));
  }

  const reply = await visionJson<RawVerdict>({
    tool: "check_slide",
    imageBase64,
    detail: config.vision.detail,
    prompt: VISION_PROMPT,
    schemaName: VISION_VERDICT_SCHEMA_NAME,
    schema: VISION_VERDICT_SCHEMA,
    maxOutputTokens: config.vision.maxOutputTokens,
    temperature: config.temperatures.check_slide,
  });

  if (!reply.ok) return failure(reply.code, reply.message);

  return {
    ok: true,
    verdict: {
      slide_index: input.slideIndex,
      verdict: reply.data.verdict,
      issues: reply.data.issues ?? [],
      note: reply.data.note ?? "",
    },
  };
}
