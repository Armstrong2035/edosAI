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
import { migrateToWorkspaces } from "../src/db/migrateWorkspaces.js";
import { getTemplateBySlug } from "../src/db/repo.js";
import { SchemaViolation, parseJsonLoose } from "../src/llm/json.js";
import { validateResponse } from "../src/llm/validate.js";
import { shutdownBrowser, withPage } from "../src/render/browser.js";
import { renderSlide } from "../src/render/renderer.js";
import {
  readTemplateHtml,
  syncTemplates,
  templateRecordFromDir,
  validateSchema,
} from "../src/templates/registry.js";
import { injectSlide, slotsForSlide, withFixedText } from "../src/templates/inject.js";
import { checkAgainstInput } from "../src/llm/additions.js";
import { buildWritingStylePrompt, run as findWritingStyle, type StudiedPost } from "../src/tools/find_writing_style/tool.js";
import { generateMockContent } from "../src/tools/write_slides/mock.js";
import { parseMatch } from "../src/tools/match_post/tool.js";
import { matchPostMock } from "../src/tools/match_post/mock.js";
import { buildSlidesPrompt } from "../src/llm/slidePrompt.js";
import { effectiveRange, fitProblem, followsSteps, planTypes } from "../src/templates/archetype.js";
import { parseArchetypeInput, seedArchetypes } from "../src/archetypes/store.js";
import { buildIdeasPrompt, parseIdeas } from "../src/tools/find_ideas/tool.js";
import { findIdeasMock } from "../src/tools/find_ideas/mock.js";
import { buildArcsPrompt, medianArcWords, parseArcs } from "../src/tools/find_arcs/tool.js";
import { findArcsMock } from "../src/tools/find_arcs/mock.js";
import { parseRefined } from "../src/tools/refine_idea/tool.js";
import { refineMock } from "../src/tools/refine_idea/mock.js";
import { cleanRanges, formatTime, parseTranscript, textOf, timesOf } from "../src/transcripts/parse.js";
import Database from "better-sqlite3";
import { PNG } from "pngjs";
// @ts-expect-error The browser module is plain JavaScript with no types.
import { detectText, nameBlocks, removeText, slotFromBlock } from "../public/recreate.js";
import { RecreateError, buildRecreatedSchema, roleProblem, type RecreateInput } from "../src/templates/recreate.js";
import type { Archetype, SlotSchema, TemplateRecord } from "../src/types.js";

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
  verifyStarters();
  verifyTranscripts();
  verifyIdeas();
  verifyArcs();
  await verifyBrandText();
  verifyAdditions();
  await verifyWritingStyle();
  verifyMatchPost();
  await verifyRecreate();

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
 * Archetypes: shared narrative instructions. The tests cover the step
 * matcher, the fit to a style, the input rules, the reply rules, the prompt
 * and the mock. The typed fixture has the types cover, point and close, and
 * a range of 3 to 6 slides.
 */
