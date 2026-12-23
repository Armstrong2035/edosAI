import fs from "node:fs";
import path from "node:path";
import { config, visionEnabled } from "../config.js";
import {
  getRun,
  listSlidesForVariant,
  recordVisionCheck,
  saveSlideRender,
  setSlideAdditions,
  updateVariant,
  upsertSlide,
} from "../db/repo.js";
import { findBrandByName } from "../brands/store.js";
import { isWritten, slotsForSlide, withFixedText, type BrandText } from "../templates/inject.js";
import { withCollage } from "../templates/collage.js";
import { imageExtensionOf } from "../llm/imageType.js";
import { characterSheetPath, readTemplateHtml } from "../templates/registry.js";
import { renderSlide, renderSlides, type RenderedSlide } from "../render/renderer.js";
import { overflowDetail, slotFits } from "../render/fitReport.js";
import { toStorageRelative, variantDir, variantZipPath } from "../storage/paths.js";
import { zipSlides } from "../storage/zip.js";
import { getArchetype } from "../archetypes/store.js";
import { compileTonePrompt } from "../tones/compile.js";
import { TOOLS } from "../tools/registry.js";
import { isCodeArtMode, type CarouselVariant, type SlideContent, type TemplateRecord } from "../types.js";

/**
 * The brand of a style: the values that its fixed text can name, and the
 * writing style that the slide writer follows. The brand is in the workspace
 * of the style. A style group with no brand record still has a name.
 */
function brandOf(
  template: TemplateRecord,
): { text: BrandText | null; brief: string; toneKey: string; writingStyle: string } {
  const group = template.slot_schema.group?.trim();
  if (!group) return { text: null, brief: "", toneKey: "", writingStyle: "" };
  const brand = template.workspace_id === null ? null : findBrandByName(template.workspace_id, group);
  if (!brand) return { text: { name: group, handle: "", website: "" }, brief: "", toneKey: "", writingStyle: "" };
  return {
    text: { name: brand.name, handle: brand.handle, website: brand.website },
    brief: brand.brief,
    toneKey: brand.tone_key,
    writingStyle: brand.writing_style,
  };
}

/**
 * What the slide writer reads besides the input text: the archetype of the variant, the brand
 * of the style with its tone, and the feel of the run. The cover options read the same.
 */
export function writerInputsFor(variant: CarouselVariant, template: TemplateRecord) {
  // A deleted archetype leaves the key on the variant. The model then chooses.
  // The style and its run are in one workspace, so the style names the workspace of the archetype.
  const archetype =
    variant.archetype && template.workspace_id !== null ? getArchetype(template.workspace_id, variant.archetype) : null;
  const brand = brandOf(template);
  const run = getRun(variant.run_id);
  const compiledTone = compileTonePrompt({
    workspaceId: template.workspace_id,
    runToneKey: run?.tone_key ?? null,
    brandToneKey: brand.toneKey,
    brandWritingStyle: brand.writingStyle,
    brandBrief: brand.brief,
  });
  return { archetype, brand, compiledTone, feel: run?.feel ?? "" };
}

