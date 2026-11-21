/**
 * Checks that the design-integrity layers actually reject bad content.
 *
 * The whole premise of this system is that output is trustworthy without a
 * human looking at it, which is only true if these layers really fire. Run:
 *
 *   npm run verify
 */
import fs from "node:fs";
import path from "node:path";
import { config } from "../src/config.js";
import { closeDb } from "../src/db/index.js";
import { getTemplateBySlug } from "../src/db/repo.js";
import { SchemaViolation, validateResponse } from "../src/llm/validate.js";
import { shutdownBrowser, withPage } from "../src/render/browser.js";
import { renderSlide } from "../src/render/renderer.js";
import {
  readTemplateHtml,
  syncTemplates,
  templateRecordFromDir,
  validateSchema,
} from "../src/templates/registry.js";
import { injectSlide } from "../src/templates/inject.js";
import { generateMockContent } from "../src/llm/mock.js";
import { buildUserPrompt } from "../src/llm/prompts.js";
import { followsArchetype, planTypes } from "../src/templates/archetype.js";
import type { SlotSchema, TemplateRecord } from "../src/types.js";

const OUT = path.join(config.storageDir, "_verify");
const TYPED_FIXTURE = path.join(config.root, "scripts", "fixtures", "typed-test-v1");
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;

function check(label: string, ok: boolean, detail = ""): void {
  if (!ok) failures += 1;
  console.log(`  ${ok ? "pass" : "FAIL"}  ${label.padEnd(54)} ${detail}`);
}

async function main(): Promise<void> {
  syncTemplates();
  const template = getTemplateBySlug("bold-quote-v1");
  if (!template) throw new Error("bold-quote-v1 template not found");
  const html = readTemplateHtml(template);
  const schema = template.slot_schema;

  console.log("\nAuto-fit and overflow");

  // Oversized but recoverable: the script should shrink it and still fit.
  const longHook =
    "Design consistency is not a review problem and treating it as one will not survive contact with real volume";
  const shrunk = await renderSlide(
    template,
    html,
    { slide_index: 1, hook: longHook },
    3,
    path.join(OUT, "shrunk.png"),
  );
  const hook = shrunk.measurements.find((m) => m.slot === "hook");
  check(
    "shrinks oversized text to fit",
    !!hook && hook.finalFontSize < hook.startFontSize && shrunk.overflow.offenders.length === 0,
    hook ? `${hook.startFontSize}px -> ${hook.finalFontSize}px` : "no measurement",
  );

  // Hopeless: must still be reported as an offender at the floor.
  const overflowing = await renderSlide(
    template,
    html,
    { slide_index: 2, body: "word ".repeat(400) },
    3,
    path.join(OUT, "overflow.png"),
  );
  const offender = overflowing.overflow.offenders[0];
  check(
    "catches overflow past the floor",
    overflowing.overflow.offenders.length === 1 && offender?.slot === "body",
    offender
      ? `floor ${offender.finalFontSize}px, suggests ${offender.suggestedCharTarget} chars`
      : "nothing reported",
  );

  // Content that comfortably fits must not be flagged.
  const clean = await renderSlide(
    template,
    html,
    { slide_index: 1, hook: "Short and safe" },
    3,
    path.join(OUT, "clean.png"),
  );
  check("leaves comfortable content alone", clean.overflow.offenders.length === 0);

  console.log("\nSchema validation");

  const bad: Array<[string, unknown]> = [
    ["slide_count out of range", { slide_count: 99, slides: [] }],
    [
      "missing required slot",
      {
        slide_count: 3,
        slides: [{ slide_index: 1 }, { slide_index: 2, body: "x" }, { slide_index: 3, cta: "y" }],
      },
    ],
    ["count / array mismatch", { slide_count: 3, slides: [{ slide_index: 1, hook: "a" }] }],
    ["not an object", "just a string"],
  ];

  for (const [label, payload] of bad) {
    let rejected = false;
    let message = "";
    try {
      validateResponse(payload, schema);
    } catch (err) {
      rejected = err instanceof SchemaViolation;
      message = (err as Error).message;
    }
    check(`rejects ${label}`, rejected, message.slice(0, 60));
  }

  let accepted = false;
  try {
    const result = validateResponse(
      {
        slide_count: 3,
        slides: [
          { slide_index: 1, hook: "a" },
          { slide_index: 2, body: "b" },
          { slide_index: 3, cta: "c" },
        ],
      },
      schema,
    );
    accepted = result.slide_count === 3 && result.slides.length === 3;
  } catch {
    accepted = false;
  }
  check("accepts a well-formed payload", accepted);

  console.log("\nInjection");

  // A slot outside its applies_to must not leak onto the wrong slide.
  const middle = injectSlide(
    html,
    schema,
    { slide_index: 2, hook: "SHOULD NOT APPEAR", body: "body copy" },
    3,
  );
  check("drops slots outside their applies_to", !middle.includes("SHOULD NOT APPEAR"));
  check("sets the slide role", middle.includes('data-role="middle"'));
  check("leaves no unresolved placeholders", !/\{\{\s*\w+\s*\}\}/.test(middle));

  const injected = injectSlide(
    html,
    schema,
    { slide_index: 1, hook: `<script>alert("x")</script>` },
    3,
  );
  check("escapes model output", !injected.includes("<script>alert"));
  check("leaves data-type empty on an untyped template", !/data-type="[^"]+"/.test(middle));

  await verifyTypedSlides(schema);
  await verifyEmbeddedFonts();
  verifyArchetypes(schema);

  console.log(
    failures === 0
      ? "\nAll validation layers behaving as specified.\n"
      : `\n${failures} check(s) failed.\n`,
  );
  if (failures > 0) process.exitCode = 1;
}

