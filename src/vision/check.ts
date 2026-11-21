import fs from "node:fs/promises";
import OpenAI from "openai";
import { config, visionEnabled } from "../config.js";
import type { VisionVerdict } from "../types.js";

/**
 * Spec section 4, bottom row: a sampled pass that catches what the DOM cannot —
 * orphans, crowding, and visual imbalance.
 *
 * DeepSeek has no vision model, so this pass runs on OpenAI. It is optional.
 * Without an OPENAI_API_KEY, or with a VISION_SAMPLE_RATE of 0, the pipeline
 * skips it and nothing else changes.
 */

let client: OpenAI | null = null;

function getClient(): OpenAI {
  if (!client) client = new OpenAI({ apiKey: config.vision.apiKey });
  return client;
}

const VERDICT_SCHEMA = {
  type: "object",
  properties: {
    verdict: {
      type: "string",
      enum: ["pass", "fail"],
      description: "fail only if a viewer would notice the problem immediately",
    },
    issues: {
      type: "array",
      items: {
        type: "string",
        enum: ["orphan", "crowding", "imbalance", "clipped_text", "unreadable_contrast"],
      },
      description: "Layout problems visible in the image. Empty when the verdict is pass.",
    },
    note: {
      type: "string",
      description: "One sentence that names what you saw. An empty string if nothing is wrong.",
    },
  },
  required: ["verdict", "issues", "note"],
  additionalProperties: false,
} as const;

const PROMPT = `You check one rendered carousel slide for layout quality.

The design is fixed and known to be good. Do not comment on the visual style, the
colour choices, or the typography decisions. Judge only how this text landed in
this layout:

- orphan: one word, or a very short fragment, alone on the last line
- crowding: text pressed against an edge or another element, with no space around it
- imbalance: the text block sits far off-centre in its region and leaves one large
  empty area
- clipped_text: an edge cuts off a character
- unreadable_contrast: the text tone is too close to the tone behind it

Text that is short is not a problem. A slide that is sparse by design is not a
problem. Answer "pass" unless a viewer would notice the problem immediately.`;

interface RawVerdict {
  verdict: "pass" | "fail";
  issues: string[];
  note: string;
}

/** Returns null when the pass is off or the call fails. This never throws. */
export async function visionCheckSlide(
  imagePath: string,
  slideIndex: number,
): Promise<VisionVerdict | null> {
  if (!visionEnabled) return null;

  try {
    const data = (await fs.readFile(imagePath)).toString("base64");

    const response = await getClient().chat.completions.create({
      model: config.vision.model,
      // `max_tokens` is deprecated and the newer models reject it.
      max_completion_tokens: config.vision.maxOutputTokens,
      response_format: {
        type: "json_schema",
        json_schema: { name: "slide_layout_verdict", strict: true, schema: VERDICT_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: { url: `data:image/png;base64,${data}`, detail: config.vision.detail },
            },
            { type: "text", text: PROMPT },
          ],
        },
      ],
    });

    const message = response.choices[0]?.message;

    if (message?.refusal) {
      console.warn(`[vision] slide ${slideIndex}: the model declined — ${message.refusal}`);
      return null;
    }
    if (response.choices[0]?.finish_reason === "length") {
      console.warn(`[vision] slide ${slideIndex}: the response hit the token limit`);
      return null;
    }
    if (!message?.content) return null;

    const parsed = JSON.parse(message.content) as RawVerdict;
    return {
      slide_index: slideIndex,
      verdict: parsed.verdict,
      issues: parsed.issues ?? [],
      note: parsed.note ?? "",
    };
  } catch (err) {
    // A failed vision check must never fail a variant that rendered clean. This
    // layer advises, it does not gate. A wrong model name logs here and the run
    // continues.
    console.warn(`[vision] slide ${slideIndex} check failed: ${(err as Error).message}`);
    return null;
  }
}

/** Picks the slides to check, at the configured sample rate. */
export function sampleSlideIndices(count: number): Set<number> {
  const picked = new Set<number>();
  if (!visionEnabled || count === 0) return picked;

  const target = Math.max(1, Math.round(count * config.vision.sampleRate));
  while (picked.size < Math.min(target, count)) {
    picked.add(1 + Math.floor(Math.random() * count));
  }
  return picked;
}
