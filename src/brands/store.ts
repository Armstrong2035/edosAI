import { db } from "../db/index.js";
import type { BrandDirectionSettings, BrandInput, BrandRecord } from "./types.js";

/**
 * The database rows of the brands table. The template files hold the styles
 * of each brand. A lookup takes the workspace, so a brand of another
 * workspace is never found.
 */

interface BrandRow {
  id: number;
  workspace_id: number | null;
  name: string;
  handle: string;
  website: string;
  brief: string;
  colors: string;
  logo: string | null;
  direction_id: string | null;
  direction_settings: string;
  writing_style: string;
  writing_style_source: string;
  tone_key: string;
  created_at: string;
  updated_at: string;
}

/** The fields that a save writes. The direction fields are absent on a save from the Brands screen. */
export type BrandFields = BrandInput & {
  logo?: string | null;
  direction_id?: string | null;
  direction_settings?: BrandDirectionSettings;
  tone_key?: string;
};

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toBrand(row: BrandRow): BrandRecord {
  const colors = parseJson<unknown>(row.colors, []);
  const settings = parseJson<unknown>(row.direction_settings, {});
  return {
    ...row,
    colors: Array.isArray(colors) ? colors.filter((c): c is string => typeof c === "string") : [],
    direction_settings: settings && typeof settings === "object" ? (settings as BrandDirectionSettings) : {},
  };
}

export function listBrandRecords(workspaceId: number): BrandRecord[] {
  const rows = db()
    .prepare(`SELECT * FROM brands WHERE workspace_id = ? ORDER BY name COLLATE NOCASE`)
    .all(workspaceId) as BrandRow[];
  return rows.map(toBrand);
}

export function getBrand(workspaceId: number, id: number): BrandRecord | null {
  const row = db().prepare(`SELECT * FROM brands WHERE id = ? AND workspace_id = ?`).get(id, workspaceId) as
    | BrandRow
    | undefined;
  return row ? toBrand(row) : null;
}

/** The brand of the workspace with this name. Case does not count, so "morning bread" finds "Morning Bread". */
export function findBrandByName(workspaceId: number, name: string): BrandRecord | null {
  const row = db()
    .prepare(`SELECT * FROM brands WHERE workspace_id = ? AND name = ? COLLATE NOCASE`)
    .get(workspaceId, name.trim()) as BrandRow | undefined;
  return row ? toBrand(row) : null;
}

export function insertBrand(workspaceId: number, fields: BrandFields): number {
  const info = db()
    .prepare(
      `INSERT INTO brands (workspace_id, name, handle, website, brief, colors, logo, direction_id, direction_settings, tone_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      workspaceId,
      fields.name,
      fields.handle,
      fields.website,
      fields.brief,
      JSON.stringify(fields.colors),
      fields.logo ?? null,
      fields.direction_id ?? null,
      JSON.stringify(fields.direction_settings ?? {}),
      fields.tone_key ?? "",
    );
  return Number(info.lastInsertRowid);
}

/** Writes the given fields. A field that is undefined keeps its value. */
export function updateBrand(id: number, fields: Partial<BrandFields>): void {
  const sets: string[] = [];
  const values: unknown[] = [];
  const set = (column: string, value: unknown) => {
    sets.push(`${column} = ?`);
    values.push(value);
  };
  if (fields.name !== undefined) set("name", fields.name);
  if (fields.handle !== undefined) set("handle", fields.handle);
  if (fields.website !== undefined) set("website", fields.website);
  if (fields.brief !== undefined) set("brief", fields.brief);
  if (fields.colors !== undefined) set("colors", JSON.stringify(fields.colors));
  if (fields.logo !== undefined) set("logo", fields.logo);
  if (fields.direction_id !== undefined) set("direction_id", fields.direction_id);
  if (fields.direction_settings !== undefined) set("direction_settings", JSON.stringify(fields.direction_settings));
  if (fields.tone_key !== undefined) set("tone_key", fields.tone_key);
  if (!sets.length) return;
  sets.push(`updated_at = datetime('now')`);
  db()
    .prepare(`UPDATE brands SET ${sets.join(", ")} WHERE id = ?`)
    .run(...values, id);
}

/** Writes the writing style of a brand and where it came from. */
export function setBrandWritingStyle(id: number, text: string, source: string, toneKey?: string): void {
  if (toneKey !== undefined) {
    db()
      .prepare(
        `UPDATE brands SET writing_style = ?, writing_style_source = ?, tone_key = ?, updated_at = datetime('now') WHERE id = ?`,
      )
      .run(text, source, toneKey, id);
    return;
  }
  db()
    .prepare(`UPDATE brands SET writing_style = ?, writing_style_source = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(text, source, id);
}

export function deleteBrand(id: number): void {
  db().prepare(`DELETE FROM brands WHERE id = ?`).run(id);
}
