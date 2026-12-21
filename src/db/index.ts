import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config.js";
import { seedArchetypes } from "../archetypes/store.js";
import { ensureWorkspaceCredits } from "../credits/store.js";
import { migrateToWorkspaces } from "./migrateWorkspaces.js";

const here = path.dirname(fileURLToPath(import.meta.url));

let instance: Database.Database | null = null;

/**
 * The one connection of the app to the database.
 *
 * On Render, Litestream also writes to the database from its own connection (see scripts/render/).
 * A transaction that reads first and writes later fails with SQLITE_BUSY_SNAPSHOT when Litestream
 * writes in between. Thus each write transaction starts with BEGIN IMMEDIATE: call it with
 * `.immediate()`, not `()`. It takes the write lock first, and it waits up to 5 s for the lock.
 */
export function db(): Database.Database {
  if (instance) return instance;

  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
  const handle = new Database(config.dbPath);
  handle.pragma("journal_mode = WAL");
  handle.pragma("foreign_keys = ON");
  const tablesBefore = new Set(
    (handle.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Array<{ name: string }>).map(
      (r) => r.name,
    ),
  );
  const schemaSql = fs.readFileSync(path.join(here, "schema.sql"), "utf8");
  handle.exec(schemaSql);

  // Migration for databases created before templates.active existed.
  const columns = handle.prepare(`PRAGMA table_info(templates)`).all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === "active")) {
    handle.exec(`ALTER TABLE templates ADD COLUMN active INTEGER NOT NULL DEFAULT 1`);
  }

  // Migration for databases created before carousel_variants.archetype existed.
  const variantColumns = handle
    .prepare(`PRAGMA table_info(carousel_variants)`)
    .all() as Array<{ name: string }>;
  if (!variantColumns.some((c) => c.name === "archetype")) {
    handle.exec(`ALTER TABLE carousel_variants ADD COLUMN archetype TEXT`);
  }

  // Migration for databases created before runs could come from a long text.
  const runColumns = handle.prepare(`PRAGMA table_info(generation_runs)`).all() as Array<{ name: string }>;
  if (!runColumns.some((c) => c.name === "title")) {
    handle.exec(`ALTER TABLE generation_runs ADD COLUMN title TEXT`);
  }
  if (!runColumns.some((c) => c.name === "source_id")) {
    handle.exec(`ALTER TABLE generation_runs ADD COLUMN source_id INTEGER REFERENCES sources(id)`);
  }
  if (!runColumns.some((c) => c.name === "tone_key")) {
    handle.exec(`ALTER TABLE generation_runs ADD COLUMN tone_key TEXT`);
  }
  // Migration for runs from before the feel of a run.
  if (!runColumns.some((c) => c.name === "feel")) {
    handle.exec(`ALTER TABLE generation_runs ADD COLUMN feel TEXT`);
  }
  // Migration for databases from before the board of My Carousels.
  if (!runColumns.some((c) => c.name === "posted_at")) {
    handle.exec(`ALTER TABLE generation_runs ADD COLUMN posted_at TEXT`);
  }
  handle.exec(`CREATE INDEX IF NOT EXISTS idx_runs_source ON generation_runs(source_id)`);

  // Migration for a sources table from before transcripts had segments.
  const sourceColumns = handle.prepare(`PRAGMA table_info(sources)`).all() as Array<{ name: string }>;
  const addSource: Array<[string, string]> = [
    ["title", "TEXT"],
    ["timed", "INTEGER NOT NULL DEFAULT 0"],
    ["segments", "TEXT"],
    ["sections", "TEXT"],
    ["template_ids", "TEXT"],
    ["variants", "INTEGER NOT NULL DEFAULT 1"],
    ["tone_key", "TEXT"],
    ["feel", "TEXT"],
  ];
  for (const [name, type] of addSource) {
    if (!sourceColumns.some((c) => c.name === name)) handle.exec(`ALTER TABLE sources ADD COLUMN ${name} ${type}`);
  }
  // Migration for a transcript from before style lists: its one style becomes a list of one.
  // The old template_id column stays, and nothing reads it after this copy.
  if (sourceColumns.some((c) => c.name === "template_id")) {
    handle.exec(`UPDATE sources SET template_ids = json_array(template_id) WHERE template_ids IS NULL AND template_id IS NOT NULL`);
  }
  handle.exec(`CREATE INDEX IF NOT EXISTS idx_ideas_source ON ideas(source_id)`);
  const ideaColumns = handle.prepare(`PRAGMA table_info(ideas)`).all() as Array<{ name: string }>;
  if (!ideaColumns.some((c) => c.name === "suggested_reason")) {
    handle.exec(`ALTER TABLE ideas ADD COLUMN suggested_reason TEXT NOT NULL DEFAULT ''`);
  }
  // Migration for an ideas table from before arcs. Its rows stay ideas.
  if (!ideaColumns.some((c) => c.name === "kind")) {
    handle.exec(`ALTER TABLE ideas ADD COLUMN kind TEXT NOT NULL DEFAULT 'idea'`);
  }
  if (!ideaColumns.some((c) => c.name === "context")) {
    handle.exec(`ALTER TABLE ideas ADD COLUMN context TEXT NOT NULL DEFAULT '[]'`);
  }
  // Migration for an ideas table from before each arc could have its own styles.
  if (!ideaColumns.some((c) => c.name === "template_ids")) {
    handle.exec(`ALTER TABLE ideas ADD COLUMN template_ids TEXT`);
  }
  // Migration for a slides table from before the touch-up. An old slide has no fit until it renders again.
  const slideColumns = handle.prepare(`PRAGMA table_info(slides)`).all() as Array<{ name: string }>;
  // "additions" is from before the marks of text that goes beyond the input text.
  for (const name of ["fit", "edited", "additions"]) {
    if (!slideColumns.some((c) => c.name === name)) handle.exec(`ALTER TABLE slides ADD COLUMN ${name} TEXT`);
  }
  // Migration for brands and Research reports from before the writing style and preset tones.
  const brandColumns = handle.prepare(`PRAGMA table_info(brands)`).all() as Array<{ name: string }>;
  for (const name of ["writing_style", "writing_style_source", "tone_key"]) {
    if (!brandColumns.some((c) => c.name === name)) {
      handle.exec(`ALTER TABLE brands ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
    }
  }
  const studyColumns = handle.prepare(`PRAGMA table_info(intel_studies)`).all() as Array<{ name: string }>;
  for (const name of ["writing_style_json", "writing_style_error"]) {
    if (!studyColumns.some((c) => c.name === name)) handle.exec(`ALTER TABLE intel_studies ADD COLUMN ${name} TEXT`);
  }
  // Migration for workspace_credits from before Bachs billing columns existed.
  const creditColumns = handle.prepare(`PRAGMA table_info(workspace_credits)`).all() as Array<{ name: string }>;
  const addCreditCols: Array<[string, string]> = [
    ["billing_customer_id", "TEXT"],
    ["billing_subscription_id", "TEXT"],
    ["billing_status", "TEXT NOT NULL DEFAULT 'free'"],
    ["current_period_end", "TEXT"],
    ["cancel_at_period_end", "INTEGER NOT NULL DEFAULT 0"],
    ["billing_state_at", "TEXT"],
    ["plan_credits", "INTEGER NOT NULL DEFAULT 0"],
    ["held_plan_credits", "INTEGER NOT NULL DEFAULT 0"],
    ["held_until", "TEXT"],
  ];
  for (const [name, type] of addCreditCols) {
    if (!creditColumns.some((c) => c.name === name)) {
      handle.exec(`ALTER TABLE workspace_credits ADD COLUMN ${name} ${type}`);
    }
  }
  // Migration for a ledger from before plan credits could expire. An old row changed no plan credits.
  const ledgerColumns = handle.prepare(`PRAGMA table_info(credit_ledger)`).all() as Array<{ name: string }>;
  if (!ledgerColumns.some((c) => c.name === "plan_delta")) {
    handle.exec(`ALTER TABLE credit_ledger ADD COLUMN plan_delta INTEGER NOT NULL DEFAULT 0`);
  }
  migrateToWorkspaces(handle, schemaSql, tablesBefore);

  // Each workspace gets each starter archetype once, and a credit account.
  for (const { id } of handle.prepare(`SELECT id FROM workspaces`).all() as Array<{ id: number }>) {
    const n = seedArchetypes(handle, id);
    if (n) console.log(`[archetypes] added ${n} starter archetypes to workspace ${id}`);
    ensureWorkspaceCredits(handle, id);
  }

  instance = handle;
  return handle;
}

export function closeDb(): void {
  instance?.close();
  instance = null;
}
