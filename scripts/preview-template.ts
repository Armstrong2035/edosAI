/**
 * Renders a template with sample copy so you can check box placement before
 * you spend a run on it.
 *
 *   npm run preview -- my-brand-v1
 *   npm run preview -- my-brand-v1 --no-boxes
 *
 * It writes two images per slide role: one with every box outlined and named,
 * and one clean. Move a box in schema.json, run it again, look again.
 */
import fs from "node:fs";
import path from "node:path";
import { config } from "../src/config.js";
import { closeDb } from "../src/db/index.js";
import { getTemplateBySlug } from "../src/db/repo.js";
import { shutdownBrowser } from "../src/render/browser.js";
import { renderSlide } from "../src/render/renderer.js";
import { sampleContentFor } from "../src/templates/imageTemplate.js";
import { readTemplateHtml, syncTemplates } from "../src/templates/registry.js";
import type { SlideContent } from "../src/types.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const slug = args[0];
  const withBoxes = !process.argv.includes("--no-boxes");

  const templates = syncTemplates();

  if (!slug) {
    console.log("\nUsage: npm run preview -- <template-slug> [--no-boxes]\n");
    console.log("Available templates:");
    for (const t of templates) {
      console.log(`  ${t.slug.padEnd(24)} ${t.slot_schema.kind ?? "html"}  ${t.width}x${t.height}`);
    }
    console.log();
    return;
  }

  const template = getTemplateBySlug(slug);
  if (!template) {
    console.error(`\nNo template named "${slug}".\n`);
    process.exitCode = 1;
    return;
  }

  const outDir = path.join(config.storageDir, "_preview", slug);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  // An older template: three slides cover every role, first, middle and last.
  // A typed template: one slide per type, in the declared order.
  const types = Object.keys(template.slot_schema.slide_types ?? {});
  const SLIDE_COUNT = types.length || 3;
  const shots: Array<{ label: string; type?: string }> = types.length
    ? types.map((type) => ({ label: type, type }))
    : ["first", "middle", "last"].map((role) => ({ label: role }));

  console.log(`\n${template.name}  (${template.slot_schema.kind ?? "html"}, ${template.width}x${template.height})\n`);

  for (const [index, shot] of shots.entries()) {
    const slideIndex = index + 1;
    const role = shot.label;
    const content = sampleContentFor(
      template.slot_schema,
      slideIndex,
      SLIDE_COUNT,
      shot.type,
    ) as SlideContent;

    for (const boxes of withBoxes ? [true, false] : [false]) {
      const html = readTemplateHtml(template, { debugBoxes: boxes });
      const file = path.join(outDir, `${slideIndex}-${role}${boxes ? "-boxes" : ""}.png`);
      const result = await renderSlide(template, html, content, SLIDE_COUNT, file);

      if (!boxes) {
        const shrunk = result.measurements.filter((m) => m.finalFontSize < m.startFontSize);
        const over = result.overflow.offenders;
        const notes = [
          shrunk.length ? `auto-fit shrank ${shrunk.map((m) => m.slot).join(", ")}` : "",
          over.length ? `OVERFLOW: ${over.map((o) => o.slot).join(", ")}` : "",
        ].filter(Boolean);
        console.log(`  ${role.padEnd(10)}${path.basename(file)}${notes.length ? "   " + notes.join(" | ") : ""}`);
      }
    }
  }

  console.log(`\nWritten to ${outDir}\n`);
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
