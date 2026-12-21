/**
 * The cover options: other covers for slide 1 of a finished carousel. The writer writes three,
 * each renders as a preview with the art of the cover, and a person uses one: its text, or its
 * text and new art from its brief. A rerun of the variant drops the set. The run uses the offline
 * writer and the offline art.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-covers-"));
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
const { getCreditSummary, getWorkspaceCredits, grantCredits, setWorkspacePlan } = await import("../src/credits/store.js");
const repo = await import("../src/db/repo.js");
const { parseBrandDirectionInput, writeDirectionTemplates } = await import("../src/directions/registry.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const { rerunVariant, startRun } = await import("../src/pipeline/runner.js");
const { shutdownBrowser } = await import("../src/render/browser.js");
const { toAbsolute } = await import("../src/storage/paths.js");
const { TOOLS } = await import("../src/tools/registry.js");
const { api } = await import("../src/server/routes.js");
const { storageApi } = await import("../src/server/storageRoutes.js");
const { withWorkspace } = await import("../src/server/workspace.js");
const { COVER_OPTION_COUNT } = await import("../src/behaviour/limits.js");

const ws = createWorkspace("Covers test", null);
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

const app = express();
app.use(express.json({ limit: "4mb" }));
app.use("/api", withWorkspace(ws), api);
app.use("/storage", withWorkspace(ws), storageApi);
const server = app.listen(0);
let base = "";
let variantId = 0;

const INPUT =
  "Posting every day will not grow you. Each post steals reach from the last one. Good ideas travel, and filler stays home. " +
  "The algorithm rewards posts that people finish. Three posts a week is enough when each one has a clear idea. Try it for a month.";

async function waitDone(id: number) {
  for (let waited = 0; waited < 60_000; waited += 100) {
    const status = repo.getVariant(id)!.status;
    if (status === "passed" || status === "failed_validation") return status;
    await new Promise((r) => setTimeout(r, 100));
  }
  return repo.getVariant(id)!.status;
}

before(async () => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const run = startRun({ workspaceId: ws, inputText: INPUT, templateIds: [template.id], variantsPerTemplate: 1 });
  variantId = repo.listVariantsForRun(run.id)[0]!.id;
  assert.equal(await waitDone(variantId), "passed");
});

after(async () => {
  server.close();
  await shutdownBrowser();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const cover = () => repo.listSlidesForVariant(variantId).find((s) => s.slide_index === 1)!;

interface OptionOut {
  id: number;
  slots: Record<string, string>;
  additions: unknown[];
  image_url: string;
}

async function post(url: string, json?: unknown) {
  return fetch(`${base}${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(json ?? {}),
  });
}

test("the writer gives each option the written slots of the cover, in the cover's slide type", async () => {
  const slides = repo.listSlidesForVariant(variantId).map((s) => s.content_json);
  const written = await TOOLS.write_cover_options({
    inputText: INPUT,
    schema: template.slot_schema,
    archetype: null,
    slides,
  });
  assert.ok(written.ok, written.ok ? "" : written.error.message);
  assert.equal(written.options.length, COVER_OPTION_COUNT);
  const type = String(slides[0]!.type);
  const expected = [...template.slot_schema.slide_types![type]!.slots].sort();
  for (const option of written.options) assert.deepEqual(Object.keys(option.slots).sort(), expected);
  const headlines = new Set(written.options.map((o) => o.slots.headline));
  assert.equal(headlines.size, COVER_OPTION_COUNT, "the options differ");
});

test("a set of cover options renders as previews, costs no credits, and stays until a new set", async () => {
  const before = getWorkspaceCredits(ws).balance;
  const made = await post(`/variants/${variantId}/covers`);
  assert.equal(made.status, 201);
  const { options } = (await made.json()) as { options: OptionOut[] };
  assert.equal(options.length, COVER_OPTION_COUNT);
  for (const option of options) {
    const file = toAbsolute(option.image_url.replace(/^\/storage\//, "").replace(/\?v=\d+$/, ""));
    assert.ok(fs.existsSync(file), `${file} is missing`);
    // The page shows the preview from its URL, so the storage route must serve it.
    const preview = await fetch(`${base.replace(/\/api$/, "")}${option.image_url}`);
    assert.equal(preview.status, 200, option.image_url);
    assert.equal(preview.headers.get("content-type"), "image/png");
  }
  assert.equal(getWorkspaceCredits(ws).balance, before, "cover options are included");
  assert.equal(getCreditSummary(ws).recent[0]?.action, "cover_options");

  const listed = (await (await fetch(`${base}/variants/${variantId}/covers`)).json()) as { options: OptionOut[] };
  assert.deepEqual(
    listed.options.map((o) => o.id),
    options.map((o) => o.id),
  );

  // A new set replaces the old one and its preview files.
  const again = (await (await post(`/variants/${variantId}/covers`)).json()) as { options: OptionOut[] };
  assert.equal(again.options.length, COVER_OPTION_COUNT);
  assert.ok(again.options.every((o) => !options.some((old) => old.id === o.id)));
  const oldFile = toAbsolute(options[0]!.image_url.replace(/^\/storage\//, "").replace(/\?v=\d+$/, ""));
  assert.equal(fs.existsSync(oldFile), false, "the old previews are gone");
});

test("using an option puts its text on the cover, as the writer's text, and keeps the art", async () => {
  // A hand edit first, so that the option shows that the text is the writer's again.
  const edited = await post(`/variants/${variantId}/slides/1/text`, { slots: { headline: "My own words" } });
  assert.equal(edited.status, 200);
  assert.deepEqual(cover().edited, ["headline"]);

  const { options } = (await (await fetch(`${base}/variants/${variantId}/covers`)).json()) as { options: OptionOut[] };
  const option = options[1]!;
  const artBefore = cover().content_json._media_art;
  const balance = getWorkspaceCredits(ws).balance;

  const used = await post(`/variants/${variantId}/covers/${option.id}/use`, {});
  assert.equal(used.status, 200);
  const body = (await used.json()) as { art_error: string | null };
  assert.equal(body.art_error, null);
  assert.equal(cover().content_json.headline, option.slots.headline);
  assert.equal(cover().content_json.twist, option.slots.twist);
  assert.deepEqual(cover().edited, []);
  assert.equal(cover().content_json._media_art, artBefore, "the art stays");
  assert.equal(getWorkspaceCredits(ws).balance, balance, "the text is free");
});

test("using an option with its image makes new art from its brief, at the price of a slide image", async () => {
  const { options } = (await (await fetch(`${base}/variants/${variantId}/covers`)).json()) as { options: OptionOut[] };
  const option = options[2]!;
  const artBefore = cover().content_json._media_art;
  const balance = getWorkspaceCredits(ws).balance;

  const used = await post(`/variants/${variantId}/covers/${option.id}/use`, { with_art: true });
  assert.equal(used.status, 200);
  assert.equal(((await used.json()) as { art_error: string | null }).art_error, null);
  assert.equal(cover().content_json.headline, option.slots.headline);
  assert.equal(cover().content_json.art, option.slots.art);
  assert.notEqual(cover().content_json._media_art, artBefore, "the cover has new art");
  assert.equal(getWorkspaceCredits(ws).balance, balance - 2);
});

test("an unknown option is refused, and a rerun of the variant drops the set", async () => {
  const missing = await post(`/variants/${variantId}/covers/999999/use`, {});
  assert.equal(missing.status, 404);

  rerunVariant(variantId);
  assert.equal(await waitDone(variantId), "passed");
  const listed = (await (await fetch(`${base}/variants/${variantId}/covers`)).json()) as { options: OptionOut[] };
  assert.deepEqual(listed.options, []);
});