/** Expects `fn` to throw a SchemaViolation, and records the result. */
function expectViolation(label: string, fn: () => unknown): void {
  let rejected = false;
  let message = "";
  try {
    fn();
  } catch (err) {
    rejected = err instanceof SchemaViolation;
    message = (err as Error).message;
  }
  check(label, rejected, message.slice(0, 60));
}

/** Expects `fn` to throw any error, and records the result. */
function expectThrow(label: string, fn: () => unknown): void {
  let message = "";
  try {
    fn();
  } catch (err) {
    message = (err as Error).message;
  }
  check(label, message !== "", message.replace(/^templates\/[^:]+: /, "").slice(0, 60));
}

/**
 * Typed slides: the schema rules, the response rules, injection, and a real
 * render of the typed test fixture. `roleSchema` is an older template, used to
 * prove that a typed payload does not pass against it by accident.
 */
async function verifyTypedSlides(roleSchema: SlotSchema): Promise<void> {
  console.log("\nTyped slides");

  const template = templateRecordFromDir(TYPED_FIXTURE);
  const schema = template.slot_schema;
  const html = readTemplateHtml(template);

  const good = {
    slide_count: 3,
    slides: [
      { slide_index: 1, type: "cover", kicker: "Label", headline: "Cover headline" },
      { slide_index: 2, type: "point", headline: "Point headline", body: "Point body." },
      { slide_index: 3, type: "close", line: "Closing line" },
    ],
  };

  let accepted = false;
  try {
    const result = validateResponse(good, schema);
    accepted =
      result.slides.map((s) => s.type).join(",") === "cover,point,close" &&
      result.slides[1]?.body === "Point body.";
  } catch {
    accepted = false;
  }
  check("accepts a well-formed typed payload", accepted);

  const withSlide = (index: number, slide: Record<string, unknown>) => ({
    ...good,
    slides: good.slides.map((s, i) => (i === index ? slide : s)),
  });

  expectViolation("rejects an unknown slide type", () =>
    validateResponse(withSlide(1, { type: "sermon", headline: "x", body: "y" }), schema),
  );
  expectViolation("rejects a slide with no type", () =>
    validateResponse(withSlide(1, { headline: "x", body: "y" }), schema),
  );
  expectViolation("rejects a slot outside its type", () =>
    validateResponse(withSlide(2, { type: "close", line: "x", kicker: "y" }), schema),
  );
  expectViolation("rejects an unknown slot on a typed slide", () =>
    validateResponse(withSlide(2, { type: "close", line: "x", caption: "y" }), schema),
  );
  expectViolation("rejects a missing slot of the type", () =>
    validateResponse(withSlide(1, { type: "point", headline: "x" }), schema),
  );
  expectViolation("rejects an empty slot of the type", () =>
    validateResponse(withSlide(0, { type: "cover", kicker: " ", headline: "x" }), schema),
  );
  expectViolation("an older template ignores type and checks roles", () =>
    validateResponse(good, roleSchema),
  );

  // Schema rules. Each case breaks one rule of a copy of the fixture schema.
  const broken = (patch: (s: SlotSchema) => void) => {
    const copy = JSON.parse(JSON.stringify(schema)) as SlotSchema;
    patch(copy);
    return () => validateSchema("typed-test-v1", copy, "html");
  };
  expectThrow(
    "schema: rejects a type that names an unknown slot",
    broken((s) => s.slide_types!.close!.slots.push("caption")),
  );
  expectThrow(
    "schema: rejects a slot that no type uses",
    broken((s) => {
      s.slots.caption = { type: "short_text", applies_to: "all_slides" };
    }),
  );
  expectThrow(
    "schema: rejects an auto slot in a type",
    broken((s) => s.slide_types!.close!.slots.push("slide_number")),
  );
  expectThrow(
    "schema: rejects a bad slide type name",
    broken((s) => {
      s.slide_types!["Big Cover"] = { slots: ["kicker"] };
    }),
  );
  expectThrow(
    "schema: rejects a reserved slot name",
    broken((s) => {
      s.slots.type = { type: "short_text", applies_to: "all_slides" };
      s.slide_types!.close!.slots.push("type");
    }),
  );

  // Injection.
  const point = injectSlide(
    html,
    schema,
    { slide_index: 2, type: "point", headline: "H", body: "B", kicker: "LEAK", line: "LEAK" },
    3,
  );
  check("sets the slide type", point.includes('data-type="point"'));
  check("drops slots outside the slide type", !point.includes("LEAK"));
  check("pads the slide counter", point.includes("02 / 03"));

  // A real render: each type shows its own boxes and nothing else.
  let rendersByType = true;
  const detail: string[] = [];
  for (const slide of validateResponse(good, schema).slides) {
    const out = path.join(OUT, `typed-${slide.type}.png`);
    const result = await renderSlide(template, html, slide, 3, out);
    const shown = result.measurements.map((m) => m.slot).sort().join("+");
    const want = [...schema.slide_types![slide.type!]!.slots].sort().join("+");
    if (shown !== want || result.overflow.offenders.length > 0) rendersByType = false;
    detail.push(`${slide.type}:${shown}`);
  }
  check("renders each type with its own boxes", rendersByType, detail.join(" "));

  // The mock content generator must produce a payload that passes validation.
  const mock = generateMockContent("One. Two. Three. Four. Five. Six. Seven.", schema, 0);
  let mockValid = false;
  try {
    validateResponse(mock.raw, schema);
    mockValid = true;
  } catch {
    mockValid = false;
  }
  check("mock content passes typed validation", mockValid);
}

