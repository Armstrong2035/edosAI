import { seedArchetypes } from "../archetypes/store.js";
import { ensureWorkspaceCredits } from "../credits/store.js";
import { db } from "../db/index.js";

/**
 * Workspaces. A workspace owns brands, styles, transcripts, carousels, formats
 * and reports. Each user gets one workspace at the first request after sign-in.
 * The members table lets a team share a workspace later.
 */

/** A claim that cannot go ahead, for example a brand name that the workspace uses already. */
export class ClaimError extends Error {}

/** The person that a workspace is for: a Better Auth user. */
export interface WorkspaceUser {
  id: string;
  name: string;
  email: string;
}

const OWNER_KEY = "owner_workspace_id";

/** Makes a workspace with the starter formats and an empty credit account. The user, when given, owns it. */
export function createWorkspace(name: string, ownerUserId: string | null): number {
  const handle = db();
  return handle.transaction(() => {
    const id = Number(handle.prepare(`INSERT INTO workspaces (name) VALUES (?)`).run(name).lastInsertRowid);
    if (ownerUserId) {
      handle
        .prepare(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'owner')`)
        .run(id, ownerUserId);
    }
    seedArchetypes(handle, id);
    ensureWorkspaceCredits(handle, id);
    return id;
  }).immediate();
}

/** Summary of one workspace, or null when the id does not exist. */
export function getWorkspace(id: number): { id: number; name: string } | null {
  const row = db().prepare(`SELECT id, name FROM workspaces WHERE id = ?`).get(id) as
    | { id: number; name: string }
    | undefined;
  return row ?? null;
}

/** The first workspace of the user, or null when the user has none yet. */
export function findWorkspaceOfUser(userId: string): number | null {
  const row = db()
    .prepare(`SELECT workspace_id FROM workspace_members WHERE user_id = ? ORDER BY created_at, workspace_id LIMIT 1`)
    .get(userId) as { workspace_id: number } | undefined;
  return row?.workspace_id ?? null;
}

/**
 * The workspace of a user. The first call makes it. The lookup and the insert
 * run with no await between them, so two requests cannot make two workspaces.
 */
export function workspaceForUser(user: WorkspaceUser): number {
  return findWorkspaceOfUser(user.id) ?? createWorkspace(user.name.trim() || user.email, user.id);
}

/**
 * The workspace that owns the styles that arrive in the templates folder, and
 * that the terminal tools use. It is the workspace of the last claim, or null
 * before the first claim.
 */
export function ownerWorkspaceId(): number | null {
  const row = db().prepare(`SELECT value FROM app_settings WHERE key = ?`).get(OWNER_KEY) as { value: string } | undefined;
  const id = row ? Number(row.value) : NaN;
  return Number.isInteger(id) ? id : null;
}

/** The number of rows that a claim gave to the workspace, by table. */
export type ClaimReport = Record<string, number>;

/** The tables whose rows with no workspace go to the claiming workspace as they are. */
const PLAIN_TABLES = ["templates", "brands", "sources", "generation_runs", "intel_studies"];

/**
 * Gives every row with no workspace to one workspace, and makes it the owner
 * workspace. Ideas, versions, slides and the posts of a report follow their
 * transcript, run or report.
 *
 * A format of the old data replaces the starter with the same key in the
 * workspace, so a change or a delete from before workspaces stays. A tracked
 * creator that the workspace tracks already is not copied twice.
 */
export function claimUnownedData(workspaceId: number): ClaimReport {
  const handle = db();
  if (!handle.prepare(`SELECT 1 FROM workspaces WHERE id = ?`).get(workspaceId)) {
    throw new ClaimError(`There is no workspace ${workspaceId}.`);
  }
  return handle.transaction(() => {
    const clash = handle
      .prepare(
        `SELECT old.name FROM brands old
           JOIN brands mine ON mine.workspace_id = ? AND mine.name = old.name COLLATE NOCASE
          WHERE old.workspace_id IS NULL`,
      )
      .all(workspaceId) as Array<{ name: string }>;
    if (clash.length) {
      throw new ClaimError(
        `The workspace has brands with the same names as old brands: ${clash.map((b) => b.name).join(", ")}. Rename or delete them first.`,
      );
    }

    const report: ClaimReport = {};
    const move = (table: string) => {
      report[table] = handle.prepare(`UPDATE ${table} SET workspace_id = ? WHERE workspace_id IS NULL`).run(workspaceId).changes;
    };

    const oldKeys = handle
      .prepare(
        `SELECT key FROM archetypes WHERE workspace_id IS NULL
         UNION SELECT key FROM archetype_seeds WHERE workspace_id IS NULL`,
      )
      .all() as Array<{ key: string }>;
    const dropStarter = handle.prepare(`DELETE FROM archetypes WHERE workspace_id = ? AND key = ?`);
    for (const { key } of oldKeys) dropStarter.run(workspaceId, key);
    move("archetypes");
    handle
      .prepare(
        `INSERT OR IGNORE INTO archetype_seeds (workspace_id, key)
         SELECT DISTINCT ?, key FROM archetype_seeds WHERE workspace_id IS NULL`,
      )
      .run(workspaceId);
    handle.exec(`DELETE FROM archetype_seeds WHERE workspace_id IS NULL`);

    for (const table of PLAIN_TABLES) move(table);
    report.intel_watchlist = handle
      .prepare(`UPDATE OR IGNORE intel_watchlist SET workspace_id = ? WHERE workspace_id IS NULL`)
      .run(workspaceId).changes;
    handle.exec(`DELETE FROM intel_watchlist WHERE workspace_id IS NULL`);

    handle
      .prepare(`INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .run(OWNER_KEY, String(workspaceId));
    return report;
  }).immediate();
}