function verifyArchetypes(roleSchema: SlotSchema): void {
  console.log("\nArchetypes");

  const schema = templateRecordFromDir(TYPED_FIXTURE).slot_schema;
  const base: Archetype = {
    key: "story",
    name: "Story",
    description: "",
    instruction: "Open with a question. Answer it one step at a time.",
    min_slides: null,
    max_slides: null,
    steps: null,
  };
  const standardSteps = [
    { type: "cover", min: 1, max: 1 },
    { type: "point", min: 1, max: 3 },
    { type: "close", min: 1, max: 1 },
  ];
  const standard: Archetype = { ...base, key: "standard", name: "Standard", steps: standardSteps };
  const twoPoints: Archetype = {
    ...base,
    key: "two_points",
    name: "Two points",
    steps: [{ type: "cover", min: 1, max: 1 }, { type: "point", min: 2, max: 2 }, { type: "close", min: 1, max: 1 }],
  };
  const short: Archetype = { ...base, key: "short", name: "Short", min_slides: 3, max_slides: 4 };

  // The matcher, including two steps in a row with the same type.
  const tricky = [{ type: "point", min: 0, max: 1 }, { type: "point", min: 1, max: 1 }, { type: "close", min: 1, max: 1 }];
  check(
    "matcher follows ranges and repeated types",
    followsSteps(["cover", "point", "point", "close"], standardSteps) &&
      followsSteps(["cover", "point", "close"], standardSteps) &&
      !followsSteps(["cover", "close"], standardSteps) &&
      !followsSteps(["cover", "point", "point", "point", "point", "close"], standardSteps) &&
      !followsSteps(["point", "cover", "close"], standardSteps) &&
      followsSteps(["point", "close"], tricky) &&
      followsSteps(["point", "point", "close"], tricky) &&
      !followsSteps(["point", "point", "point", "close"], tricky),
  );
  check(
    "plans a type order inside the ranges",
    planTypes(standardSteps, 4).join(",") === "cover,point,point,close" &&
      planTypes(standardSteps, 99).length === 5 &&
      planTypes(standardSteps, 1).length === 3,
  );

  // Fit to a style.
  check("an instruction-only archetype fits a role style", fitProblem(roleSchema, "Bold quote", base) === null);
  check("an instruction-only archetype fits a typed style", fitProblem(schema, "Typed", base) === null);
  check(
    "locked steps do not fit a role style",
    (fitProblem(roleSchema, "Bold quote", standard) ?? "").includes("fixed roles"),
  );
  check(
    "locked steps with a missing type do not fit",
    (fitProblem(schema, "Typed", { ...standard, steps: [...standardSteps, { type: "sermon", min: 1, max: 1 }] }) ?? "").includes("sermon"),
  );
  check(
    "a range outside the style does not fit",
    (fitProblem(schema, "Typed", { ...base, min_slides: 8, max_slides: 9 }) ?? "").includes("allows 3–6"),
  );
  const r = effectiveRange(schema, short);
  check("the range is the overlap of the archetype and the style", r.min === 3 && r.max === 4);

  // Input rules.
  expectThrow("input: rejects an archetype with no instruction", () => parseArchetypeInput({ name: "X", instruction: " " }));
  expectThrow("input: rejects a minimum above the maximum", () =>
    parseArchetypeInput({ name: "X", instruction: "Do it.", min_slides: 5, max_slides: 4 }),
  );
  expectThrow("input: rejects a step max below its min", () =>
    parseArchetypeInput({ name: "X", instruction: "Do it.", steps: [{ type: "cover", min: 2, max: 1 }] }),
  );
  const parsed = parseArchetypeInput({ name: " Story ", instruction: "Do it.", min_slides: "", steps: null });
  check("input: trims text and turns an empty range into null", parsed.name === "Story" && parsed.min_slides === null);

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
    validateResponse(reply(["cover", "point", "point", "close"]), schema, standard);
    validateResponse(reply(["cover", "close", "point"]), schema, base);
    accepted = true;
  } catch {
    accepted = false;
  }
  check("accepts a reply that follows the steps, and any order without steps", accepted);
  expectViolation("rejects a reply in the wrong type order", () =>
    validateResponse(reply(["cover", "close", "point"]), schema, standard),
  );
  expectViolation("rejects a step repeated past its max", () =>
    validateResponse(reply(["cover", "point", "point", "point", "point", "close"]), schema, standard),
  );
  expectViolation("rejects a step below its min", () =>
    validateResponse(reply(["cover", "point", "close"]), schema, twoPoints),
  );
  expectViolation("rejects a slide count outside the archetype range", () =>
    validateResponse(reply(["cover", "point", "point", "point", "close"]), schema, short),
  );

  // Prompt.
  const prompt = buildSlidesPrompt("Some input text.", schema, 0, standard);
  check(
    "the prompt gives the instruction, the count and the locked order",
    prompt.includes("NARRATIVE ARCHETYPE: Standard") &&
      prompt.includes(base.instruction) &&
      prompt.includes("2. point: 1 to 3 slides") &&
      prompt.includes("The set has 3 to 5 slides."),
  );
  const rolePrompt = buildSlidesPrompt("Some input text.", roleSchema, 0, short);
  check(
    "a role style gets the instruction and no type order",
    rolePrompt.includes(base.instruction) && !rolePrompt.includes("exactly this order"),
  );
  check(
    "without an archetype the prompt has no archetype block",
    !buildSlidesPrompt("Some input text.", schema, 0).includes("ARCHETYPE"),
  );

  // Mock: for short and long input, the plan must pass the same validation.
  let mockOk = true;
  for (const text of ["One. Two.", "One. Two. Three. Four. Five. Six. Seven. Eight. Nine. Ten. Eleven."]) {
    for (const a of [standard, twoPoints, short, base]) {
      try {
        validateResponse(generateMockContent(text, schema, 1, a).raw, schema, a);
        validateResponse(generateMockContent(text, roleSchema, 1, short).raw, roleSchema, short);
      } catch {
        mockOk = false;
      }
    }
  }
  check("mock content follows the archetype", mockOk);
}

