import fs from "node:fs";
import { ownerWorkspaceId } from "./accounts/workspaces.js";
import { closeDb } from "./db/index.js";
import { getRun, listAllTemplates, listTemplates, listVariantsForRun } from "./db/repo.js";
import { queue, startRun } from "./pipeline/runner.js";
import { shutdownBrowser } from "./render/browser.js";
import { bootstrap } from "./server/bootstrap.js";
import { listArchetypes, listUnownedOrStarterArchetypes } from "./archetypes/store.js";
import { slideRangeText } from "./templates/archetype.js";
import { toAbsolute } from "./storage/paths.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

function has(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

const USAGE = `
Generate carousels without the dashboard.

  npm run generate -- --text "your input text"  [options]
  npm run generate -- --file input.txt          [options]

Options
  --templates <a,b>   Template slugs. Default: all.
  --variants <n>      Variants per template. Default: 2.
  --archetype <key>   Use this shared archetype in every selected template.
                      Without it, the model chooses the narrative.
  --thumbnails-only   Re-render template thumbnails and previews, then exit.
  --list              List the templates and the archetypes, then exit.
`;

async function main(): Promise<void> {
  if (has("help")) {
    console.log(USAGE);
    return;
  }

  await bootstrap({ force: has("thumbnails-only") });

  if (has("thumbnails-only")) return;

  const workspaceId = ownerWorkspaceId();
  const templates =
    workspaceId !== null
      ? listTemplates(workspaceId)
      : listAllTemplates().filter((t) => t.workspace_id === null);

  if (has("list")) {
    for (const t of templates) {
      console.log(
        `  ${t.slug.padEnd(22)} ${t.width}x${t.height}  ` +
          `${t.slot_schema.min_slides}-${t.slot_schema.max_slides} slides`,
      );
    }
    console.log("\nArchetypes (use with --archetype <key>):");
    const archetypes = workspaceId !== null ? listArchetypes(workspaceId) : listUnownedOrStarterArchetypes();
    for (const a of archetypes) {
      console.log(`  ${a.key.padEnd(22)} ${a.name}, ${slideRangeText(a)} slides${a.steps ? ", locked order" : ""}`);
    }
    return;
  }

  const filePath = arg("file");
  const inputText = filePath ? fs.readFileSync(filePath, "utf8") : (arg("text") ?? "");

  if (inputText.trim().length < 40) {
    console.error("Need --text or --file with at least 40 characters.\n");
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }

  const wanted = arg("templates")?.split(",").map((s) => s.trim()).filter(Boolean);
  const selected = wanted ? templates.filter((t) => wanted.includes(t.slug)) : templates;

  if (selected.length === 0) {
    console.error(`No templates matched: ${wanted?.join(", ")}`);
    process.exitCode = 1;
    return;
  }

  const variants = Number(arg("variants") ?? 2);

  const run = startRun({
    workspaceId,
    inputText: inputText.trim(),
    templateIds: selected.map((t) => t.id),
    variantsPerTemplate: variants,
    archetype: arg("archetype") ?? null,
  });

  console.log(
    `\nRun ${run.id}: ${selected.length} template(s) x ${variants} variant(s) = ` +
      `${selected.length * variants} jobs\n`,
  );

  await queue.onIdle();

  const finished = getRun(run.id);
  console.log(`Run ${run.id} ${finished?.status}\n`);

  for (const variant of listVariantsForRun(run.id)) {
    const template = templates.find((t) => t.id === variant.template_id);
    const label = `${template?.slug ?? variant.template_id} v${variant.variant_index + 1}`;

    if (variant.status === "passed") {
      console.log(`  PASS  ${label.padEnd(28)} ${variant.slide_count} slides`);
      if (variant.zip_path) console.log(`        ${toAbsolute(variant.zip_path)}`);
    } else {
      console.log(`  FAIL  ${label.padEnd(28)} ${variant.error ?? variant.status}`);
    }
  }
  console.log();
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdownBrowser();
    closeDb();
  });
