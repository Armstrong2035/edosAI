import fs from "node:fs/promises";
import { config, usingMockLLM } from "../../config.js";
import { INTEL_SLIDES_PER_POST } from "../../behaviour/limits.js";
import {
  ANALYZE_CAROUSEL_SCHEMA,
  ANALYZE_CAROUSEL_SCHEMA_NAME,
  ANALYZE_CAROUSEL_TEXT_PROMPT,
  ANALYZE_CAROUSEL_TEXT_SYSTEM_PROMPT,
  ANALYZE_CAROUSEL_VISION_PROMPT,
} from "../../behaviour/prompts/intel.js";
import { chatJson } from "../../llm/deepseek.js";
import { fillPrompt } from "../../llm/fill.js";
import { SchemaViolation } from "../../llm/json.js";
import { visionJson } from "../../llm/openai.js";
import { cleanText } from "../../llm/text.js";
import { failure, messageOf, type Failure } from "../contract.js";
import type { CarouselDeconstruction, SlideDeconstruction, SocialPlatform, SocialPostKind } from "../../types.js";
import { analyzeCarouselMock } from "./mock.js";

/**
 * analyze_carousel: deconstructs one outlier carousel (or video hook/cover).
 *
 * When OPENAI_API_KEY is present and slide images were downloaded locally, it
 * inspects up to INTEL_SLIDES_PER_POST images via OpenAI vision. Otherwise it
 * falls back to DeepSeek text analysis on the title, caption and metrics.
 */

export interface Input {
  platform: SocialPlatform;
  kind: SocialPostKind;
  authorHandle: string;
  outlierReason: string;
  metricsSummary: string;
  caption: string;
  totalSlides: number;
  imagePaths: string[];
  mock?: boolean;
}

export type Output =
  | { ok: true; analysis: CarouselDeconstruction }
  | Failure<"bad_reply" | "failed">;

export function parseDeconstruction(raw: unknown, visualInspected: boolean): CarouselDeconstruction {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SchemaViolation("deconstruction reply is not an object");
  }
  const r = raw as Record<string, unknown>;
  const hook_text = cleanText(r.hook_text, 240);
  const hook_mechanism = cleanText(r.hook_mechanism, 320);
  if (!hook_text || !hook_mechanism) {
    throw new SchemaViolation("deconstruction is missing hook_text or hook_mechanism");
  }
  const rawSlides = Array.isArray(r.slides) ? r.slides : [];
  const slides: SlideDeconstruction[] = rawSlides
    .map((s, idx) => {
      const o = (s ?? {}) as Record<string, unknown>;
      return {
        slide_index: typeof o.slide_index === "number" && Number.isInteger(o.slide_index) ? o.slide_index : idx + 1,
        role: cleanText(o.role, 40) || "point",
        extracted_text: cleanText(o.extracted_text, 400),
        word_count: typeof o.word_count === "number" && Number.isFinite(o.word_count) ? Math.max(0, Math.round(o.word_count)) : 0,
      };
    })
    .filter((s) => s.extracted_text.length > 0);

  return {
    visual_inspected: visualInspected,
    hook_text,
    hook_mechanism,
    narrative_arc: cleanText(r.narrative_arc, 400),
    visual_style: cleanText(r.visual_style, 400),
    cta_mechanism: cleanText(r.cta_mechanism, 320),
    why_it_performed: cleanText(r.why_it_performed, 500),
    slides,
  };
}

export async function run(input: Input): Promise<Output> {
  if (input.mock || (usingMockLLM && config.vision.apiKey === "")) {
    return { ok: true, analysis: analyzeCarouselMock(input) };
  }

  const paths = input.imagePaths.slice(0, INTEL_SLIDES_PER_POST);
  if (config.vision.apiKey !== "" && paths.length > 0) {
    try {
      const imagesBase64 = await Promise.all(paths.map(async (p) => (await fs.readFile(p)).toString("base64")));
      const prompt = fillPrompt(ANALYZE_CAROUSEL_VISION_PROMPT, {
        platform: input.platform,
        kind: input.kind,
        author: `@${input.authorHandle}`,
        outlier_reason: input.outlierReason,
        metrics: input.metricsSummary,
        caption: input.caption.slice(0, 1200) || "(no caption)",
        total_slides: Math.max(paths.length, input.totalSlides),
        shown_slides: imagesBase64.length,
      });
      const reply = await visionJson<unknown>({
        tool: "analyze_carousel",
        imagesBase64,
        detail: config.vision.detail,
        prompt,
        schemaName: ANALYZE_CAROUSEL_SCHEMA_NAME,
        schema: ANALYZE_CAROUSEL_SCHEMA,
        maxOutputTokens: config.intel.analyzeMaxOutputTokens,
        temperature: config.temperatures.analyze_carousel,
      });
      if (reply.ok) {
        return { ok: true, analysis: parseDeconstruction(reply.data, true) };
      }
      if (usingMockLLM) return failure("failed", reply.message);
    } catch (err) {
      if (usingMockLLM) return failure("failed", messageOf(err));
    }
  }

  if (usingMockLLM) {
    return { ok: true, analysis: analyzeCarouselMock(input) };
  }

  try {
    const userPrompt = fillPrompt(ANALYZE_CAROUSEL_TEXT_PROMPT, {
      platform: input.platform,
      kind: input.kind,
      author: `@${input.authorHandle}`,
      outlier_reason: input.outlierReason,
      metrics: input.metricsSummary,
      total_slides: Math.max(1, input.totalSlides),
      caption: input.caption.slice(0, 1500) || "(no caption)",
    });
    const analysis = await chatJson(
      [
        { role: "system", content: ANALYZE_CAROUSEL_TEXT_SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      (raw) => parseDeconstruction(raw, false),
      {
        tool: "analyze_carousel",
        temperature: config.temperatures.analyze_carousel_text,
        maxTokens: config.intel.analyzeMaxOutputTokens,
      },
    );
    return { ok: true, analysis };
  } catch (err) {
    return failure(err instanceof SchemaViolation ? "bad_reply" : "failed", messageOf(err));
  }
}