/**
 * Embedded fonts: the typed fixture declares Cinzel in schema.json. With every
 * network request blocked, the page must still render in Cinzel.
 */
async function verifyEmbeddedFonts(): Promise<void> {
  console.log("\nEmbedded fonts");

  const template = templateRecordFromDir(TYPED_FIXTURE);
  const html = readTemplateHtml(template);
  check("embeds the declared fonts as data URIs", /@font-face\{font-family:"Cinzel";src:url\(data:font\/woff2;base64,/.test(html));

  const filled = injectSlide(
    html,
    template.slot_schema,
    { slide_index: 1, type: "cover", kicker: "Label", headline: "Adam lost more" },
    3,
  );

  const probe = `(async () => {
    await document.fonts.ready;
    var face = Array.from(document.fonts).find(function (f) {
      return f.family.replace(/["']/g, '') === 'Cinzel' && String(f.weight) === '600';
    });
    var box = document.querySelector('[data-slot="headline"]');
    return {
      status: face ? face.status : 'missing',
      check: document.fonts.check('600 112px "Cinzel"'),
      family: box ? getComputedStyle(box).fontFamily : ''
    };
  })()`;

  const blocked: string[] = [];
  const result = await withPage(async (page) => {
    // Switch the network off: abort every request that is not inline data.
    await page.route("**/*", (route) => {
      blocked.push(route.request().url());
      return route.abort();
    });
    try {
      await page.setViewportSize({ width: template.width, height: template.height });
      await page.setContent(filled, { waitUntil: "load" });
      const out = (await page.evaluate(probe)) as { status: string; check: boolean; family: string };
      await page.screenshot({ path: path.join(OUT, "fonts-offline.png") });
      return out;
    } finally {
      await page.unroute("**/*");
    }
  });

  check(
    "renders in Cinzel with the network off",
    result.status === "loaded" && result.check && result.family.replace(/["']/g, "").startsWith("Cinzel"),
    `face ${result.status}, check ${result.check}, ${result.family}`,
  );
  check("makes no network request", blocked.length === 0, blocked[0]?.slice(0, 50) ?? "");

  // Font guard in the renderer: point Cinzel at a file that does not exist.
  // The template still loads, and the render must refuse the slide.
  const broken: TemplateRecord = JSON.parse(JSON.stringify(template)) as TemplateRecord;
  broken.slot_schema.fonts = broken.slot_schema.fonts!.map((f) =>
    f.family === "Cinzel" ? { ...f, file: "missing-cinzel.woff2" } : f,
  );
  let refusal = "";
  try {
    await renderSlide(
      broken,
      readTemplateHtml(broken),
      { slide_index: 1, type: "cover", kicker: "Label", headline: "Adam lost more" },
      3,
      path.join(OUT, "fonts-missing.png"),
    );
  } catch (err) {
    refusal = (err as Error).message;
  }
  check(
    "refuses a slide whose declared font did not load",
    refusal.includes("font guard") && refusal.includes("Cinzel") && refusal.includes("headline"),
    refusal.slice(0, 60),
  );
}

/**
 * Archetypes: the matcher, the schema rules, the reply rules, the prompt and
 * the mock. The typed fixture declares "standard" (cover, point ×1–3, close)
 * and "two_points" (cover, point ×2, close).
 */
function verifyArchetypes(roleSchema: SlotSchema): void {
  console.log("\nArchetypes");

  const schema = templateRecordFromDir(TYPED_FIXTURE).slot_schema;
  const standard = schema.archetypes!.standard!;

  // The matcher, including two steps in a row with the same type.
  const tricky = { steps: [{ type: "point", min: 0, max: 1 }, "point", "close"] };
  check(
    "matcher follows ranges and repeated types",
    followsArchetype(["cover", "point", "point", "close"], standard) &&
      followsArchetype(["cover", "point", "close"], standard) &&
      !followsArchetype(["cover", "close"], standard) &&
      !followsArchetype(["cover", "point", "point", "point", "point", "close"], standard) &&
      !followsArchetype(["point", "cover", "close"], standard) &&
      followsArchetype(["point", "close"], tricky) &&
      followsArchetype(["point", "point", "close"], tricky) &&
      !followsArchetype(["point", "point", "point", "close"], tricky),
  );
  check(
    "plans a type order inside the ranges",
    planTypes(standard, 4).join(",") === "cover,point,point,close" &&
      planTypes(standard, 99).length === 5 &&
      planTypes(standard, 1).length === 3,
  );

  // Schema rules.
  const broken = (patch: (s: SlotSchema) => void) => {
    const copy = JSON.parse(JSON.stringify(schema)) as SlotSchema;
    patch(copy);
    return () => validateSchema("typed-test-v1", copy, "html");
  };
  expectThrow(
    "schema: rejects an archetype with an unknown type",
    broken((s) => {
      s.archetypes!.bad = { steps: ["cover", "sermon", "close"] };
    }),
  );
  expectThrow(
    "schema: rejects an archetype outside the slide range",
    broken((s) => {
      s.archetypes!.bad = { steps: ["cover", { type: "point", min: 9, max: 9 }, "close"] };
    }),
  );
  expectThrow(
    "schema: rejects a max below the min",
    broken((s) => {
      s.archetypes!.bad = { steps: ["cover", { type: "point", min: 2, max: 1 }, "close"] };
    }),
  );
  expectThrow("schema: rejects archetypes without slide types", () =>
    validateSchema(
      "bold-quote-v1",
      { ...roleSchema, archetypes: { a: { steps: ["hook"] } } },
      "html",
    ),
  );

  // Reply rules.
  const reply = (types: string[]) => ({
    slide_count: types.length,
    slides: types.map((type, i) =>
      type === "cover"
        ? { slide_index: i + 1, type, kicker: "K", headline: "H" }
        : type === "point"
          ? { slide_index: i + 1, type, headline: "H", body: "B" }
          : { slide_index: i + 1, type, line: "L" },
    ),
  });
  let accepted = false;
  try {
    validateResponse(reply(["cover", "point", "point", "close"]), schema, "standard");
    accepted = true;
  } catch {
    accepted = false;
  }
  check("accepts a reply that follows the archetype", accepted);
  expectViolation("rejects a reply in the wrong type order", () =>
    validateResponse(reply(["cover", "close", "point"]), schema, "standard"),
  );
  expectViolation("rejects a step repeated past its max", () =>
    validateResponse(reply(["cover", "point", "point", "point", "point", "close"]), schema, "standard"),
  );
  expectViolation("rejects a step below its min", () =>
    validateResponse(reply(["cover", "point", "close"]), schema, "two_points"),
  );
  let configError = "";
  try {
    validateResponse(reply(["cover", "point", "close"]), schema, "nonexistent");
  } catch (err) {
    configError = err instanceof SchemaViolation ? "" : (err as Error).message;
  }
  check("an unknown archetype is a configuration error", configError.includes("nonexistent"));

  // Prompt: the chosen archetype only.
  const prompt = buildUserPrompt("Some input text.", schema, 0, "standard");
  check(
    "the prompt gives the chosen order and hides the others",
    prompt.includes("ARCHETYPE: Standard") &&
      prompt.includes("2. point: 1 to 3 slides") &&
      prompt.includes("The set has 3 to 5 slides.") &&
      !prompt.includes("two_points"),
  );
  check(
    "without an archetype the prompt has no archetype block",
    !buildUserPrompt("Some input text.", schema, 0).includes("ARCHETYPE"),
  );

  // Mock: for short and long input, the plan must pass the same validation.
  let mockOk = true;
  for (const text of ["One. Two.", "One. Two. Three. Four. Five. Six. Seven. Eight. Nine. Ten. Eleven."]) {
    for (const name of ["standard", "two_points"]) {
      try {
        validateResponse(generateMockContent(text, schema, 1, name).raw, schema, name);
      } catch {
        mockOk = false;
      }
    }
  }
  check("mock content follows the archetype", mockOk);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdownBrowser();
    closeDb();
  });