/**
 * Starter archetypes: each one is valid, the locked ones fit the editorial
 * style, and the seed adds each starter once.
 */
function verifyStarters(): void {
  console.log("\nStarter archetypes");
  const file = path.join(config.root, "archetypes", "starters.json");
  const list = (JSON.parse(fs.readFileSync(file, "utf8")) as { archetypes: Array<{ key: string }> }).archetypes;
  const editorial = getTemplateBySlug("god-protocol-editorial-v1");
  let valid = true;
  let lockedFit = true;
  for (const raw of list) {
    try {
      const a = { key: raw.key, ...parseArchetypeInput(raw) };
      if (a.steps && editorial && fitProblem(editorial.slot_schema, editorial.name, a)) lockedFit = false;
    } catch {
      valid = false;
    }
  }
  check("every starter archetype is valid", valid, `${list.length} starters`);
  check("the locked starters fit the editorial style", !!editorial && lockedFit);

  const schemaSql = fs.readFileSync(path.join(config.root, "src", "db", "schema.sql"), "utf8");
  const fresh = new Database(":memory:");
  fresh.exec(schemaSql);
  const wsId = Number(fresh.prepare(`INSERT INTO workspaces (name) VALUES ('Fresh')`).run().lastInsertRowid);
  const first = seedArchetypes(fresh, wsId);
  fresh.prepare(`DELETE FROM archetypes WHERE workspace_id = ? AND key = ?`).run(wsId, list[0]!.key);
  const again = seedArchetypes(fresh, wsId);
  check("a new database gets every starter once", first === list.length && again === 0, `${first}, then ${again}`);

  // A database from before archetype_seeds and workspaces, with one first starter deleted.
  const old = new Database(":memory:");
  old.exec(`
    CREATE TABLE archetypes (
      key TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      instruction TEXT NOT NULL, min_slides INTEGER, max_slides INTEGER, steps TEXT,
      position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO archetypes (key, name, instruction, position) VALUES ('myth_buster', 'Myth buster', 'x', 1);
  `);
  const tablesBefore = new Set(["archetypes"]);
  old.exec(schemaSql);
  migrateToWorkspaces(old, schemaSql, tablesBefore);
  const oldWs = Number(old.prepare(`INSERT INTO workspaces (name) VALUES ('Claimed')`).run().lastInsertRowid);
  old.prepare(`INSERT OR IGNORE INTO archetype_seeds (workspace_id, key) SELECT DISTINCT ?, key FROM archetype_seeds WHERE workspace_id IS NULL`).run(oldWs);
  old.prepare(`UPDATE archetypes SET workspace_id = ? WHERE workspace_id IS NULL`).run(oldWs);
  const added = seedArchetypes(old, oldWs);
  const keys = (old.prepare(`SELECT key FROM archetypes WHERE workspace_id = ?`).all(oldWs) as Array<{ key: string }>).map(
    (r) => r.key,
  );
  check(
    "an old database gets only the new starters",
    !keys.includes("quote_card") && keys.includes("myth_buster") && keys.includes("timeline"),
    `${added} added`,
  );
  fresh.close();
  old.close();
}

