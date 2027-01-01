import { createHash } from "node:crypto";
import { estimateCostUsd } from "./pricing.js";

/**
 * The model gateway recorder.
 *
 * Every live model call in src/llm/ reports its tool, prompt fingerprint,
 * requested and resolved model names, provider fingerprint, temperature,
 * attempt number, latency, token usage, estimated cost and outcome here.
 *
 * src/llm/ never imports the database (CLAUDE.md 12.4). Instead, the server
 * and CLI install a recorder that writes each report to `model_calls`, and
 * tests or evaluation scripts can install their own recorder in memory.
 */

export type ModelToolName =
  | "find_ideas"
  | "find_arcs"
  | "refine_idea"
  | "write_slides"
  | "rewrite_slot"
  | "write_cover_options"
  | "check_slide"
  | "read_picture_style"
  | "analyze_carousel"
  | "write_carousel_study"
  | "find_writing_style"
  | "match_post"
  | "generate_slide_art";

export type ModelProvider = "deepseek" | "openai";

export type ModelCallStatus = "ok" | "bad_reply" | "refused" | "too_long" | "empty" | "failed";

export interface TokenUsage {
  inputTokens: number | null;
  cachedTokens: number | null;
  outputTokens: number | null;
}

export interface ModelCallReport {
  tool: ModelToolName;
  provider: ModelProvider;
  requestedModel: string;
  responseModel: string | null;
  systemFingerprint: string | null;
  temperature: number | null;
  promptFingerprint: string;
  attempt: number;
  durationMs: number;
  inputTokens: number | null;
  cachedTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  status: ModelCallStatus;
  error: string | null;
}

export type ModelCallRecorder = (call: ModelCallReport) => void;

let activeRecorder: ModelCallRecorder | null = null;

/** Installs or clears the callback that receives every live model call report. */
export function setModelCallRecorder(recorder: ModelCallRecorder | null): void {
  activeRecorder = recorder;
}

/** 16-character SHA-256 fingerprint of the prompt payload sent to a model. */
export function promptFingerprint(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

/** Computes estimated cost and hands the finished report to the active recorder. */
export function reportModelCall(call: Omit<ModelCallReport, "costUsd">): void {
  if (!activeRecorder) return;
  const costUsd =
    (call.responseModel
      ? estimateCostUsd(call.responseModel, call.inputTokens, call.cachedTokens, call.outputTokens)
      : null) ?? estimateCostUsd(call.requestedModel, call.inputTokens, call.cachedTokens, call.outputTokens);
  try {
    activeRecorder({ ...call, costUsd });
  } catch (err) {
    console.warn(`[gateway] recorder failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}
