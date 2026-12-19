import type Database from "better-sqlite3";
import { CompiledQuery, SqliteDialect, SqliteDriver, type DatabaseConnection, type Driver } from "kysely";

/**
 * A Kysely SQLite dialect whose transactions start with BEGIN IMMEDIATE.
 *
 * Better Auth runs its queries through Kysely, and a Kysely transaction starts with a plain BEGIN.
 * On Render, Litestream writes to the database from its own connection. A transaction that reads,
 * waits, and then writes fails with SQLITE_BUSY_SNAPSHOT when Litestream writes in between.
 * BEGIN IMMEDIATE takes the write lock first, so the transaction waits for the lock instead.
 * src/db/index.ts gives the same rule for the transactions of the app.
 */
class ImmediateSqliteDriver extends SqliteDriver {
  override async beginTransaction(connection: DatabaseConnection): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw("begin immediate"));
  }
}

class ImmediateSqliteDialect extends SqliteDialect {
  constructor(private readonly handle: Database.Database) {
    super({ database: handle });
  }

  override createDriver(): Driver {
    return new ImmediateSqliteDriver({ database: this.handle });
  }
}

/** The dialect for Better Auth on the shared connection of the app. */
export function immediateSqliteDialect(handle: Database.Database): SqliteDialect {
  return new ImmediateSqliteDialect(handle);
}
