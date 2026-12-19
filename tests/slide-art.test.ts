/**
 * generate_slide_art with a live OpenAI key. The fake fetch is in place before
 * the OpenAI client is made, because the client keeps the fetch it starts with.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { PNG } from "pngjs";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-slide-art-"));
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.OPENAI_API_KEY = "stub-openai";

const picture = new PNG({ width: 8, height: 8 });
picture.data.fill(255);
const pictureBytes = PNG.sync.write(picture);

// Each call to the image API says if it sent the mascot sheet. A call with the sheet is refused.
// The OpenAI package also fetches a data: URL for itself, so other URLs go to the real fetch.
const calls: string[] = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  const url = typeof input === "string" ? input : String((input as { url?: string }).url ?? input);
  if (!url.includes("/images/")) return originalFetch(input as Parameters<typeof fetch>[0], init);
  if (url.includes("/images/edits")) {
    calls.push("with sheet");
    return new Response(
      JSON.stringify({ error: { message: "Your request was rejected by the safety system.", type: "image_generation_user_error" } }),
      { status: 400, headers: { "content-type": "application/json" } },
    );
  }
  calls.push("without sheet");
  return new Response(JSON.stringify({ created: 0, data: [{ b64_json: pictureBytes.toString("base64") }] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const { closeDb } = await import("../src/db/index.js");
const { TOOLS } = await import("../src/tools/registry.js");

after(() => {
  globalThis.fetch = originalFetch;
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("generate_slide_art tries again without the mascot sheet when OpenAI refuses the reference call", async () => {
  const sheetFile = path.join(tmpDir, "sheet.png");
  fs.writeFileSync(sheetFile, pictureBytes);

  const out = await TOOLS.generate_slide_art({
    kind: "slide_art",
    mode: "3d_mascot",
    brandName: "Sole Revival",
    characterBrief: "A yellow sponge mascot",
    visualBrief: "The mascot cleans a white sneaker with a small brush.",
    characterSheetPath: sheetFile,
  });
  assert.equal(out.ok, true, JSON.stringify(out.ok ? "" : out.error));
  assert.equal(out.ok && out.mocked, false);
  assert.deepEqual(calls, ["with sheet", "without sheet"]);
});

test("generate_slide_art sends no mascot sheet for a diagram slide in a mascot style", async () => {
  calls.length = 0;
  const sheetFile = path.join(tmpDir, "sheet.png");
  fs.writeFileSync(sheetFile, pictureBytes);

  const out = await TOOLS.generate_slide_art({
    kind: "slide_art",
    mode: "3d_mascot",
    brandName: "Sole Revival",
    characterBrief: "A yellow sponge mascot",
    visualBrief: "diagram: three shoes in a row, from dirty to clean, with arrows between them",
    characterSheetPath: sheetFile,
  });
  assert.equal(out.ok, true, JSON.stringify(out.ok ? "" : out.error));
  assert.deepEqual(calls, ["without sheet"]);
});

test("generate_slide_art draws flat 2D art with the 2D prompt and one call with no reference", async () => {
  calls.length = 0;
  const out = await TOOLS.generate_slide_art({
    kind: "slide_art",
    mode: "2d_object",
    visualBrief: "A white paper plane flying upward",
  });
  assert.equal(out.ok, true, JSON.stringify(out.ok ? "" : out.error));
  assert.equal(out.ok && out.mocked, false);
  const prompt = out.ok ? out.prompt : "";
  assert.match(prompt, /flat 2D illustration/);
  assert.match(prompt, /A white paper plane flying upward/);
  assert.doesNotMatch(prompt, /3D studio/);
  assert.deepEqual(calls, ["without sheet"]);
});
