import fs from "node:fs/promises";
import OpenAI from "openai";
import { config, visionEnabled } from "../../config.js";
import { VISION_PROMPT, VISION_VERDICT_SCHEMA, VISION_VERDICT_SCHEMA_NAME } from "../../behaviour/prompts/vision.js";
import { failure, messageOf, type Failure } from "../contract.js";
import type { VisionVerdict } from "../../types.js";

/**
 * check_slide: the layout checker's verdict on one rendered slide.
 *
 * Spec section 4, bottom row: it catches what the DOM cannot — orphans,
 * crowding, and visual imbalance. DeepSeek has no vision model, so this tool
 * runs on OpenAI. It advises only: the pipeline never fails a variant on its
 * verdict. Without an OPENAI_API_KEY, or with a VISION_SAMPLE_RATE of 0, the
 * check is off.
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

let client: OpenAI | null = null;

function getClient(): OpenAI {
  if (!client) client = new OpenAI({ apiKey: config.vision.apiKey });
  return client;
}

export async function run(input: Input): Promise<Output> {
  if (!visionEnabled) return failure("off", "the vision check is off");

  try {
    const data = (await fs.readFile(input.imagePath)).toString("base64");

    const response = await getClient().chat.completions.create({
      model: config.vision.model,
      // `max_tokens` is deprecated and the newer models reject it.
      max_completion_tokens: config.vision.maxOutputTokens,
      response_format: {
        type: "json_schema",
        json_schema: { name: VISION_VERDICT_SCHEMA_NAME, strict: true, schema: VISION_VERDICT_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: { url: `data:image/png;base64,${data}`, detail: config.vision.detail },
            },
            { type: "text", text: VISION_PROMPT },
          ],
        },
      ],
    });

    const message = response.choices[0]?.message;
    if (message?.refusal) return failure("refused", `the model declined — ${message.refusal}`);
    if (response.choices[0]?.finish_reason === "length") {
      return failure("too_long", "the response hit the token limit");
    }
    if (!message?.content) return failure("empty", "the reply had no content");

    const parsed = JSON.parse(message.content) as RawVerdict;
    return {
      ok: true,
      verdict: {
        slide_index: input.slideIndex,
        verdict: parsed.verdict,
        issues: parsed.issues ?? [],
        note: parsed.note ?? "",
      },
    };
  } catch (err) {
    // A wrong model name, for example, ends here. The caller logs it and the run continues.
    return failure("failed", messageOf(err));
  }
}
