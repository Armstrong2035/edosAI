/**
 * The Scrapbook theme: taped photos, titles on torn paper strips and hand-written notes. The
 * tests compile the theme offline, fill it with copy, read the prompt of a photo, and check the
 * price, the contrast of the colours and the boxes of the strips with each font pairing.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CREDIT_RATES, carouselCreditCost } from "../src/credits/rates.js";
import { contrastRatio, solveAccentOnGround } from "../src/directions/contrast.js";
import { themePreviewUrls } from "../src/directions/previews.js";
import { listDirections, parseBrandDirectionInput } from "../src/directions/registry.js";
import { SCRAPBOOK_FONT_PAIRINGS, SCRAPBOOK_PAPERS, compileScrapbookDirection } from "../src/directions/scrapbook.js";
import { validateResponse } from "../src/llm/validate.js";
import { injectSlide } from "../src/templates/inject.js";
import { TOOLS } from "../src/tools/registry.js";
import { generateMockContent } from "../src/tools/write_slides/mock.js";
import type { SlideContent } from "../src/types.js";

const SLIDE_TYPES = ["cover", "collage", "taped_photo", "notes_page", "quote", "checklist", "statement", "back_cover"];
const PLACEHOLDER = /\{\{\s*\w+\s*\}\}/;
/** The contrast that the text of a theme must reach on its ground (see src/directions/contrast.ts). */
const MIN_TEXT_CONTRAST = 4.5;
/** The marker draws lines and big text only, and WCAG asks 3:1 for those. */
const MIN_MARKER_CONTRAST = 3;

function compile(fields: Record<string, unknown> = {}) {
  const input = parseBrandDirectionInput({ direction_id: "scrapbook", brand_name: "Your Name", ...fields });
  const [bundle] = compileScrapbookDirection(input, (_edition, suffix) => `your-name-${suffix}`);
  assert.ok(bundle);
  return bundle;
}

/** The value of a CSS variable on :root of a compiled template. */
function cssVar(html: string, name: string): string {
  const value = html.match(new RegExp(`--${name}:(#[0-9A-Fa-f]{6});`))?.[1];
  assert.ok(value, `--${name} is missing`);
  return value;
}

/** The slots that a slide fills: its keys without the type, the index and the art briefs of a sample. */
function filledSlots(slide: Record<string, unknown>): string[] {
  return Object.keys(slide)
    .filter((key) => key !== "type" && key !== "slide_index" && !key.endsWith("_brief"))
    .sort();
}

test("Scrapbook is a premium theme of AI photos, at the price of a photo carousel", () => {
  const theme = listDirections().find((d) => d.id === "scrapbook");
  assert.ok(theme);
  assert.equal(theme.tier, "premium");
  assert.equal(theme.usesImages, true);
  // The theme draws its own paper, so the form hides the texture and corner options.
  assert.equal(theme.surfaceOptions, false);
  assert.deepEqual(
    theme.editions.map((e) => [e.key, e.tokenTier, e.credits]),
    [["scrapbook", "premium", CREDIT_RATES.photo_carousel]],
  );

  const { schema } = compile({ palette_preset_id: "black_album" });
  assert.equal(schema.direction, "scrapbook");
  assert.equal(schema.visuals?.mode, "photo");
  assert.match(schema.visuals?.look ?? "", /on-camera flash/);
  assert.deepEqual(Object.keys(schema.slide_types ?? {}), SLIDE_TYPES);
  assert.equal(schema.slide_types?.collage?.first_only, true);
  for (const frame of ["frame_1", "frame_2", "frame_3", "frame_4"]) {
    assert.equal(schema.slots[frame]?.collage, true, frame);
  }
  assert.deepEqual(carouselCreditCost({ slot_schema: schema }), {
    action: "photo_carousel",
    credits: CREDIT_RATES.photo_carousel,
  });
});

test("the notes, the strips, the label and the sticky note read on each paper", () => {
  for (const paper of SCRAPBOOK_PAPERS) {
    const { palette, html } = compile({ palette_preset_id: paper.id });
    const [swatch] = palette;
    assert.ok(swatch);
    assert.equal(swatch.ground, paper.grounds[0], paper.id);
    assert.ok(contrastRatio(swatch.ink, swatch.ground) >= MIN_TEXT_CONTRAST, `${paper.id}: the hand notes must read on the paper`);
    assert.ok(contrastRatio(swatch.card_ink, swatch.card_bg) >= MIN_TEXT_CONTRAST, `${paper.id}: the title must read on its strip`);
    assert.ok(contrastRatio(swatch.accent, swatch.ground) >= MIN_MARKER_CONTRAST, `${paper.id}: the marker must show on the paper`);
    assert.ok(contrastRatio(cssVar(html, "label-ink"), cssVar(html, "label")) >= MIN_TEXT_CONTRAST, `${paper.id}: the label`);
    assert.ok(contrastRatio(cssVar(html, "tape-ink"), cssVar(html, "tape")) >= MIN_TEXT_CONTRAST, `${paper.id}: the sticky note`);
  }

  // A light yellow marker on kraft cannot reach the contrast as a lighter colour, so it gets darker.
  const own = compile({ palette_preset_id: "kraft", colors: ["#FFE14D", "#111111"] });
  const [swatch] = own.palette;
  assert.ok(swatch);
  assert.ok(contrastRatio(swatch.accent, swatch.ground) >= MIN_MARKER_CONTRAST);
  assert.equal(cssVar(own.html, "tape"), "#111111");
  assert.equal(cssVar(own.html, "tape-ink"), "#FFFFFF");
});

