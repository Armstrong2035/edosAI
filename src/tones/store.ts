import {
  PRESET_TONES,
  TONE_READING_LEVELS,
  TONE_RHYTHMS,
  TONE_TRAITS,
  type PresetTone,
  type ToneReadingLevel,
  type ToneRhythm,
  type ToneTraitId,
} from "../behaviour/tones.js";
import { db } from "../db/index.js";
import { ToneError, type CustomToneInput, type CustomToneRecord } from "./types.js";

/**
 * Workspace-scoped storage and validation for custom writing tones, plus
 * helpers to resolve both built-in preset keys (`plain_simple`) and custom
 * keys (`custom:<id>`).
 */

interface CustomToneRow {
  id: number;
  workspace_id: number;
  name: string;
  tagline: string;
  reading_level: string;
  rhythm: string;
  traits_json: string;
  always_use: string;
  avoid_words: string;
  rules: string;
  sample_lines: string;
  created_at: string;
  updated_at: string;
}

const VALID_LEVELS = new Set<string>(TONE_READING_LEVELS.map((l) => l.id));
const VALID_RHYTHMS = new Set<string>(TONE_RHYTHMS.map((r) => r.id));
const VALID_TRAITS = new Set<string>(TONE_TRAITS.map((t) => t.id));

const MAX_NAME = 60;
const MAX_TAGLINE = 140;
const MAX_WORD_LIST = 300;
const MAX_RULES = 1200;
const MAX_SAMPLES = 900;

function cleanLine(raw: unknown, max: number): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") throw new ToneError("invalid", "Expected text.");
  return raw.replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanBlock(raw: unknown, max: number): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") throw new ToneError("invalid", "Expected text.");
  return raw.replace(/\r\n/g, "\n").trim().slice(0, max);
}

