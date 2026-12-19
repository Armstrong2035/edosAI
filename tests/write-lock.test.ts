/**
 * On Render, Litestream writes to the database from a second connection. A transaction that reads
 * first and writes later must take the write lock at its start (BEGIN IMMEDIATE), or it fails with
 * SQLITE_BUSY_SNAPSHOT. src/db/index.ts and src/db/immediateDialect.ts give the rule.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";
import { immediateSqliteDialect } from "../src/db/immediateDialect.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-write-lock-"));
after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

interface Tables {
  notes: { id: number; text: string };
}

/** The app connection, and a second connection that stands in for Litestream. It does not wait for a lock. */
function openPair(name: string) {
  const file = path.join(tmpDir, `${name}.db`);
  const app = new Database(file);
  app.pragma("journal_mode = WAL");
  app.exec(`CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL)`);
  const litestream = new Database(file, { timeout: 0 });
  return { app, litestream };
}

test("a transaction with a plain BEGIN fails when another connection writes between its read and its write", async () => {
  const { app, litestream } = openPair("plain");
  const kysely = new Kysely<Tables>({ dialect: new SqliteDialect({ database: app }) });
  await assert.rejects(
    kysely.transaction().execute(async (trx) => {
      await trx.selectFrom("notes").selectAll().execute();
      litestream.prepare(`INSERT INTO notes (text) VALUES ('from litestream')`).run();
      await trx.insertInto("notes").values({ text: "from the app" }).execute();
    }),
    (err: { code?: string }) => err.code === "SQLITE_BUSY_SNAPSHOT",
  );
  await kysely.destroy();
  litestream.close();
});

test("a transaction of the Better Auth dialect holds the write lock from its start", async () => {
  const { app, litestream } = openPair("immediate");
  const kysely = new Kysely<Tables>({ dialect: immediateSqliteDialect(app) });
  await kysely.transaction().execute(async (trx) => {
    await trx.selectFrom("notes").selectAll().execute();
    assert.throws(
      () => litestream.prepare(`INSERT INTO notes (text) VALUES ('from litestream')`).run(),
      (err: { code?: string }) => err.code === "SQLITE_BUSY",
    );
    await trx.insertInto("notes").values({ text: "from the app" }).execute();
  });
  assert.deepEqual(
    litestream.prepare(`SELECT text FROM notes`).all(),
    [{ text: "from the app" }],
  );
  await kysely.destroy();
  litestream.close();
});

test("each transaction of the app starts with BEGIN IMMEDIATE", () => {
  const srcDir = fileURLToPath(new URL("../src", import.meta.url));
  const plain: string[] = [];
  for (const entry of fs.readdirSync(srcDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const file = path.join(entry.parentPath, entry.name);
    const source = fs.readFileSync(file, "utf8");
    let from = 0;
    for (;;) {
      const start = source.indexOf(".transaction(", from);
      if (start === -1) break;
      // Walk to the parenthesis that closes ".transaction(", then read the call after it.
      let depth = 1;
      let i = start + ".transaction(".length;
      while (depth > 0 && i < source.length) {
        if (source[i] === "(") depth += 1;
        if (source[i] === ")") depth -= 1;
        i += 1;
      }
      if (!source.startsWith(".immediate(", i)) {
        const line = source.slice(0, start).split("\n").length;
        plain.push(`${path.relative(srcDir, file)}:${line}`);
      }
      from = i;
    }
  }
  assert.deepEqual(plain, [], "Call each db().transaction(...) with .immediate(). See src/db/index.ts.");
});
