import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { PNG } from "pngjs";
import { buildPaletteSwatches, contrastRatio, solveAccentOnGround, solveAccessibleGround } from "../src/directions/contrast.js";
import { compileDarkEditorialDirection } from "../src/directions/darkEditorial.js";
import { compileEditorialPaperDirection } from "../src/directions/editorialPaper.js";
import { compileQuoteCardsDirection } from "../src/directions/quoteCards.js";
import {
  listDirections,
  listUpcomingDirections,
  parseBrandDirectionInput,
  writeDirectionTemplates,
} from "../src/directions/registry.js";
import { themePreviewUrls } from "../src/directions/previews.js";
import { compileRevibeDirection } from "../src/directions/revibe.js";
import { stripChromaBackground, trimToSubject } from "../src/llm/cutout.js";
import { validateResponse } from "../src/llm/validate.js";
import { injectSlide, nextShapeId, renderShapeDataUri, resolveShapeId, SHAPE_IDS } from "../src/templates/inject.js";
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

test("chroma-key stripper clears a large closed-in backdrop gap and keeps a small detail of that colour", () => {
  // A 32 px green screen with an orange ring. The ring closes in an 8 px green gap,
  // and a 2 px green dot sits in the orange.
  const png = new PNG({ width: 32, height: 32 });
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const idx = (32 * y + x) << 2;
      const ring = x >= 6 && x <= 25 && y >= 6 && y <= 25;
      const gap = x >= 12 && x <= 19 && y >= 12 && y <= 19;
      const dot = x >= 8 && x <= 9 && y >= 8 && y <= 9;
      const [r, g, b] = ring && !gap && !dot ? [230, 80, 40] : [0, 255, 0];
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = 255;
    }
  }
  const out = PNG.sync.read(stripChromaBackground(PNG.sync.write(png)));
  const alphaAt = (x: number, y: number) => out.data[((32 * y + x) << 2) + 3];
  assert.equal(alphaAt(15, 15), 0, "the closed-in gap becomes transparent");
  assert.equal(alphaAt(8, 8), 255, "a small detail in the backdrop colour stays");
  assert.equal(alphaAt(22, 22), 255, "the ring stays opaque");
});

test("trimToSubject crops the transparent margin so the subject fills its box", () => {
  // A 40 px transparent image with a 10 px opaque square at x 15-24, y 5-14.
  const png = new PNG({ width: 40, height: 40 });
  for (let y = 5; y <= 14; y++) {
    for (let x = 15; x <= 24; x++) png.data[((40 * y + x) << 2) + 3] = 255;
  }
  const out = PNG.sync.read(trimToSubject(PNG.sync.write(png)));
  assert.equal(out.width, 10);
  assert.equal(out.height, 10);
  assert.equal(out.data[3], 255, "the subject starts at the top-left corner");

  const opaque = new PNG({ width: 12, height: 8 });
  opaque.data.fill(255);
  const same = PNG.sync.read(trimToSubject(PNG.sync.write(opaque)));
  assert.deepEqual([same.width, same.height], [12, 8], "a picture with no margin stays the same size");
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

  const png = PNG.sync.read(out.imageBuffer);
  assert.equal(png.width, 512);
  assert.equal(png.height, 512);
  assert.equal(png.data[3], 0, "top-left corner is transparent");
  const midAlpha = png.data[((512 * 250 + 256) << 2) + 3];
  assert.equal(midAlpha, 255, "3D mascot body centre is opaque");
});

// Under tabular figures, Radio Canada Big gives the space and the full stop the width of a
// digit. The body text then gets wide gaps between words and before each full stop ("to fit .").
test("Revibe templates keep proportional figures, so the body text has normal gaps", () => {
  const tmpTemplates = fs.mkdtempSync(path.join(os.tmpdir(), "edos-revibe-figures-"));
  try {
    const parsed = parseBrandDirectionInput({
      direction_id: "revibe",
      brand_name: "Crumb House",
      brand_brief: "A Lagos bakery whose sourdough takes 36 hours",
      editions: ["3d_flyer", "2d_flyer"],
    });
    const compiled = writeDirectionTemplates(parsed, { targetRootDir: tmpTemplates }).map((bundle) =>
      fs.readFileSync(path.join(tmpTemplates, bundle.slug, "template.html"), "utf8"),
    );
    const shipped = fs.readFileSync(path.resolve("templates", "revibe-3d", "template.html"), "utf8");
    for (const html of [...compiled, shipped]) assert.doesNotMatch(html, /tabular-nums/);
  } finally {
    fs.rmSync(tmpTemplates, { recursive: true, force: true });
  }
});

