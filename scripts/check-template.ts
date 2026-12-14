/**
 * Checks a template against the contract in TEMPLATE-CONTRACT.md.
 *
 *   npm run check -- my-brand-v1
 *   npm run check                  (checks every template)
 *   npm run check -- --dir <path>  (checks one directory, such as a fixture)
 *
 * The registry already refuses a template with a missing placeholder. This
 * script catches the faults that only appear when the page renders, and that
 * otherwise fail silently:
 *
 *   - an auto-fit box with no fixed height, so overflow can never be detected
 *   - an auto-fit box with more than one child, so the wrong thing is measured
 *   - a line-height in pixels, so the spacing does not shrink with the type
 *   - a request to the network, which the renderer runs without
 *   - a font that did not load, so the text renders in a fallback font
 */
import { config } from "../src/config.js";
import { closeDb } from "../src/db/index.js";
import { listTemplates } from "../src/db/repo.js";
import { withPage, shutdownBrowser } from "../src/render/browser.js";
import { describeFontProblem, fontGuardSource, type FontProblem } from "../src/render/fontGuard.js";
import { injectSlide, isTyped } from "../src/templates/inject.js";
import path from "node:path";
import {
  readTemplateHtml,
  syncTemplates,
  templateRecordFromDir,
} from "../src/templates/registry.js";
import type { SlideContent, TemplateRecord } from "../src/types.js";

interface Finding {
  level: "error" | "warn";
  slot: string;
  message: string;
}

const PROBE = "probe ".repeat(600);

/**
 * Runs the in-page checks. Returns one entry per auto-fit box.
 *
 * An older template hides the blocks of the other roles, so `revealHidden`
 * shows every box. A typed template is checked one type at a time, and only
 * the boxes that the type shows are measured.
 */
const inPage = (revealHidden: boolean) => `(() => {
  var boxes = Array.prototype.slice.call(document.querySelectorAll('[data-autofit]'));
  var images = Array.prototype.slice.call(document.querySelectorAll('[data-image-slot]'));
  if (${revealHidden}) {
    // Blocks for other slide roles are hidden. Reveal every one so each box can
    // be measured, whatever class names the template uses.
    boxes.concat(images).forEach(function (box) {
      var el = box;
      while (el && el !== document.body) {
        if (window.getComputedStyle(el).display === 'none') el.style.display = 'block';
        el = el.parentElement;
      }
    });
  } else {
    boxes = boxes.filter(function (box) { return box.getClientRects().length > 0; });
    images = images.filter(function (img) { return img.getClientRects().length > 0; });
  }

  return {
    textBoxes: boxes.map(function (box) {
      var slot = box.dataset.slot || '(unnamed)';
      var children = box.children.length;
      var content = box.firstElementChild;

      // Is the line-height unitless? Double the font size and see whether the
      // line box doubles with it.
      var original = box.style.fontSize;
      box.style.fontSize = '50px';
      var lh50 = parseFloat(window.getComputedStyle(box).lineHeight);
      box.style.fontSize = '100px';
      var lh100 = parseFloat(window.getComputedStyle(box).lineHeight);
      box.style.fontSize = original;
      var scales = !isNaN(lh50) && !isNaN(lh100) && lh100 > lh50 * 1.6;

      // Is the box bounded? Fill it far past capacity and see whether the content
      // grows taller than the box. If it never does, the box has no fixed height,
      // and neither auto-fit nor the overflow check can work on it.
      var bounded = false;
      var before = content ? content.textContent : '';
      if (content) {
        content.textContent = ${JSON.stringify(PROBE)};
        bounded = content.scrollHeight > box.clientHeight + 1;
        content.textContent = before;
      }

      return {
        slot: slot,
        children: children,
        hasFitMin: box.dataset.fitMin !== undefined,
        lineHeightScales: scales,
        bounded: bounded,
        boxHeight: box.clientHeight
      };
    }),
    imageBoxes: images.map(function (img) {
      var rect = img.getBoundingClientRect();
      return {
        slot: img.dataset.imageSlot || '(unnamed)',
        width: rect.width,
        height: rect.height
      };
    })
  };
})()`;

/**
 * One render of the template to check. An older template needs one pass with
 * every slot filled. A typed template needs one pass per slide type.
 */
