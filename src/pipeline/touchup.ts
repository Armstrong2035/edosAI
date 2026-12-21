import fs from "node:fs";
import path from "node:path";
import {
  clearVisionChecks,
  getRun,
  getTemplate,
  getVariant,
  listSlidesForVariant,
  recordVisionCheck,
  saveSlideRender,
  setSlideEdited,
  updateVariant,
  upsertSlide,
} from "../db/repo.js";
import { CREDIT_RATES } from "../credits/rates.js";
import { chargeCredits, InsufficientCreditsError, PlanRequiredError, refundCharge } from "../credits/store.js";
import { stripChromaBackground } from "../llm/cutout.js";
import { overflowDetail, slotFits } from "../render/fitReport.js";
import { renderSlide, type RenderedSlide } from "../render/renderer.js";
import { toAbsolute, toStorageRelative, variantDir, variantZipPath } from "../storage/paths.js";
import { zipSlides } from "../storage/zip.js";
import { nextShapeId, resolveShapeId, slotsForSlide } from "../templates/inject.js";
import { characterSheetPath, readTemplateHtml } from "../templates/registry.js";
import { TOOLS } from "../tools/registry.js";
import type { CarouselVariant, SlideContent, SlideRecord, SlotFit, TemplateRecord } from "../types.js";
import { isDone, settleRun } from "./runner.js";

/**
 * The touch-up of one slide of a finished variant: new text by hand, or a new
 * 3D visual. The slide renders again with auto-fit and the overflow check.
 * A change that still overflows is refused, so the slide keeps its last good
 * render. Then each slide of the variant is checked again: a variant whose
 * last overflow is gone passes and gets a new zip. The other slides stay the
 * same.
 */

/** The longest text of one slot that a request can send. The overflow check sets the real limit. */
export const MAX_SLOT_TEXT_CHARS = 1000;

/**
 * not_found: no such variant, slide or style. busy: the variant is at work.
 * invalid: the request is wrong. overflow: the new text does not fit.
 * art_failed: the 3D visual was not made. render_failed: the slide did not render.
 */
export type TouchupErrorCode =
  | "not_found"
  | "busy"
  | "invalid"
  | "overflow"
  | "art_failed"
  | "render_failed"
  | "no_credits";

export type TouchupResult = { ok: true } | { ok: false; code: TouchupErrorCode; message: string };

const fail = (code: TouchupErrorCode, message: string): TouchupResult => ({ ok: false, code, message });

/** A new 3D visual for an image slot: a new brief for the model, or a PNG that a person uploads. */
export interface ArtChange {
  slot: string;
  brief: string;
  upload: Buffer | null;
}

interface SlideContext {
  variant: CarouselVariant;
  template: TemplateRecord;
  html: string;
  row: SlideRecord;
  slideCount: number;
  /** The PNG of the slide. A touch-up replaces it only when the new render fits. */
  imageFile: string;
}

/** The variants with a touch-up at work. A second touch-up of the same variant is refused. */
const busy = new Set<number>();

/** Reads the texts of a request, as { slot name: text }. It returns the texts, or the message that says what is wrong. */
export function readSlotTexts(raw: unknown): Record<string, string> | string {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return "send the texts as { slot: text }";
  const texts: Record<string, string> = {};
  for (const [slot, value] of Object.entries(raw)) {
    if (typeof value !== "string") return `the text of slot "${slot}" must be a string`;
    const text = value.trim();
    if (!text) return `the text of slot "${slot}" must not be empty`;
    if (text.length > MAX_SLOT_TEXT_CHARS) return `the text of slot "${slot}" must have at most ${MAX_SLOT_TEXT_CHARS} characters`;
    texts[slot] = text;
  }
  if (!Object.keys(texts).length) return "send the text of at least one slot";
  return texts;
}

/** Gives text slots of one slide new text by hand. The changed slots are marked as edited. */
export function editSlideText(variantId: number, slideIndex: number, texts: Record<string, string>): Promise<TouchupResult> {
  return withSlide(variantId, slideIndex, async (ctx) => {
    const { row, template } = ctx;
    const type = typeof row.content_json.type === "string" ? row.content_json.type : undefined;
    const textSlots = slotsForSlide(template.slot_schema, slideIndex, ctx.slideCount, type).filter(
      (name) => template.slot_schema.slots[name]?.type !== "image",
    );
    const stray = Object.keys(texts).find((name) => !textSlots.includes(name));
    if (stray) return fail("invalid", `slide ${slideIndex} has no text slot "${stray}"`);

    const changed = Object.keys(texts).filter((name) => row.content_json[name] !== texts[name]);
    const edited = [...new Set([...row.edited, ...changed])];
    return applySlide(ctx, { ...row.content_json, ...texts }, edited);
  });
}