test("an accent on a mid-tone ground goes the other way when one way cannot reach the contrast", () => {
  const kraft = "#C9AC84";
  const solved = solveAccentOnGround("#FFE14D", kraft);
  assert.ok(contrastRatio(solved, kraft) >= 4.5, solved);
  // On a clear ground the old way still works, so the result does not change.
  assert.equal(solveAccentOnGround("#FFE14D", "#111111"), "#FFE14D");
});

test("the Scrapbook sample carousel and the first copy fill every box of each slide type", () => {
  const theme = listDirections().find((d) => d.id === "scrapbook");
  assert.ok(theme);
  const urls = (themePreviewUrls(theme).scrapbook ?? []).map((url) => url.replace(/\?v=\d+$/, ""));
  assert.equal(urls.length, 6, "Scrapbook should ship 6 sample slides. Run npm run theme-previews.");
  assert.deepEqual(urls, urls.map((_, i) => `/themes/scrapbook/scrapbook/${i + 1}.webp`));

  const { schema, originalCopy } = compile();
  const sample = JSON.parse(
    fs.readFileSync(path.resolve("scripts", "fixtures", "theme-previews", "scrapbook", "sample.json"), "utf8"),
  ) as { editions: { scrapbook: Array<Record<string, string>> } };
  const slides: Array<Record<string, unknown>> = [...sample.editions.scrapbook, ...originalCopy.slides];
  for (const slide of slides) {
    const slideType = schema.slide_types?.[String(slide.type)];
    assert.ok(slideType, `"${String(slide.type)}" is not a slide type`);
    assert.deepEqual(filledSlots(slide), [...slideType.slots].sort(), String(slide.type));
  }

  // Each photo brief starts with a photo kind, and two photos in a row never have the same kind.
  const briefs = originalCopy.slides.filter((s) => s.art).map((s) => String(s.art));
  for (const brief of briefs) assert.match(brief, /^(portrait|scene|symbol): /);
  const kinds = briefs.map((brief) => brief.split(":")[0]);
  kinds.slice(1).forEach((kind, i) => assert.notEqual(kind, kinds[i], `photos ${i + 1} and ${i + 2}`));
});

test("Scrapbook fills each slide type with copy and leaves no placeholder", () => {
  const { schema, html, originalCopy } = compile({ handle: "@yourname", website: "https://yourname.com/" });
  assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, "the template loads nothing from the network");

  const written = generateMockContent(
    "You forget most of what you hear. Write one page by hand after each talk. Read it again on Sunday.",
    schema,
    0,
  );
  const checked = validateResponse(written.raw, schema, null);
  const collage: SlideContent = { slide_index: 1, type: "collage", headline: "5 notes from one talk", note: "My favourite is number 3" };
  const slides = [collage, ...originalCopy.slides, ...checked.slides];
  const seen = new Set<string>();
  for (const slide of slides) {
    const filled = injectSlide(html, schema, slide, 8);
    assert.ok(!PLACEHOLDER.test(filled), `${String(slide.type)} leaves a placeholder`);
    assert.ok(filled.includes(`data-type="${String(slide.type)}"`));
    seen.add(String(slide.type));
  }
  assert.deepEqual([...seen].sort(), [...SLIDE_TYPES].sort(), "the test covers every slide type");

  // The cover, the taped photo and the quote each show the photo of the slide.
  assert.equal(html.match(/data-image-slot="art"/g)?.length, 3);
});

test("each font pairing keeps the boxes of the strips at the same height", () => {
  const stripBoxes = (fontPairingId: string) => {
    const { html } = compile({ font_pairing_id: fontPairingId });
    return [...html.matchAll(/class="fit fit--strip" [^>]*data-slot="(\w+)"[^>]*style="[^"]*height:(\d+)px/g)].map((m) => `${m[1]} ${m[2]}`);
  };
  const base = stripBoxes(SCRAPBOOK_FONT_PAIRINGS[0]!.id);
  assert.ok(base.length >= 6, "each title on strips has a box");
  for (const pairing of SCRAPBOOK_FONT_PAIRINGS.slice(1)) {
    const boxes = stripBoxes(pairing.id);
    assert.equal(boxes.length, base.length, pairing.id);
    boxes.forEach((box, i) => {
      const [slot, height] = box.split(" ");
      const [baseSlot, baseHeight] = base[i]!.split(" ");
      assert.equal(slot, baseSlot);
      // A size in whole pixels can change the height by a few pixels.
      assert.ok(Math.abs(Number(height) - Number(baseHeight)) <= 6, `${pairing.id} ${slot}: ${height} and ${baseHeight}`);
    });
  }
});

test("a Scrapbook photo gets the light of its paper in its prompt", async () => {
  const { schema } = compile({ palette_preset_id: "navy_card" });
  const look = schema.visuals?.look;
  assert.ok(look);
  const out = await TOOLS.generate_slide_art({
    kind: "slide_art",
    mode: "photo",
    visualBrief: "scene: a man on a morning train scrolls through his phone",
    look,
    mock: true,
  });
  assert.ok(out.ok, JSON.stringify(out.ok ? "" : out.error));
  assert.ok(out.prompt.includes(look), "the prompt holds the light of the paper");
  assert.match(schema.slots.art?.guidance ?? "", /^Start with one kind, a colon/);
});
