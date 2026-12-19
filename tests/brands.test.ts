/**
 * Brands. A style is in a brand when its schema.json names the brand as
 * `group`. The tests use copies of two templates in a scratch folder, so the
 * real template files do not change.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";
import { PNG } from "pngjs";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-brands-"));
const templatesDir = path.join(tmpDir, "templates");
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.TEMPLATES_DIR = templatesDir;

const realTemplates = fileURLToPath(new URL("../templates", import.meta.url));
for (const slug of ["bold-quote-v1", "dark-gradient-v1"]) {
  fs.cpSync(path.join(realTemplates, slug), path.join(templatesDir, slug), { recursive: true });
}
// A copied template folder that names a brand this install does not know.
const darkSchemaFile = path.join(templatesDir, "dark-gradient-v1", "schema.json");
fs.writeFileSync(darkSchemaFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(darkSchemaFile, "utf8")), group: "Old Group" }, null, 2));

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { assignUnownedTemplates, getTemplateBySlug } = await import("../src/db/repo.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const { parseBrandDirectionInput } = await import("../src/directions/registry.js");
const service = await import("../src/brands/service.js");
const { parseBrandInput } = await import("../src/brands/input.js");
const { BrandError } = await import("../src/brands/types.js");
const { brandApi } = await import("../src/server/brandRoutes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

const ws = createWorkspace("Brands test", null);
syncTemplates();
assignUnownedTemplates(ws);

after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const groupOf = (slug: string): unknown =>
  (JSON.parse(fs.readFileSync(path.join(templatesDir, slug, "schema.json"), "utf8")) as { group?: unknown }).group;
const idOf = (slug: string): number => getTemplateBySlug(slug)!.id;
const brandNamed = (name: string) => service.listBrands(ws).find((b) => b.name === name);
const details = (name: string) => ({ name, handle: "", website: "", brief: "", colors: [] });
const isBrandError = (code: string) => (err: unknown) => err instanceof BrandError && err.code === code;

test("a style group with no brand record becomes a brand, once", () => {
  assert.deepEqual(service.adoptStyleGroups(), ["Old Group"]);
  assert.deepEqual(service.adoptStyleGroups(), []);
  assert.deepEqual(brandNamed("Old Group")!.style_ids, [idOf("dark-gradient-v1")]);
});

test("the brand fields are cleaned, and a bad colour is refused", () => {
  const input = parseBrandInput({
    name: "  Morning   Bread ",
    handle: "morningbread",
    website: "https://morningbread.org/",
    colors: ["#f5d34a", "abc", ""],
  });
  assert.deepEqual(input, {
    name: "Morning Bread",
    handle: "@morningbread",
    website: "morningbread.org",
    brief: "",
    colors: ["#F5D34A", "#AABBCC"],
  });
  assert.throws(() => parseBrandInput({ name: "X", colors: ["yellow"] }), isBrandError("invalid"));
  assert.throws(() => parseBrandInput({ name: "  " }), isBrandError("invalid"));
});

test("a brand name is unique, and case does not count", () => {
  service.createBrand(ws, details("Morning Bread"));
  assert.throws(() => service.createBrand(ws, details("morning bread")), isBrandError("conflict"));
});

test("a moved style names its brand in schema.json, and leaves it with no brand", () => {
  const brand = brandNamed("Morning Bread")!;
  service.moveStyle(ws, "bold-quote-v1", brand.id);
  assert.equal(groupOf("bold-quote-v1"), "Morning Bread");
  assert.deepEqual(brandNamed("Morning Bread")!.style_ids, [idOf("bold-quote-v1")]);

  service.moveStyle(ws, "bold-quote-v1", null);
  assert.equal(groupOf("bold-quote-v1"), undefined);
  assert.deepEqual(brandNamed("Morning Bread")!.style_ids, []);

  assert.throws(() => service.moveStyle(ws, "no-such-style", brand.id), isBrandError("not_found"));
});

test("a renamed brand writes its new name into each of its styles", () => {
  const brand = brandNamed("Morning Bread")!;
  service.moveStyle(ws, "bold-quote-v1", brand.id);
  service.editBrand(ws, brand.id, { ...details("Daily Bread"), handle: "@daily" });
  assert.equal(groupOf("bold-quote-v1"), "Daily Bread");
  const renamed = brandNamed("Daily Bread")!;
  assert.equal(renamed.handle, "@daily");
  assert.deepEqual(renamed.style_ids, [idOf("bold-quote-v1")]);
  assert.throws(() => service.editBrand(ws, brand.id, details("old group")), isBrandError("conflict"));
});

test("a deleted brand leaves its styles with no brand", () => {
  service.removeBrand(ws, brandNamed("Old Group")!.id);
  assert.equal(brandNamed("Old Group"), undefined);
  assert.equal(groupOf("dark-gradient-v1"), undefined);
  assert.ok(getTemplateBySlug("dark-gradient-v1"), "the style is gone");
});

test("a direction compile joins the brand with the same name and keeps its mascot sheet", () => {
  assert.equal(service.directionBrandName(ws, "daily bread", null), "Daily Bread");
  assert.equal(service.directionBrandName(ws, "A New Show", null), "A New Show");
  assert.throws(() => service.directionBrandName(ws, "Anything", 999), isBrandError("not_found"));

  const brand = brandNamed("Daily Bread")!;
  const input = parseBrandDirectionInput({
    brand_name: service.directionBrandName(ws, "daily bread", brand.id),
    handle: "dailybread",
    font_pairing_id: "archivo_radio",
    visual_mode: "3d_mascot",
    character_brief: "A small loaf with a big smile",
  });
  const saved = service.saveDirectionBrand(ws, input, Buffer.from("not really a png"));
  assert.equal(saved.id, brand.id);
  assert.equal(saved.handle, "@dailybread");
  assert.equal(saved.direction_id, "revibe");
  assert.equal(saved.direction_settings.character_brief, "A small loaf with a big smile");
  assert.ok(saved.font_label, "the brand has no font label");
  assert.ok(saved.palette.length > 0, "a brand from a palette preset has no palette");
  assert.match(saved.mascot_url ?? "", /^\/storage\/brands\/\d+\/character-sheet\.png/);
});

test("the brand routes send a status for each kind of error", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/brands", withWorkspace(ws), brandApi);
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/brands`;
  const send = (method: string, url: string, body?: unknown) =>
    fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  try {
    const list = (await (await fetch(base)).json()) as { brands: Array<{ name: string }> };
    assert.ok(list.brands.some((b) => b.name === "Daily Bread"));

    assert.equal((await send("POST", base, { name: "Quiet Hours", colors: ["#1B3A5C"] })).status, 201);
    assert.equal((await send("POST", base, { name: "quiet hours" })).status, 409);
    assert.equal((await send("POST", base, { name: "Bad", colors: ["blue"] })).status, 400);
    assert.equal((await send("PUT", `${base}/999`, { name: "Nobody" })).status, 404);
    assert.equal((await send("PUT", `${base}/styles/bold-quote-v1`, {})).status, 400);
    assert.equal((await send("PUT", `${base}/styles/no-such-style`, { brand_id: null })).status, 404);
  } finally {
    server.close();
  }
});

test("brand photos upload, list, read as data URI, isolate workspaces, and delete cleanly", async () => {
  const png = new PNG({ width: 4, height: 4 });
  png.data.fill(180);
  const photoDataUrl = `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;

  const brand = brandNamed("Daily Bread")!;
  const otherWs = createWorkspace("Other workspace", null);

  const app = express();
  app.use(express.json({ limit: "10mb" }));
  app.use("/api/brands", withWorkspace(ws), brandApi);
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/brands`;

  try {
    // Reject non-image payloads.
    const badRes = await fetch(`${base}/${brand.id}/photos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ image_data_url: "data:text/plain;base64,aGVsbG8=", label: "Bad" }),
    });
    assert.equal(badRes.status, 400);

    // Upload a valid PNG.
    const upRes = await fetch(`${base}/${brand.id}/photos`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ image_data_url: photoDataUrl, label: "Founder keynote" }),
    });
    assert.equal(upRes.status, 201);
    const updated = (await upRes.json()) as { photos: Array<{ id: number; label: string; url: string }> };
    assert.equal(updated.photos.length, 1);
    const photo = updated.photos[0]!;
    assert.equal(photo.label, "Founder keynote");
    assert.match(photo.url, new RegExp(`^/storage/brands/${brand.id}/photo-.*\\.png(\\?v=\\d+)?$`));

    // File exists on disk and can be read as data URI for workspace owner only.
    const fileName = photo.url.split("?")[0]!.split("/").pop()!;
    const diskPath = path.join(process.env.STORAGE_DIR!, "brands", String(brand.id), fileName);
    assert.ok(fs.existsSync(diskPath), "uploaded photo file exists on disk");
    const dataUri = service.getBrandPhotoDataUri(ws, brand.id, photo.id);
    assert.match(dataUri, /^data:image\/png;base64,/);
    assert.throws(() => service.getBrandPhotoDataUri(otherWs, brand.id, photo.id), isBrandError("not_found"));

    // Compiling with surface_texture + uploaded cover photo saves both settings and asset.
    const dirInput = parseBrandDirectionInput({
      direction_id: "dark_editorial",
      brand_name: "Daily Bread",
      surface_texture: "editorial_grid",
      cover_photo_data_uri: photoDataUrl,
    });
    const compiledBrand = service.saveDirectionBrand(ws, dirInput, null, {
      saveUploadedCoverPhoto: true,
      coverPhotoLabel: "Cover portrait",
    });
    assert.equal(compiledBrand.direction_settings.surface_texture, "editorial_grid");
    assert.equal(compiledBrand.photos.length, 2);

    // Delete removes DB row and disk file.
    const delRes = await fetch(`${base}/${brand.id}/photos/${photo.id}`, { method: "DELETE" });
    assert.equal(delRes.status, 200);
    const afterDel = (await delRes.json()) as { photos: Array<{ id: number }> };
    assert.equal(afterDel.photos.length, 1);
    assert.ok(!fs.existsSync(diskPath), "deleted photo file is removed from disk");
  } finally {
    server.close();
  }
});
