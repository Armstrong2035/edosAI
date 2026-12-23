/**
 * The Swiss Design theme: a strict grid, big flush-left type, one colour, and bar charts that
 * code draws from the numbers of the writer. The tests compile the theme offline, fill it with
 * copy, and check the price, the chart data, the chart drawing, the checks of the writer's reply
 * and the contrast of the colours.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CREDIT_RATES, carouselCreditCost, isPremiumImageTemplate } from "../src/credits/rates.js";
import { contrastRatio } from "../src/directions/contrast.js";
import { themePreviewUrls } from "../src/directions/previews.js";
import { listDirections, parseBrandDirectionInput } from "../src/directions/registry.js";
import { SWISS_FONT_PAIRINGS, SWISS_PALETTES, compileSwissDirection } from "../src/directions/swiss.js";
import { SchemaViolation } from "../src/llm/json.js";
import { validateResponse } from "../src/llm/validate.js";
import { CHART_HEIGHT, CHART_WIDTH, parseChartData, readChartValue, renderChartSvg } from "../src/templates/chart.js";
import { injectSlide, nextShapeId, redrawCodeArtBrief } from "../src/templates/inject.js";
import { generateMockContent } from "../src/tools/write_slides/mock.js";
import { isCodeArtMode } from "../src/types.js";

const SLIDE_TYPES = ["cover", "point", "stat", "chart", "steps", "versus", "quote", "back_cover"];
const PLACEHOLDER = /\{\{\s*\w+\s*\}\}/;
/** The contrast that the text of a theme must reach on its ground (see src/directions/contrast.ts). */
const MIN_TEXT_CONTRAST = 4.5;
/** The one colour draws shapes, bars and big type only, and WCAG asks 3:1 for those. */
const MIN_ACCENT_CONTRAST = 3;

function compile(fields: Record<string, unknown> = {}) {
  const input = parseBrandDirectionInput({ direction_id: "swiss", brand_name: "Your Name", ...fields });
  const [bundle] = compileSwissDirection(input, (_edition, suffix) => `your-name-${suffix}`);
  assert.ok(bundle);
  return bundle;
}

/** The slots that a slide fills: its keys without the type and the index. */
function filledSlots(slide: Record<string, unknown>): string[] {
  return Object.keys(slide)
    .filter((key) => key !== "type" && key !== "slide_index")
    .sort();
}

test("Swiss Design is a standard theme: code draws its charts, so it costs no credits", () => {
  const theme = listDirections().find((d) => d.id === "swiss");
  assert.ok(theme);
  assert.equal(theme.tier, "standard");
  assert.equal(theme.usesImages, false);
  // The theme draws its own grid and rules, so the form hides the texture and corner options.
  assert.equal(theme.surfaceOptions, false);
  assert.deepEqual(
    theme.editions.map((e) => [e.key, e.tokenTier, e.credits ?? 0]),
    [["swiss", "standard", 0]],
  );

  const { schema } = compile();
  assert.equal(schema.direction, "swiss");
  assert.equal(schema.visuals?.mode, "chart");
  assert.ok(isCodeArtMode(schema.visuals?.mode));
  assert.deepEqual(Object.keys(schema.slide_types ?? {}), SLIDE_TYPES);
  assert.equal(isPremiumImageTemplate({ slot_schema: schema }), false);
  assert.deepEqual(carouselCreditCost({ slot_schema: schema }), {
    action: "standard_carousel",
    credits: CREDIT_RATES.standard_carousel,
  });
  // The numbers of a chart and of a stat must come from the input text, so the run checks them.
  assert.equal(schema.slots.chart?.figures, true);
  assert.equal(schema.slots.figure?.figures, true);
  assert.match(schema.slots.chart?.guidance ?? "", /Never invent, estimate or round a number/);
});

test("the chart data reads a label and a value for each bar, with a unit and a scale", () => {
  const parsed = parseChartData("Mon = 1,000 | Tue = 720 | Wed = 420*");
  assert.ok(parsed.ok);
  assert.deepEqual(
    parsed.bars.map((b) => [b.label, b.valueText, b.value, b.accent]),
    [
      ["Mon", "1,000", 1000, false],
      ["Tue", "720", 720, false],
      ["Wed", "420", 420, true],
    ],
  );

  // With no star, the tallest bar gets the colour. A label can hold a colon.
  const times = parseChartData("9:00 = 40\n10:00 = 55");
  assert.ok(times.ok);
  assert.deepEqual(times.bars.map((b) => b.accent), [false, true]);

  assert.deepEqual(readChartValue("$4.5k"), { value: 4500, unit: "$" });
  assert.deepEqual(readChartValue("72%"), { value: 72, unit: "%" });
  assert.deepEqual(readChartValue("20 min"), { value: 20, unit: "min" }, "the m of min is not a million");
  assert.deepEqual(readChartValue("1.5 bn"), { value: 1.5e9, unit: "" });
  assert.equal(readChartValue("lots"), null);
});

