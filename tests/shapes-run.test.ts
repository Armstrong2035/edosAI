/**
 * End-to-end check for Revibe Shapes: runs without creating any raster art files,
 * returns SVG preview URLs in slide slots, cycles to a different shape on "Make a new image",
 * matches a new brief to its shape, and still accepts an uploaded PNG.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";
import { PNG } from "pngjs";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-shapes-run-"));
const templatesDir = path.join(tmpDir, "templates");
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.TEMPLATES_DIR = templatesDir;
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";

const realTemplates = fileURLToPath(new URL("../templates", import.meta.url));
fs.cpSync(path.join(realTemplates, "_fonts"), path.join(templatesDir, "_fonts"), { recursive: true });

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { setWorkspacePlan } = await import("../src/credits/store.js");
const repo = await import("../src/db/repo.js");
const { parseBrandDirectionInput, writeDirectionTemplates } = await import("../src/directions/registry.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const { startRun } = await import("../src/pipeline/runner.js");
const { shutdownBrowser } = await import("../src/render/browser.js");
const { toAbsolute } = await import("../src/storage/paths.js");
const { api } = await import("../src/server/routes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

const ws = createWorkspace("Shapes test", null);
// There is no free plan: every AI step needs a paid plan.
setWorkspacePlan(ws, "pro");
const parsed = parseBrandDirectionInput({
  direction_id: "revibe",
  brand_name: "Signal Notes",
  brand_brief: "Sharp lessons from long talks.",
  editions: ["shapes_flyer"],
});
const [bundle] = writeDirectionTemplates(parsed, { targetRootDir: templatesDir });
assert.ok(bundle);
syncTemplates();
repo.assignUnownedTemplates(ws);
const template = repo.getTemplateBySlug(bundle.slug)!;

const app = express();
app.use(express.json({ limit: "4mb" }));
app.use("/api", withWorkspace(ws), api);
const server = app.listen(0);
let base = "";
let variantId = 0;

const INPUT =
  "Posting every day does not grow an audience. Most people burn out by week three. Pick one clear idea worth saving. Say it plainly and cut the filler. Three strong posts beat seven rushed ones.";

before(async () => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const run = startRun({ workspaceId: ws, inputText: INPUT, templateIds: [template.id], variantsPerTemplate: 1 });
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

const slide1 = () => repo.listSlidesForVariant(variantId).find((s) => s.slide_index === 1)!;

test("Revibe Shapes renders cleanly with zero raster art files on disk", () => {
  assert.equal(repo.getVariant(variantId)!.status, "passed");
  const s1 = slide1();
  assert.equal(s1.content_json._media_art, undefined, "no raster art file attached during run");
  const outDir = path.dirname(toAbsolute(s1.image_path!));
  const artPngs = fs.readdirSync(outDir).filter((f) => f.startsWith("art-"));
  assert.deepEqual(artPngs, []);
});

test("Make a new image cycles shapes, matches a typed brief, and still accepts PNG uploads", async () => {
  const firstShape = String(slide1().content_json.art);

  // 1) Plain re-roll picks a different shape with no OpenAI call.
  const reroll = await fetch(`${base}/variants/${variantId}/slides/1/visual`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slot: "art", visual_brief: firstShape }),
  });
  assert.equal(reroll.status, 200);
  const rerolledJson = (await reroll.json()) as {
    slides: Array<{ slide_index: number; slots: Array<{ name: string; text: string; media_url: string | null }> }>;
  };
  const secondShape = String(slide1().content_json.art);
  assert.notEqual(secondShape, firstShape, "re-roll changes to a different shape");
  assert.equal(slide1().content_json._media_art, undefined);
  const artSlot = rerolledJson.slides.find((s) => s.slide_index === 1)!.slots.find((sl) => sl.name === "art")!;
  assert.ok(artSlot.media_url?.startsWith("data:image/svg+xml;base64,"), "lightbox preview gets inline SVG");

  // 2) Typing a new brief resolves to the matching shape.
  const matched = await fetch(`${base}/variants/${variantId}/slides/1/visual`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slot: "art", visual_brief: "a rocket launch" }),
  });
  assert.equal(matched.status, 200);
  assert.equal(slide1().content_json.art, "rocket");

  // 3) Uploading a custom PNG still overrides the SVG shape cleanly.
  const png = new PNG({ width: 16, height: 16 });
  png.data.fill(255);
  const uploadDataUrl = `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;
  const uploaded = await fetch(`${base}/variants/${variantId}/slides/1/visual`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slot: "art", visual_brief: "custom", image_base64: uploadDataUrl }),
  });
  assert.equal(uploaded.status, 200);
  assert.ok(typeof slide1().content_json._media_art === "string", "custom PNG is attached");

  // 4) Re-rolling again removes the uploaded PNG and returns to shape art.
  const backToShape = await fetch(`${base}/variants/${variantId}/slides/1/visual`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slot: "art", visual_brief: "trophy" }),
  });
  assert.equal(backToShape.status, 200);
  assert.equal(slide1().content_json.art, "trophy");
  assert.equal(slide1().content_json._media_art, undefined, "re-roll clears uploaded PNG override");
});
