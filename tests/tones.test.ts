import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import express from "express";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-tones-"));
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.STORAGE_DIR = path.join(tmpDir, "storage");

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { DEFAULT_TONE_ID, PRESET_TONES } = await import("../src/behaviour/tones.js");
const { SLIDES_SYSTEM_PROMPT } = await import("../src/behaviour/prompts/slides.js");
const { compileTonePrompt } = await import("../src/tones/compile.js");
const { normalizeToneKey } = await import("../src/tones/store.js");
const { ToneError } = await import("../src/tones/types.js");
const { toneApi } = await import("../src/server/toneRoutes.js");
const { brandApi } = await import("../src/server/brandRoutes.js");
const { withWorkspace } = await import("../src/server/workspace.js");
const brandService = await import("../src/brands/service.js");

const ws1 = createWorkspace("Tones WS 1", null);
const ws2 = createWorkspace("Tones WS 2", null);

after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("built-in preset tones and speaker-word anchoring rule are present in the manifest", () => {
  assert.equal(PRESET_TONES.length, 8);
  assert.ok(PRESET_TONES.some((p) => p.id === DEFAULT_TONE_ID));
  for (const preset of PRESET_TONES) {
    assert.ok(preset.name.length > 0);
    assert.ok(preset.sampleLine.length > 10);
    assert.ok(preset.rules.length > 30);
    assert.ok(preset.beforeAfter.raw.length > 15 && preset.beforeAfter.better.length > 10);
  }
  assert.match(SLIDES_SYSTEM_PROMPT, /Sound like the speaker/i);
  assert.match(SLIDES_SYSTEM_PROMPT, /unlock/i);
});

test("compileTonePrompt resolves run override, brand tone, legacy writing rules, and Plain & Simple fallback", () => {
  // No tone and no legacy rules -> falls back to Plain & Simple.
  const fallback = compileTonePrompt({ workspaceId: ws1 });
  assert.match(fallback, /Tone: Plain & Simple/);
  assert.match(fallback, /Grade 6–7/);

  // Brand tone + brief + extra rules all combine cleanly.
  const withBrand = compileTonePrompt({
    workspaceId: ws1,
    brandToneKey: "warm_pastoral",
    brandBrief: "Simple Christian teaching for busy readers",
    brandWritingStyle: "Never use exclamation marks.",
  });
  assert.match(withBrand, /Tone: Warm & Pastoral/);
  assert.match(withBrand, /Brand context: Simple Christian teaching for busy readers/);
  assert.match(withBrand, /Never use exclamation marks\./);

  // Legacy brand with only freehand writing_style (no tone_key) keeps its rules without injecting a preset.
  const legacyOnly = compileTonePrompt({
    workspaceId: ws1,
    brandToneKey: "",
    brandWritingStyle: "Short numbered points only.",
  });
  assert.doesNotMatch(legacyOnly, /Tone: Plain & Simple/);
  assert.match(legacyOnly, /Short numbered points only\./);

  // Per-run override takes precedence over the brand's default tone.
  const overridden = compileTonePrompt({
    workspaceId: ws1,
    runToneKey: "sharp_direct",
    brandToneKey: "warm_pastoral",
    brandBrief: "Operator notes",
  });
  assert.match(overridden, /Tone: Sharp & Direct/);
  assert.doesNotMatch(overridden, /Warm & Pastoral/);
  assert.match(overridden, /Brand context: Operator notes/);
});

test("custom tone CRUD, brand assignment, workspace isolation, and cleanup on delete", async () => {
  const brand = brandService.createBrand(ws1, {
    name: "The God Protocol",
    handle: "@thegodprotocol",
    website: "",
    brief: "Short plain faith insights",
    colors: [],
  });
  assert.equal(brand.tone_name, "Plain & Simple");

  const app = express();
  app.use(express.json());
  app.use("/ws1/tones", withWorkspace(ws1), toneApi);
  app.use("/ws2/tones", withWorkspace(ws2), toneApi);
  app.use("/ws1/brands", withWorkspace(ws1), brandApi);
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const jsonReq = (method: string, url: string, body?: unknown) =>
    fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  try {
    const listRes = await fetch(`${base}/ws1/tones`);
    assert.equal(listRes.status, 200);
    const catalog = (await listRes.json()) as { presets: unknown[]; custom: unknown[] };
    assert.equal(catalog.presets.length, 8);
    assert.equal(catalog.custom.length, 0);

    // Invalid reading level -> 400.
    assert.equal(
      (await jsonReq("POST", `${base}/ws1/tones`, { name: "Bad", reading_level: "phd_thesis" })).status,
      400,
    );

    // Create custom tone -> 201.
    const createRes = await jsonReq("POST", `${base}/ws1/tones`, {
      name: "God Protocol Simple",
      tagline: "Warm everyday faith lines",
      reading_level: "ultra_simple",
      rhythm: "short_punchy",
      traits: ["warm", "grounded", "speak_to_you"],
      always_use: "everyday pictures, short sentences",
      avoid_words: "theological jargon, academic phrasing",
      rules: "Explain every big idea as if talking to a friend over coffee.",
      sample_lines: "You don't need more noise.\nPeace starts when you drop what isn't yours.",
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: number; key: string; name: string };
    assert.equal(created.key, `custom:${created.id}`);

    // Duplicate name (case-insensitive) -> 409.
    assert.equal(
      (await jsonReq("POST", `${base}/ws1/tones`, { name: "god protocol simple" })).status,
      409,
    );

    // Update custom tone -> 200.
    const updRes = await jsonReq("PUT", `${base}/ws1/tones/${created.id}`, {
      name: "God Protocol Clear",
      tagline: "Warm everyday faith lines",
      reading_level: "ultra_simple",
      rhythm: "short_punchy",
      traits: ["warm", "direct"],
      sample_lines: "Peace starts when you drop what isn't yours.",
    });
    assert.equal(updRes.status, 200);

    // Workspace 2 cannot edit, delete, or reference Workspace 1's custom tone.
    assert.equal((await jsonReq("DELETE", `${base}/ws2/tones/${created.id}`)).status, 404);
    assert.throws(
      () => normalizeToneKey(ws2, created.key),
      (err: unknown) => err instanceof ToneError && err.code === "invalid",
    );

    // Assign custom tone to brand via PUT /brands/:id/writing-style.
    const assignRes = await jsonReq("PUT", `${base}/ws1/brands/${brand.id}/writing-style`, {
      tone_key: created.key,
    });
    assert.equal(assignRes.status, 200);
    const updatedBrand = (await assignRes.json()) as { tone_key: string; tone_name: string };
    assert.equal(updatedBrand.tone_key, created.key);
    assert.equal(updatedBrand.tone_name, "God Protocol Clear");

    // Prompt compiles with custom tone's sample lines and word lists.
    const compiled = compileTonePrompt({ workspaceId: ws1, brandToneKey: created.key });
    assert.match(compiled, /Tone: God Protocol Clear/);
    assert.match(compiled, /Peace starts when you drop what isn't yours\./);

    // Deleting the custom tone clears tone_key on the brand back to default.
    const delRes = await jsonReq("DELETE", `${base}/ws1/tones/${created.id}`);
    assert.equal(delRes.status, 204);
    const afterDelBrand = brandService.brandView(ws1, brand.id);
    assert.equal(afterDelBrand.tone_key, "");
    assert.equal(afterDelBrand.tone_name, "Plain & Simple");
  } finally {
    server.close();
  }
});