/** Gives an image slot of one slide a new 3D visual: an upload, or a new one from the model. */
export function replaceSlideArt(variantId: number, slideIndex: number, change: ArtChange): Promise<TouchupResult> {
  return withSlide(variantId, slideIndex, async (ctx) => {
    const { row, template } = ctx;
    if (template.slot_schema.slots[change.slot]?.type !== "image") {
      return fail("invalid", `slot "${change.slot}" is not an image slot`);
    }
    const content: SlideContent = { ...row.content_json };
    const mediaKey = `_media_${change.slot}`;
    const oldArt = content[mediaKey];
    const visualMode = template.slot_schema.visuals?.mode ?? "3d_object";

    // Flat shape styles draw vector art in code: re-rolling picks a matching or next shape without OpenAI.
    if (!change.upload && visualMode === "shape_object") {
      const currentBrief = typeof row.content_json[change.slot] === "string" ? (row.content_json[change.slot] as string) : "";
      const currentShape = resolveShapeId(currentBrief);
      const nextBrief = change.brief?.trim() ?? "";
      if (nextBrief && nextBrief !== currentBrief.trim()) {
        const matched = resolveShapeId(nextBrief);
        content[change.slot] = matched === currentShape ? nextShapeId(currentShape) : matched;
      } else {
        content[change.slot] = nextShapeId(currentShape);
      }
      delete content[mediaKey];
      const result = await applySlide(ctx, content, row.edited);
      if (result.ok && typeof oldArt === "string" && oldArt) fs.rmSync(toAbsolute(oldArt), { force: true });
      return result;
    }

    if (change.brief) content[change.slot] = change.brief;

    const run = getRun(ctx.variant.run_id);
    const workspaceId = run?.workspace_id ?? null;
    let chargeId: number | null = null;

    let png = change.upload ? stripChromaBackground(change.upload) : null;
    if (!png) {
      if (workspaceId !== null) {
        try {
          chargeId = chargeCredits(workspaceId, {
            amount: CREDIT_RATES.slide_image,
            action: "slide_image",
            note: `New slide image (${template.name})`,
            refType: "variant",
            refId: variantId,
          }).ledgerId;
        } catch (err) {
          if (err instanceof InsufficientCreditsError || err instanceof PlanRequiredError) return fail("no_credits", err.message);
          throw err;
        }
      }
      const brief = typeof content[change.slot] === "string" ? (content[change.slot] as string) : "";
      const art = await TOOLS.generate_slide_art({
        kind: "slide_art",
        mode: visualMode,
        visualBrief: brief,
        brandName: template.slot_schema.group,
        characterBrief: template.slot_schema.visuals?.character_brief,
        characterSheetPath: characterSheetPath(template),
      });
      if (!art.ok) {
        if (workspaceId !== null && chargeId !== null) {
          refundCharge(workspaceId, chargeId, "Auto-refund: slide image failed");
        }
        return fail("art_failed", `the 3D visual was not made. ${art.error.message}`);
      }
      png = art.pngBuffer;
    }

    // Each change gets a new file, so that a refused change leaves the old art in place.
    const artFile = path.join(path.dirname(ctx.imageFile), `art-${pad2(slideIndex)}-${change.slot}-${Date.now()}.png`);
    fs.mkdirSync(path.dirname(artFile), { recursive: true });
    fs.writeFileSync(artFile, png);
    content[mediaKey] = toStorageRelative(artFile);

    const result = await applySlide(ctx, content, row.edited);
    if (!result.ok) {
      fs.rmSync(artFile, { force: true });
      if (workspaceId !== null && chargeId !== null) {
        refundCharge(workspaceId, chargeId, "Auto-refund: slide render failed");
      }
    } else if (typeof oldArt === "string" && oldArt) {
      fs.rmSync(toAbsolute(oldArt), { force: true });
    }
    return result;
  });
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function slideFileOf(variant: CarouselVariant, template: TemplateRecord, slideIndex: number): string {
  return path.join(variantDir(variant.run_id, template.slug, variant.variant_index), `slide-${pad2(slideIndex)}.png`);
}

/** Runs one touch-up of a slide, with the variant locked against a second touch-up. */
async function withSlide(
  variantId: number,
  slideIndex: number,
  work: (ctx: SlideContext) => Promise<TouchupResult>,
): Promise<TouchupResult> {
  if (busy.has(variantId)) return fail("busy", "another touch-up of this variant is at work");
  busy.add(variantId);
  try {
    const variant = getVariant(variantId);
    if (!variant) return fail("not_found", "variant not found");
    if (!isDone(variant.status)) return fail("busy", "this variant is still at work");
    const template = getTemplate(variant.template_id);
    if (!template) return fail("not_found", "the style of this variant is gone");
    const rows = listSlidesForVariant(variant.id);
    const row = rows.find((s) => s.slide_index === slideIndex);
    if (!row) return fail("not_found", `slide ${slideIndex} not found`);
    return await work({
      variant,
      template,
      html: readTemplateHtml(template),
      row,
      slideCount: variant.slide_count ?? rows.length,
      imageFile: row.image_path ? toAbsolute(row.image_path) : slideFileOf(variant, template, slideIndex),
    });
  } finally {
    busy.delete(variantId);
  }
}

/**
 * Renders new content for the slide, and keeps it only when each text slot
 * fits. Then it checks the variant again, and runs the advisory vision check
 * on the new image when the variant passes.
 */
async function applySlide(ctx: SlideContext, content: SlideContent, edited: string[]): Promise<TouchupResult> {
  const { variant, template, row } = ctx;
  const trialFile = ctx.imageFile.replace(/\.png$/, ".trial.png");
  let rendered: RenderedSlide;
  try {
    rendered = await renderSlide(template, ctx.html, content, ctx.slideCount, trialFile);
  } catch (err) {
    fs.rmSync(trialFile, { force: true });
    return fail("render_failed", `the slide did not render. ${(err as Error).message}`);
  }
  if (rendered.overflow.offenders.length) {
    fs.rmSync(trialFile, { force: true });
    return fail(
      "overflow",
      rendered.overflow.offenders
        .map((o) => `${o.slot} does not fit, even at the ${o.finalFontSize}px floor. Shorten it to about ${o.suggestedCharTarget} characters.`)
        .join(" "),
    );
  }
  // A rerun can start while the slide renders. The slides of the rerun win.
  if (!isDone(getVariant(variant.id)?.status ?? "")) {
    fs.rmSync(trialFile, { force: true });
    return fail("busy", "this variant started again while the slide rendered");
  }

  fs.renameSync(trialFile, ctx.imageFile);
  upsertSlide(variant.id, row.slide_index, content);
  saveSlideRender(row.id, toStorageRelative(ctx.imageFile), slotFits(rendered.measurements));
  setSlideEdited(row.id, edited);
  clearVisionChecks(row.id);

  try {
    if (await settleVariant(ctx)) await checkSlide(row, ctx.imageFile);
  } catch (err) {
    return fail("render_failed", `the slide is saved, but the check of the other slides failed. ${(err as Error).message}`);
  }
  return { ok: true };
}

/**
 * Checks each slide of the variant after a touch-up. A slide with no fit on
 * record (from before the fit was kept) renders once to get one. The variant
 * passes, with a new zip, when each slot of each slide fits. It returns true
 * when the variant passes.
 */
async function settleVariant(ctx: SlideContext): Promise<boolean> {
  const { variant, template } = ctx;
  const slides: Array<{ slide_index: number; fit: SlotFit[]; image: string }> = [];
  for (const row of listSlidesForVariant(variant.id)) {
    if (row.fit && row.image_path) {
      slides.push({ slide_index: row.slide_index, fit: row.fit, image: toAbsolute(row.image_path) });
      continue;
    }
    const image = row.image_path ? toAbsolute(row.image_path) : slideFileOf(variant, template, row.slide_index);
    const rendered = await renderSlide(template, ctx.html, row.content_json, ctx.slideCount, image);
    const fit = slotFits(rendered.measurements);
    saveSlideRender(row.id, toStorageRelative(image), fit);
    slides.push({ slide_index: row.slide_index, fit, image });
  }

  const detail = overflowDetail(slides);
  if (detail) {
    updateVariant(variant.id, { status: "failed_validation", error: detail });
  } else {
    const zipPath = variantZipPath(variant.run_id, template.slug, variant.variant_index);
    await zipSlides(
      slides.map((s) => s.image),
      zipPath,
    );
    updateVariant(variant.id, { status: "passed", zip_path: toStorageRelative(zipPath), error: null });
  }
  settleRun(variant.run_id);
  return !detail;
}

/** The advisory vision check of a new slide image. As in the variant job, a failed check only logs. */
async function checkSlide(row: SlideRecord, imageFile: string): Promise<void> {
  const checked = await TOOLS.check_slide({ imagePath: imageFile, slideIndex: row.slide_index });
  if (checked.ok) recordVisionCheck(row.id, checked.verdict);
  else if (checked.error.code !== "off") console.warn(`[vision] slide ${row.slide_index}: ${checked.error.message}`);
}
