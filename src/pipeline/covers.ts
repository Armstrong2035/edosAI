import fs from "node:fs";
import path from "node:path";
import { getRun, getTemplate, getVariant, listCoverOptions, listSlidesForVariant, replaceCoverOptions } from "../db/repo.js";
import { CREDIT_RATES } from "../credits/rates.js";
import { chargeCredits, InsufficientCreditsError, PlanRequiredError, refundCharge } from "../credits/store.js";
import { renderSlide } from "../render/renderer.js";
import { toStorageRelative, variantDir } from "../storage/paths.js";
import { readTemplateHtml } from "../templates/registry.js";
import { TOOLS } from "../tools/registry.js";
import type { CoverOptionRecord, SlotSchema } from "../types.js";
import { isDone } from "./runner.js";
import { applyWriterText, replaceSlideArt, type TouchupErrorCode, type TouchupResult } from "./touchup.js";
import { writerInputsFor } from "./variantJob.js";

/**
 * Other covers for slide 1 of a finished variant, after the masterclass of the
 * Revibe creator: make a few covers, and post the strongest.
 *
 * The writer writes the options (write_cover_options). Each option renders on
 * the cover with the art that the cover has now, as a preview. An option whose
 * text does not fit is dropped. A person then uses one option: its text only,
 * or its text and new art from its art brief. The text is included in each
 * plan. New art costs what a new slide image costs (see replaceSlideArt).
 */

export type CoverErrorCode = TouchupErrorCode | "write_failed";

export type MakeCoversResult =
  | { ok: true; options: CoverOptionRecord[] }
  | { ok: false; code: CoverErrorCode; message: string };

export type UseCoverResult =
  /** artError: the text is on the cover, but its new art was not made. */
  | { ok: true; artError: string | null }
  | { ok: false; code: CoverErrorCode; message: string };

const fail = (code: CoverErrorCode, message: string) => ({ ok: false as const, code, message });

/** The variants with cover options at work. A second request for the same variant is refused. */
const writing = new Set<number>();

/** The text slots of an option, without its art briefs. */
function textSlotsOf(schema: SlotSchema, slots: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(slots).filter(([name]) => schema.slots[name]?.type !== "image"));
}

/** Writes and renders a new set of cover options for a finished variant. The new set replaces the old one. */
export async function makeCoverOptions(variantId: number): Promise<MakeCoversResult> {
  if (writing.has(variantId)) return fail("busy", "the cover options of this version are already at work");
  writing.add(variantId);
  try {
    return await writeAndRender(variantId);
  } finally {
    writing.delete(variantId);
  }
}

async function writeAndRender(variantId: number): Promise<MakeCoversResult> {
  const variant = getVariant(variantId);
  if (!variant) return fail("not_found", "variant not found");
  if (!isDone(variant.status)) return fail("busy", "this version is still at work");
  const template = getTemplate(variant.template_id);
  const run = getRun(variant.run_id);
  if (!template || !run) return fail("not_found", "the style or the run of this version is gone");
  const rows = listSlidesForVariant(variant.id);
  const cover = rows.find((row) => row.slide_index === 1);
  if (!cover) return fail("not_found", "this version has no slide 1");

  let chargeId: number | null = null;
  if (run.workspace_id !== null) {
    try {
      chargeId = chargeCredits(run.workspace_id, {
        amount: CREDIT_RATES.cover_options,
        action: "cover_options",
        note: `Cover options (${template.name})`,
        refType: "variant",
        refId: variant.id,
      }).ledgerId;
    } catch (err) {
      if (err instanceof InsufficientCreditsError || err instanceof PlanRequiredError) return fail("no_credits", err.message);
      throw err;
    }
  }
  const refund = (why: string) => {
    if (run.workspace_id !== null && chargeId !== null) refundCharge(run.workspace_id, chargeId, `Auto-refund: ${why}`);
  };

  const inputs = writerInputsFor(variant, template);
  const written = await TOOLS.write_cover_options({
    inputText: run.input_text,
    schema: template.slot_schema,
    archetype: inputs.archetype,
    slides: rows.map((row) => row.content_json),
    writingStyle: inputs.compiledTone,
    feel: inputs.feel,
  });
  if (!written.ok) {
    refund("the cover options were not written");
    return fail("write_failed", `the cover options were not written. ${written.error.message}`);
  }

  // Each set gets new files, so a browser never shows the preview of an old set.
  const dir = path.join(variantDir(variant.run_id, template.slug, variant.variant_index), "covers");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const html = readTemplateHtml(template);
  const slideCount = variant.slide_count ?? rows.length;
  const stamp = Date.now();
  const kept: Array<{ slots: Record<string, string>; additions: CoverOptionRecord["additions"]; image_path: string }> = [];
  try {
    for (const [i, option] of written.options.entries()) {
      const file = path.join(dir, `cover-${i + 1}-${stamp}.png`);
      const content = { ...cover.content_json, ...textSlotsOf(template.slot_schema, option.slots) };
      const rendered = await renderSlide(template, html, content, slideCount, file);
      if (rendered.overflow.offenders.length) {
        fs.rmSync(file, { force: true });
        continue;
      }
      kept.push({ slots: option.slots, additions: option.additions, image_path: toStorageRelative(file) });
    }
  } catch (err) {
    refund("the cover options did not render");
    return fail("render_failed", `the cover options did not render. ${(err as Error).message}`);
  }
  if (!kept.length) {
    refund("no cover option fit its boxes");
    return fail("overflow", "the text of each cover option was too long for the cover. Try again.");
  }
  return { ok: true, options: replaceCoverOptions(cover.id, kept) };
}

/** The current cover options of a variant, or an empty list. */
export function coverOptionsOf(variantId: number): CoverOptionRecord[] {
  const cover = listSlidesForVariant(variantId).find((row) => row.slide_index === 1);
  return cover ? listCoverOptions(cover.id) : [];
}

/**
 * Puts one option on the cover: its text, and with `withArt` also new art from its art brief.
 * The text goes first. When the art then fails, the text stays, and the result says why.
 */
export async function useCoverOption(variantId: number, optionId: number, withArt: boolean): Promise<UseCoverResult> {
  const option = coverOptionsOf(variantId).find((o) => o.id === optionId);
  if (!option) return fail("not_found", "this cover option is gone. Make new options.");
  const variant = getVariant(variantId);
  const template = variant ? getTemplate(variant.template_id) : null;
  if (!template) return fail("not_found", "the style of this version is gone");

  const schema = template.slot_schema;
  const text: TouchupResult = await applyWriterText(variantId, 1, textSlotsOf(schema, option.slots), option.additions);
  if (!text.ok) return text;
  if (!withArt) return { ok: true, artError: null };

  for (const [slot, brief] of Object.entries(option.slots)) {
    if (schema.slots[slot]?.type !== "image") continue;
    const art = await replaceSlideArt(variantId, 1, { slot, brief, upload: null });
    if (!art.ok) return { ok: true, artError: art.message };
  }
  return { ok: true, artError: null };
}
