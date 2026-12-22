/**
 * The Whiteboard theme: titles in marker, AI marker sketches, charts drawn in code and sticky
 * notes on a board. The tests compile the theme offline, fill it with copy, read the prompt of a
 * sketch, and check the price, the contrast of the colours and the CSS that turns a sketch into
 * marker on each board.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CREDIT_RATES, carouselCreditCost, slideImageCreditCost } from "../src/credits/rates.js";
import { contrastRatio } from "../src/directions/contrast.js";
import { themePreviewUrls } from "../src/directions/previews.js";
import { listDirections, parseBrandDirectionInput } from "../src/directions/registry.js";
import { WHITEBOARD_BOARDS, WHITEBOARD_FONT_PAIRINGS, compileWhiteboardDirection } from "../src/directions/whiteboard.js";
import { validateResponse } from "../src/llm/validate.js";
import { injectSlide } from "../src/templates/inject.js";
import { TOOLS } from "../src/tools/registry.js";
import { generateMockContent } from "../src/tools/write_slides/mock.js";

const SLIDE_TYPES = ["cover", "sketch", "steps", "chart", "versus", "quote", "statement", "back_cover"];
const PLACEHOLDER = /\{\{\s*\w+\s*\}\}/;
/** The contrast that the text of a theme must reach on its ground (see src/directions/contrast.ts). */
const MIN_TEXT_CONTRAST = 4.5;
/** The second marker draws lines and big text only, and WCAG asks 3:1 for those. */
const MIN_MARKER_CONTRAST = 3;

function compile(fields: Record<string, unknown> = {}) {
  const input = parseBrandDirectionInput({ direction_id: "whiteboard", brand_name: "Your Name", ...fields });
  const [bundle] = compileWhiteboardDirection(input, (_edition, suffix) => `your-name-${suffix}`);
  assert.ok(bundle);
  return bundle;
}

/** The slots that a slide fills: its keys without the type, the index and the art briefs of a sample. */
function filledSlots(slide: Record<string, unknown>): string[] {
  return Object.keys(slide)
    .filter((key) => key !== "type" && key !== "slide_index" && !key.endsWith("_brief"))
    .sort();
}

async function sketchPrompt(visualBrief: string): Promise<string> {
  const out = await TOOLS.generate_slide_art({ kind: "slide_art", mode: "marker_sketch", visualBrief, mock: true });
  assert.ok(out.ok, JSON.stringify(out.ok ? "" : out.error));
  return out.prompt;
}

test("Whiteboard is a premium theme of AI marker sketches, at the price of a 3D carousel", () => {
  const theme = listDirections().find((d) => d.id === "whiteboard");
  assert.ok(theme);
  assert.equal(theme.tier, "premium");
  assert.equal(theme.usesImages, true);
  // The theme draws its own board, so the form hides the texture and corner options.
  assert.equal(theme.surfaceOptions, false);
  assert.deepEqual(
    theme.editions.map((e) => [e.key, e.tokenTier, e.credits]),
    [["whiteboard", "premium", CREDIT_RATES.premium_carousel]],
  );

  const { schema } = compile();
  assert.equal(schema.direction, "whiteboard");
  assert.equal(schema.visuals?.mode, "marker_sketch");
  assert.deepEqual(Object.keys(schema.slide_types ?? {}), SLIDE_TYPES);

  // A sketch is a cutout at the cutout quality, so it costs the same as a 3D or a 2D picture.
  assert.deepEqual(carouselCreditCost({ slot_schema: schema }), {
    action: "premium_carousel",
    credits: CREDIT_RATES.premium_carousel,
  });
  assert.deepEqual(slideImageCreditCost("marker_sketch"), { action: "slide_image", credits: CREDIT_RATES.slide_image });
});

