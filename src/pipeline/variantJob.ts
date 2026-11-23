import path from "node:path";
import { config, usingMockLLM } from "../config.js";
import { generateContent, rewriteSlot } from "../llm/deepseek.js";
import { generateMockContent, mockRewriteSlot } from "../llm/mock.js";
import {
  listSlidesForVariant,
  recordVisionCheck,
  setSlideImage,
  updateVariant,
  upsertSlide,
} from "../db/repo.js";
import { readTemplateHtml } from "../templates/registry.js";
import { renderSlide, renderSlides, type RenderedSlide } from "../render/renderer.js";
import { toStorageRelative, variantDir, variantZipPath } from "../storage/paths.js";
import { zipSlides } from "../storage/zip.js";
import { sampleSlideIndices, visionCheckSlide } from "../vision/check.js";
import { getArchetype } from "../archetypes/store.js";
import type { Archetype, CarouselVariant, SlideContent, TemplateRecord } from "../types.js";

function generate(
  inputText: string,
  template: TemplateRecord,
  variantIndex: number,
  archetype: Archetype | null,
) {
  return usingMockLLM
    ? Promise.resolve(generateMockContent(inputText, template.slot_schema, variantIndex, archetype))
    : generateContent(inputText, template.slot_schema, variantIndex, archetype);
}

function rewrite(
  inputText: string,
  template: TemplateRecord,
  slideIndex: number,
  slot: string,
  current: string,
  target: number,
  archetype: Archetype | null,
): Promise<string> {
  return usingMockLLM
    ? Promise.resolve(mockRewriteSlot(current, target))
    : rewriteSlot(inputText, template.slot_schema, slideIndex, slot, current, target, archetype);
}

/**
 * The full pipeline for one variant:
 *
 *   content -> inject -> render (auto-fit) -> overflow check
 *           -> retry overflowing slots once -> re-render -> zip
 *
 * A variant that still overflows after the retry is marked failed_validation
 * rather than blocking the run. Because several variants exist per template,
 * losing one means fewer options in the batch, not a stalled batch.
 */
export async function runVariantJob(
  variant: CarouselVariant,
  template: TemplateRecord,
  inputText: string,
): Promise<void> {
  const templateHtml = readTemplateHtml(template);
  const outDir = variantDir(variant.run_id, template.slug, variant.variant_index);
  // A deleted archetype leaves the key on the variant. The model then chooses.
  const archetype = variant.archetype ? getArchetype(variant.archetype) : null;

  // --- 1. content -----------------------------------------------------------
  const { validated, raw } = await generate(
    inputText,
    template,
    variant.variant_index,
    archetype,
  );

  updateVariant(variant.id, {
    slide_count: validated.slide_count,
    deepseek_raw_response: raw,
    status: "content_ready",
    error: null,
  });

  const contentByIndex = new Map<number, SlideContent>();
  for (const slide of validated.slides) {
    upsertSlide(variant.id, slide.slide_index, slide);
    contentByIndex.set(slide.slide_index, slide);
  }

  // --- 2. render + DOM overflow check ---------------------------------------
  let rendered = await renderSlides(template, templateHtml, validated.slides, outDir);
  let offending = rendered.filter((r) => r.overflow.offenders.length > 0);

  // --- 3. one retry with "too long" feedback --------------------------------
  if (offending.length > 0 && config.enableRetry) {
    const rerendered = new Map<number, RenderedSlide>();

    for (const slide of offending) {
      const content = contentByIndex.get(slide.slide_index);
      if (!content) continue;

      let changed = false;
      for (const offender of slide.overflow.offenders) {
        const current = content[offender.slot];
        if (typeof current !== "string") continue;

        try {
          const shorter = await rewrite(
            inputText,
            template,
            slide.slide_index,
            offender.slot,
            current,
            offender.suggestedCharTarget,
            archetype,
          );
          if (shorter && shorter.length < current.length) {
            content[offender.slot] = shorter;
            changed = true;
          }
        } catch (err) {
          console.warn(
            `[variant ${variant.id}] slot rewrite failed for slide ${slide.slide_index}.${offender.slot}: ${
              (err as Error).message
            }`,
          );
        }
      }

      if (!changed) continue;

      upsertSlide(variant.id, slide.slide_index, content);
      rerendered.set(
        slide.slide_index,
        await renderSlide(
          template,
          templateHtml,
          content,
          validated.slide_count,
          path.join(outDir, `slide-${String(slide.slide_index).padStart(2, "0")}.png`),
        ),
      );
    }

    rendered = rendered.map((r) => rerendered.get(r.slide_index) ?? r);
    offending = rendered.filter((r) => r.overflow.offenders.length > 0);
  }

  // Record images regardless — a failed variant is still worth inspecting.
  const slideRows = listSlidesForVariant(variant.id);
  for (const row of slideRows) {
    const match = rendered.find((r) => r.slide_index === row.slide_index);
    if (match) setSlideImage(row.id, toStorageRelative(match.image_path));
  }

  if (offending.length > 0) {
    const detail = offending
      .map(
        (o) =>
          `slide ${o.slide_index}: ${o.overflow.offenders
            .map((f) => `${f.slot} still overflows at the ${f.finalFontSize}px floor`)
            .join("; ")}`,
      )
      .join(" | ");

    updateVariant(variant.id, { status: "failed_validation", error: detail });
    return;
  }

  updateVariant(variant.id, { status: "rendered" });

  // --- 4. sampled vision check (advisory, never fails the variant) ----------
  const sampled = sampleSlideIndices(rendered.length);
  for (const slideIndex of sampled) {
    const slide = rendered.find((r) => r.slide_index === slideIndex);
    const row = slideRows.find((s) => s.slide_index === slideIndex);
    if (!slide || !row) continue;

    const verdict = await visionCheckSlide(slide.image_path, slideIndex);
    if (verdict) recordVisionCheck(row.id, verdict);
  }

  // --- 5. zip deliverable ---------------------------------------------------
  const zipPath = variantZipPath(variant.run_id, template.slug, variant.variant_index);
  await zipSlides(
    rendered.map((r) => r.image_path),
    zipPath,
  );

  updateVariant(variant.id, {
    status: "passed",
    zip_path: toStorageRelative(zipPath),
    error: null,
  });
}