test("the Revibe theme ships its sample carousel for each edition, in slide order", () => {
  const revibe = listDirections().find((d) => d.id === "revibe");
  assert.ok(revibe);
  const previews = themePreviewUrls(revibe);
  for (const edition of revibe.editions) {
    const urls = (previews[edition.key] ?? []).map((url) => url.replace(/\?v=\d+$/, ""));
    assert.equal(urls.length, 5, `${edition.key} should have 5 illustrated sample slides. Run npm run theme-previews.`);
    assert.deepEqual(urls, urls.map((_, i) => `/themes/revibe/${edition.key}/${i + 1}.webp`));
  }
});

test("the Revibe sample carousel fills every box of each slide type", () => {
  const revibe = listDirections().find((d) => d.id === "revibe");
  assert.ok(revibe);
  const sample = JSON.parse(
    fs.readFileSync(path.resolve("scripts", "fixtures", "theme-previews", "revibe", "sample.json"), "utf8"),
  ) as { editions: Record<string, Array<Record<string, string>>> };
  const bundles = compileRevibeDirection(
    parseBrandDirectionInput({ direction_id: "revibe", brand_name: "Sample", editions: revibe.editions.map((e) => e.key) }),
    (_edition, suffix) => `sample-${suffix}`,
  );
  assert.equal(bundles.length, revibe.editions.length);
  for (const { edition, schema } of bundles) {
    const slides = sample.editions[edition] ?? [];
    assert.ok(slides.length > 0, `the sample has no slides for ${edition}`);
    for (const { type, art_brief: _brief, ...slots } of slides) {
      const slideType = schema.slide_types?.[type!];
      assert.ok(slideType, `${edition}: "${type}" is not a slide type`);
      assert.deepEqual(Object.keys(slots).sort(), [...slideType.slots].sort(), `${edition} ${type}`);
    }
  }
});

test("the Revibe 2D Flyer uses the flyer layouts with flat 2D art and no mascot", () => {
  const input = parseBrandDirectionInput({
    direction_id: "revibe",
    brand_name: "Crumb House",
    visual_mode: "3d_mascot",
    character_brief: "A loaf of bread with a baker's hat",
    editions: ["3d_flyer", "2d_flyer"],
  });
  const [flyer3d, flyer2d] = compileRevibeDirection(input, (_edition, suffix) => `crumb-house-${suffix}`);
  assert.ok(flyer3d && flyer2d);
  assert.equal(flyer2d.slug, "crumb-house-revibe-2d");
  assert.equal(flyer2d.schema.name, "Crumb House — Revibe 2D");
  assert.deepEqual(flyer2d.schema.visuals, { mode: "2d_object" });
  assert.deepEqual(Object.keys(flyer2d.schema.slide_types ?? {}), Object.keys(flyer3d.schema.slide_types ?? {}));
  assert.match(flyer2d.html, /layout--purple_cow/);
  assert.match(flyer2d.schema.slots.art?.guidance ?? "", /flat 2D/);
  assert.equal(flyer3d.schema.visuals?.mode, "3d_mascot");
});

// The Bold Type style and its "No images" choice are gone. An old request for them gets the 3D Flyer.
test("an old request for the Revibe Bold Type style gets the 3D Flyer", () => {
  const input = parseBrandDirectionInput({
    direction_id: "revibe",
    brand_name: "Crumb House",
    visual_mode: "type_only",
    editions: ["bold_type"],
  });
  assert.deepEqual(input.editions, ["3d_flyer"]);
  assert.equal(input.visualMode, "3d_object");
});

