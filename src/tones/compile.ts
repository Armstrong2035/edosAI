import {
  DEFAULT_TONE_ID,
  TONE_READING_LEVELS,
  TONE_RHYTHMS,
  TONE_TRAITS,
  type PresetTone,
  type ToneReadingLevel,
  type ToneRhythm,
  type ToneTraitId,
} from "../behaviour/tones.js";
import { findPresetTone, getCustomTone, parseCustomToneId } from "./store.js";
import type { CustomToneRecord } from "./types.js";

/**
 * Compiles a resolved writing tone (preset or custom) + optional brand brief
 * and extra brand writing rules into the text sent inside
 * `SLIDES_WRITING_STYLE_BLOCK`.
 */

function readingInstruction(level: ToneReadingLevel): string {
  return TONE_READING_LEVELS.find((l) => l.id === level)?.instruction ?? TONE_READING_LEVELS[0]!.instruction;
}

function rhythmInstruction(rhythm: ToneRhythm): string {
  return TONE_RHYTHMS.find((r) => r.id === rhythm)?.instruction ?? TONE_RHYTHMS[0]!.instruction;
}

function traitInstructions(traits: readonly ToneTraitId[]): string[] {
  return traits
    .map((id) => TONE_TRAITS.find((t) => t.id === id)?.instruction)
    .filter((line): line is string => Boolean(line));
}

export function formatPresetTone(preset: PresetTone): string {
  const lines: string[] = [
    `Tone: ${preset.name} — ${preset.tagline}`,
    `- Reading level: ${readingInstruction(preset.readingLevel)}`,
    `- Sentence rhythm: ${rhythmInstruction(preset.rhythm)}`,
    ...traitInstructions(preset.traits).map((t) => `- ${t}`),
    `- Style guidance: ${preset.rules}`,
    `Example of how to simplify dense speech into this tone:`,
    `  Dense: "${preset.beforeAfter.raw}"`,
    `  Target: "${preset.beforeAfter.better}"`,
  ];
  return lines.join("\n");
}

export function formatCustomTone(tone: CustomToneRecord): string {
  const lines: string[] = [
    tone.tagline ? `Tone: ${tone.name} — ${tone.tagline}` : `Tone: ${tone.name}`,
    `- Reading level: ${readingInstruction(tone.reading_level)}`,
    `- Sentence rhythm: ${rhythmInstruction(tone.rhythm)}`,
    ...traitInstructions(tone.traits).map((t) => `- ${t}`),
  ];
  if (tone.always_use) lines.push(`- Words or phrases to favor: ${tone.always_use}`);
  if (tone.avoid_words) lines.push(`- Words or habits to avoid: ${tone.avoid_words}`);
  if (tone.rules) lines.push(`- Custom rules:\n${tone.rules}`);
  if (tone.sample_lines) {
    lines.push(`Match the voice and simplicity of these sample lines:\n${tone.sample_lines}`);
  }
  return lines.join("\n");
}

function resolveToneText(workspaceId: number | null, key: string): string | null {
  const trimmed = key.trim();
  if (!trimmed) return null;
  const preset = findPresetTone(trimmed);
  if (preset) return formatPresetTone(preset);
  const customId = parseCustomToneId(trimmed);
  if (customId !== null && workspaceId !== null) {
    const custom = getCustomTone(workspaceId, customId);
    if (custom) return formatCustomTone(custom);
  }
  return null;
}

export interface CompileToneOptions {
  workspaceId: number | null;
  /** Per-run override tone key, when chosen on the Create screen. */
  runToneKey?: string | null;
  /** Brand's default tone key (`plain_simple`, `custom:3`, or `""`). */
  brandToneKey?: string | null;
  /** Extra freehand rules saved on the brand (or imported from Research). */
  brandWritingStyle?: string | null;
  /** Brand's one-line description ("What you do, in one line"). */
  brandBrief?: string | null;
}

/**
 * Resolves the final VOICE & TONE block for `write_slides`:
 *   1. Run override tone (if set)
 *   2. Brand preset/custom tone (if set)
 *   3. Default preset (`Plain & Simple`) when neither a tone nor custom rules exist
 * Plus optional brand one-line context and extra brand rules.
 */
export function compileTonePrompt(opts: CompileToneOptions): string {
  const parts: string[] = [];

  const runTone = opts.runToneKey ? resolveToneText(opts.workspaceId, opts.runToneKey) : null;
  const brandTone = !runTone && opts.brandToneKey ? resolveToneText(opts.workspaceId, opts.brandToneKey) : null;
  const freehand = (opts.brandWritingStyle ?? "").trim();

  if (runTone) {
    parts.push(runTone);
  } else if (brandTone) {
    parts.push(brandTone);
  } else if (!freehand) {
    const fallback = findPresetTone(DEFAULT_TONE_ID);
    if (fallback) parts.push(formatPresetTone(fallback));
  }

  const brief = (opts.brandBrief ?? "").trim();
  if (brief) {
    parts.push(`Brand context: ${brief}`);
  }

  if (freehand && !runTone) {
    parts.push(`Additional brand writing rules:\n${freehand}`);
  }

  return parts.join("\n\n");
}
