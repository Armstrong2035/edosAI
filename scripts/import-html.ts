/**
 * Imports designed HTML slides (Claude Design .dc.html exports) as one
 * typed Edos template.
 *
 *   npm run import-html -- <source-folder> <slug>
 *   npm run import-html -- <source-folder> <slug> --map other.map.json
 *   npm run import-html -- <source-folder> <slug> --only cover --out storage/_import
 *
 * The mapping file defaults to <source-folder>/slots.map.json. The output
 * goes to templates/<slug>/ unless --out names another folder. --only imports
 * the named slide types and skips the others, which is useful while a mapping
 * is being written.
 */
import fs from "node:fs";
import path from "node:path";
import { config } from "../src/config.js";
import { importHtml, type ImportMap } from "../src/import/importHtml.js";
import { shutdownBrowser } from "../src/render/browser.js";
import { templateRecordFromDir } from "../src/templates/registry.js";

function option(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const valued = new Set(["--map", "--out", "--only"]);
  const positional = args.filter((a, i) => !a.startsWith("--") && !valued.has(args[i - 1] ?? ""));
  const [source, slug] = positional;

  if (!source || !slug) {
    console.log("\nUsage: npm run import-html -- <source-folder> <slug> [--map <file>] [--out <dir>] [--only <type,type>]\n");
    process.exitCode = 1;
    return;
  }

  const sourceDir = path.resolve(source);
  const mapPath = path.resolve(option("map") ?? path.join(sourceDir, "slots.map.json"));
  const outDir = path.resolve(option("out") ?? path.join(config.templatesDir, slug));
  const only = option("only")?.split(",").map((s) => s.trim());

  if (!fs.existsSync(mapPath)) throw new Error(`mapping file not found: ${mapPath}`);
  const map = JSON.parse(fs.readFileSync(mapPath, "utf8")) as ImportMap;
  if (only) map.slides = map.slides.filter((s) => only.includes(s.type));
  if (map.slides.length === 0) throw new Error("the mapping names no slide to import");

  console.log(`\nImporting ${map.slides.length} slide(s) from ${path.relative(config.root, sourceDir)}`);
  console.log(`  map: ${path.relative(config.root, mapPath)}`);
  console.log(`  out: ${path.relative(config.root, outDir)}\n`);

  const fontBaseDir = path.join(config.templatesDir, slug);
  const result = await importHtml({ sourceDir, slug, map, outDir, fontBaseDir });

  for (const slide of result.slides) {
    console.log(`  ${slide.type.padEnd(12)} ${slide.file}`);
    for (const m of slide.slots) {
      const box = `${Math.round(m.box.x)},${Math.round(m.box.y)} ${Math.round(m.box.w)}x${Math.round(m.box.h)}`;
      const type = `${m.fontSize}px/${m.lineHeight}${m.lineHeightWasNormal ? "*" : ""}`;
      console.log(`    ${m.slot.padEnd(12)} ${box.padEnd(20)} ${type.padEnd(16)} ${m.fontFamily.split(",")[0]} ${m.fontWeight}${m.fontStyle === "italic" ? " italic" : ""}`);
    }
  }
  console.log("\n  * the design used line-height: normal. The value is measured from the font.");
  console.log(`  removed: ${[...new Set(result.slides.flatMap((s) => s.removed))].join(", ")}`);
  if (result.keptGuidance > 0) console.log(`  kept ${result.keptGuidance} guidance value(s) from the previous schema.json`);

  // The output must load with no hand edits. A trial import outside
  // templates/ cannot resolve the font paths, so it skips this step.
  if (outDir !== fontBaseDir) {
    console.log(`\nWrote ${path.relative(config.root, outDir)} (trial import, not loaded).\n`);
    return;
  }
  const record = templateRecordFromDir(outDir);
  console.log(
    `\nWrote ${path.relative(config.root, outDir)}: ${Object.keys(record.slot_schema.slide_types ?? {}).length} slide types, ` +
      `${Object.keys(record.slot_schema.slots).length} slots. It loads without errors.`,
  );
  console.log(`Next: npm run check -- ${slug}   and   npm run match -- ${slug}\n`);
}

main()
  .catch((err) => {
    console.error(`\n${(err as Error).message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdownBrowser();
  });
