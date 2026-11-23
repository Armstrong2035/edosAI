import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { db } from "../db/index.js";
import type { Archetype, ArchetypeStep } from "../types.js";

/**
 * The shared archetypes, in the archetypes table. The Archetypes screen
 * edits them, and every style can use them.
 */

export class ArchetypeInputError extends Error {}

interface Row {
  key: string;
  name: string;
  description: string;
  instruction: string;
  min_slides: number | null;
  max_slides: number | null;
  steps: string | null;
}

const fromRow = (r: Row): Archetype => ({
  key: r.key,
  name: r.name,
  description: r.description,
  instruction: r.instruction,
  min_slides: r.min_slides,
  max_slides: r.max_slides,
  steps: r.steps ? (JSON.parse(r.steps) as ArchetypeStep[]) : null,
});

export function listArchetypes(): Archetype[] {
  return (db().prepare(`SELECT * FROM archetypes ORDER BY position, key`).all() as Row[]).map(fromRow);
}

export function getArchetype(key: string): Archetype | null {
  const row = db().prepare(`SELECT * FROM archetypes WHERE key = ?`).get(key) as Row | undefined;
  return row ? fromRow(row) : null;
}

/** Adds an archetype at the end of the list. Its key comes from its name. */
export function createArchetype(fields: Omit<Archetype, "key">): Archetype {
  const key = newKey(fields.name);
  const position = (db().prepare(`SELECT COALESCE(MAX(position), 0) + 1 AS p FROM archetypes`).get() as { p: number }).p;
  db()
    .prepare(
      `INSERT INTO archetypes (key, name, description, instruction, min_slides, max_slides, steps, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(key, ...columns(fields), position);
  return getArchetype(key)!;
}

/** Changes an archetype. The key stays, so past runs keep their link. */
export function updateArchetype(key: string, fields: Omit<Archetype, "key">): Archetype | null {
  const result = db()
    .prepare(
      `UPDATE archetypes SET name = ?, description = ?, instruction = ?, min_slides = ?, max_slides = ?,
       steps = ?, updated_at = datetime('now') WHERE key = ?`,
    )
    .run(...columns(fields), key);
  return result.changes ? getArchetype(key) : null;
}

export function deleteArchetype(key: string): boolean {
  return db().prepare(`DELETE FROM archetypes WHERE key = ?`).run(key).changes > 0;
}

function columns(f: Omit<Archetype, "key">) {
  return [f.name, f.description, f.instruction, f.min_slides, f.max_slides, f.steps ? JSON.stringify(f.steps) : null] as const;
}

/** "Verse study" → "verse_study". A key that is in use gets "_2", "_3" and so on. */
function newKey(name: string): string {
  let base = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "archetype";
  if (!/^[a-z]/.test(base)) base = `a_${base}`;
  let key = base;
  for (let n = 2; getArchetype(key); n++) key = `${base}_${n}`;
  return key;
}

/** The starters of the first version. A database from that time has had them. */
const FIRST_STARTERS = ["verse_study", "myth_buster", "quote_card", "full_set"];

/**
 * Adds each starter in archetypes/starters.json that this database has not
 * had yet. The archetype_seeds table records each starter that the database
 * got, so a deleted starter does not come back, and a new starter in a later
 * version reaches an old database once.
 *
 * `hadTable` is true when the archetypes table was there before this start.
 */
export function seedArchetypes(handle: ReturnType<typeof db>, hadTable: boolean): number {
  const file = path.join(config.root, "archetypes", "starters.json");
  if (!fs.existsSync(file)) return 0;
  const list = (JSON.parse(fs.readFileSync(file, "utf8")) as { archetypes?: unknown[] }).archetypes ?? [];

  const hadSeeds = !!handle
    .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'archetype_seeds'`)
    .get();
  handle.exec(`CREATE TABLE IF NOT EXISTS archetype_seeds (key TEXT PRIMARY KEY)`);
  const mark = handle.prepare(`INSERT OR IGNORE INTO archetype_seeds (key) VALUES (?)`);
  // A database from before archetype_seeds has had the first starters, also
  // the ones that the person deleted.
  if (hadTable && !hadSeeds) for (const key of FIRST_STARTERS) mark.run(key);

  const seeded = new Set(
    (handle.prepare(`SELECT key FROM archetype_seeds`).all() as Array<{ key: string }>).map((r) => r.key),
  );
  const insert = handle.prepare(
    `INSERT OR IGNORE INTO archetypes (key, name, description, instruction, min_slides, max_slides, steps, position)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let position = (handle.prepare(`SELECT COALESCE(MAX(position), 0) AS p FROM archetypes`).get() as { p: number }).p;
  let n = 0;
  for (const raw of list) {
    const key = (raw as { key?: unknown }).key;
    if (typeof key !== "string" || !/^[a-z][a-z0-9_]*$/.test(key) || seeded.has(key)) continue;
    try {
      const f = parseArchetypeInput(raw);
      if (insert.run(key, ...columns(f), ++position).changes) n++;
      mark.run(key);
    } catch (err) {
      console.warn(`[archetypes] starter "${key}" skipped: ${(err as Error).message}`);
    }
  }
  return n;
}

/* ------------------------------------------------------------ input */

const intOrNull = (v: unknown, label: string, lo: number, hi: number): number | null => {
  if (v === null || v === undefined || v === "") return null;
  if (!Number.isInteger(v) || (v as number) < lo || (v as number) > hi) {
    throw new ArchetypeInputError(`${label} must be a whole number from ${lo} to ${hi}`);
  }
  return v as number;
};

/** Checks a request body, or a starter, and returns the fields of an archetype. */
export function parseArchetypeInput(raw: unknown): Omit<Archetype, "key"> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ArchetypeInputError("the archetype must be an object");
  const r = raw as Record<string, unknown>;

  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (!name) throw new ArchetypeInputError("the archetype needs a name");
  if (name.length > 60) throw new ArchetypeInputError("the name can have 60 characters at most");

  const description = typeof r.description === "string" ? r.description.trim() : "";
  if (description.length > 200) throw new ArchetypeInputError("the description can have 200 characters at most");

  const instruction = typeof r.instruction === "string" ? r.instruction.trim() : "";
  if (!instruction) throw new ArchetypeInputError("the archetype needs an instruction for the model");
  if (instruction.length > 2000) throw new ArchetypeInputError("the instruction can have 2000 characters at most");

  const min_slides = intOrNull(r.min_slides, "the minimum slide count", 1, 30);
  const max_slides = intOrNull(r.max_slides, "the maximum slide count", 1, 30);
  if (min_slides !== null && max_slides !== null && min_slides > max_slides) {
    throw new ArchetypeInputError("the minimum slide count is larger than the maximum");
  }

  let steps: ArchetypeStep[] | null = null;
  if (r.steps !== null && r.steps !== undefined) {
    if (!Array.isArray(r.steps) || r.steps.length === 0) throw new ArchetypeInputError("locked steps must be a list of one step or more");
    if (r.steps.length > 20) throw new ArchetypeInputError("an archetype can lock 20 steps at most");
    steps = r.steps.map((s: unknown, i: number) => {
      const step = (s ?? {}) as Record<string, unknown>;
      const type = typeof step.type === "string" ? step.type : "";
      if (!/^[a-z][a-z0-9_]*$/.test(type)) throw new ArchetypeInputError(`step ${i + 1}: the slide type is missing or not valid`);
      const min = step.min ?? 1;
      const max = step.max ?? Math.max(min as number, 1);
      if (!Number.isInteger(min) || (min as number) < 0 || (min as number) > 10) {
        throw new ArchetypeInputError(`step ${i + 1}: the minimum must be a whole number from 0 to 10`);
      }
      if (!Number.isInteger(max) || (max as number) < Math.max(min as number, 1) || (max as number) > 10) {
        throw new ArchetypeInputError(`step ${i + 1}: the maximum must be a whole number from 1 to 10, and at least the minimum`);
      }
      return { type, min: min as number, max: max as number };
    });
  }

  return { name, description, instruction, min_slides, max_slides, steps };
}
