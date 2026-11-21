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
import { shutdownBrowser } from "../src/render/browser.js";
import { renderSlide } from "../src/render/renderer.js";
import { readTemplateHtml, syncTemplates } from "../src/templates/registry.js";
import { injectSlide } from "../src/templates/inject.js";

const OUT = path.join(config.storageDir, "_verify");
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;

function check(label: string, ok: boolean, detail = ""): void {
  if (!ok) failures += 1;
  console.log(`  ${ok ? "pass" : "FAIL"}  ${label.padEnd(44)} ${detail}`);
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

  console.log(
    failures === 0
      ? "\nAll validation layers behaving as specified.\n"
      : `\n${failures} check(s) failed.\n`,
  );
  if (failures > 0) process.exitCode = 1;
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