interface Pass {
  /** The slide type, or null for an older template. */
  type: string | null;
  content: SlideContent;
  /** The slots that must have a visible box in this pass. */
  expected: string[];
  /** The declared faces are the same in every pass, so only one pass reports them. */
  reportDeclared: boolean;
}

function passesFor(template: TemplateRecord): Pass[] {
  const schema = template.slot_schema;

  if (!isTyped(schema)) {
    // Fill every slot so no box is empty when it is measured.
    const content: SlideContent = { slide_index: 1 };
    const expected: string[] = [];
    for (const [name, def] of Object.entries(schema.slots)) {
      if (def.type === "auto") continue;
      content[name] = "Sample copy";
      expected.push(name);
    }
    return [{ type: null, content, expected, reportDeclared: true }];
  }

  return Object.entries(schema.slide_types!).map(([type, def], i) => {
    const content: SlideContent = { slide_index: 1, type };
    for (const name of def.slots) content[name] = "Sample copy";
    return { type, content, expected: def.slots, reportDeclared: i === 0 };
  });
}

async function checkTemplate(template: TemplateRecord): Promise<Finding[]> {
  const html = readTemplateHtml(template);
  const findings: Finding[] = [];
  for (const pass of passesFor(template)) {
    findings.push(...(await checkPass(template, html, pass)));
  }
  return findings;
}

async function checkPass(template: TemplateRecord, html: string, pass: Pass): Promise<Finding[]> {
  const findings: Finding[] = [];
  const schema = template.slot_schema;
  const typed = pass.type !== null;
  // In a typed template, a finding names the type too: "cover/headline".
  const where = (slot: string) => (typed ? `${pass.type}/${slot}` : slot);

  const filled = injectSlide(html, schema, pass.content, 3);

  const external: string[] = [];

  const results = await withPage(async (page) => {
    const onRequest = (req: { url(): string }) => {
      const url = req.url();
      if (!/^(data:|about:|blob:)/.test(url)) external.push(url);
    };
    page.on("request", onRequest);

    try {
      await page.setViewportSize({ width: template.width, height: template.height });
      await page.setContent(filled, { waitUntil: "load" });

      const size = await page.evaluate(
        "({ w: document.body.scrollWidth, h: document.body.scrollHeight })",
      );
      const inPageOut = (await page.evaluate(inPage(!typed))) as {
        textBoxes: Array<{
          slot: string;
          children: number;
          hasFitMin: boolean;
          lineHeightScales: boolean;
          bounded: boolean;
          boxHeight: number;
        }>;
        imageBoxes: Array<{
          slot: string;
          width: number;
          height: number;
        }>;
      };

      // The font guard runs after the boxes are revealed, so it sees the text
      // of every role in an older template.
      const fonts = (await page.evaluate(
        fontGuardSource(schema.fonts ?? []),
      )) as FontProblem[];

      return {
        size: size as { w: number; h: number },
        measured: inPageOut.textBoxes,
        imageBoxes: inPageOut.imageBoxes,
        fonts,
      };
    } finally {
      page.off("request", onRequest);
    }
  });

  // ---- canvas size --------------------------------------------------------
  if (results.size.w !== template.width || results.size.h !== template.height) {
    findings.push({
      level: "warn",
      slot: where("(canvas)"),
      message: `the page renders ${results.size.w}x${results.size.h} but the schema says ${template.width}x${template.height}`,
    });
  }

  // ---- font guard ---------------------------------------------------------
  // A declared face is checked in every pass. Report it once, in the first.
  for (const p of results.fonts) {
    if (p.slot === "(declared)" && !pass.reportDeclared) continue;
    findings.push({
      level: p.level,
      slot: p.slot === "(declared)" ? "(fonts)" : where(p.slot),
      message: describeFontProblem(template.slug, {
        ...p,
        slot: p.slot === "(declared)" ? p.slot : where(p.slot),
      }),
    });
  }

  // ---- network ------------------------------------------------------------
  for (const url of [...new Set(external)]) {
    findings.push({
      level: "error",
      slot: "(network)",
      message: `loads ${url.slice(0, 70)} — the renderer has no network, so this will not appear`,
    });
  }

  // ---- one box per non-auto slot -----------------------------------------
  const measuredSlots = new Set(results.measured.map((m) => m.slot));
  const measuredImages = new Map(results.imageBoxes.map((m) => [m.slot, m]));
  for (const name of pass.expected) {
    if (schema.slots[name]?.type === "image") {
      const img = measuredImages.get(name);
      if (!img) {
        findings.push({
          level: "error",
          slot: where(name),
          message: typed
            ? "no visible [data-image-slot] element carries this image slot when this type renders"
            : "no [data-image-slot] element carries this image slot",
        });
      } else if (img.width <= 0 || img.height <= 0) {
        findings.push({
          level: "error",
          slot: where(name),
          message: `the image slot measures ${Math.round(img.width)}x${Math.round(img.height)}px. Give its frame a fixed non-zero size.`,
        });
      }
      continue;
    }
    if (!measuredSlots.has(name)) {
      findings.push({
        level: "error",
        slot: where(name),
        message: typed
          ? "no visible [data-autofit] box carries this slot when this type renders"
          : "no [data-autofit] box carries this slot, so it can never be resized or checked",
      });
    }
  }

  // A typed slide must not show a box of a slot that its type does not use.
  // That box would render empty, or show a value from a different type.
  if (typed) {
    for (const slot of [...measuredSlots, ...measuredImages.keys()]) {
      if (pass.expected.includes(slot)) continue;
      if (schema.slots[slot]?.type === "auto") continue;
      findings.push({
        level: "error",
        slot: where(slot),
        message: `this box is visible on a "${pass.type}" slide, but the type does not use the slot`,
      });
    }
  }

  // ---- per-box rules ------------------------------------------------------
  for (const raw of results.measured) {
    const m = { ...raw, slot: where(raw.slot) };
    if (m.children !== 1) {
      findings.push({
        level: "error",
        slot: m.slot,
        message: `the auto-fit box holds ${m.children} children. It must hold exactly one.`,
      });
    }
    if (!m.bounded) {
      findings.push({
        level: "error",
        slot: m.slot,
        message:
          "the box grows with its text, so overflow can never be detected. Give it a fixed height and overflow:hidden.",
      });
    }
    if (!m.lineHeightScales) {
      findings.push({
        level: "error",
        slot: m.slot,
        message:
          "the line-height does not scale with the font size. Use a unitless value such as 1.05, not a pixel value.",
      });
    }
    if (!m.hasFitMin) {
      findings.push({
        level: "warn",
        slot: m.slot,
        message: "no data-fit-min, so the floor defaults to 18px. Set one you accept.",
      });
    }
    if (m.boxHeight === 0) {
      findings.push({
        level: "warn",
        slot: m.slot,
        message: "the box measures 0px tall. Check that its parent gives it a height.",
      });
    }
  }

  return findings;
}

