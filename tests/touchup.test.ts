/**
 * The touch-up of one slide. A hand edit renders that slide again with
 * auto-fit and the overflow check, marks the slot as edited, and checks the
 * variant again. The test makes one mock run of a copy of bold-quote-v1, so
 * the real template files do not change.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-touchup-"));
const templatesDir = path.join(tmpDir, "templates");
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.TEMPLATES_DIR = templatesDir;
// With no keys, the slides come from the offline mock and the vision check is off.
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";

const realTemplates = fileURLToPath(new URL("../templates", import.meta.url));
fs.cpSync(path.join(realTemplates, "bold-quote-v1"), path.join(templatesDir, "bold-quote-v1"), { recursive: true });
fs.cpSync(path.join(realTemplates, "_fonts"), path.join(templatesDir, "_fonts"), { recursive: true });

const { closeDb, db } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { setWorkspacePlan } = await import("../src/credits/store.js");
const repo = await import("../src/db/repo.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const { startRun } = await import("../src/pipeline/runner.js");
const { shutdownBrowser } = await import("../src/render/browser.js");
const { toAbsolute } = await import("../src/storage/paths.js");
const { api } = await import("../src/server/routes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

const ws = createWorkspace("Touchup test", null);
// There is no free plan: every AI step needs a paid plan.
setWorkspacePlan(ws, "pro");
syncTemplates();
repo.assignUnownedTemplates(ws);
const template = repo.getTemplateBySlug("bold-quote-v1")!;

const app = express();
app.use(express.json());
app.use("/api", withWorkspace(ws), api);
const server = app.listen(0);
let base = "";
let runId = 0;
let variantId = 0;

const INPUT =
  "Patience is not waiting. It is how you act while you wait. Most people rush the slow work and then wonder why it breaks. Do the small thing each day, and let the days add up.";

before(async () => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const run = startRun({ workspaceId: ws, inputText: INPUT, templateIds: [template.id], variantsPerTemplate: 1 });
  runId = run.id;
  variantId = repo.listVariantsForRun(run.id)[0]!.id;
  for (let waited = 0; waited < 60_000; waited += 100) {
    const status = repo.getVariant(variantId)!.status;
    if (status === "passed" || status === "failed_validation") break;
    await new Promise((r) => setTimeout(r, 100));
  }
});

after(async () => {
  server.close();
  await shutdownBrowser();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const slide = (index: number) => repo.listSlidesForVariant(variantId).find((s) => s.slide_index === index)!;
const imageTime = (index: number) => fs.statSync(toAbsolute(slide(index).image_path!)).mtimeMs;

async function editText(index: number, slots: Record<string, string>, id = variantId) {
  const res = await fetch(`${base}/variants/${id}/slides/${index}/text`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slots }),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

test("the variant job keeps the fit of each slide", () => {
  assert.equal(repo.getVariant(variantId)!.status, "passed");
  for (const s of repo.listSlidesForVariant(variantId)) {
    assert.ok(s.fit && s.fit.length > 0, `slide ${s.slide_index} has no fit`);
    assert.deepEqual(s.edited, []);
  }
});

test("a hand edit renders only its slide again, and marks the slot as edited", async () => {
  const before2 = imageTime(2);
  const before1 = imageTime(1);
  const res = await editText(1, { hook: "Patience is how you act while you wait." });
  assert.equal(res.status, 200, JSON.stringify(res.json));

  assert.equal(slide(1).content_json.hook, "Patience is how you act while you wait.");
  assert.deepEqual(slide(1).edited, ["hook"]);
  assert.ok(imageTime(1) > before1, "slide 1 did not render again");
  assert.equal(imageTime(2), before2, "slide 2 rendered again");
  assert.equal(repo.getVariant(variantId)!.status, "passed");
  assert.ok(fs.existsSync(toAbsolute(repo.getVariant(variantId)!.zip_path!)));

  const first = (res.json.slides as Array<{ slide_index: number; edited: string[]; slots: Array<{ name: string; edited: boolean }> }>)[0]!;
  assert.deepEqual(first.edited, ["hook"]);
  assert.equal(first.slots.find((sl) => sl.name === "hook")!.edited, true);
});

test("a text that overflows is refused, and the slide keeps its last render", async () => {
  const kept = slide(1);
  const time = imageTime(1);
  const res = await editText(1, { hook: "word ".repeat(150).trim() });
  assert.equal(res.status, 422);
  assert.equal(res.json.code, "overflow");
  assert.match(String(res.json.error), /^hook does not fit, even at the \d+px floor\. Shorten it to about \d+ characters\.$/);

  assert.deepEqual(slide(1).content_json, kept.content_json);
  assert.deepEqual(slide(1).edited, ["hook"]);
  assert.equal(imageTime(1), time);
  const dir = path.dirname(toAbsolute(kept.image_path!));
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes(".trial.")), []);
});

test("a wrong slot, an empty text or an unknown variant is refused", async () => {
  assert.equal((await editText(1, { body: "Not a slot of the first slide." })).status, 400);
  assert.equal((await editText(1, { hook: "   " })).status, 400);
  assert.equal((await editText(1, {})).status, 400);
  assert.equal((await editText(1, { hook: "A hook." }, 9999)).status, 404);
  assert.equal((await editText(99, { hook: "A hook." })).status, 404);
});

test("a hand edit that removes the last overflow makes a failed variant pass", async () => {
  // Slide 2 overflows on record, as after a run whose retry did not help.
  const row = slide(2);
  repo.saveSlideRender(row.id, row.image_path!, [{ slot: "body", startFontSize: 40, finalFontSize: 28, minFontSize: 28, fits: false }]);
  repo.updateVariant(variantId, { status: "failed_validation", error: "slide 2: body still overflows at the 28px floor" });
  repo.setRunStatus(runId, "failed");
  // Slide 3 was rendered before the fit was kept.
  db().prepare(`UPDATE slides SET fit = NULL WHERE variant_id = ? AND slide_index = 3`).run(variantId);

  const res = await editText(2, { body: "Do the small thing each day, and let the days add up." });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(repo.getVariant(variantId)!.status, "passed");
  assert.equal(repo.getVariant(variantId)!.error, null);
  assert.equal(repo.getRun(runId)!.status, "complete");
  assert.ok(slide(3).fit, "slide 3 has no fit after the check of the variant");
  assert.deepEqual(slide(2).edited, ["body"]);
});

test("a hand edit hides the mark of Edos on that text box only", async () => {
  const last = repo.listSlidesForVariant(variantId).at(-1)!;
  repo.setSlideAdditions(slide(1).id, [{ slot: "hook", note: "Edos added this claim.", by: "writer" }]);
  repo.setSlideAdditions(last.id, [{ slot: "cta", note: "Edos added this question.", by: "writer" }]);

  type ApiSlide = { slide_index: number; additions: Array<{ slot: string; note: string; by: string }> };
  const slidesOf = async () => {
    const run = (await (await fetch(`${base}/runs/${runId}`)).json()) as {
      groups: Array<{ variants: Array<{ id: number; slides: ApiSlide[] }> }>;
    };
    return run.groups.flatMap((g) => g.variants).find((v) => v.id === variantId)!.slides;
  };
  const marksOn = (slides: ApiSlide[], index: number) => slides.find((s) => s.slide_index === index)!.additions;

  // The hook of slide 1 has a hand edit from an earlier test, so its mark does not show.
  let slides = await slidesOf();
  assert.deepEqual(marksOn(slides, 1), []);
  assert.deepEqual(marksOn(slides, last.slide_index), [{ slot: "cta", note: "Edos added this question.", by: "writer" }]);

  const res = await editText(last.slide_index, { cta: "Save this for the slow days." });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  slides = await slidesOf();
  assert.deepEqual(marksOn(slides, last.slide_index), []);
  assert.equal(repo.listSlidesForVariant(variantId).at(-1)!.additions.length, 1, "the record keeps the mark");
});
