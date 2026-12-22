/**
 * The Comic Strip theme: each slide is a comic page with panels, captions and speech bubbles.
 * The tests compile the theme offline, fill it with copy, read the prompts of the comic
 * drawings, and check the price of a Comic Strip carousel.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { PNG } from "pngjs";
import { CREDIT_RATES, carouselCreditCost, slideImageCreditCost } from "../src/credits/rates.js";
import { COMIC_INK_SETS, compileComicStripDirection } from "../src/directions/comicStrip.js";
import { themePreviewUrls } from "../src/directions/previews.js";
import { listDirections, parseBrandDirectionInput } from "../src/directions/registry.js";
import { validateResponse } from "../src/llm/validate.js";
import { injectSlide } from "../src/templates/inject.js";
import { TOOLS } from "../src/tools/registry.js";
import { generateMockContent } from "../src/tools/write_slides/mock.js";
import type { SlideContent } from "../src/types.js";

const SLIDE_TYPES = ["cover", "panel_grid", "panel", "big_quote", "three_panels", "sound_effect", "next_issue"];
const LEAD = "the lead, a young man with round glasses, a red beanie and a green bomber jacket";
const PLACEHOLDER = /\{\{\s*\w+\s*\}\}/;

function compile(fields: Record<string, unknown> = {}) {
  const input = parseBrandDirectionInput({ direction_id: "comic_strip", brand_name: "Your Name", ...fields });
  const [bundle] = compileComicStripDirection(input, (_edition, suffix) => `your-name-${suffix}`);
  assert.ok(bundle);
  return bundle;
}

/** The slots that a slide fills: its keys without the type, the index and the art briefs of a sample. */
function filledSlots(slide: Record<string, unknown>): string[] {
  return Object.keys(slide)
    .filter((key) => key !== "type" && key !== "slide_index" && !key.endsWith("_brief"))
    .sort();
}

async function drawingPrompt(visualBrief: string, look?: string): Promise<string> {
  const out = await TOOLS.generate_slide_art({ kind: "slide_art", mode: "comic_ink", visualBrief, look, mock: true });
  assert.ok(out.ok, JSON.stringify(out.ok ? "" : out.error));
  return out.prompt;
}

test("Comic Strip is a premium theme with one style of AI comic drawings, at the price of a 3D carousel", () => {
  const theme = listDirections().find((d) => d.id === "comic_strip");
  assert.ok(theme);
  assert.equal(theme.tier, "premium");
  assert.equal(theme.usesImages, true);
  // The theme draws its own page, so the form hides the texture and corner options.
  assert.equal(theme.surfaceOptions, false);
  assert.deepEqual(
    theme.editions.map((e) => [e.key, e.tokenTier, e.credits]),
    [["comic_strip", "premium", 6]],
  );

  const { schema } = compile();
  assert.equal(schema.direction, "comic_strip");
  assert.equal(schema.visuals?.mode, "comic_ink");
  assert.deepEqual(Object.keys(schema.slide_types ?? {}), SLIDE_TYPES);
  assert.equal(schema.slide_types?.panel_grid?.first_only, true);
  for (const frame of ["frame_1", "frame_2", "frame_3", "frame_4"]) {
    assert.equal(schema.slots[frame]?.collage, true, frame);
  }

  // A comic drawing is a cutout, so it costs the same as a 3D or a 2D picture.
  assert.deepEqual(carouselCreditCost({ slot_schema: schema }), {
    action: "premium_carousel",
    credits: CREDIT_RATES.premium_carousel,
  });
  assert.deepEqual(slideImageCreditCost("comic_ink"), { action: "slide_image", credits: CREDIT_RATES.slide_image });
});

test("each ink set sets the colours of every drawing and of the page, and the brand's colours change the page and the bursts", () => {
  for (const inks of COMIC_INK_SETS) {
    const bundle = compile({ palette_preset_id: inks.id });
    assert.equal(bundle.schema.visuals?.look, inks.colouring, inks.id);
    const [swatch] = bundle.palette;
    assert.ok(swatch);
    assert.equal(swatch.ground, inks.grounds[0]);
    assert.equal(swatch.accent, inks.grounds[2]);
    assert.ok(bundle.html.includes(`--panel-0:${inks.panels[0]}`), inks.id);
    assert.ok(bundle.html.includes(`--dots:${inks.dots}`), inks.id);
  }

  const own = compile({ colors: ["#2255CC", "#00A86B"] });
  assert.equal(own.palette[0]?.ground, "#2255CC");
  assert.equal(own.palette[0]?.accent, "#00A86B");
  // The dots of a page in the brand's own colour are a darker tone of that colour.
  assert.ok(own.html.includes("--dots:color-mix(in srgb,var(--page) 74%,#000)"));
});