/** The transcript parser: the timestamp forms, the segments and the ranges. */
function verifyTranscripts(): void {
  console.log("\nTranscripts");
  const srt = [
    "1", "00:00:01,000 --> 00:00:04,000", "Rest is a command.", "",
    "2", "00:01:05,500 --> 00:01:09,000", "Not a reward.", "",
  ].join("\n");
  const s1 = parseTranscript(srt);
  check(
    "reads SRT cues with their times",
    s1.timed && s1.segments.length === 1 && s1.segments[0]!.start === 1 && s1.segments[0]!.end === 69 &&
      s1.segments[0]!.text === "Rest is a command. Not a reward.",
    JSON.stringify(s1.segments[0]),
  );
  const vtt = parseTranscript("WEBVTT\n\n00:00:02.000 --> 00:00:05.000\n<v Ann>One.\n\n00:00:05.000 --> 00:00:07.000\nTwo.");
  check("reads WebVTT cues and drops tags", vtt.timed && vtt.segments[0]!.text === "One. Two.", vtt.segments[0]?.text);

  const yt = parseTranscript("0:00\nWelcome.\n1:05\nRest is a command.\n1:02:03\nThe end.");
  check("reads timestamps alone on a line", yt.timed && yt.segments[0]!.start === 0 && yt.segments[0]!.end === 3723);
  const big = parseTranscript(`[00:10] ${"a".repeat(400)}\n[00:50] ${"b".repeat(400)}\n[01:30] end`);
  check("cuts long timed text into segments", big.segments.length === 2 && big.segments[1]!.start === 50, `${big.segments.length}`);
  const speaker = parseTranscript(`Pastor James  0:03\n${"x".repeat(300)}\nAnn  2:10\n${"y".repeat(300)}`);
  check("reads speaker lines with a timestamp", speaker.timed && speaker.segments[1]?.start === 130);

  const verse = parseTranscript(`John 3:16 says that God so loved the world.\n\nRomans 8:28\n\n${"Then we pray. ".repeat(10)}`);
  check("does not read a Bible reference as a timestamp", !verse.timed);
  const plain = parseTranscript(["First idea here. ".repeat(40), "Second idea. ".repeat(5)].join("\n\n"));
  check("cuts untimed text into segments without times", !plain.timed && plain.segments.length >= 2 && plain.segments[0]!.start === null);

  check("formats times", formatTime(65) === "1:05" && formatTime(3723) === "1:02:03" && formatTime(null) === "");
  const segs = [
    { start: 0, end: 10, text: "A." },
    { start: 10, end: 20, text: "B." },
    { start: 20, end: 30, text: "C." },
  ];
  check("joins ranges that touch", JSON.stringify(cleanRanges([[2, 2], [0, 1]], 3)) === "[[0,2]]");
  expectThrow("refuses a range outside the transcript", () => cleanRanges([[1, 3]], 3));
  expectThrow("refuses a range with first after last", () => cleanRanges([[2, 1]], 3));
  check("gives the text of the ranges", textOf(segs, [[0, 0], [2, 2]]) === "A. … C.");
  check("gives the times of the ranges", JSON.stringify(timesOf(segs, [[1, 2]])) === '{"start":10,"end":30}');
}

/** The idea finder: the reply rules, the mock and the prompt. */
function verifyIdeas(): void {
  console.log("\nIdeas from a transcript");
  const segs = Array.from({ length: 9 }, (_, i) => ({ start: i * 30, end: i * 30 + 30, text: `Segment ${i}. More.` }));
  const ideas = parseIdeas(
    {
      ideas: [
        { title: "One", summary: "S", ranges: [[0, 2]], archetype: "myth_buster", archetype_reason: "It corrects a belief." },
        { title: "Bad", ranges: [[5, 20]] },
        { title: "", ranges: [[4, 4], [6, 7]], archetype: "no_such_key", archetype_reason: "No." },
      ],
    },
    10,
    ["myth_buster"],
    segs,
  );
  check("drops an idea with ranges outside the transcript", ideas.length === 2);
  check("keeps a known archetype key", ideas[0]!.archetype === "myth_buster");
  check("sets an unknown archetype key to null", ideas[1]!.archetype === null);
  check("keeps the reason for a known archetype", ideas[0]!.archetype_reason === "It corrects a belief.");
  check("drops the reason when the archetype is null", ideas[1]!.archetype_reason === "");
  check("gives an idea with no title a title from its text", ideas[1]!.title.startsWith("Segment 4"));
  expectViolation("rejects a reply with no ideas array", () => parseIdeas({}, 5, [], segs));
  expectViolation("rejects a reply with no good ranges", () => parseIdeas({ ideas: [{ ranges: "0-2" }] }, 5, [], segs));
  expectViolation("rejects a refine reply with no good ranges", () => parseRefined({ title: "x" }, [], segs));
  check("keeps at most the asked number of ideas", parseIdeas({ ideas: [{ ranges: [[0, 0]] }, { ranges: [[1, 1]] }] }, 1, [], segs).length === 1);

  const mock = findIdeasMock(segs, 3);
  check("the mock covers the transcript in order", mock.length === 3 && JSON.stringify(mock.map((i) => i.ranges)) === "[[[0,2]],[[3,5]],[[6,8]]]");
  check("the mock gives one idea for each segment when there are few", findIdeasMock(segs.slice(0, 2), 5).length === 2);
  check("the mock refine follows shorter", JSON.stringify(refineMock(segs, mock[0]!, "make it shorter").ranges) === "[[0,1]]");
  const prompt = buildIdeasPrompt(segs, 4, [
    { key: "k1", name: "Name", description: "D", instruction: "I", min_slides: null, max_slides: null, steps: null },
  ]);
  check("the ideas prompt numbers the segments with times", prompt.includes("[3] (1:30) Segment 3."));
  check("the ideas prompt lists the archetypes and the limit", prompt.includes("- k1: Name") && prompt.includes("at most 4"));
  check("the ideas prompt asks for the archetype reason", prompt.includes('"archetype_reason"'));
}

