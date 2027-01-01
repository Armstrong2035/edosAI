/**
 * Run a cross-platform Carousel Intelligence Study from the terminal:
 *
 *   npm run study -- --queries "bible study,sermon notes" --out study.md
 *   npm run study -- --handles "instagram:@thegodprotocol,tiktok:@creator,youtube:@bibleproject"
 */
import fs from "node:fs";
import { ownerWorkspaceId } from "../src/accounts/workspaces.js";
import { INTEL_POSTS_PER_TARGET_DEFAULT, INTEL_POSTS_PER_TARGET_MAX, INTEL_TOP_OUTLIERS_DEFAULT } from "../src/behaviour/limits.js";
import { closeDb } from "../src/db/index.js";
import { installModelCallRecorder } from "../src/db/repo.js";
import { executeStudy } from "../src/intel/runner.js";
import { createStudy, isSocialPlatform, listWatchlist } from "../src/intel/store.js";
import { parseExtraTargets } from "../src/server/intelRoutes.js";
import { ensureStorage } from "../src/storage/paths.js";
import type { SocialPlatform } from "../src/types.js";

function arg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

const has = (name: string): boolean => process.argv.includes(`--${name}`);

const USAGE = `
Scan TikTok, Instagram and YouTube for outlier carousels and write a study.

  npm run study -- --queries "faith,bible study" [--out study.md]
  npm run study -- --handles "instagram:@creator,youtube:@channel"

Options
  --title <text>        Study title.
  --platforms <a,b>     tiktok, instagram, youtube. Default: all three.
  --handles <list>      Comma-separated platform:handle or profile URLs.
  --queries <list>      Comma-separated search keywords or hashtags.
  --no-watchlist        Ignore saved watchlist accounts in the database.
  --max <n>             Posts fetched per target/query. Default: ${INTEL_POSTS_PER_TARGET_DEFAULT}.
  --top <n>             Top outliers to deconstruct. Default: ${INTEL_TOP_OUTLIERS_DEFAULT}.
  --mock                Run offline against built-in sample posts.
  --out <file.md>       Write the finished Markdown study to a file.
`;

async function main(): Promise<void> {
  if (has("help")) {
    console.log(USAGE);
    return;
  }

  ensureStorage();
  installModelCallRecorder();

  const rawPlats = arg("platforms")?.split(",").map((s) => s.trim().toLowerCase()).filter(isSocialPlatform);
  const platforms: SocialPlatform[] = rawPlats?.length ? [...new Set(rawPlats)] : ["tiktok", "instagram", "youtube"];

  const workspaceId = ownerWorkspaceId();
  const useWatchlist = !has("no-watchlist");
  const wlTargets =
    useWatchlist && workspaceId !== null
      ? listWatchlist(workspaceId)
          .filter((w) => w.active && platforms.includes(w.platform))
          .map((w) => ({ platform: w.platform, handle: w.handle }))
      : [];
  const extra = parseExtraTargets(arg("handles") ?? "", platforms);
  const targets = [...wlTargets, ...extra];
  const queries = (arg("queries") ?? "")
    .split(",")
    .map((q) => q.trim())
    .filter(Boolean);

  if (targets.length === 0 && queries.length === 0 && !has("mock")) {
    console.error("Provide --handles, --queries, saved watchlist accounts, or --mock.\n");
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }

  const fallbackTargets = targets.length === 0 && queries.length === 0 ? [{ platform: "instagram" as const, handle: "thegodprotocol" }] : targets;
  const title = arg("title") || (queries.length ? `Carousel study: ${queries.join(", ")}` : "Carousel Intelligence Study");

  const study = createStudy(workspaceId, title, {
    platforms,
    useWatchlist,
    targets: fallbackTargets,
    queries,
    // The scan allows more posts for the research finder. A study keeps its own cap.
    maxPerTarget: Math.min(INTEL_POSTS_PER_TARGET_MAX, Number(arg("max") || INTEL_POSTS_PER_TARGET_DEFAULT)),
    topOutliers: Number(arg("top") || INTEL_TOP_OUTLIERS_DEFAULT),
  });

  console.log(`Running study #${study.id}: ${study.title} (${platforms.join(", ")})…`);
  const finished = await executeStudy(study.id, { mock: has("mock") });

  if (finished.status !== "complete" || !finished.summary || !finished.markdown) {
    console.error(`Study #${study.id} failed: ${finished.error ?? "unknown error"}`);
    process.exitCode = 1;
    return;
  }

  const outFile = arg("out");
  if (outFile) {
    fs.writeFileSync(outFile, finished.markdown);
    console.log(`Saved Markdown study -> ${outFile}`);
  } else {
    console.log(`\n${finished.markdown}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    closeDb();
  });