test("the chart data refuses what code cannot draw honestly", () => {
  const error = (brief: string) => {
    const parsed = parseChartData(brief);
    assert.ok(!parsed.ok, brief);
    return parsed.error;
  };
  assert.match(error("Mon = 1,000"), /needs 2 to 6/);
  assert.match(error("a = 1 | b = 2 | c = 3 | d = 4 | e = 5 | f = 6 | g = 7"), /has 7 bars/);
  assert.match(error("Mon 1,000 | Tue 720"), /no label or no number/);
  assert.match(error("Cram = 4 h | Drip = 20 min"), /different units/, "4 h against 20 min would draw a lie");
  assert.match(error("Before = -5 | After = 10"), /below zero/);
  assert.match(error("Before = 0 | After = 0"), /every bar of the chart is zero/);
  assert.match(error("A very long label here = 5 | B = 6"), /longer than 14 characters/);
});

test("the chart stands on the six columns of the grid, in the ink and the one colour", () => {
  const swatch = { ground: "#F4F3EF", ink: "#111111", card_bg: "#E3241B", card_ink: "#FFFFFF", accent: "#E3241B" };
  const six = parseChartData("Mon = 1,000 | Tue = 720 | Wed = 420 | Thu = 260 | Fri = 150 | Sat = 90");
  assert.ok(six.ok);
  const svg = renderChartSvg(six.bars, swatch);
  assert.match(svg, new RegExp(`width="${CHART_WIDTH}" height="${CHART_HEIGHT}"`));
  const bars = [...svg.matchAll(/<rect x="(\d+)" y="\d+" width="(\d+)" height="(\d+)" fill="(#\w+)"\/>/g)].slice(1);
  assert.deepEqual(bars.map((m) => Number(m[1])), [0, 160, 320, 480, 640, 800], "one bar in each column");
  assert.ok(bars.every((m) => m[2] === "136"));
  assert.deepEqual(bars.map((m) => m[4]), ["#E3241B", "#111111", "#111111", "#111111", "#111111", "#111111"]);
  const heights = bars.map((m) => Number(m[3]));
  assert.ok(Math.abs(heights[1]! / heights[0]! - 0.72) < 0.01, "a bar is as tall as its value");
  // An SVG in an image cannot use the fonts of the page, so the chart carries its own Inter.
  assert.match(svg, /@font-face\{font-family:"Edos Chart";font-weight:700;src:url\(data:font\/woff2;base64,/);

  // Three bars span two columns each. A label is text, so it is escaped.
  const three = parseChartData("A & B = 1 | C = 2 | D = 3");
  assert.ok(three.ok);
  const wide = renderChartSvg(three.bars, swatch);
  assert.deepEqual([...wide.matchAll(/<rect x="(\d+)" y="\d+" width="(\d+)"/g)].slice(1).map((m) => [Number(m[1]), Number(m[2])]), [
    [0, 296],
    [320, 296],
    [640, 296],
  ]);
  assert.match(wide, /A &#38; B/);
});

test("the writer's reply must hold chart data that code can draw, and a redraw checks a new brief", () => {
  const { schema } = compile();
  const reply = (chart: string) => ({
    slide_count: 4,
    slides: [
      { type: "cover", label: "Growth", headline: "Post less.", lead: "A talk in four slides." },
      { type: "chart", label: "Reach", headline: "Each post steals.", caption: "Reach per day.", chart },
      { type: "point", label: "Why", headline: "The feed is full.", body: "Each post pushes the last one down." },
      { type: "back_cover", label: "Next", headline: "Say more.", offer: "Pick three ideas.", action_tag: "yourname.com", source: "a talk" },
    ],
  });
  assert.doesNotThrow(() => validateResponse(reply("Mon = 1,000 | Tue = 720"), schema, null));
  assert.throws(() => validateResponse(reply("a chart of the reach that falls"), schema, null), (err: unknown) => {
    assert.ok(err instanceof SchemaViolation);
    assert.match(err.message, /slide 2 slot "chart": the chart has 1 bars/);
    return true;
  });

  assert.deepEqual(redrawCodeArtBrief("chart", "Mon = 1 | Tue = 2", " Mon = 3 | Tue = 4 "), { ok: true, brief: "Mon = 3 | Tue = 4" });
  assert.deepEqual(redrawCodeArtBrief("chart", "Mon = 1 | Tue = 2"), { ok: true, brief: "Mon = 1 | Tue = 2" });
  assert.ok(!redrawCodeArtBrief("chart", "Mon = 1 | Tue = 2", "more").ok);
  // A shape still moves on to the next shape, as it did before charts.
  assert.deepEqual(redrawCodeArtBrief("shape_object", "calendar"), { ok: true, brief: nextShapeId("calendar") });
});

test("the type, the one colour and the back cover read on each set of colours", () => {
  for (const preset of SWISS_PALETTES) {
    const [swatch] = compile({ palette_preset_id: preset.id }).palette;
    assert.ok(swatch);
    assert.equal(swatch.ground, preset.grounds[0], preset.id);
    assert.ok(contrastRatio(swatch.ink, swatch.ground) >= MIN_TEXT_CONTRAST, `${preset.id}: the type must read on the ground`);
    assert.ok(contrastRatio(swatch.accent, swatch.ground) >= MIN_ACCENT_CONTRAST, `${preset.id}: the one colour must show`);
    assert.ok(contrastRatio(swatch.card_ink, swatch.card_bg) >= MIN_TEXT_CONTRAST, `${preset.id}: the back cover`);
  }

  // An own dark ground gets white type. A light yellow cannot show on white paper, so it gets darker.
  const [dark] = compile({ colors: ["#0B1F3A", "#E3241B"] }).palette;
  assert.ok(dark);
  assert.equal(dark.ink, "#FFFFFF");
  const [light] = compile({ colors: ["#FFFFFF", "#FFE14D"] }).palette;
  assert.ok(light);
  assert.ok(contrastRatio(light.accent, light.ground) >= MIN_ACCENT_CONTRAST);
});

test("the Swiss sample carousel and the first copy fill every box of each slide type", () => {
  const theme = listDirections().find((d) => d.id === "swiss");
  assert.ok(theme);
  const urls = (themePreviewUrls(theme).swiss ?? []).map((url) => url.replace(/\?v=\d+$/, ""));
  assert.equal(urls.length, 6, "Swiss Design should ship 6 sample slides. Run npm run theme-previews.");
  assert.deepEqual(urls, urls.map((_, i) => `/themes/swiss/swiss/${i + 1}.webp`));

  const { schema, originalCopy } = compile();
  const sample = JSON.parse(
    fs.readFileSync(path.resolve("scripts", "fixtures", "theme-previews", "swiss", "sample.json"), "utf8"),
  ) as { editions: { swiss: Array<Record<string, string>> } };
  const slides: Array<Record<string, unknown>> = [...sample.editions.swiss, ...originalCopy.slides];
  for (const slide of slides) {
    const slideType = schema.slide_types?.[String(slide.type)];
    assert.ok(slideType, `"${String(slide.type)}" is not a slide type`);
    assert.deepEqual(filledSlots(slide), [...slideType.slots].sort(), String(slide.type));
    if (typeof slide.chart === "string") assert.ok(parseChartData(slide.chart).ok, slide.chart);
  }
});

test("Swiss Design fills each slide type with copy and leaves no placeholder, with each font pairing", () => {
  for (const pairing of SWISS_FONT_PAIRINGS) {
    const { schema, html, originalCopy } = compile({ font_pairing_id: pairing.id, handle: "@yourname", website: "https://yourname.com/" });
    assert.doesNotMatch(html, /https?:\/\/(?!www\.w3\.org)/, "the template loads nothing from the network");

    // The offline writer draws sample charts, and its reply passes the checks of a real reply.
    const written = generateMockContent(
      "Post three times a week, not seven. Each post steals reach from the last one. Ask people to save it.",
      schema,
      0,
    );
    const checked = validateResponse(written.raw, schema, null);
    const seen = new Set<string>();
    for (const slide of [...originalCopy.slides, ...checked.slides]) {
      const filled = injectSlide(html, schema, slide, 9);
      assert.ok(!PLACEHOLDER.test(filled), `${pairing.id} ${String(slide.type)} leaves a placeholder`);
      assert.ok(filled.includes(`data-type="${String(slide.type)}"`));
      if (slide.type === "chart") assert.match(filled, /class="chart" data-image-slot="chart" src="data:image\/svg\+xml;base64,/);
      seen.add(String(slide.type));
    }
    assert.deepEqual([...seen].sort(), [...SLIDE_TYPES].sort(), "the test covers every slide type");
    assert.equal(html.match(/data-image-slot="chart"/g)?.length, 1);
    for (const font of pairing.fonts) assert.ok(fs.existsSync(path.resolve("templates", "_fonts", path.basename(font.file))), font.file);
  }

  // A photo of the speaker fills the circle of the cover.
  const photo = "data:image/png;base64,iVBORw0KGgo=";
  assert.doesNotMatch(compile().html, /class="disc disc--photo"/);
  assert.match(compile({ cover_photo_data_uri: photo }).html, /<div class="disc disc--photo"><img src="data:image\/png;base64,iVBORw0KGgo=" alt=""><\/div>/);
});