/** The arc finder: the map rules, the arc rules, the mock and the prompt. */
function verifyArcs(): void {
  console.log("\nArcs from a transcript");
  const segs = Array.from({ length: 9 }, (_, i) => ({ start: i * 30, end: i * 30 + 30, text: `Segment ${i}. More.` }));
  const map = [
    { first: 0, last: 1, teaching: false, label: "Greeting" },
    { first: 2, last: 8, teaching: true, label: "Teaching" },
  ];
  const arc = (primary: unknown, extra: Record<string, unknown> = {}) => ({ title: "T", central_idea: "A claim.", primary, context: [], ...extra });

  const found = parseArcs(
    {
      sections: map,
      arcs: [
        arc([[6, 8]], { title: "" }),
        arc([[2, 3], [7, 7]], { context: [[0, 0]] }),
        arc([[5, 20]]),
        arc([[4, 4]], { central_idea: "" }),
        arc([[5, 5]], { context: "0-1" }),
      ],
    },
    segs,
  );
  check("drops an arc with ranges outside the transcript, and an arc with no central idea", found.arcs.length === 3);
  check("puts the arcs in the order of the transcript", JSON.stringify(found.arcs.map((a) => a.primary[0]![0])) === "[2,5,6]");
  check("keeps an arc that comes back to its idea later", JSON.stringify(found.arcs[0]!.primary) === "[[2,3],[7,7]]");
  check("keeps good context ranges", JSON.stringify(found.arcs[0]!.context) === "[[0,0]]");
  check("sets bad context ranges to none", JSON.stringify(found.arcs[1]!.context) === "[]");
  check("gives an arc with no title the start of its central idea", found.arcs[2]!.title === "A claim.");
  check("keeps the map", found.sections.length === 2 && found.sections[0]!.teaching === false);

  const good = [arc([[2, 4]])];
  expectViolation("rejects a reply with no map", () => parseArcs({ arcs: good }, segs));
  expectViolation("rejects a map that stops before the last segment", () =>
    parseArcs({ sections: [{ first: 0, last: 5, teaching: true }], arcs: good }, segs),
  );
  expectViolation("rejects a map with a gap", () =>
    parseArcs({ sections: [{ first: 0, last: 2 }, { first: 4, last: 8 }], arcs: good }, segs),
  );
  expectViolation("rejects a map with an overlap", () =>
    parseArcs({ sections: [{ first: 0, last: 4 }, { first: 3, last: 8 }], arcs: good }, segs),
  );
  expectViolation("rejects a reply with no usable arc", () => parseArcs({ sections: map, arcs: [arc([[9, 9]])] }, segs));
  // The arc finder once gave its map and its arcs as two JSON objects. Broken JSON must get the second try.
  expectViolation("treats a reply in two JSON objects as a bad reply", () => parseJsonLoose('{"sections": []}\n{"arcs": []}'));

  check("measures the median arc in words", medianArcWords(found.arcs, segs) === 9);
  const long = segs.map((s) => ({ ...s, text: "word ".repeat(400) }));
  const coarse = { sections: map, arcs: [arc([[2, 4]]), arc([[5, 8]])] };
  expectViolation("asks again for arcs that are too long", () => parseArcs(coarse, long, false));
  check("keeps arcs that are too long on the last attempt", parseArcs(coarse, long, true).arcs.length === 2);

  const mock = findArcsMock(segs);
  check("the mock maps the whole transcript", mock.sections.length === 1 && mock.sections[0]!.last === 8);
  check("the mock cuts the transcript into arcs in order", JSON.stringify(mock.arcs.map((a) => a.primary)) === "[[[0,4]],[[5,8]]]");
  const prompt = buildArcsPrompt(segs);
  check("the arcs prompt numbers the segments with times", prompt.includes("[3] (1:30) Segment 3."));
  check("the arcs prompt names the last segment", /ends at\ssegment 8\./.test(prompt) && prompt.includes("numbered 0 to 8"));
  check("the arcs prompt asks for no number of arcs", !/at most \d+ (arcs|ideas)/.test(prompt));
}

