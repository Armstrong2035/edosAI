import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { toImageDataUrl } from "../llm/openai.js";
import { toAbsolute } from "../storage/paths.js";
import { injectSlide } from "../templates/inject.js";
import { AUTOFIT_SOURCE, type FitMeasurement } from "./autofit.js";
import { withPage } from "./browser.js";
import { describeFontProblem, fontGuardSource, type FontProblem } from "./fontGuard.js";
import type { OverflowReport, SlideContent, TemplateRecord } from "../types.js";

export interface RenderedSlide {
  slide_index: number;
  image_path: string;
  measurements: FitMeasurement[];
  overflow: OverflowReport;
}

/**
 * Renders one slide: inject content, load, auto-fit, check overflow, screenshot.
 *
 * The overflow check runs after auto-fit, so a reported offender means the text
 * still spills at the font-size floor — a real failure, not a sizing hiccup.
 */
/** Resolves any attached `_media_<slot>` file on disk into a local data URI for offline rendering. */
function resolveMediaSlots(schema: TemplateRecord["slot_schema"], content: SlideContent): SlideContent {
  let copy: SlideContent | null = null;
  for (const [name, def] of Object.entries(schema.slots)) {
    if (def.type !== "image") continue;
    const mediaRel = content[`_media_${name}`];
    if (typeof mediaRel !== "string" || !mediaRel) continue;
    const abs = toAbsolute(mediaRel);
    if (!fs.existsSync(abs)) continue;
    const b64 = fs.readFileSync(abs).toString("base64");
    copy ??= { ...content };
    copy[name] = toImageDataUrl(b64);
  }
  return copy ?? content;
}

export async function renderSlide(
  template: TemplateRecord,
  templateHtml: string,
  content: SlideContent,
  slideCount: number,
  outFile: string,
): Promise<RenderedSlide> {
  const html = injectSlide(templateHtml, template.slot_schema, resolveMediaSlots(template.slot_schema, content), slideCount);

  return withPage(async (page) => {
    await page.setViewportSize({ width: template.width, height: template.height });
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate("document.fonts.ready");

    // A template that declares fonts must render in them. A fallback font
    // changes the line breaks and the look, so the slide is refused.
    if (template.slot_schema.fonts?.length) {
      const problems = (await page.evaluate(
        fontGuardSource(template.slot_schema.fonts),
      )) as FontProblem[];
      const errors = problems.filter((p) => p.level === "error");
      if (errors.length > 0) {
        throw new Error(errors.map((p) => describeFontProblem(template.slug, p)).join("; "));
      }
    }

    const measurements = (await page.evaluate(AUTOFIT_SOURCE)) as FitMeasurement[];

    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    await page.screenshot({
      path: outFile,
      type: "png",
      clip: { x: 0, y: 0, width: template.width, height: template.height },
      scale: config.deviceScaleFactor > 1 ? "device" : "css",
    });

    const offenders = measurements
      .filter((m) => !m.fits)
      .map((m) => ({
        slot: m.slot,
        scrollHeight: m.contentHeight,
        clientHeight: m.boxHeight,
        finalFontSize: m.finalFontSize,
        // How much text would plausibly fit at the floor, with headroom so the
        // rewrite is not immediately borderline again.
        suggestedCharTarget: Math.max(
          12,
          Math.floor(m.chars * (m.boxHeight / Math.max(m.contentHeight, 1)) * 0.9),
        ),
      }));

    return {
      slide_index: content.slide_index,
      image_path: outFile,
      measurements,
      overflow: { slide_index: content.slide_index, offenders },
    };
  });
}

/** Renders every slide in a variant. Returns per-slide results in order. */
export async function renderSlides(
  template: TemplateRecord,
  templateHtml: string,
  slides: SlideContent[],
  outDir: string,
): Promise<RenderedSlide[]> {
  const results = await Promise.all(
    slides.map((content) =>
      renderSlide(
        template,
        templateHtml,
        content,
        slides.length,
        path.join(outDir, `slide-${String(content.slide_index).padStart(2, "0")}.png`),
      ),
    ),
  );

  return results.sort((a, b) => a.slide_index - b.slide_index);
}
