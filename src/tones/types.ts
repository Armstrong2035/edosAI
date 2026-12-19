import type { ToneReadingLevel, ToneRhythm, ToneTraitId } from "../behaviour/tones.js";

export interface CustomToneRecord {
  id: number;
  /** Stable key used in brand.tone_key and run.tone_key: `custom:<id>`. */
  key: string;
  workspace_id: number;
  name: string;
  tagline: string;
  reading_level: ToneReadingLevel;
  rhythm: ToneRhythm;
  traits: ToneTraitId[];
  always_use: string;
  avoid_words: string;
  rules: string;
  sample_lines: string;
  created_at: string;
  updated_at: string;
}

export interface CustomToneInput {
  name: string;
  tagline: string;
  reading_level: ToneReadingLevel;
  rhythm: ToneRhythm;
  traits: ToneTraitId[];
  always_use: string;
  avoid_words: string;
  rules: string;
  sample_lines: string;
}

export type ToneErrorCode = "invalid" | "not_found" | "conflict";

export class ToneError extends Error {
  constructor(
    readonly code: ToneErrorCode,
    message: string,
  ) {
    super(message);
  }
}
