import fs from "node:fs";
import path from "node:path";
import { appConfig } from "../app.config.js";
import { validateResponse } from "../llm/validate.js";
import { AUTOFIT_SOURCE, type FitMeasurement } from "../render/autofit.js";
import { withPage } from "../render/browser.js";
import { describeFontProblem, fontGuardSource, type FontProblem } from "../render/fontGuard.js";
import { injectSlide } from "../templates/inject.js";
import { readTemplateHtml } from "../templates/registry.js";
import type { SlideContent, TemplateRecord } from "../types.js";
import {
  heatMap,
  outline,
  pad,
  readPng,
  sideBySide,
  ssimScore,
  writePng,
  type Region,
} from "./compare.js";

/**
 * The match test. It renders a template with the words of the original
 * design and compares the result with the reference image of that design.
 *
 * A slide type passes when the whole slide scores at or above `threshold`,
 * every slot box scores at or above `slotThreshold`, and auto-fit did not
 * shrink the original words. The slot boxes matter: a box that moved 20px barely
 * changes the score of the whole slide, but it changes its own box a lot.
 */

export interface SlotScore {
  slot: string;
  region: Region;
  ssim: number;
  /** True when auto-fit had to shrink the original words. The box is too small. */
  shrank: boolean;
}

export interface TypeScore {
  type: string;
  ssim: number;
  slots: SlotScore[];
  differingPixels: number;
  passed: boolean;
  files: { render: string; diff: string; sideBySide: string };
}

interface Fixtures {
  copy: { slide_count: number; slides: SlideContent[] };
  references: Record<string, string>;
}

function readFixtures(template: TemplateRecord, dir: string): Fixtures {
  const copyPath = path.join(dir, "fixtures", "original-copy.json");
  const refPath = path.join(dir, "fixtures", "references.json");
  if (!fs.existsSync(copyPath)) throw new Error(`${template.slug}: no fixtures/original-copy.json`);
  if (!fs.existsSync(refPath)) throw new Error(`${template.slug}: no fixtures/references.json`);

  // The original words go through the same validation as a model reply. This
  // proves that the schema accepts the design's own copy.
  const raw = JSON.parse(fs.readFileSync(copyPath, "utf8")) as Fixtures["copy"];
  const validated = validateResponse(raw, template.slot_schema);
  return {
    copy: { slide_count: validated.slide_count, slides: validated.slides },
    references: JSON.parse(fs.readFileSync(refPath, "utf8")) as Record<string, string>,
  };
}

/** The box of every visible auto-fit slot, read after auto-fit has run. */
const BOXES = `(() => Array.prototype.slice.call(document.querySelectorAll('[data-autofit]'))
  .filter(function (b) { return b.getClientRects().length > 0; })
  .map(function (b) {
    var r = b.getBoundingClientRect();
    return { slot: b.dataset.slot, x: r.left, y: r.top, w: r.width, h: r.height };
  }))()`;

export async function matchTemplate(
  template: TemplateRecord,
  options: { only?: string; outDir: string; threshold?: number; slotThreshold?: number },
): Promise<TypeScore[]> {
  const threshold = options.threshold ?? appConfig.match.threshold;
  const slotThreshold = options.slotThreshold ?? appConfig.match.slotThreshold;
  const dir = path.dirname(path.resolve(template.html_path));
  const { copy, references } = readFixtures(template, dir);
  const html = readTemplateHtml(template);
  fs.mkdirSync(options.outDir, { recursive: true });

  const slides = copy.slides.filter((s) => !options.only || s.type === options.only);
  if (slides.length === 0) throw new Error(`${template.slug}: no slide of type "${options.only}"`);

  const scores: TypeScore[] = [];

  for (const slide of slides) {
    const type = slide.type!;
    const refFile = references[type];
    if (!refFile) throw new Error(`${template.slug}: no reference image for type "${type}"`);
    const reference = readPng(path.join(dir, refFile));

    const files = {
      render: path.join(options.outDir, `${type}-render.png`),
      diff: path.join(options.outDir, `${type}-diff.png`),
      sideBySide: path.join(options.outDir, `${type}-side-by-side.png`),
    };

    // The same steps as the renderer: inject, load, fonts, auto-fit, shoot.
    const filled = injectSlide(html, template.slot_schema, slide, copy.slide_count);
    const { fits, boxes } = await withPage(async (page) => {
      await page.setViewportSize({ width: template.width, height: template.height });
      await page.setContent(filled, { waitUntil: "load" });
      await page.evaluate("document.fonts.ready");

      const problems = (await page.evaluate(
        fontGuardSource(template.slot_schema.fonts ?? []),
      )) as FontProblem[];
      const errors = problems.filter((p) => p.level === "error");
      if (errors.length > 0) {
        throw new Error(errors.map((p) => describeFontProblem(template.slug, p)).join("; "));
      }

      const fitResult = (await page.evaluate(AUTOFIT_SOURCE)) as FitMeasurement[];
      const boxResult = (await page.evaluate(BOXES)) as Array<Region & { slot: string }>;
      await page.screenshot({
        path: files.render,
        type: "png",
        clip: { x: 0, y: 0, width: template.width, height: template.height },
      });
      return { fits: fitResult, boxes: boxResult };
    });

    const render = readPng(files.render);
    const slotScores: SlotScore[] = boxes.map((b) => {
      const region = pad(b, 8);
      const fit = fits.find((f) => f.slot === b.slot);
      return {
        slot: b.slot,
        region,
        ssim: ssimScore(reference, render, region),
        shrank: !!fit && fit.finalFontSize < fit.startFontSize,
      };
    });
    const whole = ssimScore(reference, render);

    const diff = heatMap(reference, render);
    writePng(files.diff, diff.image);

    // Reference | render | heat map. Each slot box is outlined on the heat
    // map: green when it passes, red when it fails.
    const marked = { ...diff.image, data: new Uint8ClampedArray(diff.image.data) };
    for (const s of slotScores) {
      outline(marked, s.region, s.ssim >= slotThreshold ? [40, 170, 80] : [220, 30, 50]);
    }
    writePng(files.sideBySide, sideBySide([reference, render, marked]));

    const passed = whole >= threshold && slotScores.every((s) => s.ssim >= slotThreshold && !s.shrank);
    scores.push({ type, ssim: whole, slots: slotScores, differingPixels: diff.differing, passed, files });
  }

  return scores;
}
