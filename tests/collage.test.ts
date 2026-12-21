/**
 * The list cover: a big number, the headline, and cards with the art of the
 * later slides. The cards fill from the middle out, an empty card renders as
 * nothing, the type is for slide 1 only, and a new picture on a later slide
 * reaches its card on the cover. The run uses the offline writer and the
 * offline art, with a format that locks the list cover on slide 1.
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

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-collage-"));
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
const { grantCredits, setWorkspacePlan } = await import("../src/credits/store.js");
const repo = await import("../src/db/repo.js");
const { createArchetype } = await import("../src/archetypes/store.js");
const { parseBrandDirectionInput, writeDirectionTemplates } = await import("../src/directions/registry.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const { centredPositions, withCollage } = await import("../src/templates/collage.js");
const { EMPTY_IMAGE_DATA_URI, injectSlide } = await import("../src/templates/inject.js");
const { validateResponse } = await import("../src/llm/validate.js");
const { SchemaViolation } = await import("../src/llm/json.js");
const { startRun } = await import("../src/pipeline/runner.js");
const { shutdownBrowser } = await import("../src/render/browser.js");
const { toAbsolute } = await import("../src/storage/paths.js");
const { api } = await import("../src/server/routes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

const ws = createWorkspace("Collage test", null);
// There is no free plan: every AI step needs a paid plan.
setWorkspacePlan(ws, "pro");
grantCredits(ws, 30, "topup", "Test pack");
const [bundle] = writeDirectionTemplates(
  parseBrandDirectionInput({ direction_id: "revibe", brand_name: "Signal Notes", editions: ["3d_flyer"] }),
  { targetRootDir: templatesDir },
);
assert.ok(bundle);
syncTemplates();
repo.assignUnownedTemplates(ws);
const template = repo.getTemplateBySlug(bundle.slug)!;
const schema = template.slot_schema;

const listFormat = createArchetype(ws, {
  name: "Three things",
  description: "A list of three things.",
  instruction: "Name three things, one on each slide.",
  min_slides: null,
  max_slides: null,
  steps: [
    { type: "list_cover", min: 1, max: 1 },
    { type: "cast_point", min: 3, max: 3 },
    { type: "cta_close", min: 1, max: 1 },
  ],
});

const app = express();
app.use(express.json({ limit: "4mb" }));
app.use("/api", withWorkspace(ws), api);
const server = app.listen(0);
let base = "";
let variantId = 0;

const INPUT =
  "Three habits keep a marriage strong. Pray together each night. Say thank you for small things. Keep short accounts and forgive fast. Start one of them this week.";

before(async () => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const run = startRun({
    workspaceId: ws,
    inputText: INPUT,
    templateIds: [template.id],
    variantsPerTemplate: 1,
    archetype: listFormat.key,
  });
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

test("the cards fill from the middle out, so the cards that show sit in a symmetric arc", () => {
  assert.deepEqual(centredPositions(5, 0), []);
  assert.deepEqual(centredPositions(5, 1), [2]);
  assert.deepEqual(centredPositions(5, 2), [1, 3]);
  assert.deepEqual(centredPositions(5, 3), [1, 2, 3]);
  assert.deepEqual(centredPositions(5, 4), [0, 1, 3, 4]);
  assert.deepEqual(centredPositions(5, 5), [0, 1, 2, 3, 4]);
});

test("a list cover takes the art of the later slides with art, and leaves the other cards empty", () => {
  const cover = { slide_index: 1, type: "list_cover", count: "3", headline: "habits", twist: "Swipe." };
  const later = [
    { slide_index: 2, type: "cast_point", headline: "a", body: "b", art: "symbol: a candle", _media_art: "runs/1/a.png" },
    { slide_index: 3, type: "worked_sum", headline: "a", formula_lines: "b", verdict: "c", takeaway: "d" },
    { slide_index: 4, type: "cast_flip", headline: "a", body: "b", art: "scene: two friends" },
  ];
  const filled = withCollage(schema, cover, [cover, ...later])!;
  assert.equal(filled.card_2, "symbol: a candle");
  assert.equal(filled._media_card_2, "runs/1/a.png");
  assert.equal(filled.card_4, "scene: two friends");
  assert.equal(filled._media_card_4, undefined);
  for (const empty of ["card_1", "card_3", "card_5"]) assert.equal(filled[empty], undefined, empty);

  const html = injectSlide(bundle.html, schema, filled, 4);
  assert.ok(html.includes(`data-image-slot="card_1" src="${EMPTY_IMAGE_DATA_URI}"`), "an empty card gets the 1x1 GIF");
  assert.ok(!html.includes(`data-image-slot="card_2" src="${EMPTY_IMAGE_DATA_URI}"`));
  assert.equal(withCollage(schema, { slide_index: 1, type: "purple_cow" }, later), null, "a cover with no cards is left alone");
});

test("the writer never writes the cards, and a list cover on a later slide is refused", () => {
  const reply = {
    slide_count: 4,
    slides: [
      { slide_index: 1, type: "list_cover", count: "2", headline: "habits", twist: "Swipe." },
      { slide_index: 2, type: "cast_point", headline: "a", body: "b", art: "symbol: a" },
      { slide_index: 3, type: "cast_flip", headline: "a", body: "b", art: "symbol: b" },
      { slide_index: 4, type: "cta_close", headline: "a", offer: "b", action_tag: "c" },
    ],
  };
  assert.equal(validateResponse(reply, schema).slides[0]!.type, "list_cover");
  const misplaced = structuredClone(reply);
  misplaced.slides[1] = { slide_index: 2, type: "list_cover", count: "2", headline: "a", twist: "b" };
  assert.throws(() => validateResponse(misplaced, schema), (err) => err instanceof SchemaViolation && /only for slide 1/.test(err.message));
});

test("a run with a list cover shows the art of slides 2 to 4 on the cover cards", () => {
  assert.equal(repo.getVariant(variantId)!.status, "passed", repo.getVariant(variantId)!.error ?? "");
  const cover = slide(1).content_json;
  assert.equal(cover.type, "list_cover");
  for (const [card, from] of [["card_2", 2], ["card_3", 3], ["card_4", 4]] as const) {
    assert.equal(cover[`_media_${card}`], slide(from).content_json._media_art, card);
  }
  assert.equal(cover.card_1, undefined);
  assert.equal(cover.card_5, undefined);
});

test("a new picture on slide 2 reaches its card on the cover, and the old file goes", async () => {
  const oldArt = String(slide(2).content_json._media_art);
  assert.ok(fs.existsSync(toAbsolute(oldArt)));
  const coverRenderedAt = fs.statSync(toAbsolute(slide(1).image_path!)).mtimeMs;

  const png = new PNG({ width: 16, height: 16 });
  png.data.fill(200);
  const upload = `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;
  const res = await fetch(`${base}/variants/${variantId}/slides/2/visual`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slot: "art", visual_brief: "symbol: a new candle", image_base64: upload }),
  });
  assert.equal(res.status, 200, await res.clone().text());

  const newArt = String(slide(2).content_json._media_art);
  assert.notEqual(newArt, oldArt);
  assert.equal(slide(1).content_json._media_card_2, newArt);
  assert.equal(slide(1).content_json.card_2, "symbol: a new candle");
  assert.ok(fs.statSync(toAbsolute(slide(1).image_path!)).mtimeMs > coverRenderedAt, "the cover renders again");
  assert.equal(fs.existsSync(toAbsolute(oldArt)), false);
  assert.equal(repo.getVariant(variantId)!.status, "passed");
});
