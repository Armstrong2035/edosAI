import { config } from "../config.js";
import { db } from "../db/index.js";

/**
 * Staff access: the owner and the team use every AI step with no plan, and no credits are taken.
 *
 * An account is staff when its email is in STAFF_EMAILS and one of these is true:
 * - the sign-in method checked the email (Google does), or
 * - the account existed before the email came into STAFF_EMAILS.
 * An email and password sign-up has no email check. Without the second rule, anyone could sign up with a
 * listed email that has no account yet and get staff access.
 */

const SINCE_KEY = "staff_since:";

/**
 * Records when each email of STAFF_EMAILS came into the list, and forgets the emails that left it. Run it
 * at start-up: Render starts the server again after a change to an environment variable. Returns the
 * listed emails that do not qualify, so that the server can warn about them.
 */
export function recordStaffEmails(now = new Date()): string[] {
  const handle = db();
  const listed = config.auth.staffEmails;
  handle.transaction(() => {
    const known = handle
      .prepare(`SELECT key FROM app_settings WHERE key LIKE ?`)
      .all(`${SINCE_KEY}%`) as Array<{ key: string }>;
    const forget = handle.prepare(`DELETE FROM app_settings WHERE key = ?`);
    for (const { key } of known) {
      if (!listed.includes(key.slice(SINCE_KEY.length))) forget.run(key);
    }
    // Better Auth stores createdAt as an ISO text, so this time compares with it as text.
    const remember = handle.prepare(`INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)`);
    for (const email of listed) remember.run(`${SINCE_KEY}${email}`, now.toISOString());
  }).immediate();
  return listed.filter((email) => !staffAccountQualifies(email));
}

/** Better Auth makes its tables at the first sign-in request, so a new database has no user table yet. */
function hasUserTable(): boolean {
  return Boolean(db().prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'user'`).get());
}

function staffAccountQualifies(email: string): boolean {
  if (!hasUserTable()) return false;
  return Boolean(
    db()
      .prepare(
        `SELECT 1 FROM "user" u
           JOIN app_settings s ON s.key = ? || lower(u.email)
          WHERE lower(u.email) = ? AND (u.emailVerified = 1 OR u.createdAt < s.value)`,
      )
      .get(SINCE_KEY, email),
  );
}

/** True when a member of the workspace is staff. */
export function isStaffWorkspace(workspaceId: number): boolean {
  const listed = config.auth.staffEmails;
  if (!listed.length || !hasUserTable()) return false;
  const marks = listed.map(() => "?").join(", ");
  return Boolean(
    db()
      .prepare(
        `SELECT 1 FROM workspace_members m
           JOIN "user" u ON u.id = m.user_id
           JOIN app_settings s ON s.key = ? || lower(u.email)
          WHERE m.workspace_id = ?
            AND lower(u.email) IN (${marks})
            AND (u.emailVerified = 1 OR u.createdAt < s.value)
          LIMIT 1`,
      )
      .get(SINCE_KEY, workspaceId, ...listed),
  );
}