/**
 * The fixed text of the God Protocol style: the writer never sees it, a run
 * fills it from the brand, and the close slide still fits.
 */
async function verifyBrandText(): Promise<void> {
  console.log("\nFixed brand text");
  const template = getTemplateBySlug("god-protocol-editorial-v1");
  if (!template) throw new Error("god-protocol-editorial-v1 template not found");
  const schema = template.slot_schema;
  const html = readTemplateHtml(template);
  const closeIndex = Object.keys(schema.slide_types!).indexOf("close") + 1;
  const count = Object.keys(schema.slide_types!).length;

  check("the writer does not write the link, the footer or the series", !slotsForSlide(schema, closeIndex, count, "close").some((n) => ["link", "footer", "series", "join_label"].includes(n)));
  const prompt = buildSlidesPrompt("Faith grows while you wait.", schema, 0);
  check("the prompt names no fixed slot", !/"(link|footer|series|join_label)"/.test(prompt));
  check("the prompt has no placeholder guidance", !prompt.includes("TODO(Bezalel)"));

  const brand = { name: "The God Protocol", handle: "@thegodprotocol", website: "" };
  const [close] = withFixedText([{ slide_index: closeIndex, type: "close", headline: "Walk in it", line: "One step today." }], schema, brand);
  check("a run fills the link from the brand handle", close!.link === "@thegodprotocol" && close!.footer === "The God Protocol");
  const preview = injectSlide(html, schema, { slide_index: closeIndex, type: "close", headline: "Walk in it", line: "One step today." }, count);
  check("a preview with no brand shows the fallback link", preview.includes("Link in bio"));

  const rendered = await renderSlide(template, html, close!, count, path.join(OUT, "brand-close.png"));
  check("the close slide with the brand text fits", rendered.overflow.offenders.length === 0, rendered.overflow.offenders.map((o) => o.slot).join(", "));
}

/** The check of additions: a verse that the speaker did not read is marked, and the speaker's own words are not. */
function verifyAdditions(): void {
  console.log("\nMarks of additions");
  const schema = validateSchema(
    "marks",
    { template_id: "marks", width: 1080, height: 1350, min_slides: 1, max_slides: 3, slots: { verse: { type: "paragraph", applies_to: "all_slides", quote: true }, body: { type: "paragraph", applies_to: "all_slides" } } },
    "html",
  );
  const input = "Read Matthew 16. You can read the sky but you cannot read the times.";
  const marks = (verse: string, body: string) => checkAgainstInput({ slide_count: 1, slides: [{ slide_index: 1, verse, body }] }, schema, input);
  check("leaves the speaker's own words alone", marks("You can read the sky but you cannot read the times.", "Matthew 16 warns the crowd.").length === 0);
  check("marks a verse that the speaker did not read", marks("Ye can discern the face of the sky.", "x").some((m) => m.slot === "verse"));
  check("marks a verse number that the speaker did not give", marks("x", "See Matthew 16:3.").some((m) => m.slot === "body" && /not verse 3/.test(m.note)));
}

