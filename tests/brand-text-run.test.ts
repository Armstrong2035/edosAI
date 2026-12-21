/**
 * A run of a style with a fixed slot. The run fills the slot from the brand
 * of the style and stores the text with the slide, so that a later change of
 * the brand does not change the finished carousel. The test makes one mock
 * run of a copy of bold-quote-v1 with a footer slot added.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-brand-text-"));
const templatesDir = path.join(tmpDir, "templates");
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.TEMPLATES_DIR = templatesDir;
// With no keys, the slides come from the offline mock and the vision check is off.
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";

const realTemplates = fileURLToPath(new URL("../templates", import.meta.url));
const styleDir = path.join(templatesDir, "bold-quote-v1");
fs.cpSync(path.join(realTemplates, "bold-quote-v1"), styleDir, { recursive: true });
fs.cpSync(path.join(realTemplates, "_fonts"), path.join(templatesDir, "_fonts"), { recursive: true });

const schemaFile = path.join(styleDir, "schema.json");
const original = JSON.parse(fs.readFileSync(schemaFile, "utf8")) as { slots: Record<string, unknown> };
fs.writeFileSync(
  schemaFile,
  JSON.stringify(
    {
      ...original,
      group: "Morning Bread",
      slots: { ...original.slots, footer: { type: "short_text", applies_to: "all_slides", fixed: "{brand.handle|Link in bio}" } },
    },
    null,
    2,
  ),
);
const htmlFile = path.join(styleDir, "template.html");
fs.writeFileSync(htmlFile, fs.readFileSync(htmlFile, "utf8").replace("</body>", "<footer>{{footer}}</footer></body>"));

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { setWorkspacePlan } = await import("../src/credits/store.js");
const repo = await import("../src/db/repo.js");
const service = await import("../src/brands/service.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const { startRun } = await import("../src/pipeline/runner.js");
const { shutdownBrowser } = await import("../src/render/browser.js");

const ws = createWorkspace("Brand text test", null);
// There is no free plan: every AI step needs a paid plan.
setWorkspacePlan(ws, "pro");
const brand = service.createBrand(ws, { name: "Morning Bread", handle: "@morningbread", website: "", brief: "", colors: [] });
syncTemplates();
repo.assignUnownedTemplates(ws);
const template = repo.getTemplateBySlug("bold-quote-v1")!;
let variantId = 0;

before(async () => {
  const run = startRun({
    workspaceId: ws,
    inputText: "Patience is not waiting. It is how you act while you wait. Do the small thing each day, and let the days add up.",
    templateIds: [template.id],
    variantsPerTemplate: 1,
  });
  variantId = repo.listVariantsForRun(run.id)[0]!.id;
  for (let waited = 0; waited < 60_000; waited += 100) {
    const status = repo.getVariant(variantId)!.status;
    if (status === "passed" || status === "failed_validation") break;
    await new Promise((r) => setTimeout(r, 100));
  }
});

after(async () => {
  await shutdownBrowser();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("each slide stores the fixed text with the value of its brand", () => {
  assert.equal(repo.getVariant(variantId)!.status, "passed");
  const slides = repo.listSlidesForVariant(variantId);
  assert.ok(slides.length >= 3);
  for (const s of slides) {
    assert.equal(s.content_json.footer, "@morningbread", `slide ${s.slide_index}`);
    assert.ok(Array.isArray(s.additions));
  }
});

test("a later change of the brand does not change a finished carousel", () => {
  service.editBrand(ws, brand.id, { name: "Morning Bread", handle: "@newhandle", website: "", brief: "", colors: [] });
  for (const s of repo.listSlidesForVariant(variantId)) assert.equal(s.content_json.footer, "@morningbread");
});
