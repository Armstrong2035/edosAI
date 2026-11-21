/**
 * Compares an imported template with its original design.
 *
 *   npm run match -- <slug>
 *   npm run match -- <slug> --type scripture
 *
 * For each slide type, it renders the template with the original words from
 * templates/<slug>/fixtures/original-copy.json, and compares the render with
 * the reference image named in fixtures/references.json. It reports an SSIM
 * score for the whole slide and for each slot box, and writes a render, a
 * heat map and a side-by-side image to storage/_match/<slug>/.
 *
 * The thresholds are `match.threshold` (whole slide) and `match.slotThreshold`
 * (each slot box) in src/app.config.ts. A score below a threshold fails the
 * type, and the command exits with code 1.
 */
import path from "node:path";
import { appConfig } from "../src/app.config.js";
import { config } from "../src/config.js";
import { matchTemplate } from "../src/match/match.js";
import { shutdownBrowser } from "../src/render/browser.js";
import { templateRecordFromDir } from "../src/templates/registry.js";

function option(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const slug = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--type");
  if (!slug) {
    console.log("\nUsage: npm run match -- <slug> [--type <slide_type>]\n");
    process.exitCode = 1;
    return;
  }

  const template = templateRecordFromDir(path.join(config.templatesDir, slug));
  const outDir = path.join(config.storageDir, "_match", slug);
  const { threshold, slotThreshold } = appConfig.match;

  console.log(`\nMatch test: ${slug}   slide threshold ${threshold}, slot threshold ${slotThreshold}\n`);
  const scores = await matchTemplate(template, {
    only: option("type"),
    outDir,
    threshold,
    slotThreshold,
  });

  for (const s of scores) {
    console.log(`${s.passed ? "pass" : "FAIL"}  ${s.type.padEnd(12)} slide ${s.ssim.toFixed(4)}   ${s.differingPixels} px differ`);
    for (const slot of s.slots) {
      const bad = slot.ssim < slotThreshold;
      const note = slot.shrank ? "  auto-fit shrank the original words: the box is too small" : "";
      console.log(`        ${bad ? "x" : " "} ${slot.slot.padEnd(12)} ${slot.ssim.toFixed(4)}${note}`);
    }
  }

  const failed = scores.filter((s) => !s.passed);
  console.log(`\nImages: ${path.relative(config.root, outDir)}`);
  console.log(
    failed.length === 0
      ? `All ${scores.length} slide type(s) match the original.\n`
      : `${failed.length} of ${scores.length} slide type(s) fail: ${failed.map((f) => f.type).join(", ")}\n`,
  );
  if (failed.length > 0) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(`\n${(err as Error).message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdownBrowser();
  });