function toRecord(row: CustomToneRow): CustomToneRecord {
  let parsedTraits: ToneTraitId[] = [];
  try {
    const arr = JSON.parse(row.traits_json) as unknown;
    if (Array.isArray(arr)) {
      parsedTraits = arr.filter((t): t is ToneTraitId => typeof t === "string" && VALID_TRAITS.has(t));
    }
  } catch {
    parsedTraits = [];
  }
  const reading_level: ToneReadingLevel = VALID_LEVELS.has(row.reading_level)
    ? (row.reading_level as ToneReadingLevel)
    : "ultra_simple";
  const rhythm: ToneRhythm = VALID_RHYTHMS.has(row.rhythm) ? (row.rhythm as ToneRhythm) : "short_punchy";

  return {
    id: row.id,
    key: `custom:${row.id}`,
    workspace_id: row.workspace_id,
    name: row.name,
    tagline: row.tagline,
    reading_level,
    rhythm,
    traits: parsedTraits,
    always_use: row.always_use,
    avoid_words: row.avoid_words,
    rules: row.rules,
    sample_lines: row.sample_lines,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function findPresetTone(id: string): PresetTone | null {
  return PRESET_TONES.find((p) => p.id === id) ?? null;
}

export function parseCustomToneId(toneKey: string): number | null {
  const m = /^custom:(\d+)$/.exec(toneKey.trim());
  if (!m) return null;
  const id = Number(m[1]);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function parseCustomToneInput(raw: unknown): CustomToneInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ToneError("invalid", "Send a JSON object for the tone.");
  }
  const b = raw as Record<string, unknown>;
  const name = cleanLine(b.name, MAX_NAME);
  if (!name) throw new ToneError("invalid", "Give the tone a name.");

  const tagline = cleanLine(b.tagline, MAX_TAGLINE);
  const levelRaw = typeof b.reading_level === "string" ? b.reading_level.trim() : "ultra_simple";
  const reading_level: ToneReadingLevel = VALID_LEVELS.has(levelRaw)
    ? (levelRaw as ToneReadingLevel)
    : (() => {
        throw new ToneError("invalid", `Unknown reading level "${levelRaw}".`);
      })();

  const rhythmRaw = typeof b.rhythm === "string" ? b.rhythm.trim() : "short_punchy";
  const rhythm: ToneRhythm = VALID_RHYTHMS.has(rhythmRaw)
    ? (rhythmRaw as ToneRhythm)
    : (() => {
        throw new ToneError("invalid", `Unknown sentence rhythm "${rhythmRaw}".`);
      })();

  let traits: ToneTraitId[] = [];
  if (b.traits !== undefined) {
    if (!Array.isArray(b.traits)) throw new ToneError("invalid", "Traits must be a list.");
    const seen = new Set<ToneTraitId>();
    for (const item of b.traits) {
      if (typeof item === "string" && VALID_TRAITS.has(item)) {
        seen.add(item as ToneTraitId);
      }
    }
    traits = [...seen];
  }

  return {
    name,
    tagline,
    reading_level,
    rhythm,
    traits,
    always_use: cleanLine(b.always_use, MAX_WORD_LIST),
    avoid_words: cleanLine(b.avoid_words, MAX_WORD_LIST),
    rules: cleanBlock(b.rules, MAX_RULES),
    sample_lines: cleanBlock(b.sample_lines, MAX_SAMPLES),
  };
}

export function listCustomTones(workspaceId: number): CustomToneRecord[] {
  const rows = db()
    .prepare(`SELECT * FROM custom_tones WHERE workspace_id = ? ORDER BY name COLLATE NOCASE`)
    .all(workspaceId) as CustomToneRow[];
  return rows.map(toRecord);
}

export function getCustomTone(workspaceId: number, id: number): CustomToneRecord | null {
  const row = db()
    .prepare(`SELECT * FROM custom_tones WHERE workspace_id = ? AND id = ?`)
    .get(workspaceId, id) as CustomToneRow | undefined;
  return row ? toRecord(row) : null;
}

function assertToneNameFree(workspaceId: number, name: string, ownId: number | null): void {
  const clash = db()
    .prepare(`SELECT id, name FROM custom_tones WHERE workspace_id = ? AND name = ? COLLATE NOCASE`)
    .get(workspaceId, name) as { id: number; name: string } | undefined;
  if (clash && clash.id !== ownId) {
    throw new ToneError("conflict", `A custom tone named "${clash.name}" already exists.`);
  }
}

export function createCustomTone(workspaceId: number, input: CustomToneInput): CustomToneRecord {
  assertToneNameFree(workspaceId, input.name, null);
  const info = db()
    .prepare(
      `INSERT INTO custom_tones
         (workspace_id, name, tagline, reading_level, rhythm, traits_json, always_use, avoid_words, rules, sample_lines)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      workspaceId,
      input.name,
      input.tagline,
      input.reading_level,
      input.rhythm,
      JSON.stringify(input.traits),
      input.always_use,
      input.avoid_words,
      input.rules,
      input.sample_lines,
    );
  return getCustomTone(workspaceId, Number(info.lastInsertRowid))!;
}

export function updateCustomTone(workspaceId: number, id: number, input: CustomToneInput): CustomToneRecord {
  const existing = getCustomTone(workspaceId, id);
  if (!existing) throw new ToneError("not_found", `No custom tone with id ${id}.`);
  assertToneNameFree(workspaceId, input.name, id);
  db()
    .prepare(
      `UPDATE custom_tones
          SET name = ?, tagline = ?, reading_level = ?, rhythm = ?, traits_json = ?,
              always_use = ?, avoid_words = ?, rules = ?, sample_lines = ?, updated_at = datetime('now')
        WHERE workspace_id = ? AND id = ?`,
    )
    .run(
      input.name,
      input.tagline,
      input.reading_level,
      input.rhythm,
      JSON.stringify(input.traits),
      input.always_use,
      input.avoid_words,
      input.rules,
      input.sample_lines,
      workspaceId,
      id,
    );
  return getCustomTone(workspaceId, id)!;
}

export function deleteCustomTone(workspaceId: number, id: number): void {
  const existing = getCustomTone(workspaceId, id);
  if (!existing) throw new ToneError("not_found", `No custom tone with id ${id}.`);
  const key = existing.key;
  const handle = db();
  handle.transaction(() => {
    handle.prepare(`UPDATE brands SET tone_key = '' WHERE workspace_id = ? AND tone_key = ?`).run(workspaceId, key);
    handle.prepare(`DELETE FROM custom_tones WHERE workspace_id = ? AND id = ?`).run(workspaceId, id);
  }).immediate();
}

/**
 * Validates a tone key (`""`, a preset id, or `"custom:<id>"` belonging to the
 * workspace). Returns the trimmed valid key, or throws `ToneError("invalid")`.
 */
export function normalizeToneKey(workspaceId: number | null, raw: unknown): string {
  if (raw === undefined || raw === null || raw === "") return "";
  if (typeof raw !== "string") throw new ToneError("invalid", "Tone must be a string.");
  const key = raw.trim();
  if (!key) return "";
  if (findPresetTone(key)) return key;
  const customId = parseCustomToneId(key);
  if (customId !== null && workspaceId !== null && getCustomTone(workspaceId, customId)) {
    return key;
  }
  throw new ToneError("invalid", `Unknown tone "${key}".`);
}

/** Human-readable name for a tone key (preset or workspace custom), or null if unset/missing. */
export function toneNameForKey(workspaceId: number | null, toneKey: string): string | null {
  const key = toneKey.trim();
  if (!key) return null;
  const preset = findPresetTone(key);
  if (preset) return preset.name;
  const customId = parseCustomToneId(key);
  if (customId !== null && workspaceId !== null) {
    return getCustomTone(workspaceId, customId)?.name ?? null;
  }
  return null;
}
