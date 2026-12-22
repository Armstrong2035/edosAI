/**
 * The Cinematic theme: each slide is a still from one film, with a subtitle and a title.
 * The tests compile the theme offline, fill it with copy, read the prompts of the film stills,
 * and check the price of a Cinematic carousel.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { PNG } from "pngjs";
import { CREDIT_RATES, carouselCreditCost, slideImageCreditCost } from "../src/credits/rates.js";
import { CINEMATIC_FILM_LOOKS, compileCinematicDirection } from "../src/directions/cinematic.js";
import { contrastRatio } from "../src/directions/contrast.js";
import { themePreviewUrls } from "../src/directions/previews.js";
import { listDirections, parseBrandDirectionInput } from "../src/directions/registry.js";
import { validateResponse } from "../src/llm/validate.js";
import { injectSlide } from "../src/templates/inject.js";
import { TOOLS } from "../src/tools/registry.js";
import { generateMockContent } from "../src/tools/write_slides/mock.js";
import type { SlideContent } from "../src/types.js";

const SLIDE_TYPES = [
  "opening_shot",
  "film_strip",
  "scene",
  "close_up",
  "split_screen",
  "takes",
  "intertitle",
  "end_credits",
];
const LEAD = "the lead, a woman in her thirties with short locs and a mustard cardigan";
const PLACEHOLDER = /\{\{\s*\w+\s*\}\}/;

function compile(fields: Record<string, unknown> = {}) {
  const input = parseBrandDirectionInput({ direction_id: "cinematic", brand_name: "Your Name", ...fields });
  const [bundle] = compileCinematicDirection(input, (_edition, suffix) => `your-name-${suffix}`);
  assert.ok(bundle);
  return bundle;
}

/** The slots that a slide fills: its keys without the type, the index and the art briefs of a sample. */
function filledSlots(slide: Record<string, unknown>): string[] {
  return Object.keys(slide)
    .filter((key) => key !== "type" && key !== "slide_index" && !key.endsWith("_brief"))
    .sort();
}

async function stillPrompt(visualBrief: string, look?: string): Promise<string> {
  const out = await TOOLS.generate_slide_art({ kind: "slide_art", mode: "film_still", visualBrief, look, mock: true });
  assert.ok(out.ok, JSON.stringify(out.ok ? "" : out.error));
  return out.prompt;
}

test("Cinematic is a premium theme with one style of AI film stills, at the price of a photo carousel", () => {
  const theme = listDirections().find((d) => d.id === "cinematic");
  assert.ok(theme);
  assert.equal(theme.tier, "premium");
  assert.equal(theme.usesImages, true);
  // A still fills the slide edge to edge, so the form hides the texture and corner options.
  assert.equal(theme.surfaceOptions, false);
  assert.deepEqual(
    theme.editions.map((e) => [e.key, e.tokenTier, e.credits]),
    [["cinematic", "premium", 10]],
  );

  const { schema } = compile();
  assert.equal(schema.direction, "cinematic");
  assert.equal(schema.visuals?.mode, "film_still");
  assert.deepEqual(Object.keys(schema.slide_types ?? {}), SLIDE_TYPES);
  assert.equal(schema.slide_types?.film_strip?.first_only, true);
  for (const frame of ["frame_1", "frame_2", "frame_3", "frame_4", "frame_5"]) {
    assert.equal(schema.slots[frame]?.collage, true, frame);
  }

  assert.deepEqual(carouselCreditCost({ slot_schema: schema }), { action: "photo_carousel", credits: CREDIT_RATES.photo_carousel });
  assert.deepEqual(slideImageCreditCost("film_still"), { action: "slide_photo", credits: CREDIT_RATES.slide_photo });
});

test("each film look sets the grade of every still, and the subtitles and the accent read on the bars", () => {
  for (const look of CINEMATIC_FILM_LOOKS) {
    const bundle = compile({ palette_preset_id: look.id });
    assert.equal(bundle.schema.visuals?.look, look.grade, look.id);
    assert.ok(bundle.html.includes(`--grain:${look.grain}`), look.id);
    const [swatch] = bundle.palette;
    assert.ok(swatch);
    assert.equal(swatch.ground, look.grounds[0]);
    assert.ok(contrastRatio(swatch.card_ink, swatch.ground) >= 4.5, `${look.id} subtitles`);
    assert.ok(contrastRatio(swatch.accent, swatch.ground) >= 4.5, `${look.id} accent`);
  }

  // The brand's own colours change the subtitles and the accent. A colour too dark for the bars gets lighter.
  const own = compile({ palette_preset_id: "noir", colors: ["#222633", "#1A1A1A"] }).palette[0];
  assert.ok(own);
  assert.notEqual(own.card_ink, "#FFFFFF");
  assert.ok(contrastRatio(own.card_ink, own.ground) >= 4.5);
  assert.ok(contrastRatio(own.accent, own.ground) >= 4.5);
});

