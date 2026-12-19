/**
 * New styles for a brand. The "New style" screen sends a brand_id with a
 * clean background (POST /api/templates) or with images of finished slides
 * (POST /api/templates/recreate). The new style must join that brand, and a
 * brand that does not exist must stop the request before a file is written.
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

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-new-style-"));
const templatesDir = path.join(tmpDir, "templates");
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.TEMPLATES_DIR = templatesDir;

const realTemplates = fileURLToPath(new URL("../templates", import.meta.url));
fs.cpSync(path.join(realTemplates, "_fonts"), path.join(templatesDir, "_fonts"), { recursive: true });

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { getTemplateBySlug } = await import("../src/db/repo.js");
const { shutdownBrowser } = await import("../src/render/browser.js");
const { ensureStorage } = await import("../src/storage/paths.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const service = await import("../src/brands/service.js");
const { templateApi } = await import("../src/server/templateRoutes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

ensureStorage();
syncTemplates();
const ws = createWorkspace("New style test", null);
const brand = service.createBrand(ws, { name: "Morning Bread", handle: "", website: "", brief: "", colors: [] });

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use("/api/templates", withWorkspace(ws), templateApi);
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/templates`;

after(async () => {
  server.close();
  await shutdownBrowser();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const post = (url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** A plain PNG with a darker band, so the image is not empty. */
function pngDataUri(width: number, height: number): string {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) {
    const shade = Math.floor(i / width) < height / 2 ? 240 : 60;
    png.data.set([shade, shade, shade, 255], i * 4);
  }
  return `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;
}

const groupOf = (slug: string): unknown =>
  (JSON.parse(fs.readFileSync(path.join(templatesDir, slug, "schema.json"), "utf8")) as { group?: unknown }).group;

function recreateBody(slug: string, brandId: unknown) {
  const image = pngDataUri(400, 400);
  return {
    slug,
    name: "From screenshots",
    width: 400,
    height: 400,
    images: [{ role: "every", clean: image, original: image }],
    slots: [
      {
        name: "body",
        role: "every",
        kind: "paragraph",
        limit: 200,
        guidance: "",
        box: { x: 40, y: 40, w: 320, h: 320 },
        style: { family: "Segoe UI", size: 32, weight: 400, color: "#111111" },
      },
    ],
    brand_id: brandId,
  };
}

test("a clean background with a brand_id makes a style in that brand", async () => {
  const res = await post(base, {
    slug: "bread-plain",
    name: "Bread plain",
    filename: "bread.png",
    image_base64: pngDataUri(400, 500),
    brand_id: brand.id,
  });
  assert.equal(res.status, 201);
  const body = (await res.json()) as { slug: string; id: number };
  assert.equal(body.id, getTemplateBySlug("bread-plain")!.id);
  assert.equal(groupOf("bread-plain"), "Morning Bread");
  assert.ok(service.brandView(ws, brand.id).style_ids.includes(body.id));
});

test("images of finished slides with a brand_id make a style in that brand", async () => {
  const res = await post(`${base}/recreate`, recreateBody("bread-rebuilt", brand.id));
  assert.equal(res.status, 201);
  const body = (await res.json()) as { id: number };
  assert.equal(groupOf("bread-rebuilt"), "Morning Bread");
  assert.ok(service.brandView(ws, brand.id).style_ids.includes(body.id));
});

test("a style with no brand_id stays out of each brand", async () => {
  const res = await post(`${base}/recreate`, recreateBody("loose-style", null));
  assert.equal(res.status, 201);
  assert.equal(groupOf("loose-style"), undefined);
});

test("a brand that does not exist stops the request before a file is written", async () => {
  const plain = await post(base, { slug: "ghost-plain", filename: "g.png", image_base64: pngDataUri(400, 400), brand_id: 999 });
  assert.equal(plain.status, 404);
  const rebuilt = await post(`${base}/recreate`, recreateBody("ghost-rebuilt", 999));
  assert.equal(rebuilt.status, 404);
  const badId = await post(`${base}/recreate`, recreateBody("ghost-bad", "first"));
  assert.equal(badId.status, 400);
  for (const slug of ["ghost-plain", "ghost-rebuilt", "ghost-bad"]) {
    assert.equal(fs.existsSync(path.join(templatesDir, slug)), false, `${slug} has a folder`);
  }
});