test("Revibe compiler emits valid 3d_flyer and 2d_flyer templates that fit scripts cleanly", async () => {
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
      character_sheet_base64: sheet.ok ? sheet.imageBuffer.toString("base64") : null,
      editions: ["3d_flyer", "2d_flyer", "shapes_flyer"],
    });

    assert.equal(parsed.handle, "@atarodo");
    assert.equal(parsed.website, "atarodo.ng");

    const bundles = writeDirectionTemplates(parsed, { targetRootDir: tmpTemplates });
    assert.equal(bundles.length, 3);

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
        if (bundle.edition === "shapes_flyer") {
          assert.ok(firstHtml.includes("data:image/svg+xml;base64,"), "shapes_flyer injects inline SVG shape art");
        }
      }
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("flat shape library covers 24 objects, matches keys and keywords, and cycles cleanly", () => {
  assert.equal(SHAPE_IDS.length, 24);
  const swatch = {
    ground: "#F5B700",
    ink: "#111317",
    card_bg: "#111317",
    card_ink: "#FFFFFF",
    accent: "#D7261E",
  };
  for (const id of SHAPE_IDS) {
    assert.equal(resolveShapeId(id), id);
    const uri = renderShapeDataUri(id, swatch);
    assert.ok(uri.startsWith("data:image/svg+xml;base64,"));
    const svg = Buffer.from(uri.slice("data:image/svg+xml;base64,".length), "base64").toString("utf8");
    assert.match(svg, /^<svg /);
    assert.ok(svg.includes("#D7261E"), `${id} uses the slide accent colour`);
    assert.notEqual(nextShapeId(id), id);
  }
  assert.equal(resolveShapeId("Posting every day on a schedule"), "calendar");
  assert.equal(resolveShapeId("A loud megaphone announcement"), "megaphone");
  assert.equal(resolveShapeId("paper plane"), "paper_plane");
  assert.equal(resolveShapeId("ball_card"), "ball_card");
});

test("Revibe Shapes uses flat shape art in code with no mascot or character brief", () => {
  const input = parseBrandDirectionInput({
    direction_id: "revibe",
    brand_name: "Crumb House",
    visual_mode: "3d_mascot",
    character_brief: "A loaf of bread with a baker's hat",
    editions: ["3d_flyer", "shapes_flyer"],
  });
  const [flyer3d, shapes] = compileRevibeDirection(input, (_edition, suffix) => `crumb-house-${suffix}`);
  assert.ok(flyer3d && shapes);
  assert.equal(shapes.slug, "crumb-house-revibe-shapes");
  assert.equal(shapes.schema.name, "Crumb House — Revibe Shapes");
  assert.deepEqual(shapes.schema.visuals, { mode: "shape_object" });
  assert.deepEqual(Object.keys(shapes.schema.slide_types ?? {}), Object.keys(flyer3d.schema.slide_types ?? {}));
  assert.match(shapes.schema.slots.art?.guidance ?? "", /ball_card/);
  assert.match(shapes.schema.slots.art?.guidance ?? "", /calendar/);
});

