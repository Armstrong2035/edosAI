/**
 * The research bot, from the terminal. It finds the carousels of some accounts
 * that are what you look for, and it writes a report with a link to each one:
 *
 *   npm run research -- --handles "instagram:@cci_global" --find "sermon recaps"
 */
import fs from "node:fs";
import path from "node:path";
import { FIND_MONTHS_DEFAULT, FIND_POSTS_PER_ACCOUNT_DEFAULT } from "../src/behaviour/limits.js";
import { closeDb } from "../src/db/index.js";
import { installModelCallRecorder } from "../src/db/repo.js";
import { findPosts, monthsBefore, newFindDir } from "../src/intel/finder.js";
import { renderFindMarkdown, sortFind } from "../src/intel/findReport.js";
import { parseExtraTargets } from "../src/server/intelRoutes.js";
import { ensureStorage } from "../src/storage/paths.js";

function arg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

const has = (name: string): boolean => process.argv.includes(`--${name}`);

const USAGE = `
Find the carousels of some accounts that are what you look for.

  npm run research -- --handles "instagram:@cci_global" --find "sermon recaps"

Options
  --handles <list>   Comma-separated accounts: platform:@handle or profile links.
                     A handle with no platform is an Instagram handle.
  --find <text>      What to look for, in plain words.
  --months <n>       How far back to read. Default: ${FIND_MONTHS_DEFAULT}.
  --since <date>     The first day to read, as YYYY-MM-DD. It replaces --months.
  --max <n>          The most posts to read for each account. Default: ${FIND_POSTS_PER_ACCOUNT_DEFAULT}.
                     Apify charges for each post that it reads.
  --out <file.md>    Also write the report to this file.
  --mock             Run offline on sample posts.

The report and the full results (results.json) go to storage/intel/finds/<time>/.
`;

function positiveNumber(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} must be a whole number above 0, not "${raw}"`);
  return value;
}

async function main(): Promise<void> {
  if (has("help")) {
    console.log(USAGE);
    return;
  }

  const request = arg("find")?.trim() ?? "";
  const targets = parseExtraTargets(arg("handles") ?? "", ["instagram"]);
  if (!request || targets.length === 0) {
    console.error("Give --find and --handles.\n");
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }

  const now = new Date();
  const newerThan = arg("since") ?? monthsBefore(now, positiveNumber(arg("months"), FIND_MONTHS_DEFAULT, "months"));
  const maxPerTarget = positiveNumber(arg("max"), FIND_POSTS_PER_ACCOUNT_DEFAULT, "max");

  ensureStorage();
  installModelCallRecorder();

  const dir = newFindDir(now);
  const found = await findPosts(
    { request, targets, newerThan, maxPerTarget },
    { dir, mock: has("mock"), onProgress: (line) => console.log(line) },
  );
  if (!found.ok) {
    console.error(found.message);
    process.exitCode = 1;
    return;
  }

  const markdown = renderFindMarkdown({ request, targets, newerThan, createdAt: now, result: found.result });
  fs.mkdirSync(dir, { recursive: true });
  const reportFile = path.join(dir, "report.md");
  fs.writeFileSync(reportFile, markdown);
  fs.writeFileSync(
    path.join(dir, "results.json"),
    JSON.stringify({ request, targets, newerThan, createdAt: now.toISOString(), ...found.result }, null, 2),
  );
  const outFile = arg("out");
  if (outFile) fs.writeFileSync(outFile, markdown);

  const { matches, checkByHand } = sortFind(found.result.checked);
  console.log(`\nMatches: ${matches.length}. Check by hand: ${checkByHand.length}.`);
  for (const warning of found.result.warnings) console.log(`Warning: ${warning}`);
  console.log(`Report: ${outFile ?? reportFile}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    closeDb();
  });
