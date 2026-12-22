/**
 * The Riso Zine theme: each slide is a page of a zine in two inks, with AI photos printed as a
 * two-ink halftone. The tests compile the theme offline, fill it with copy, read the prompt of a
 * Riso photo, and check the price and the contrast of the inks.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CREDIT_RATES, carouselCreditCost, slideImageCreditCost } from "../src/credits/rates.js";
import { contrastRatio } from "../src/directions/contrast.js";
import { themePreviewUrls } from "../src/directions/previews.js";
import { listDirections, parseBrandDirectionInput } from "../src/directions/registry.js";
import { compileRevibeDirection } from "../src/directions/revibe.js";
import { RISO_INK_SETS, compileRisoZineDirection } from "../src/directions/risoZine.js";
import { validateResponse } from "../src/llm/validate.js";
import { injectSlide } from "../src/templates/inject.js";
import { TOOLS } from "../src/tools/registry.js";
import { generateMockContent } from "../src/tools/write_slides/mock.js";
import type { SlideContent } from "../src/types.js";

const SLIDE_TYPES = ["cover", "contact_sheet", "photo_page", "pull_quote", "three_steps", "statement", "back_cover"];
const PLACEHOLDER = /\{\{\s*\w+\s*\}\}/;
/** The contrast that the text of a theme must reach on its ground (see src/directions/contrast.ts). */
const MIN_TEXT_CONTRAST = 4.5;

function compile(fields: Record<string, unknown> = {}) {
  const input = parseBrandDirectionInput({ direction_id: "riso_zine", brand_name: "Your Name", ...fields });
  const [bundle] = compileRisoZineDirection(input, (_edition, suffix) => `your-name-${suffix}`);
  assert.ok(bundle);
  return bundle;
}

/** The slots that a slide fills: its keys without the type, the index and the art briefs of a sample. */
function filledSlots(slide: Record<string, unknown>): string[] {
  return Object.keys(slide)
    .filter((key) => key !== "type" && key !== "slide_index" && !key.endsWith("_brief"))
    .sort();
}

async function photoPrompt(visualBrief: string, look?: string): Promise<string> {
  const out = await TOOLS.generate_slide_art({ kind: "slide_art", mode: "photo", visualBrief, look, mock: true });
  assert.ok(out.ok, JSON.stringify(out.ok ? "" : out.error));
  return out.prompt;
}

test("Riso Zine is a premium theme of AI photos, at the price of a photo carousel", () => {
  const theme = listDirections().find((d) => d.id === "riso_zine");
  assert.ok(theme);
  assert.equal(theme.tier, "premium");
  assert.equal(theme.usesImages, true);
  // The theme prints its own paper, so the form hides the texture and corner options.
  assert.equal(theme.surfaceOptions, false);
  assert.deepEqual(
    theme.editions.map((e) => [e.key, e.tokenTier, e.credits]),
    [["riso_zine", "premium", CREDIT_RATES.photo_carousel]],
  );

  const { schema } = compile();
  assert.equal(schema.direction, "riso_zine");
  assert.equal(schema.visuals?.mode, "photo");
  assert.match(schema.visuals?.look ?? "", /halftone/);
  assert.deepEqual(Object.keys(schema.slide_types ?? {}), SLIDE_TYPES);
  assert.equal(schema.slide_types?.contact_sheet?.first_only, true);
  for (const frame of ["frame_1", "frame_2", "frame_3", "frame_4"]) {
    assert.equal(schema.slots[frame]?.collage, true, frame);
  }

  assert.deepEqual(carouselCreditCost({ slot_schema: schema }), {
    action: "photo_carousel",
    credits: CREDIT_RATES.photo_carousel,
  });
  assert.deepEqual(slideImageCreditCost(schema.visuals?.mode), { action: "slide_photo", credits: CREDIT_RATES.slide_photo });
});

test("the key ink of each pair reads on its paper, and the brand's two colours become the two inks", () => {
  for (const set of RISO_INK_SETS) {
    const [paper, , spot] = set.grounds;
    const [swatch] = compile({ palette_preset_id: set.id }).palette;
    assert.ok(swatch);
    assert.equal(swatch.ground, paper, set.id);
    assert.equal(swatch.accent, spot, set.id);
    assert.ok(contrastRatio(swatch.ink, paper!) >= MIN_TEXT_CONTRAST, `${set.id}: the key ink must read on the paper`);
  }

  // A key ink too light to read on the paper gets darker. The spot ink stays as the brand gave it.
  const own = compile({ colors: ["#FFE800", "#00A86B"] });
  const [swatch] = own.palette;
  assert.ok(swatch);
  assert.notEqual(swatch.ink, "#FFE800");
  assert.ok(contrastRatio(swatch.ink, swatch.ground) >= MIN_TEXT_CONTRAST);
  assert.equal(swatch.accent, "#00A86B");
  assert.ok(own.html.includes(`--key:${swatch.ink}`));
  assert.ok(own.html.includes("--spot:#00A86B"));
});

