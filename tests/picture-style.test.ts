/**
 * A style from a picture: the code reads the colours of a picture, and the picture reader
 * chooses a font pairing, a texture and the corners from the lists of the theme. The tests
 * run with no image key, so the offline mock chooses.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import express from "express";
import { PNG } from "pngjs";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-picture-"));
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { getCreditSummary, getWorkspaceCredits, setWorkspacePlan } = await import("../src/credits/store.js");
const { listDirections, SURFACE_TEXTURES } = await import("../src/directions/registry.js");
const { TOOLS } = await import("../src/tools/registry.js");
const { directionApi } = await import("../src/server/directionRoutes.js");
const { withWorkspace } = await import("../src/server/workspace.js");
const { MAX_PICTURE_BYTES, PICTURE_COLOR_COUNT } = await import("../src/behaviour/limits.js");

const ws = createWorkspace("Picture test", null);
const app = express();
app.use(express.json({ limit: "4mb" }));
app.use("/api/directions", withWorkspace(ws), directionApi);
const server = app.listen(0);
let base = "";

before(() => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/directions`;
});

after(() => {
  server.close();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

type Rgb = [number, number, number];

/** A 100 x 100 PNG in horizontal bands: each band has a colour and a height in pixels. */
function bands(parts: Array<[Rgb, number]>): Buffer {
  const png = new PNG({ width: 100, height: 100 });
  let y = 0;
  for (const [[r, g, b], height] of parts) {
    for (let row = y; row < y + height; row++) {
      for (let x = 0; x < 100; x++) {
        const o = (row * 100 + x) * 4;
        png.data[o] = r;
        png.data[o + 1] = g;
        png.data[o + 2] = b;
        png.data[o + 3] = 255;
      }
    }
    y += height;
  }
  return PNG.sync.write(png);
}

const CREAM: Rgb = [245, 240, 230];
const NAVY: Rgb = [20, 40, 110];
const CORAL: Rgb = [255, 77, 46];
const POSTER = bands([
  [CREAM, 50],
  [NAVY, 35],
  [CORAL, 15],
]);

const revibe = () => listDirections().find((d) => d.id === "revibe")!;
const choices = () => ({
  fontPairings: revibe().fontPairings.map(({ id, label, note }) => ({ id, label, note })),
  textures: SURFACE_TEXTURES.map(({ id, label, note }) => ({ id, label, note })),
});

/** True when the hex colour is within a few steps of the RGB colour in each channel. */
function near(hex: string, [r, g, b]: Rgb): boolean {
  const n = Number.parseInt(hex.slice(1), 16);
  return Math.abs(((n >> 16) & 255) - r) <= 8 && Math.abs(((n >> 8) & 255) - g) <= 8 && Math.abs((n & 255) - b) <= 8;
}

test("the code reads the colours of a picture: a palette, the light and dark grounds, and the accent", async () => {
  const read = await TOOLS.read_picture_style({ png: POSTER, ...choices() });
  assert.ok(read.ok, read.ok ? "" : read.error.message);
  assert.equal(read.mocked, true);
  assert.equal(read.colors.palette.length, 3, "a picture with three colours gives three");
  for (const colour of [CREAM, NAVY, CORAL]) {
    assert.ok(read.colors.palette.some((hex) => near(hex, colour)), `the palette has ${colour.join(",")}`);
  }
  assert.ok(near(read.colors.light, CREAM));
  assert.ok(near(read.colors.dark, NAVY));
  assert.ok(near(read.colors.accent, CORAL));
  // The mock chooses only from the lists of the theme.
  assert.ok(revibe().fontPairings.some((fp) => fp.id === read.fontPairingId));
  assert.ok(SURFACE_TEXTURES.some((t) => t.id === read.surfaceTexture));
});

test("the palette has at most five distinct colours, and a near repeat does not count", async () => {
  const many = bands([
    [[200, 30, 30], 20],
    [[204, 33, 31], 10],
    [[30, 160, 60], 15],
    [[30, 60, 200], 15],
    [[240, 200, 20], 15],
    [[130, 40, 160], 10],
    [[20, 20, 20], 10],
    [[250, 250, 250], 5],
  ]);
  const read = await TOOLS.read_picture_style({ png: many, ...choices() });
  assert.ok(read.ok);
  assert.equal(read.colors.palette.length, PICTURE_COLOR_COUNT);
  assert.equal(new Set(read.colors.palette).size, PICTURE_COLOR_COUNT);
  const reds = read.colors.palette.filter((hex) => near(hex, [200, 30, 30]) || near(hex, [204, 33, 31]));
  assert.equal(reds.length, 1, "two near reds give one palette colour");
});

test("bytes that are not a PNG are refused as a bad picture", async () => {
  const read = await TOOLS.read_picture_style({ png: Buffer.from("not a picture"), ...choices() });
  assert.equal(read.ok, false);
  assert.equal(read.ok ? "" : read.error.code, "bad_picture");
});

async function postPicture(json: unknown) {
  return fetch(`${base}/read-picture`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(json),
  });
}

test("the route needs a plan, takes no credits, and refuses a wrong or a large picture", async () => {
  const dataUrl = `data:image/png;base64,${POSTER.toString("base64")}`;
  const noPlan = await postPicture({ direction_id: "revibe", image_base64: dataUrl });
  assert.equal(noPlan.status, 402);

  setWorkspacePlan(ws, "solo");
  const ok = await postPicture({ direction_id: "revibe", image_base64: dataUrl });
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as {
    colors: { palette: string[]; light: string; dark: string; accent: string };
    font_pairing_id: string;
    surface_texture: string;
    rounded_corners: boolean;
    note: string;
  };
  assert.ok(near(body.colors.accent, CORAL));
  assert.ok(revibe().fontPairings.some((fp) => fp.id === body.font_pairing_id));
  assert.equal(typeof body.rounded_corners, "boolean");
  assert.ok(body.note.length > 0);
  assert.equal(getWorkspaceCredits(ws).balance, 0);
  assert.equal(getCreditSummary(ws).recent[0]?.action, "picture_style");

  assert.equal((await postPicture({ direction_id: "nope", image_base64: dataUrl })).status, 400);
  assert.equal((await postPicture({ direction_id: "revibe", image_base64: "data:image/jpeg;base64,AAAA" })).status, 400);
  const huge = `data:image/png;base64,${Buffer.alloc(MAX_PICTURE_BYTES + 1).toString("base64")}`;
  assert.equal((await postPicture({ direction_id: "revibe", image_base64: huge })).status, 413);
  const broken = await postPicture({ direction_id: "revibe", image_base64: "data:image/png;base64,AAAA" });
  assert.equal(broken.status, 400);
});