/** The writing style mock: each rule has posts from two or more creators, and too few creators give no style. */
async function verifyWritingStyle(): Promise<void> {
  console.log("\nWriting style");
  const post = (n: number, author: string): StudiedPost => ({
    post: {
      platform: "tiktok", kind: "carousel", externalId: String(n), url: `https://example.com/${n}`, authorHandle: author, authorFollowers: 1000,
      title: "", caption: "", publishedAt: null, slideUrls: ["a", "b", "c"], metrics: { views: 1000, likes: 100, comments: 5, shares: null, saves: null },
      engagementValue: 100, outlierMultiplier: 3, outlierScore: 1, outlierReason: "3x",
    },
    analysis: {
      visual_inspected: true, hook_text: "Hook", hook_mechanism: "m", narrative_arc: "a", visual_style: "v", cta_mechanism: "c", why_it_performed: "w",
      slides: [{ slide_index: 1, role: "hook", extracted_text: "Hook here", word_count: 2 }, { slide_index: 2, role: "point", extracted_text: "One point", word_count: 2 }, { slide_index: 3, role: "cta", extracted_text: "Save it", word_count: 2 }],
    },
  });
  const posts = [post(1, "anna"), post(2, "ben"), post(3, "ben")];
  const found = await findWritingStyle({ posts, mock: true });
  check("the mock gives rules", found.ok && found.style.rules.length > 0);
  check("each rule has posts from two or more creators", found.ok && found.style.rules.every((r) => r.creators >= 2));
  check("the counts come from the slides that were read", found.ok && found.style.stats?.posts === 3);
  const lone = await findWritingStyle({ posts: [post(1, "ben"), post(2, "ben"), post(3, "ben")], mock: true });
  check("one creator gives no writing style", !lone.ok && lone.error.code === "too_few_posts");
  check("the prompt hides the creators", !buildWritingStylePrompt(posts).includes("anna"));
}

/** The research finder: the rules for a match_post reply, and its mock. */
function verifyMatchPost(): void {
  console.log("\nResearch match");
  const reply = { match: true, confidence: "high", reason: "Slide 1 says Sermon Recap.", cover_text: "Sermon Recap" };
  const fails = (raw: unknown) => {
    try {
      parseMatch(raw, true);
      return false;
    } catch {
      return true;
    }
  };
  check("a good reply passes", parseMatch(reply, true).coverText === "Sermon Recap");
  check("a reply with no true or false match fails", fails({ ...reply, match: "yes" }));
  check("a reply with an unknown confidence fails", fails({ ...reply, confidence: "certain" }));
  check("a reply with no reason fails", fails({ ...reply, reason: " " }));
  check("a caption-only reply has no cover text", parseMatch(reply, false).coverText === "");
  check("the mock matches a word of the request", matchPostMock({ request: "sermon recaps", caption: "Sermon notes" }).match);
  check("the mock skips a caption with no word of the request", !matchPostMock({ request: "sermon recaps", caption: "Join us Sunday" }).match);
}

/**
 * A template from images: the text finder on rendered slides with known text,
 * the text remover, and the rules for the input from the browser.
 */
