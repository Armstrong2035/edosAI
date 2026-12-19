/**
 * Moves unowned data from before workspaces (and built-in templates on disk)
 * into one signed-up user's workspace, marking that workspace as the owner
 * workspace for future terminal imports.
 *
 *   npm run claim
 *   npm run claim -- --email you@example.com
 */
import {
  ClaimError,
  claimUnownedData,
  getWorkspace,
  workspaceForUser,
  type WorkspaceUser,
} from "../src/accounts/workspaces.js";
import { adoptStyleGroups } from "../src/brands/service.js";
import { closeDb, db } from "../src/db/index.js";
import { ensureAuth } from "../src/server/auth.js";
import { syncTemplates } from "../src/templates/registry.js";

function arg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

const USAGE = `
Move existing brands, styles, transcripts, carousels, formats and Research reports into your account.

  npm run claim
  npm run claim -- --email you@example.com
`;

async function main(): Promise<void> {
  if (process.argv.includes("--help")) {
    console.log(USAGE);
    return;
  }

  await ensureAuth();
  syncTemplates();

  const handle = db();
  const users = handle
    .prepare(`SELECT id, name, email FROM user ORDER BY createdAt ASC`)
    .all() as WorkspaceUser[];

  if (users.length === 0) {
    console.error("\nNo account exists yet. Start Edos (`npm start`), sign up in the browser, then run `npm run claim`.\n");
    process.exitCode = 1;
    return;
  }

  const wantedEmail = arg("email")?.trim().toLowerCase();
  let chosen: WorkspaceUser | undefined;

  if (wantedEmail) {
    chosen = users.find((u) => u.email.toLowerCase() === wantedEmail);
    if (!chosen) {
      console.error(`\nNo account found with email "${wantedEmail}".`);
      console.error(`Accounts in this database: ${users.map((u) => u.email).join(", ")}\n`);
      process.exitCode = 1;
      return;
    }
  } else if (users.length === 1) {
    chosen = users[0];
  } else {
    console.error("\nMore than one account exists. Specify which account should receive the unowned data:\n");
    for (const u of users) {
      console.error(`  npm run claim -- --email ${u.email}`);
    }
    console.error();
    process.exitCode = 1;
    return;
  }

  const workspaceId = workspaceForUser(chosen!);
  const report = claimUnownedData(workspaceId);
  const adoptedBrands = adoptStyleGroups();
  const workspace = getWorkspace(workspaceId);

  console.log(`\nClaimed unowned data into workspace #${workspaceId} ("${workspace?.name ?? chosen!.email}") for ${chosen!.email}:\n`);
  for (const [table, count] of Object.entries(report)) {
    console.log(`  ${table.padEnd(20)} ${count} row(s)`);
  }
  if (adoptedBrands.length > 0) {
    console.log(`  ${"adopted brands".padEnd(20)} ${adoptedBrands.join(", ")}`);
  }
  console.log("\nThis workspace is now the owner workspace for styles added to templates/.\n");
}

main()
  .catch((err) => {
    if (err instanceof ClaimError) {
      console.error(`\n${err.message}\n`);
    } else {
      console.error(err);
    }
    process.exitCode = 1;
  })
  .finally(() => {
    closeDb();
  });
