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
  setSlideAdditions,
  setSlideEdited,
  updateVariant,
  upsertSlide,
} from "../db/repo.js";
import { slideImageCreditCost } from "../credits/rates.js";
import { chargeCredits, InsufficientCreditsError, PlanRequiredError, refundCharge } from "../credits/store.js";
import { stripChromaBackground } from "../llm/cutout.js";
import { imageExtensionOf } from "../llm/imageType.js";
import { overflowDetail, slotFits } from "../render/fitReport.js";
import { renderSlide, type RenderedSlide } from "../render/renderer.js";
import { toAbsolute, toStorageRelative, variantDir, variantZipPath } from "../storage/paths.js";
import { zipSlides } from "../storage/zip.js";
import { nextShapeId, resolveShapeId, slotsForSlide } from "../templates/inject.js";
import { sameCards, withCollage } from "../templates/collage.js";
import { characterSheetPath, readTemplateHtml } from "../templates/registry.js";
import { TOOLS } from "../tools/registry.js";
import {
  isPhotoArtMode,
  type CarouselVariant,
  type SlideAddition,
  type SlideContent,
  type SlideRecord,
  type SlotFit,
  type TemplateRecord,
} from "../types.js";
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
    const { row } = ctx;
    const stray = strayTextSlot(ctx, texts);
    if (stray) return fail("invalid", `slide ${ctx.row.slide_index} has no text slot "${stray}"`);

    const changed = Object.keys(texts).filter((name) => row.content_json[name] !== texts[name]);
    const edited = [...new Set([...row.edited, ...changed])];
    return applySlide(ctx, { ...row.content_json, ...texts }, edited);
  });
}

/**
 * Gives text slots of one slide new text from the writer, such as a cover option. The text is
 * the writer's again, so the slots lose their edited mark, and their addition marks are the new ones.
 */
export function applyWriterText(
  variantId: number,
  slideIndex: number,
  texts: Record<string, string>,
  additions: SlideAddition[],
): Promise<TouchupResult> {
  return withSlide(variantId, slideIndex, async (ctx) => {
    const { row } = ctx;
    const stray = strayTextSlot(ctx, texts);
    if (stray) return fail("invalid", `slide ${row.slide_index} has no text slot "${stray}"`);

    const edited = row.edited.filter((name) => !(name in texts));
    const result = await applySlide(ctx, { ...row.content_json, ...texts }, edited);
    if (result.ok) {
      const kept = row.additions.filter((a) => !(a.slot in texts));
      setSlideAdditions(row.id, [...kept, ...additions.filter((a) => a.slot in texts)]);
    }
    return result;
  });
}

/** The first slot of `texts` that is not a text slot of the slide, or null. */
function strayTextSlot(ctx: SlideContext, texts: Record<string, string>): string | null {
  const { row, template } = ctx;
  const type = typeof row.content_json.type === "string" ? row.content_json.type : undefined;
  const textSlots = slotsForSlide(template.slot_schema, row.slide_index, ctx.slideCount, type).filter(
    (name) => template.slot_schema.slots[name]?.type !== "image",
  );
  return Object.keys(texts).find((name) => !textSlots.includes(name)) ?? null;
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
      if (!result.ok) return result;
      const coverUpdated = await refreshCollage(ctx);
      if (coverUpdated && typeof oldArt === "string" && oldArt) fs.rmSync(toAbsolute(oldArt), { force: true });
      return result;
    }

    if (change.brief) content[change.slot] = change.brief;

    const run = getRun(ctx.variant.run_id);
    const workspaceId = run?.workspace_id ?? null;
    let chargeId: number | null = null;

    // A photo keeps its own background, so only a cutout upload loses a green or magenta screen.
    const photo = isPhotoArtMode(visualMode);
    const uploaded = change.upload && !photo ? stripChromaBackground(change.upload) : change.upload;
    let image = uploaded ?? null;
    if (!image) {
      if (workspaceId !== null) {
        const cost = slideImageCreditCost(visualMode);
        try {
          chargeId = chargeCredits(workspaceId, {
            amount: cost.credits,
            action: cost.action,
            note: `New slide ${photo ? "photo" : "image"} (${template.name})`,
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
        look: template.slot_schema.visuals?.look,
        mood: run?.feel ?? "",
      });
      if (!art.ok) {
        if (workspaceId !== null && chargeId !== null) {
          refundCharge(workspaceId, chargeId, "Auto-refund: slide image failed");
        }
        return fail("art_failed", `the slide art was not made. ${art.error.message}`);
      }
      image = art.imageBuffer;
    }

    // Each change gets a new file, so that a refused change leaves the old art in place.
    const artFile = path.join(
      path.dirname(ctx.imageFile),
      `art-${pad2(slideIndex)}-${change.slot}-${Date.now()}.${imageExtensionOf(image)}`,
    );
    fs.mkdirSync(path.dirname(artFile), { recursive: true });
    fs.writeFileSync(artFile, image);
    content[mediaKey] = toStorageRelative(artFile);

    const result = await applySlide(ctx, content, row.edited);
    if (!result.ok) {
      fs.rmSync(artFile, { force: true });
      if (workspaceId !== null && chargeId !== null) {
        refundCharge(workspaceId, chargeId, "Auto-refund: slide render failed");
      }
      return result;
    }
    // A cover that still shows the old art keeps the old file.
    const coverUpdated = await refreshCollage(ctx);
    if (coverUpdated && typeof oldArt === "string" && oldArt) fs.rmSync(toAbsolute(oldArt), { force: true });
    return result;
  });
}

/**
 * Fills the cards of a list cover again after the art of a later slide
 * changed, and renders the cover. It returns false when the cover keeps its
 * old cards because the render failed.
 */
async function refreshCollage(ctx: SlideContext): Promise<boolean> {
  if (ctx.row.slide_index === 1) return true;
  const rows = listSlidesForVariant(ctx.variant.id);
  const coverRow = rows.find((r) => r.slide_index === 1);
  if (!coverRow) return true;
  const schema = ctx.template.slot_schema;
  const cover = withCollage(schema, coverRow.content_json, rows.map((r) => r.content_json));
  if (!cover || sameCards(schema, cover, coverRow.content_json)) return true;
  const coverFile = coverRow.image_path ? toAbsolute(coverRow.image_path) : slideFileOf(ctx.variant, ctx.template, 1);
  const result = await applySlide({ ...ctx, row: coverRow, imageFile: coverFile }, cover, coverRow.edited);
  if (!result.ok) console.warn(`[touch-up] the cover of variant ${ctx.variant.id} kept its old cards: ${result.message}`);
  return result.ok;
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
