import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config.js";
import { seedArchetypes } from "../archetypes/store.js";

const here = path.dirname(fileURLToPath(import.meta.url));

let instance: Database.Database | null = null;

export function db(): Database.Database {
  if (instance) return instance;

  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
  const handle = new Database(config.dbPath);
  handle.pragma("journal_mode = WAL");
  handle.pragma("foreign_keys = ON");
  const hadArchetypes = !!handle
    .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'archetypes'`)
    .get();
  handle.exec(fs.readFileSync(path.join(here, "schema.sql"), "utf8"));

  // A new archetypes table starts with the starter archetypes, once. After
  // that the table is the source, so a deleted starter does not come back.
  if (!hadArchetypes) {
    const n = seedArchetypes(handle);
    if (n) console.log(`[archetypes] added ${n} starter archetypes`);
  }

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

  instance = handle;
  return handle;
}

export function closeDb(): void {
  instance?.close();
  instance = null;
}