async function verifyRecreate(): Promise<void> {
  console.log("\nTemplate from images");
  const shot = (body: string, bg: string) =>
    withPage(async (page) => {
      await page.setViewportSize({ width: 1080, height: 1350 });
      await page.setContent(`<body style="margin:0"><div style="position:relative;width:1080px;height:1350px;background:${bg};overflow:hidden">${body}</div></body>`);
      return PNG.sync.read(await page.screenshot());
    });

  type Block = { name: string; size: number; lines: number; align: string; lineHeight: number; keep: boolean; x: number; y: number; w: number; h: number; color: string };
  const cover = await shot(
    `<div style="position:absolute;left:96px;top:300px;font:600 28px Georgia;letter-spacing:4px;color:#D9B86A">THURSDAY STUDY</div>
     <div style="position:absolute;left:96px;top:360px;width:880px;font:700 104px/1.05 Georgia;color:#F2EAD3">Peace from a prison cell</div>
     <div style="position:absolute;left:96px;bottom:60px;font:400 22px Georgia;color:#cbbf9f">@brand</div>`,
    "#1E3A2F",
  );
  const blocks = nameBlocks(detectText(cover.data, cover.width, cover.height), cover.width, cover.height) as Block[];
  const by = (n: string) => blocks.find((b) => b.name === n);
  const near = (v: number | undefined, want: number) => v !== undefined && Math.abs(v - want) <= want * 0.1;
  check("finds the kicker, the headline and the footer", blocks.length === 3 && !!by("kicker") && !!by("headline") && !!by("footer"), blocks.map((b) => b.name).join(","));
  check("measures the headline size within 10%", near(by("headline")?.size, 104), `${by("headline")?.size}`);
  check("measures a capital-letter line within 10%", near(by("kicker")?.size, 28), `${by("kicker")?.size}`);
  check("counts the headline lines and their spacing", by("headline")?.lines === 2 && near(by("headline")?.lineHeight, 1.05));
  check("reads the text colour", by("headline")?.color === "#F2EAD3", by("headline")?.color);
  check("keeps small edge text as part of the design", by("footer")?.keep === true && by("headline")?.keep === false);

  const centred = await shot(
    `<div style="position:absolute;left:0;right:0;top:330px;text-align:center;font:400 40px/1.45 'Segoe UI';color:#fff">Gratitude is part of the request, not a reward after the answer. It comes first.</div>`,
    "linear-gradient(160deg,#8E3B2B,#3a1a40)",
  );
  const cb = nameBlocks(detectText(centred.data, centred.width, centred.height), centred.width, centred.height) as Block[];
  check("reads centred lines on a gradient", cb.length === 1 && cb[0]!.align === "center" && cb[0]!.lines === 2, cb.map((b) => `${b.lines}/${b.align}`).join(","));

  // The remover: the headline area must match the background after the fill.
  const hb = by("headline")!;
  removeText(cover.data, cover.width, cover.height, blocks.filter((b) => !b.keep));
  let worst = 0;
  for (let y = hb.y; y < hb.y + hb.h; y += 3) {
    for (let x = hb.x; x < hb.x + hb.w; x += 3) {
      const i = (y * cover.width + x) * 4;
      worst = Math.max(worst, Math.abs(cover.data[i]! - 0x1e), Math.abs(cover.data[i + 1]! - 0x3a), Math.abs(cover.data[i + 2]! - 0x2f));
    }
  }
  check("removes the text from a flat background", worst <= 6, `largest difference ${worst}`);
  const slot = slotFromBlock(hb, cover.width, cover.height, blocks);
  check("gives a left-aligned box room to the right", slot.box.x <= hb.x && slot.box.x + slot.box.w >= 980 && slot.box.h >= hb.h);

  check("accepts one image for every slide", roleProblem(["every"]) === null);
  check("accepts a cover and the rest", roleProblem(["cover", "rest"]) === null);
  check("refuses two images for the middle slides", roleProblem(["cover", "rest", "middle"]) !== null);
  check("refuses a set without a last slide", roleProblem(["cover", "middle"]) !== null);

  const png = "data:image/png;base64," + Buffer.alloc(200).toString("base64");
  const good: RecreateInput = {
    slug: "x-test",
    name: "X",
    width: 1080,
    height: 1350,
    images: [{ role: "every", clean: png, original: png }],
    slots: [{ name: "headline", role: "every", kind: "short_text", limit: 40, guidance: "", box: { x: 10, y: 10, w: 500, h: 200 }, style: { size: 80, family: "EB Garamond", weight: 700 } }],
  };
  const schema = buildRecreatedSchema(good);
  check("builds a schema with the nearest font weight", schema.slots.headline!.style!.weight === 600 && schema.fonts!.length > 0);
  const refuses = (label: string, input: RecreateInput) => {
    let ok = false;
    try {
      buildRecreatedSchema(input);
    } catch (err) {
      ok = err instanceof RecreateError;
    }
    check(label, ok);
  };
  refuses("refuses two slots with one name", { ...good, slots: [good.slots[0]!, good.slots[0]!] });
  refuses("refuses an unknown font", { ...good, slots: [{ ...good.slots[0]!, style: { size: 40, family: "Comic Sans" } }] });
  refuses("refuses a slide with no text slot", { ...good, images: [{ role: "cover", clean: png, original: png }, { role: "rest", clean: png, original: png }], slots: [{ ...good.slots[0]!, role: "cover" }] });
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
