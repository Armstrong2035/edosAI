/**
 * The Archive theme: each slide is an old photo with a big label and short captions in pills.
 * The tests compile the theme offline, fill it with copy, read the prompt of an old photo, and
 * check the price and the contrast of the colours. The last test writes with the Timeline format.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CREDIT_RATES, carouselCreditCost, slideImageCreditCost } from "../src/credits/rates.js";
import { contrastRatio } from "../src/directions/contrast.js";
import { themePreviewUrls } from "../src/directions/previews.js";
import { listDirections, parseBrandDirectionInput } from "../src/directions/registry.js";
import { fitProblem } from "../src/templates/archetype.js";
import { ARCHIVE_LOOKS, compileArchiveDirection } from "../src/directions/archive.js";
import { photoArtGuidance } from "../src/directions/photoBrief.js";
import { validateResponse } from "../src/llm/validate.js";
import { injectSlide } from "../src/templates/inject.js";
import { readArtBrief } from "../src/tools/generate_slide_art/brief.js";
import { TOOLS } from "../src/tools/registry.js";
import { generateMockContent } from "../src/tools/write_slides/mock.js";
import type { Archetype, SlideContent } from "../src/types.js";

const SLIDE_TYPES = ["cover", "album", "captioned_photo", "two_photos", "quote", "statement", "three_steps", "back_cover"];
const PLACEHOLDER = /\{\{\s*\w+\s*\}\}/;
/** The contrast that the text of a theme must reach on its ground (see src/directions/contrast.ts). */
const MIN_TEXT_CONTRAST = 4.5;

function compile(fields: Record<string, unknown> = {}) {
  const input = parseBrandDirectionInput({ direction_id: "archive", brand_name: "Your Name", ...fields });
  const [bundle] = compileArchiveDirection(input, (_edition, suffix) => `your-name-${suffix}`);
  assert.ok(bundle);
  return bundle;
}

/** The slots that a slide fills: its keys without the type, the index and the art briefs of a sample. */
function filledSlots(slide: Record<string, unknown>): string[] {
  return Object.keys(slide)
    .filter((key) => key !== "type" && key !== "slide_index" && !key.endsWith("_brief"))
    .sort();
}

test("Archive is a premium theme of old AI photos, at the price of a photo carousel", () => {
  const theme = listDirections().find((d) => d.id === "archive");
  assert.ok(theme);
  assert.equal(theme.tier, "premium");
  assert.equal(theme.usesImages, true);
  // The theme draws its own shade and grain, so the form hides the texture and corner options.
  assert.equal(theme.surfaceOptions, false);
  assert.deepEqual(
    theme.editions.map((e) => [e.key, e.tokenTier, e.credits]),
    [["archive", "premium", CREDIT_RATES.photo_carousel]],
  );

  const { schema } = compile({ palette_preset_id: "sepia" });
  assert.equal(schema.direction, "archive");
  assert.equal(schema.visuals?.mode, "archive_photo");
  assert.match(schema.visuals?.look ?? "", /^A sepia print/);
  assert.deepEqual(Object.keys(schema.slide_types ?? {}), SLIDE_TYPES);
  assert.equal(schema.slide_types?.album?.first_only, true);
  for (const frame of ["frame_1", "frame_2", "frame_3", "frame_4"]) {
    assert.equal(schema.slots[frame]?.collage, true, frame);
  }

  assert.deepEqual(carouselCreditCost({ slot_schema: schema }), {
    action: "photo_carousel",
    credits: CREDIT_RATES.photo_carousel,
  });
  assert.deepEqual(slideImageCreditCost("archive_photo"), { action: "slide_photo", credits: CREDIT_RATES.slide_photo });
});

test("the label of each look reads on its dark card, and each pill reads with its ink", () => {
  for (const look of ARCHIVE_LOOKS) {
    const [ground, label, pill] = look.grounds;
    const { palette, html } = compile({ palette_preset_id: look.id });
    const [swatch] = palette;
    assert.ok(swatch);
    assert.deepEqual([swatch.ground, swatch.accent, swatch.card_bg], [ground, label, pill], look.id);
    assert.ok(contrastRatio(swatch.accent, swatch.ground) >= MIN_TEXT_CONTRAST, `${look.id}: the label must read on the card`);
    assert.ok(contrastRatio(swatch.card_ink, swatch.card_bg) >= MIN_TEXT_CONTRAST, `${look.id}: the caption must read on its pill`);
    assert.ok(html.includes(`--photo-filter:${look.photoFilter}`), look.id);
  }

  // A label too dark to read over a photo gets lighter. A dark pill gets white text.
  const own = compile({ colors: ["#1D4ED8", "#111111"] });
  const [swatch] = own.palette;
  assert.ok(swatch);
  assert.notEqual(swatch.accent, "#1D4ED8");
  assert.ok(contrastRatio(swatch.accent, swatch.ground) >= MIN_TEXT_CONTRAST);
  assert.equal(swatch.card_bg, "#111111");
  assert.equal(swatch.card_ink, "#FFFFFF");
  assert.ok(own.html.includes(`--label:${swatch.accent}`));
  assert.ok(own.html.includes("--pill:#111111"));
});

