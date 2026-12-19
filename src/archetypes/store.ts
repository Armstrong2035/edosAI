import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { db } from "../db/index.js";
import type { Archetype, ArchetypeStep } from "../types.js";

/**
 * The archetypes of each workspace, in the archetypes table. The Formats
 * screen edits them, and every style of the workspace can use them.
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

export function listArchetypes(workspaceId: number): Archetype[] {
  return (
    db().prepare(`SELECT * FROM archetypes WHERE workspace_id = ? ORDER BY position, key`).all(workspaceId) as Row[]
  ).map(fromRow);
}

export function getArchetype(workspaceId: number, key: string): Archetype | null {
  const row = db().prepare(`SELECT * FROM archetypes WHERE workspace_id = ? AND key = ?`).get(workspaceId, key) as
    | Row
    | undefined;
  return row ? fromRow(row) : null;
}

/** Adds an archetype at the end of the list. Its key comes from its name. */
export function createArchetype(workspaceId: number, fields: Omit<Archetype, "key">): Archetype {
  const key = newKey(workspaceId, fields.name);
  const position = nextPosition(db(), workspaceId);
  db()
    .prepare(
      `INSERT INTO archetypes (workspace_id, key, name, description, instruction, min_slides, max_slides, steps, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(workspaceId, key, ...columns(fields), position);
  return getArchetype(workspaceId, key)!;
}

/** Changes an archetype. The key stays, so past runs keep their link. */
export function updateArchetype(workspaceId: number, key: string, fields: Omit<Archetype, "key">): Archetype | null {
  const result = db()
    .prepare(
      `UPDATE archetypes SET name = ?, description = ?, instruction = ?, min_slides = ?, max_slides = ?,
       steps = ?, updated_at = datetime('now') WHERE workspace_id = ? AND key = ?`,
    )
    .run(...columns(fields), workspaceId, key);
  return result.changes ? getArchetype(workspaceId, key) : null;
}

export function deleteArchetype(workspaceId: number, key: string): boolean {
  return db().prepare(`DELETE FROM archetypes WHERE workspace_id = ? AND key = ?`).run(workspaceId, key).changes > 0;
}

function columns(f: Omit<Archetype, "key">) {
  return [f.name, f.description, f.instruction, f.min_slides, f.max_slides, f.steps ? JSON.stringify(f.steps) : null] as const;
}

/** The position after the last archetype of the workspace. */
function nextPosition(handle: ReturnType<typeof db>, workspaceId: number): number {
  const row = handle
    .prepare(`SELECT COALESCE(MAX(position), 0) + 1 AS p FROM archetypes WHERE workspace_id = ?`)
    .get(workspaceId) as { p: number };
  return row.p;
}

/** "Verse study" → "verse_study". A key that the workspace uses gets "_2", "_3" and so on. */
function newKey(workspaceId: number, name: string): string {
  let base = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "archetype";
  if (!/^[a-z]/.test(base)) base = `a_${base}`;
  let key = base;
  for (let n = 2; getArchetype(workspaceId, key); n++) key = `${base}_${n}`;
  return key;
}

/**
 * Formats available to terminal tools before a claim assigns an owner workspace:
 * any unowned rows in `archetypes`, or the built-in starters from `archetypes/starters.json`.
 */
export function listUnownedOrStarterArchetypes(): Archetype[] {
  const unowned = (
    db().prepare(`SELECT * FROM archetypes WHERE workspace_id IS NULL ORDER BY position, key`).all() as Row[]
  ).map(fromRow);
  if (unowned.length > 0) return unowned;

  const file = path.join(config.root, "archetypes", "starters.json");
  if (!fs.existsSync(file)) return [];
  const list = (JSON.parse(fs.readFileSync(file, "utf8")) as { archetypes?: unknown[] }).archetypes ?? [];
  const starters: Archetype[] = [];
  for (const raw of list) {
    const key = (raw as { key?: unknown }).key;
    if (typeof key !== "string" || !/^[a-z][a-z0-9_]*$/.test(key)) continue;
    try {
      starters.push({ key, ...parseArchetypeInput(raw) });
    } catch {
      // Ignore malformed entries.
    }
  }
  return starters;
}

/**
 * Adds each starter in archetypes/starters.json that the workspace has not had
 * yet. The archetype_seeds table records each starter that a workspace got, so
 * a deleted starter does not come back, and a new starter in a later version
 * reaches the workspace once. It returns the number of starters that it added.
 */
export function seedArchetypes(handle: ReturnType<typeof db>, workspaceId: number): number {
  const file = path.join(config.root, "archetypes", "starters.json");
  if (!fs.existsSync(file)) return 0;
  const list = (JSON.parse(fs.readFileSync(file, "utf8")) as { archetypes?: unknown[] }).archetypes ?? [];

  const seeded = new Set(
    (handle.prepare(`SELECT key FROM archetype_seeds WHERE workspace_id = ?`).all(workspaceId) as Array<{ key: string }>).map(
      (r) => r.key,
    ),
  );
  const mark = handle.prepare(`INSERT OR IGNORE INTO archetype_seeds (workspace_id, key) VALUES (?, ?)`);
  const insert = handle.prepare(
    `INSERT OR IGNORE INTO archetypes (workspace_id, key, name, description, instruction, min_slides, max_slides, steps, position)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let position = nextPosition(handle, workspaceId) - 1;
  let n = 0;
  for (const raw of list) {
    const key = (raw as { key?: unknown }).key;
    if (typeof key !== "string" || !/^[a-z][a-z0-9_]*$/.test(key) || seeded.has(key)) continue;
    try {
      const f = parseArchetypeInput(raw);
      if (insert.run(workspaceId, key, ...columns(f), ++position).changes) n++;
      mark.run(workspaceId, key);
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
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ArchetypeInputError("the format must be an object");
  const r = raw as Record<string, unknown>;

  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (!name) throw new ArchetypeInputError("the format needs a name");
  if (name.length > 60) throw new ArchetypeInputError("the name can have 60 characters at most");

  const description = typeof r.description === "string" ? r.description.trim() : "";
  if (description.length > 200) throw new ArchetypeInputError("the description can have 200 characters at most");

  const instruction = typeof r.instruction === "string" ? r.instruction.trim() : "";
  if (!instruction) throw new ArchetypeInputError("the format needs instructions for Edos");
  if (instruction.length > 2000) throw new ArchetypeInputError("the instruction can have 2000 characters at most");

  const min_slides = intOrNull(r.min_slides, "the minimum slide count", 1, 30);
  const max_slides = intOrNull(r.max_slides, "the maximum slide count", 1, 30);
  if (min_slides !== null && max_slides !== null && min_slides > max_slides) {
    throw new ArchetypeInputError("the minimum slide count is larger than the maximum");
  }

  let steps: ArchetypeStep[] | null = null;
  if (r.steps !== null && r.steps !== undefined) {
    if (!Array.isArray(r.steps) || r.steps.length === 0) throw new ArchetypeInputError("locked steps must be a list of one step or more");
    if (r.steps.length > 20) throw new ArchetypeInputError("a format can lock 20 steps at most");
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
