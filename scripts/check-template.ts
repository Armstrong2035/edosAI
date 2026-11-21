/**
 * Checks a template against the contract in TEMPLATE-CONTRACT.md.
 *
 *   npm run check -- my-brand-v1
 *   npm run check                  (checks every template)
 *
 * The registry already refuses a template with a missing placeholder. This
 * script catches the faults that only appear when the page renders, and that
 * otherwise fail silently:
 *
 *   - an auto-fit box with no fixed height, so overflow can never be detected
 *   - an auto-fit box with more than one child, so the wrong thing is measured
 *   - a line-height in pixels, so the spacing does not shrink with the type
 *   - a request to the network, which the renderer runs without
 */
import { config } from "../src/config.js";
import { closeDb } from "../src/db/index.js";
import { listTemplates } from "../src/db/repo.js";
import { withPage, shutdownBrowser } from "../src/render/browser.js";
import { injectSlide } from "../src/templates/inject.js";
import { readTemplateHtml, syncTemplates } from "../src/templates/registry.js";
import type { SlideContent, TemplateRecord } from "../src/types.js";

interface Finding {
  level: "error" | "warn";
  slot: string;
  message: string;
}

const PROBE = "probe ".repeat(600);

/** Runs the in-page checks. Returns one entry per auto-fit box. */
const IN_PAGE = `(() => {
  // Blocks for other slide roles are hidden. Reveal every one so each box can
  // be measured, whatever class names the template uses.
  var boxes = Array.prototype.slice.call(document.querySelectorAll('[data-autofit]'));
  boxes.forEach(function (box) {
    var el = box;
    while (el && el !== document.body) {
      if (window.getComputedStyle(el).display === 'none') el.style.display = 'block';
      el = el.parentElement;
    }
  });

  return boxes.map(function (box) {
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
  });
})()`;

async function checkTemplate(template: TemplateRecord): Promise<Finding[]> {
  const findings: Finding[] = [];
  const schema = template.slot_schema;
  const html = readTemplateHtml(template);

  // Fill every slot so no box is empty when it is measured.
  const content: SlideContent = { slide_index: 1 };
  for (const [name, def] of Object.entries(schema.slots)) {
    if (def.type !== "auto") content[name] = "Sample copy";
  }
  const filled = injectSlide(html, schema, content, 3);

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
      const measured = (await page.evaluate(IN_PAGE)) as Array<{
        slot: string;
        children: number;
        hasFitMin: boolean;
        lineHeightScales: boolean;
        bounded: boolean;
        boxHeight: number;
      }>;

      return { size: size as { w: number; h: number }, measured };
    } finally {
      page.off("request", onRequest);
    }
  });

  // ---- canvas size --------------------------------------------------------
  if (results.size.w !== template.width || results.size.h !== template.height) {
    findings.push({
      level: "warn",
      slot: "(canvas)",
      message: `the page renders ${results.size.w}x${results.size.h} but the schema says ${template.width}x${template.height}`,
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
  for (const [name, def] of Object.entries(schema.slots)) {
    if (def.type === "auto") continue;
    if (!measuredSlots.has(name)) {
      findings.push({
        level: "error",
        slot: name,
        message: "no [data-autofit] box carries this slot, so it can never be resized or checked",
      });
    }
  }

  // ---- per-box rules ------------------------------------------------------
  for (const m of results.measured) {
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
  const wanted = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const all = syncTemplates();
  const targets = wanted.length ? all.filter((t) => wanted.includes(t.slug)) : all;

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