test("a marker sketch is black lines on a white ground, not on a chroma screen", async () => {
  const prompt = await sketchPrompt("diagram: three blocks that climb like stairs, with an arrow up");
  assert.match(prompt, /one black dry-erase marker/);
  assert.match(prompt, /pure white \(#FFFFFF\) ground/);
  assert.doesNotMatch(prompt, /chroma/i);
  // A green subject does not switch the ground to a magenta screen, as it does for a 3D cutout.
  assert.doesNotMatch(await sketchPrompt("symbol: a green leaf"), /magenta/i);
  assert.match(await sketchPrompt("portrait: an old teacher with round glasses"), /^Create one isolated whiteboard marker head-and-shoulders portrait/);

  const { schema } = compile();
  assert.match(schema.slots.art?.guidance ?? "", /^Start with one kind, a colon/);
  assert.doesNotMatch(schema.slots.art?.guidance ?? "", /mascot/);
});

test("the writing, the second marker and the sticky note read on each board", () => {
  for (const board of WHITEBOARD_BOARDS) {
    const { palette } = compile({ palette_preset_id: board.id });
    const [swatch] = palette;
    assert.ok(swatch);
    assert.equal(swatch.ground, board.grounds[0], board.id);
    assert.ok(contrastRatio(swatch.ink, swatch.ground) >= MIN_TEXT_CONTRAST, `${board.id}: the writing must read on the board`);
    assert.ok(contrastRatio(swatch.accent, swatch.ground) >= MIN_MARKER_CONTRAST, `${board.id}: the second marker must show on the board`);
    assert.ok(contrastRatio(swatch.card_ink, swatch.card_bg) >= MIN_TEXT_CONTRAST, `${board.id}: the sticky note`);
  }

  // A light yellow marker cannot show on a white board, so it gets darker. A dark sticky note gets white text.
  const own = compile({ palette_preset_id: "white_board", colors: ["#FFE14D", "#111111"] });
  const [swatch] = own.palette;
  assert.ok(swatch);
  assert.ok(contrastRatio(swatch.accent, swatch.ground) >= MIN_MARKER_CONTRAST);
  assert.equal(swatch.card_bg, "#111111");
  assert.equal(swatch.card_ink, "#FFFFFF");

  // A navy marker cannot show on the black lightboard, so it gets lighter.
  const dark = compile({ palette_preset_id: "lightboard", colors: ["#1D2B53"] }).palette[0];
  assert.ok(dark);
  assert.ok(contrastRatio(dark.accent, dark.ground) >= MIN_MARKER_CONTRAST);
});

test("a sketch becomes the ink of a light board by multiply, and of the lightboard by screen", () => {
  const sketchRule = (html: string) => html.match(/\.sketch\{[^}]*\}/)?.[0] ?? "";
  const light = compile({ palette_preset_id: "white_board" }).html;
  assert.match(sketchRule(light), /mix-blend-mode:multiply/);
  assert.doesNotMatch(light, /invert\(1\)/);
  assert.doesNotMatch(light, /text-shadow:0 0 16px/, "only the lightboard glows");

  const dark = compile({ palette_preset_id: "lightboard" }).html;
  assert.match(sketchRule(dark), /mix-blend-mode:screen/);
  assert.match(dark, /invert\(1\)/);
  assert.match(dark, /text-shadow:0 0 16px/);
});

test("the Whiteboard sample carousel and the first copy fill every box of each slide type", () => {
  const theme = listDirections().find((d) => d.id === "whiteboard");
  assert.ok(theme);
  const urls = (themePreviewUrls(theme).whiteboard ?? []).map((url) => url.replace(/\?v=\d+$/, ""));
  assert.equal(urls.length, 6, "Whiteboard should ship 6 sample slides. Run npm run theme-previews.");
  assert.deepEqual(urls, urls.map((_, i) => `/themes/whiteboard/whiteboard/${i + 1}.webp`));

  const { schema, originalCopy } = compile();
  const sample = JSON.parse(
    fs.readFileSync(path.resolve("scripts", "fixtures", "theme-previews", "whiteboard", "sample.json"), "utf8"),
  ) as { editions: { whiteboard: Array<Record<string, string>> } };
  const slides: Array<Record<string, unknown>> = [...sample.editions.whiteboard, ...originalCopy.slides];
  for (const slide of slides) {
    const slideType = schema.slide_types?.[String(slide.type)];
    assert.ok(slideType, `"${String(slide.type)}" is not a slide type`);
    assert.deepEqual(filledSlots(slide), [...slideType.slots].sort(), String(slide.type));
  }

  // Each sketch brief starts with a kind, and two sketches in a row never have the same kind.
  const briefs = originalCopy.slides.filter((s) => s.art).map((s) => String(s.art));
  for (const brief of briefs) assert.match(brief, /^(diagram|symbol|scene|portrait): /);
  const kinds = briefs.map((brief) => brief.split(":")[0]);
  kinds.slice(1).forEach((kind, i) => assert.notEqual(kind, kinds[i], `sketches ${i + 1} and ${i + 2}`));
});

test("Whiteboard fills each slide type with copy and leaves no placeholder, with each font pairing", () => {
  for (const pairing of WHITEBOARD_FONT_PAIRINGS) {
    const { schema, html, originalCopy } = compile({ font_pairing_id: pairing.id, handle: "@yourname", website: "https://yourname.com/" });
    assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, "the template loads nothing from the network");

    const written = generateMockContent(
      "Twenty minutes a day beats one big weekend. Stop before you are tired. Start tomorrow.",
      schema,
      0,
    );
    const checked = validateResponse(written.raw, schema, null);
    const seen = new Set<string>();
    for (const slide of [...originalCopy.slides, ...checked.slides]) {
      const filled = injectSlide(html, schema, slide, 9);
      assert.ok(!PLACEHOLDER.test(filled), `${pairing.id} ${String(slide.type)} leaves a placeholder`);
      assert.ok(filled.includes(`data-type="${String(slide.type)}"`));
      seen.add(String(slide.type));
    }
    assert.deepEqual([...seen].sort(), [...SLIDE_TYPES].sort(), "the test covers every slide type");

    // The cover, the sketch slide and the quote each show the sketch of the slide.
    assert.equal(html.match(/data-image-slot="art"/g)?.length, 3);
    for (const font of pairing.fonts) assert.ok(fs.existsSync(path.resolve("templates", "_fonts", path.basename(font.file))), font.file);
  }
});
