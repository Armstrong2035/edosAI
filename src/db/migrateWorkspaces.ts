import type Database from "better-sqlite3";

/**
 * Moves a database from before workspaces to the schema with workspaces.
 *
 * Each owned table gets a workspace_id column. Old rows keep NULL until
 * `npm run claim` gives them to one workspace.
 *
 * Four tables had a unique rule that now counts inside one workspace, so they
 * are built again: brands (the name), archetypes (the key), archetype_seeds
 * (the key) and intel_watchlist (the platform and the handle). The new
 * definition of each comes from schema.sql, so it has one source.
 */

/** The tables that only get a new column. */
const ADD_COLUMN = ["templates", "sources", "generation_runs", "intel_studies"];

/** The tables that are built again, because a unique rule changes. */
const REBUILD = ["brands", "archetypes", "archetype_seeds", "intel_watchlist"];

/** The starters of the first version. A database from that time has had them. */
const FIRST_STARTERS = ["verse_study", "myth_buster", "quote_card", "full_set"];

const columnsOf = (handle: Database.Database, table: string): string[] =>
  (handle.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);

/** The schema without its PRAGMA lines, which must not run inside a transaction. */
const withoutPragmas = (schemaSql: string) => schemaSql.replace(/^PRAGMA .*$/gm, "");

/**
 * Builds the tables again with the definition in schema.sql, and keeps their
 * rows. Each old table gets a new name first, so that schema.sql creates the
 * new one.
 */
function rebuild(handle: Database.Database, schemaSql: string, tables: string[]): void {
  handle.pragma("foreign_keys = OFF");
  try {
    handle.transaction(() => {
      for (const table of tables) handle.exec(`ALTER TABLE ${table} RENAME TO ${table}_before_workspaces`);
      handle.exec(withoutPragmas(schemaSql));
      for (const table of tables) {
        const old = `${table}_before_workspaces`;
        const fresh = columnsOf(handle, table);
        const kept = columnsOf(handle, old).filter((c) => fresh.includes(c)).join(", ");
        handle.exec(`INSERT INTO ${table} (${kept}) SELECT ${kept} FROM ${old}`);
        handle.exec(`DROP TABLE ${old}`);
      }
    }).immediate();
  } finally {
    handle.pragma("foreign_keys = ON");
  }
}

/**
 * Runs after schema.sql. `tablesBefore` names the tables that the database had
 * before schema.sql ran, so the move can tell an old database from a new one.
 */
export function migrateToWorkspaces(handle: Database.Database, schemaSql: string, tablesBefore: Set<string>): void {
  for (const table of ADD_COLUMN) {
    if (!columnsOf(handle, table).includes("workspace_id")) {
      handle.exec(`ALTER TABLE ${table} ADD COLUMN workspace_id INTEGER REFERENCES workspaces(id)`);
    }
  }

  const stale = REBUILD.filter((table) => tablesBefore.has(table) && !columnsOf(handle, table).includes("workspace_id"));
  if (stale.length) rebuild(handle, schemaSql, stale);

  // A database from before archetype_seeds has had the first starters, also
  // the ones that the person deleted, and each archetype that it has now.
  if (tablesBefore.has("archetypes") && !tablesBefore.has("archetype_seeds")) {
    const kept = (handle.prepare(`SELECT key FROM archetypes WHERE workspace_id IS NULL`).all() as Array<{ key: string }>).map(
      (r) => r.key,
    );
    const mark = handle.prepare(`INSERT INTO archetype_seeds (workspace_id, key) VALUES (NULL, ?)`);
    for (const key of new Set([...FIRST_STARTERS, ...kept])) mark.run(key);
  }

  handle.exec(`
    CREATE INDEX IF NOT EXISTS idx_templates_workspace ON templates(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_sources_workspace ON sources(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_runs_workspace ON generation_runs(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_studies_workspace ON intel_studies(workspace_id);
  `);
}