test("the Riso Zine sample carousel and the first copy fill every box of each slide type", () => {
  const theme = listDirections().find((d) => d.id === "riso_zine");
  assert.ok(theme);
  const urls = (themePreviewUrls(theme).riso_zine ?? []).map((url) => url.replace(/\?v=\d+$/, ""));
  assert.equal(urls.length, 6, "Riso Zine should ship 6 sample slides. Run npm run theme-previews.");
  assert.deepEqual(urls, urls.map((_, i) => `/themes/riso_zine/riso_zine/${i + 1}.webp`));

  const { schema, originalCopy } = compile();
  const sample = JSON.parse(
    fs.readFileSync(path.resolve("scripts", "fixtures", "theme-previews", "riso_zine", "sample.json"), "utf8"),
  ) as { editions: { riso_zine: Array<Record<string, string>> } };
  const slides: Array<Record<string, unknown>> = [...sample.editions.riso_zine, ...originalCopy.slides];
  for (const slide of slides) {
    const slideType = schema.slide_types?.[String(slide.type)];
    assert.ok(slideType, `"${String(slide.type)}" is not a slide type`);
    assert.deepEqual(filledSlots(slide), [...slideType.slots].sort(), String(slide.type));
  }

  // Each photo brief starts with a photo kind, and two slides in a row never have the same kind.
  const kinds = originalCopy.slides.filter((s) => s.art).map((s) => String(s.art).split(":")[0]);
  for (const kind of kinds) assert.ok(["portrait", "scene", "symbol"].includes(kind ?? ""), kind);
  kinds.slice(1).forEach((kind, i) => assert.notEqual(kind, kinds[i], `photos ${i + 1} and ${i + 2}`));
});

test("Riso Zine fills each slide type with copy and leaves no placeholder", () => {
  const { schema, html, originalCopy } = compile({ handle: "@yourname", website: "https://yourname.com/" });
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, "the template loads nothing from the network");

  const written = generateMockContent(
    "I waited three years for the right camera. A friend with a phone made 200 short films. Start before you feel ready.",
    schema,
    0,
  );
  const checked = validateResponse(written.raw, schema, null);
  const sheet: SlideContent = { slide_index: 1, type: "contact_sheet", count: "5", headline: "Habits of people who finish things" };
  const slides = [sheet, ...originalCopy.slides, ...checked.slides];
  const seen = new Set<string>();
  for (const slide of slides) {
    const filled = injectSlide(html, schema, slide, 7);
    assert.ok(!PLACEHOLDER.test(filled), `${String(slide.type)} leaves a placeholder`);
    assert.ok(filled.includes(`data-type="${String(slide.type)}"`));
    seen.add(String(slide.type));
  }
  assert.deepEqual([...seen].sort(), [...SLIDE_TYPES].sort(), "the test covers every slide type");

  // Each photo prints on two plates, but only the key plate names the image slot.
  assert.equal(html.match(/src="\{\{art\}\}"/g)?.length, 6, "three photo layouts with two plates each");
  assert.equal(html.match(/data-image-slot="art"/g)?.length, 3, "one image slot for each photo layout");
});

test("a Riso photo asks for the light of a halftone, and a Revibe photo does not change", async () => {
  const { schema } = compile();
  const look = schema.visuals?.look;
  assert.ok(look);
  const riso = await photoPrompt("scene: a man films a street musician on a sunny pavement", look);
  assert.match(riso, /Create one photograph for a social carousel slide: people in one clear moment/);
  assert.match(riso, /Light and print of every photo of the style[^\n]*:\nThe zine prints this photo in two inks/);

  // Revibe Photo sets no look, so its photo prompt has no look block.
  const revibeInput = parseBrandDirectionInput({ direction_id: "revibe", brand_name: "Your Name", editions: ["photo_flyer"] });
  const [revibePhoto] = compileRevibeDirection(revibeInput, (_edition, suffix) => `your-name-${suffix}`);
  assert.equal(revibePhoto?.schema.visuals?.mode, "photo");
  assert.equal(revibePhoto?.schema.visuals?.look, undefined);
  assert.doesNotMatch(await photoPrompt("scene: a quiet street"), /Light and print of every photo/);
});