test("the Archive sample carousel and the first copy fill every box of each slide type", () => {
  const theme = listDirections().find((d) => d.id === "archive");
  assert.ok(theme);
  const urls = (themePreviewUrls(theme).archive ?? []).map((url) => url.replace(/\?v=\d+$/, ""));
  assert.equal(urls.length, 6, "Archive should ship 6 sample slides. Run npm run theme-previews.");
  assert.deepEqual(urls, urls.map((_, i) => `/themes/archive/archive/${i + 1}.webp`));

  const { schema, originalCopy } = compile();
  const sample = JSON.parse(
    fs.readFileSync(path.resolve("scripts", "fixtures", "theme-previews", "archive", "sample.json"), "utf8"),
  ) as { editions: { archive: Array<Record<string, string>> } };
  const slides: Array<Record<string, unknown>> = [...sample.editions.archive, ...originalCopy.slides];
  for (const slide of slides) {
    const slideType = schema.slide_types?.[String(slide.type)];
    assert.ok(slideType, `"${String(slide.type)}" is not a slide type`);
    assert.deepEqual(filledSlots(slide), [...slideType.slots].sort(), String(slide.type));
  }

  // Each photo brief starts with a photo kind and the year, and two slides in a row never have the same kind.
  const briefs = originalCopy.slides.filter((s) => s.art).map((s) => String(s.art));
  for (const brief of briefs) assert.match(brief, /^(portrait|scene|symbol): \d{4}, /);
  const kinds = briefs.map((brief) => brief.split(":")[0]);
  kinds.slice(1).forEach((kind, i) => assert.notEqual(kind, kinds[i], `photos ${i + 1} and ${i + 2}`));
});

test("Archive fills each slide type with copy and leaves no placeholder", () => {
  const { schema, html, originalCopy } = compile({ handle: "@yourname", website: "https://yourname.com/" });
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, "the template loads nothing from the network");

  const written = generateMockContent(
    "My grandmother opened her first bakery at 52. She baked every Sunday for thirty years before that. Start at the age you are.",
    schema,
    0,
  );
  const checked = validateResponse(written.raw, schema, null);
  const album: SlideContent = { slide_index: 1, type: "album", headline: "5 years that made a baker", hook: "Every year before the shop." };
  const slides = [album, ...originalCopy.slides, ...checked.slides];
  const seen = new Set<string>();
  for (const slide of slides) {
    const filled = injectSlide(html, schema, slide, 8);
    assert.ok(!PLACEHOLDER.test(filled), `${String(slide.type)} leaves a placeholder`);
    assert.ok(filled.includes(`data-type="${String(slide.type)}"`));
    seen.add(String(slide.type));
  }
  assert.deepEqual([...seen].sort(), [...SLIDE_TYPES].sort(), "the test covers every slide type");

  // The cover, a captioned photo, two photos, the quote and the three steps each show the photo of the slide.
  assert.equal(html.match(/data-image-slot="art"/g)?.length, 5);
  assert.equal(html.match(/data-image-slot="art_2"/g)?.length, 1);
});

test("an old photo gets its own prompt with the archive look, and each brief names the year of the photo", async () => {
  const { schema } = compile();
  const look = schema.visuals?.look;
  assert.ok(look);
  const out = await TOOLS.generate_slide_art({
    kind: "slide_art",
    mode: "archive_photo",
    visualBrief: "portrait: 1964, a woman of 23 with short pressed hair, in a studio",
    look,
    mock: true,
  });
  assert.ok(out.ok, JSON.stringify(out.ok ? "" : out.error));
  assert.match(out.prompt, /^Create one old photograph for a social carousel slide: a portrait of one person/);
  assert.match(out.prompt, /never the likeness of a real, living person/);
  assert.match(out.prompt, /Light and print of every photo of the style[^\n]*:\nBlack and white: a silver print/);
  // An old photo has no drawn diagram, so a diagram brief becomes a photo of one object.
  assert.equal(readArtBrief("diagram: three steps", "archive_photo", undefined).kind, "symbol");

  // An old photo needs a year for its clothes and its print. A modern photo of Revibe Photo or Riso Zine does not.
  const guidance = schema.slots.art?.guidance ?? "";
  assert.equal(guidance, photoArtGuidance({ dated: true }));
  assert.match(guidance, /starts with the year of the photo/);
  assert.match(guidance, /give their age in that year/);
  assert.match(guidance, /never a living, real person/);
  assert.doesNotMatch(photoArtGuidance(), /year/);
});

test("the Timeline format tells a story year by year, and the Archive theme can use it", () => {
  const starters = JSON.parse(fs.readFileSync(path.resolve("archetypes", "starters.json"), "utf8")) as {
    archetypes: Array<Archetype>;
  };
  const timeline = starters.archetypes.find((a) => a.key === "timeline");
  assert.ok(timeline);
  // No locked order, so that every theme can use the format, not only Archive.
  assert.equal(timeline.steps, null);
  assert.match(timeline.instruction, /in order of time/);

  const { schema } = compile();
  assert.equal(fitProblem(schema, "Archive", timeline), null);
  const written = generateMockContent("She bakes at 9. She works in a bank at 23. She opens a bakery at 52.", schema, 0, timeline);
  const checked = validateResponse(written.raw, schema, timeline);
  assert.ok(checked.slides.length >= (timeline.min_slides ?? 1));
});