test("the Cinematic sample carousel and the first copy fill every box of each slide type", () => {
  const theme = listDirections().find((d) => d.id === "cinematic");
  assert.ok(theme);
  const urls = (themePreviewUrls(theme).cinematic ?? []).map((url) => url.replace(/\?v=\d+$/, ""));
  assert.equal(urls.length, 6, "Cinematic should ship 6 sample slides. Run npm run theme-previews.");
  assert.deepEqual(urls, urls.map((_, i) => `/themes/cinematic/cinematic/${i + 1}.webp`));

  const { schema, originalCopy } = compile();
  const sample = JSON.parse(
    fs.readFileSync(path.resolve("scripts", "fixtures", "theme-previews", "cinematic", "sample.json"), "utf8"),
  ) as { editions: { cinematic: Array<Record<string, string>> } };
  const slides: Array<Record<string, unknown>> = [...sample.editions.cinematic, ...originalCopy.slides];
  for (const slide of slides) {
    const slideType = schema.slide_types?.[String(slide.type)];
    assert.ok(slideType, `"${String(slide.type)}" is not a slide type`);
    assert.deepEqual(filledSlots(slide), [...slideType.slots].sort(), String(slide.type));
  }

  // The lead has the same words in each brief that shows them, so the stills show one person.
  const leadBriefs = originalCopy.slides.flatMap((s) => [s.art, s.art_2]).filter((b) => String(b).includes("the lead"));
  assert.ok(leadBriefs.length >= 3);
  for (const brief of leadBriefs) assert.ok(String(brief).includes(LEAD), String(brief));
});

test("Cinematic fills each slide type with copy and leaves no placeholder", () => {
  const { schema, html, originalCopy } = compile({ handle: "@yourname", website: "https://yourname.com/" });
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, "the template loads nothing from the network");

  const written = generateMockContent(
    "I posted every day for a year and nothing changed. Then a coach told me that people see three posts a week. I wrote one clear idea each week, and people sent it to their friends.",
    schema,
    0,
  );
  const checked = validateResponse(written.raw, schema, null);
  const filmStrip: SlideContent = { slide_index: 1, type: "film_strip", count: "3", headline: "Three scenes that changed how I post." };
  const slides = [filmStrip, ...originalCopy.slides, ...checked.slides];
  const seen = new Set<string>();
  for (const slide of slides) {
    const filled = injectSlide(html, schema, slide, 7);
    assert.ok(!PLACEHOLDER.test(filled), `${String(slide.type)} leaves a placeholder`);
    assert.ok(filled.includes(`data-type="${String(slide.type)}"`));
    seen.add(String(slide.type));
  }
  assert.deepEqual([...seen].sort(), [...SLIDE_TYPES].sort(), "the test covers every slide type");
});

test("a film still gets the prompt of its shot, with the label removed and the film look added", async () => {
  const look = "A warm golden-hour grade, the look of 35mm colour film.";
  const wide = await stillPrompt(`scene: wide shot, ${LEAD}, sits alone on her bed at night`, look);
  assert.match(wide, /a wide or medium shot of one moment in the story/);
  assert.match(wide, /A frame from a feature film/);
  assert.match(wide, /Square frame/);
  assert.match(wide, /\nwide shot, the lead, a woman/);
  assert.doesNotMatch(wide, /scene: wide/);
  assert.match(wide, /Colour grade and film stock of the whole film[^\n]*:\nA warm golden-hour grade/);
  assert.doesNotMatch(wide, /Stylized 3D studio vinyl|Editorial documentary photograph/);

  assert.match(await stillPrompt("portrait: close-up, an older man leans across a cafe table"), /a close-up of the face and shoulders/);
  // A film has no diagram and no mascot, so those labels get an insert shot of one object.
  for (const brief of ["symbol: a thumb over a phone", "diagram: three blocks that climb", "mascot: a loaf waves"]) {
    assert.match(await stillPrompt(brief), /an insert shot, a close-up of one object/, brief);
  }
  assert.doesNotMatch(await stillPrompt("scene: a quiet office at night"), /Colour grade and film stock/, "no look, no look block");
});

test("a film still comes back as an opaque picture, as a photo does", async () => {
  const out = await TOOLS.generate_slide_art({ kind: "slide_art", mode: "film_still", visualBrief: "scene: a market", mock: true });
  assert.ok(out.ok);
  assert.equal(PNG.sync.read(out.imageBuffer).data[3], 255, "the corner of a still is not see-through");
});