/** Picks the slides that the layout checker reads, at the configured sample rate. */
function sampleSlideIndices(count: number): Set<number> {
  const picked = new Set<number>();
  if (!visionEnabled || count === 0) return picked;

  const target = Math.max(1, Math.round(count * config.vision.sampleRate));
  while (picked.size < Math.min(target, count)) {
    picked.add(1 + Math.floor(Math.random() * count));
  }
  return picked;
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
 *
 * The tools return what they made. This job is the one place that saves it.
 */
export async function runVariantJob(
  variant: CarouselVariant,
  template: TemplateRecord,
  inputText: string,
): Promise<void> {
  const templateHtml = readTemplateHtml(template);
  const outDir = variantDir(variant.run_id, template.slug, variant.variant_index);
  const { archetype, brand, compiledTone, feel } = writerInputsFor(variant, template);

  // --- 1. content -----------------------------------------------------------
  const written = await TOOLS.write_slides({
    inputText,
    schema: template.slot_schema,
    variantIndex: variant.variant_index,
    archetype,
    writingStyle: compiledTone,
    feel,
  });
  // The runner records the message on the variant and marks it failed_validation.
  if (!written.ok) throw new Error(written.error.message);
  const { raw, additions } = written;
  const slideCount = written.content.slide_count;
  // The writer does not write a slot with fixed text, such as a link. It takes the brand's value here.
  const slides = withFixedText(written.content.slides, template.slot_schema, brand.text);

  updateVariant(variant.id, {
    slide_count: slideCount,
    deepseek_raw_response: raw,
    status: "content_ready",
    error: null,
  });

  const contentByIndex = new Map<number, SlideContent>();
  for (const slide of slides) {
    const saved = upsertSlide(variant.id, slide.slide_index, slide);
    setSlideAdditions(
      saved.id,
      additions.filter((a) => a.slide_index === slide.slide_index).map(({ slot, note, by }) => ({ slot, note, by })),
    );
    contentByIndex.set(slide.slide_index, slide);
  }

  // --- 1b. Cutout visuals for any "image" slots (skipped for the art that code draws) ---
  const hasImageSlots = Object.values(template.slot_schema.slots).some((d) => d.type === "image");
  const visualMode = template.slot_schema.visuals?.mode ?? "3d_object";
  if (hasImageSlots && !isCodeArtMode(visualMode)) {
    fs.mkdirSync(outDir, { recursive: true });
    const sheetPath = characterSheetPath(template);

    await Promise.all(
      slides.map(async (slide) => {
        const slideType = typeof slide.type === "string" ? slide.type : undefined;
        const activeSlots = slotsForSlide(
          template.slot_schema,
          slide.slide_index,
          slideCount,
          slideType,
        );
        let updated = false;
        for (const slotName of activeSlots) {
          if (template.slot_schema.slots[slotName]?.type !== "image") continue;
          const brief = typeof slide[slotName] === "string" ? slide[slotName] : "";
          const art = await TOOLS.generate_slide_art({
            kind: "slide_art",
            mode: visualMode,
            visualBrief: brief,
            brandName: template.slot_schema.group,
            characterBrief: template.slot_schema.visuals?.character_brief,
            characterSheetPath: sheetPath,
            look: template.slot_schema.visuals?.look,
            mood: feel,
          });
          if (!art.ok) {
            console.warn(
              `[variant ${variant.id}] slide art failed for slide ${slide.slide_index}.${slotName}: ${art.error.message}`,
            );
            continue;
          }
          const artFile = path.join(
            outDir,
            `art-${String(slide.slide_index).padStart(2, "0")}-${slotName}.${imageExtensionOf(art.imageBuffer)}`,
          );
          fs.writeFileSync(artFile, art.imageBuffer);
          slide[`_media_${slotName}`] = toStorageRelative(artFile);
          updated = true;
        }
        if (updated) {
          upsertSlide(variant.id, slide.slide_index, slide);
        }
      }),
    );
  }

  // --- 1c. The cards of a list cover show the art of the later slides ---------
  const coverIndex = slides.findIndex((slide) => slide.slide_index === 1);
  const cover = coverIndex >= 0 ? withCollage(template.slot_schema, slides[coverIndex]!, slides) : null;
  if (cover) {
    slides[coverIndex] = cover;
    contentByIndex.set(1, cover);
    upsertSlide(variant.id, 1, cover);
  }

  // --- 2. render + DOM overflow check ---------------------------------------
  let rendered = await renderSlides(template, templateHtml, slides, outDir);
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
        // Fixed text comes from the brand. The model must not rewrite it, so it fails the check as it is.
        if (typeof current !== "string" || !isWritten(template.slot_schema.slots[offender.slot])) continue;

        const rewritten = await TOOLS.rewrite_slot({
          inputText,
          schema: template.slot_schema,
          archetype,
          slideIndex: slide.slide_index,
          slotName: offender.slot,
          currentText: current,
          targetChars: offender.suggestedCharTarget,
          writingStyle: brand.writingStyle,
        });
        if (!rewritten.ok) {
          console.warn(
            `[variant ${variant.id}] slot rewrite failed for slide ${slide.slide_index}.${offender.slot}: ${rewritten.error.message}`,
          );
          continue;
        }
        if (rewritten.text && rewritten.text.length < current.length) {
          content[offender.slot] = rewritten.text;
          changed = true;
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
          slideCount,
          path.join(outDir, `slide-${String(slide.slide_index).padStart(2, "0")}.png`),
        ),
      );
    }

    rendered = rendered.map((r) => rerendered.get(r.slide_index) ?? r);
    offending = rendered.filter((r) => r.overflow.offenders.length > 0);
  }

  // Record images regardless — a failed variant is still worth inspecting.
  // The fit of each slide stays with it, for the touch-up.
  const slideRows = listSlidesForVariant(variant.id);
  for (const row of slideRows) {
    const match = rendered.find((r) => r.slide_index === row.slide_index);
    if (match) saveSlideRender(row.id, toStorageRelative(match.image_path), slotFits(match.measurements));
  }

  if (offending.length > 0) {
    const detail = overflowDetail(offending.map((o) => ({ slide_index: o.slide_index, fit: slotFits(o.measurements) })));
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

    // A failed check never fails a variant that rendered clean. This layer advises; it does not gate.
    const checked = await TOOLS.check_slide({ imagePath: slide.image_path, slideIndex });
    if (checked.ok) recordVisionCheck(row.id, checked.verdict);
    else console.warn(`[vision] slide ${slideIndex}: ${checked.error.message}`);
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