async function main(): Promise<void> {
  // --dir <path> checks one template directory outside templates/, such as a
  // test fixture, without adding it to the template picker.
  const args = process.argv.slice(2);
  const dirAt = args.indexOf("--dir");
  const dir = dirAt !== -1 ? args[dirAt + 1] : undefined;
  const wanted = args.filter((a, i) => !a.startsWith("--") && (dirAt === -1 || i !== dirAt + 1));

  const all = syncTemplates();
  const targets = dir
    ? [templateRecordFromDir(path.resolve(dir))]
    : wanted.length
      ? all.filter((t) => wanted.includes(t.slug))
      : all;

  if (targets.length === 0) {
    console.error(`\nNo template matched: ${wanted.join(", ")}\n`);
    process.exitCode = 1;
    return;
  }

  let errors = 0;
  console.log();

  for (const template of targets) {
    let findings: Finding[] = [];
    try {
      findings = await checkTemplate(template);
    } catch (err) {
      findings = [{ level: "error", slot: "(render)", message: (err as Error).message }];
    }

    const bad = findings.filter((f) => f.level === "error").length;
    errors += bad;

    const label = `${template.slug} (${template.slot_schema.kind ?? "html"})`;
    console.log(`${bad === 0 ? "OK  " : "FAIL"}  ${label}`);
    for (const f of findings) {
      console.log(`        ${f.level === "error" ? "error" : "warn "}  ${f.slot}: ${f.message}`);
    }
  }

  console.log(
    errors === 0
      ? `\nEvery template follows the contract.\n`
      : `\n${errors} error(s). See TEMPLATE-CONTRACT.md.\n`,
  );
  if (errors > 0) process.exitCode = 1;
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

export { config };