test("the Comic Strip sample carousel and the first copy fill every box of each slide type", () => {
  const theme = listDirections().find((d) => d.id === "comic_strip");
  assert.ok(theme);
  const urls = (themePreviewUrls(theme).comic_strip ?? []).map((url) => url.replace(/\?v=\d+$/, ""));
  assert.equal(urls.length, 6, "Comic Strip should ship 6 sample slides. Run npm run theme-previews.");
  assert.deepEqual(urls, urls.map((_, i) => `/themes/comic_strip/comic_strip/${i + 1}.webp`));

  const { schema, originalCopy } = compile();
  const sample = JSON.parse(
    fs.readFileSync(path.resolve("scripts", "fixtures", "theme-previews", "comic_strip", "sample.json"), "utf8"),
  ) as { editions: { comic_strip: Array<Record<string, string>> } };
  const slides: Array<Record<string, unknown>> = [...sample.editions.comic_strip, ...originalCopy.slides];
  for (const slide of slides) {
    const slideType = schema.slide_types?.[String(slide.type)];
    assert.ok(slideType, `"${String(slide.type)}" is not a slide type`);
    assert.deepEqual(filledSlots(slide), [...slideType.slots].sort(), String(slide.type));
  }

  // The lead has the same words in each brief that shows them, so the drawings show one person.
  const leadBriefs = originalCopy.slides.map((s) => String(s.art ?? "")).filter((b) => b.includes("the lead"));
  assert.ok(leadBriefs.length >= 3);
  for (const brief of leadBriefs) assert.ok(brief.includes(LEAD), brief);
  // Two slides in a row never have the same kind of drawing.
  const kinds = originalCopy.slides.filter((s) => s.art).map((s) => String(s.art).split(":")[0]);
  kinds.slice(1).forEach((kind, i) => assert.notEqual(kind, kinds[i], `drawings ${i + 1} and ${i + 2}`));
});

test("Comic Strip fills each slide type with copy and leaves no placeholder", () => {
  const { schema, html, originalCopy } = compile({ handle: "@yourname", website: "https://yourname.com/" });
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, "the template loads nothing from the network");

  const written = generateMockContent(
    "My slides put the room to sleep. A mentor told me to say the point first and then earn it with one story. Now people lean in.",
    schema,
    0,
  );
  const checked = validateResponse(written.raw, schema, null);
  const grid: SlideContent = { slide_index: 1, type: "panel_grid", count: "5", headline: "Habits of speakers people remember" };
  const slides = [grid, ...originalCopy.slides, ...checked.slides];
  const seen = new Set<string>();
  for (const slide of slides) {
    const filled = injectSlide(html, schema, slide, 7);
    assert.ok(!PLACEHOLDER.test(filled), `${String(slide.type)} leaves a placeholder`);
    assert.ok(filled.includes(`data-type="${String(slide.type)}"`));
    seen.add(String(slide.type));
  }
  assert.deepEqual([...seen].sort(), [...SLIDE_TYPES].sort(), "the test covers every slide type");
});

test("a comic drawing gets the prompt of its kind in comic ink, with the ink set added", async () => {
  const look = "Bright Sunday-paper colours with big Ben-Day dots.";
  const scene = await drawingPrompt(`scene: ${LEAD}, stands at a lectern`, look);
  assert.match(scene, /isolated comic-book ink scene cutout/);
  assert.match(scene, /Comic-book ink drawing in the style of a printed comic/);
  assert.match(scene, /\nthe lead, a young man/);
  assert.doesNotMatch(scene, /scene: the lead/);
  assert.match(scene, /Colours and print of the whole comic[^\n]*:\nBright Sunday-paper colours/);
  assert.doesNotMatch(scene, /Stylized 3D studio vinyl|Flat 2D editorial spot illustration/);

  assert.match(await drawingPrompt("portrait: an older woman raises one finger"), /isolated comic-book ink head-and-shoulders portrait/);
  // A symbol uses the flat object prompt in the comic style, and a mascot label becomes a symbol.
  for (const brief of ["symbol: a slide clicker", "mascot: a loaf waves"]) {
    const prompt = await drawingPrompt(brief);
    assert.match(prompt, /isolated flat 2D illustration of a visual metaphor/, brief);
    assert.match(prompt, /Comic-book ink drawing/, brief);
  }
  assert.doesNotMatch(await drawingPrompt("scene: a quiet stage"), /Colours and print of the whole comic/, "no look, no look block");
});

test("a comic drawing comes back as a cutout, as a 2D picture does", async () => {
  const out = await TOOLS.generate_slide_art({ kind: "slide_art", mode: "comic_ink", visualBrief: "scene: a stage", mock: true });
  assert.ok(out.ok);
  assert.equal(PNG.sync.read(out.imageBuffer).data[3], 0, "the corner of a cutout is see-through");
});