test("Revibe Photo uses the same slide types with photo layouts, AI photos and no mascot", () => {
  const input = parseBrandDirectionInput({
    direction_id: "revibe",
    brand_name: "Crumb House",
    visual_mode: "3d_mascot",
    character_brief: "A loaf of bread with a baker's hat",
    editions: ["3d_flyer", "photo_flyer"],
  });
  const [flyer3d, photo] = compileRevibeDirection(input, (_edition, suffix) => `crumb-house-${suffix}`);
  assert.ok(flyer3d && photo);
  assert.equal(photo.slug, "crumb-house-revibe-photo");
  assert.equal(photo.schema.name, "Crumb House — Revibe Photo");
  assert.match(photo.schema.description ?? "", /AI photos/);
  assert.deepEqual(photo.schema.visuals, { mode: "photo" });
  assert.equal(photo.characterSheetBuffer, null);
  assert.deepEqual(Object.keys(photo.schema.slide_types ?? {}), Object.keys(flyer3d.schema.slide_types ?? {}));

  // The cover and the point slide put the photo under the whole slide. The cutout stage is gone.
  assert.match(photo.html, /layout--purple_cow layout--photo-full/);
  assert.match(photo.html, /layout--cast_point layout--photo-full/);
  assert.match(photo.html, /class="photo-print"/);
  assert.doesNotMatch(photo.html, /class="art-stage/);
  assert.doesNotMatch(flyer3d.html, /photo-full/);

  // A photo has no diagram and no mascot, so neither the writer rules nor the sample ask for one.
  const rules = photo.schema.slots.art?.guidance ?? "";
  for (const kind of ["portrait (", "scene (", "symbol ("]) assert.ok(rules.includes(kind), kind);
  assert.doesNotMatch(rules, /diagram|mascot/);
  assert.match(rules, /range of skin tones, ages and genders/);
  const sampleKinds = photo.originalCopy.slides.filter((s) => s.art).map((s) => String(s.art).split(":")[0]);
  assert.deepEqual(sampleKinds, ["scene", "scene", "symbol", "portrait", "symbol"]);
});

// tests/cinematic.test.ts, tests/comic-strip.test.ts, tests/riso-zine.test.ts, tests/archive.test.ts, tests/scrapbook.test.ts,
// tests/whiteboard.test.ts and tests/swiss.test.ts check the seven newest themes.
test("all eleven themes are live, the text themes have 5 sample slides each, and Revibe is marked premium", () => {
  const dirs = listDirections();
  assert.deepEqual(
    dirs.map((d) => d.id),
    ["editorial_paper", "dark_editorial", "quote_cards", "revibe", "cinematic", "comic_strip", "riso_zine", "archive", "scrapbook", "whiteboard", "swiss"],
  );
  assert.deepEqual(listUpcomingDirections(), []);

  const revibe = dirs.find((d) => d.id === "revibe")!;
  assert.equal(revibe.tier, "premium");
  assert.match(revibe.usageNote ?? "", /more tokens/i);
  assert.equal(revibe.editions.find((e) => e.key === "3d_flyer")?.tokenTier, "premium");
  assert.equal(revibe.editions.find((e) => e.key === "2d_flyer")?.tokenTier, "premium");
  assert.equal(revibe.editions.find((e) => e.key === "photo_flyer")?.tokenTier, "premium");
  assert.equal(revibe.editions.find((e) => e.key === "shapes_flyer")?.tokenTier, "standard");
  // The style form shows the price of each style from these numbers.
  assert.deepEqual(
    revibe.editions.map((e) => [e.key, e.credits]),
    [
      ["3d_flyer", 6],
      ["2d_flyer", 6],
      ["photo_flyer", 10],
      ["shapes_flyer", 0],
    ],
  );

  const compilers = {
    editorial_paper: compileEditorialPaperDirection,
    dark_editorial: compileDarkEditorialDirection,
    quote_cards: compileQuoteCardsDirection,
  } as const;

  for (const id of ["editorial_paper", "dark_editorial", "quote_cards"] as const) {
    const dir = dirs.find((d) => d.id === id)!;
    assert.equal(dir.tier, "standard");
    assert.equal(dir.usesImages, false);
    const editionKey = dir.editions[0]!.key;

    const previews = themePreviewUrls(dir);
    const urls = (previews[editionKey] ?? []).map((url) => url.replace(/\?v=\d+$/, ""));
    assert.equal(urls.length, 5, `${id} should ship 5 sample slides. Run npm run theme-previews.`);
    assert.deepEqual(urls, urls.map((_, i) => `/themes/${id}/${editionKey}/${i + 1}.webp`));

    const sample = JSON.parse(
      fs.readFileSync(path.resolve("scripts", "fixtures", "theme-previews", id, "sample.json"), "utf8"),
    ) as { editions: Record<string, Array<Record<string, string>>> };
    const [bundle] = compilers[id](
      parseBrandDirectionInput({ direction_id: id, brand_name: "Sample" }),
      (_edition, suffix) => `sample-${suffix}`,
    );
    assert.ok(bundle);
    for (const { type, ...slots } of sample.editions[editionKey] ?? []) {
      const slideType = bundle.schema.slide_types?.[type!];
      assert.ok(slideType, `${id}: "${type}" is not a slide type`);
      assert.deepEqual(Object.keys(slots).sort(), [...slideType.slots].sort(), `${id} ${type}`);
    }
  }
});

test("Editorial Paper, Dark Editorial and Quote Cards compile accessible, text-only templates that fit scripts cleanly", async () => {
  const safePaperAccent = solveAccentOnGround("#F5D042", "#F7F3EC");
  assert.ok(contrastRatio(safePaperAccent, "#F7F3EC") >= 4.5, "bright yellow accent is darkened on warm paper");
  const safeDarkAccent = solveAccentOnGround("#222633", "#0D0E12");
  assert.ok(contrastRatio(safeDarkAccent, "#0D0E12") >= 4.5, "dark navy accent is lightened on obsidian ground");

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "edos-text-themes-"));
  const fontsSrc = path.resolve("templates", "_fonts");
  const tmpTemplates = path.join(tmpRoot, "templates");
  fs.mkdirSync(path.join(tmpTemplates, "_fonts"), { recursive: true });
  for (const file of fs.readdirSync(fontsSrc)) {
    fs.copyFileSync(path.join(fontsSrc, file), path.join(tmpTemplates, "_fonts", file));
  }

  try {
    const cases = [
      {
        direction_id: "editorial_paper",
        expectedEdition: "paper_editorial",
        expectedCover: "cover",
        colors: ["#F7F3EC", "#F5D042"],
        contrastAgainst: "ground" as const,
      },
      {
        direction_id: "dark_editorial",
        expectedEdition: "dark_editorial",
        expectedCover: "hook_cover",
        colors: ["#0D0E12", "#222633"],
        contrastAgainst: "ground" as const,
      },
      {
        direction_id: "quote_cards",
        expectedEdition: "quote_cards",
        expectedCover: "hook_card",
        colors: ["#0B0D12", "#222633"],
        contrastAgainst: "card_bg" as const,
      },
    ];

    for (const c of cases) {
      const parsed = parseBrandDirectionInput({
        direction_id: c.direction_id,
        brand_name: "Field Notes",
        brand_brief: "Calm weekly notes on leadership and clear writing.",
        handle: "@fieldnotes",
        website: "fieldnotes.org",
        colors: c.colors,
        rounded_corners: true,
      });
      assert.deepEqual(parsed.editions, [c.expectedEdition]);

      const bundles = writeDirectionTemplates(parsed, { targetRootDir: tmpTemplates });
      assert.equal(bundles.length, 1);
      const bundle = bundles[0]!;
      assert.equal(bundle.schema.visuals, undefined);
      assert.ok(Object.values(bundle.schema.slots).every((s) => s.type !== "image"), `${c.direction_id} has no image slots`);
      assert.doesNotMatch(bundle.html, /tabular-nums/);
      assert.ok(
        contrastRatio(bundle.palette[0]!.accent, bundle.palette[0]![c.contrastAgainst]) >= 4.5,
        `${c.direction_id} accent passes WCAG contrast`,
      );

      const record = templateRecordFromDir(path.join(tmpTemplates, bundle.slug));
      const written = await TOOLS.write_slides({
        inputText:
          "Clear writing starts by deleting the first paragraph. Most drafts warm up for three sentences before saying anything real. Pick one claim the reader should still remember tomorrow and build every slide around it.",
        schema: record.slot_schema,
        variantIndex: 0,
        archetype: null,
      });
      if (written.ok) {
        const checked = validateResponse(written.content, record.slot_schema, null);
        const firstHtml = injectSlide(bundle.html, record.slot_schema, checked.slides[0]!, checked.slide_count);
        assert.ok(firstHtml.includes(`data-type="${c.expectedCover}"`));
        assert.ok(!/\{\{\s*\w+\s*\}\}/.test(firstHtml), "leaves zero unresolved placeholders");
      }
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("a second style of the same theme takes a number, so no two styles of a workspace have the same name", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "edos-names-"));
  const tmpTemplates = path.join(tmpRoot, "templates");
  fs.cpSync(path.resolve("templates", "_fonts"), path.join(tmpTemplates, "_fonts"), { recursive: true });
  try {
    const names = new Set<string>();
    const make = (fontPairing: string) => {
      const parsed = parseBrandDirectionInput({ direction_id: "revibe", brand_name: "Atarodo", font_pairing_id: fontPairing });
      const [bundle] = writeDirectionTemplates(parsed, { targetRootDir: tmpTemplates, nameTaken: (n) => names.has(n) });
      const record = templateRecordFromDir(path.join(tmpTemplates, bundle!.slug));
      names.add(record.name);
      return record;
    };

    const first = make("bricolage_radio");
    const second = make("archivo_radio");
    const third = make("bricolage_radio");
    assert.equal(first.name, "Atarodo — Revibe 3D");
    assert.equal(second.name, "Atarodo — Revibe 3D (2)", "the schema.json on disk has the new name");
    assert.equal(third.name, "Atarodo — Revibe 3D (3)");
    assert.equal(new Set([first.slug, second.slug, third.slug]).size, 3);

    // Another workspace has none of these names, so its first style keeps the plain name.
    const parsed = parseBrandDirectionInput({ direction_id: "revibe", brand_name: "Atarodo" });
    const [other] = writeDirectionTemplates(parsed, { targetRootDir: tmpTemplates, nameTaken: () => false });
    assert.equal(other!.schema.name, "Atarodo — Revibe 3D");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("surface textures default per theme and compile offline SVG data URIs with no network URLs", () => {
  assert.equal(parseBrandDirectionInput({ direction_id: "editorial_paper", brand_name: "A" }).surfaceTexture, "paper_grain");
  assert.equal(parseBrandDirectionInput({ direction_id: "dark_editorial", brand_name: "A" }).surfaceTexture, "paper_grain");
  assert.equal(parseBrandDirectionInput({ direction_id: "quote_cards", brand_name: "A" }).surfaceTexture, "dot_grid");
  assert.equal(parseBrandDirectionInput({ direction_id: "revibe", brand_name: "A" }).surfaceTexture, "none");

  const clean = compileEditorialPaperDirection(
    parseBrandDirectionInput({ direction_id: "editorial_paper", brand_name: "Clean", surface_texture: "none" }),
    (_e, s) => `clean-${s}`,
  )[0]!;
  assert.doesNotMatch(clean.html, /\.slide::before/);

  for (const texture of ["paper_grain", "dot_grid", "editorial_grid"] as const) {
    const bundle = compileEditorialPaperDirection(
      parseBrandDirectionInput({ direction_id: "editorial_paper", brand_name: "Tactile", surface_texture: texture }),
      (_e, s) => `tex-${s}`,
    )[0]!;
    assert.match(bundle.html, /\.slide::before/);
    assert.match(bundle.html, /data:image\/svg\+xml/);
    assert.doesNotMatch(bundle.html, /https?:\/\//i);
  }
});

test("cover photo data URI embeds cleanly into Dark Editorial, Editorial Paper, and Quote Cards", () => {
  const png = new PNG({ width: 4, height: 4 });
  png.data.fill(200);
  const photoUri = `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;

  const dark = compileDarkEditorialDirection(
    parseBrandDirectionInput({ direction_id: "dark_editorial", brand_name: "Noir", cover_photo_data_uri: photoUri }),
    (_e, s) => `noir-${s}`,
  )[0]!;
  assert.match(dark.html, /class="cover-backdrop"/);
  assert.ok(dark.html.includes(photoUri));

  const paper = compileEditorialPaperDirection(
    parseBrandDirectionInput({ direction_id: "editorial_paper", brand_name: "Press", cover_photo_data_uri: photoUri }),
    (_e, s) => `press-${s}`,
  )[0]!;
  assert.match(paper.html, /layout--cover has-photo/);
  assert.match(paper.html, /class="cover-photo-frame"/);
  assert.ok(paper.html.includes(photoUri));

  const quote = compileQuoteCardsDirection(
    parseBrandDirectionInput({ direction_id: "quote_cards", brand_name: "Notes", cover_photo_data_uri: photoUri }),
    (_e, s) => `notes-${s}`,
  )[0]!;
  assert.match(quote.html, /class="pc-av-img"/);
  assert.ok(quote.html.includes(photoUri));
});
