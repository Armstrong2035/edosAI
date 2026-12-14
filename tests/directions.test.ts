import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { PNG } from "pngjs";
import { buildPaletteSwatches, contrastRatio, solveAccessibleGround } from "../src/directions/contrast.js";
import {
  listDirections,
  parseBrandDirectionInput,
  writeDirectionTemplates,
} from "../src/directions/registry.js";
import { stripChromaBackground } from "../src/llm/cutout.js";
import { validateResponse } from "../src/llm/validate.js";
import { injectSlide } from "../src/templates/inject.js";
import { templateRecordFromDir } from "../src/templates/registry.js";
import { TOOLS } from "../src/tools/registry.js";

test("WCAG contrast solver guarantees >= 4.5:1 on vibrant and muddy grounds", () => {
  for (const hex of ["#F5B700", "#D7261E", "#777777", "#88847F", "#1849C6", "#A7E82A"]) {
    const solved = solveAccessibleGround(hex);
    const actual = contrastRatio(solved.ground, solved.ink);
    assert.ok(actual >= 4.5, `expected >= 4.5 contrast for ${hex} -> ${solved.ground}/${solved.ink}, got ${actual}`);
  }

  const swatches = buildPaletteSwatches(["#7A7A7A"], ["#111317"]);
  assert.ok(swatches.length >= 3, "expands a single brand colour with neutral anchors so slides rotate");
  for (const sw of swatches) {
    assert.ok(contrastRatio(sw.ground, sw.ink) >= 4.5);
    assert.ok(contrastRatio(sw.card_bg, sw.card_ink) >= 4.5);
  }
});

test("chroma-key stripper removes #00FF00 green and #FF00FF magenta screens while keeping native transparency", () => {
  const makeScreenPng = (bg: [number, number, number, number]) => {
    const png = new PNG({ width: 16, height: 16 });
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const idx = (16 * y + x) << 2;
        const center = x >= 5 && x <= 10 && y >= 5 && y <= 10;
        const [r, g, b, a] = center ? [230, 80, 40, 255] : bg;
        png.data[idx] = r;
        png.data[idx + 1] = g;
        png.data[idx + 2] = b;
        png.data[idx + 3] = a;
      }
    }
    return PNG.sync.write(png);
  };

  // Green screen -> corner alpha becomes 0, centre subject stays opaque.
  const greenOut = PNG.sync.read(stripChromaBackground(makeScreenPng([0, 255, 0, 255])));
  assert.equal(greenOut.data[3], 0, "green corner should become transparent");
  const centerIdx = (16 * 8 + 8) << 2;
  assert.equal(greenOut.data[centerIdx + 3], 255, "subject centre stays opaque");

  // Magenta screen -> corner alpha becomes 0.
  const magentaOut = PNG.sync.read(stripChromaBackground(makeScreenPng([255, 0, 255, 255])));
  assert.equal(magentaOut.data[3], 0, "magenta corner should become transparent");

  // Already transparent -> buffer passes through untouched.
  const nativeBuf = makeScreenPng([0, 255, 0, 0]);
  assert.equal(stripChromaBackground(nativeBuf), nativeBuf);
});

test("generate_slide_art produces a transparent cutout PNG in offline mock mode", async () => {
  const out = await TOOLS.generate_slide_art({
    kind: "character_sheet",
    mode: "3d_mascot",
    brandName: "Atarodo",
    characterBrief: "Red scotch bonnet chilli pepper in a gold luchador mask",
    visualBrief: "Red scotch bonnet chilli pepper in a gold luchador mask",
    mock: true,
  });
  assert.equal(out.ok, true);
  if (!out.ok) return;

  const png = PNG.sync.read(out.pngBuffer);
  assert.equal(png.width, 512);
  assert.equal(png.height, 512);
  assert.equal(png.data[3], 0, "top-left corner is transparent");
  const midAlpha = png.data[((512 * 250 + 256) << 2) + 3];
  assert.equal(midAlpha, 255, "3D mascot body centre is opaque");
});

test("Revibe compiler emits valid 3d_flyer and bold_type templates that fit scripts cleanly", async () => {
  assert.ok(listDirections().some((d) => d.id === "revibe"));

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "edos-revibe-"));
  // Copy shared fonts reference folder alongside tmpRoot templates so relative ../_fonts paths resolve.
  const fontsSrc = path.resolve("templates", "_fonts");
  const tmpTemplates = path.join(tmpRoot, "templates");
  fs.mkdirSync(path.join(tmpTemplates, "_fonts"), { recursive: true });
  for (const file of fs.readdirSync(fontsSrc)) {
    fs.copyFileSync(path.join(fontsSrc, file), path.join(tmpTemplates, "_fonts", file));
  }

  try {
    const sheet = await TOOLS.generate_slide_art({
      kind: "character_sheet",
      mode: "3d_mascot",
      brandName: "Atarodo",
      characterBrief: "Luchador chilli pepper mascot",
      visualBrief: "Luchador chilli pepper mascot",
      mock: true,
    });
    assert.ok(sheet.ok);

    const parsed = parseBrandDirectionInput({
      direction_id: "revibe",
      brand_name: "Atarodo",
      brand_brief: "Scotch bonnet hot sauce from Ibadan that holds grudges",
      handle: "atarodo",
      website: "https://atarodo.ng/",
      palette_preset_id: "atarodo_heat",
      font_pairing_id: "bricolage_radio",
      rounded_corners: true,
      visual_mode: "3d_mascot",
      character_brief: "Luchador chilli pepper mascot",
      character_sheet_base64: sheet.ok ? sheet.pngBuffer.toString("base64") : null,
      editions: ["3d_flyer", "bold_type"],
    });

    assert.equal(parsed.handle, "@atarodo");
    assert.equal(parsed.website, "atarodo.ng");

    const bundles = writeDirectionTemplates(parsed, { targetRootDir: tmpTemplates });
    assert.equal(bundles.length, 2);

    for (const bundle of bundles) {
      const dir = path.join(tmpTemplates, bundle.slug);
      const record = templateRecordFromDir(dir);
      assert.equal(record.slot_schema.group, "Atarodo");
      assert.equal(record.slot_schema.direction, "revibe");

      const written = await TOOLS.write_slides({
        inputText:
          "Our scotch bonnet sauce takes forty hours to ferment. Chief tried one drop at lunch and called the fire service. No sugar, no vinegar filler, just pure Ibadan heat. Start with one drop at atarodo.ng.",
        schema: record.slot_schema,
        variantIndex: 0,
        archetype: null,
      });
      // Offline mock or live reply must validate against the compiled schema.
      if (written.ok) {
        const checked = validateResponse(written.content, record.slot_schema, null);
        const firstHtml = injectSlide(bundle.html, record.slot_schema, checked.slides[0]!, checked.slide_count);
        assert.ok(firstHtml.includes('data-palette="0"'));
        assert.ok(!/\{\{\s*\w+\s*\}\}/.test(firstHtml), "leaves zero unresolved placeholders");
      }
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
