import { config } from "../config.js";
import { carouselCreditCost, type CreditAction } from "../credits/rates.js";
import { chargeCredits, chargeCreditsBatch, latestChargeFor, refundCharge } from "../credits/store.js";
import { db } from "../db/index.js";
import {
  createRun,
  createVariant,
  getRun,
  getTemplate,
  getVariant,
  resetVariant,
  listUnfinishedVariants,
  listVariantsForRun,
  setRunStatus,
  updateVariant,
} from "../db/repo.js";
import { getArchetype, listUnownedOrStarterArchetypes } from "../archetypes/store.js";
import { fitProblem } from "../templates/archetype.js";
import { normalizeToneKey } from "../tones/store.js";
import { JobQueue } from "./queue.js";
import { runVariantJob } from "./variantJob.js";
import type { CarouselVariant, GenerationRun, TemplateRecord } from "../types.js";

export const queue = new JobQueue(config.jobConcurrency);

/** The ledger actions of a carousel charge. A touch-up of the same variant uses other actions. */
const CAROUSEL_ACTIONS: readonly CreditAction[] = ["standard_carousel", "premium_carousel", "photo_carousel"];

/** The charge of one variant, so that a refund finds the variant's own charge. */
function chargeOfVariant(variant: CarouselVariant, template: TemplateRecord, note: string) {
  const cost = carouselCreditCost(template);
  return { amount: cost.credits, action: cost.action, note, refType: "variant", refId: variant.id };
}

export interface StartRunInput {
  /** The workspace that owns the run. Each style must belong to it. Null only for the terminal tools before a claim. */
  workspaceId: number | null;
  inputText: string;
  templateIds: number[];
  variantsPerTemplate: number;
  /** The key of a shared archetype, for every template. Null lets the model choose. */
  archetype?: string | null;
  /** The idea name, when the run comes from a long text. */
  title?: string | null;
  /** The long text that the idea came from. */
  sourceId?: number | null;
  /** Optional writing tone override (`plain_simple` or `custom:<id>`). */
  toneKey?: string | null;
  /** How the person wants the carousel to feel, or null for no wish. */
  feel?: string | null;
}

/**
 * Creates a run and its variants, then fans the variants out onto the queue.
 * Returns as soon as the work is queued — callers poll the run for progress.
 */
export function startRun(input: StartRunInput): GenerationRun {
  const templates = input.templateIds
    .map((id) => getTemplate(id))
    .filter((t): t is NonNullable<typeof t> => t !== null && t.workspace_id === input.workspaceId);

  if (templates.length === 0) {
    throw new Error("No valid templates selected");
  }

  // Refuse an archetype that does not fit a selected style before any work
  // is queued, so the error reaches the person who started the run.
  const key = input.archetype || null;
  if (key) {
    const archetype =
      input.workspaceId === null
        ? (listUnownedOrStarterArchetypes().find((a) => a.key === key) ?? null)
        : getArchetype(input.workspaceId, key);
    if (!archetype) throw new Error(`there is no format "${key}"`);
    for (const template of templates) {
      const problem = fitProblem(template.slot_schema, template.name, archetype);
      if (problem) throw new Error(problem);
    }
  }

  const toneKey = normalizeToneKey(input.workspaceId, input.toneKey) || null;

  const templateOf = (variant: CarouselVariant) => templates.find((t) => t.id === variant.template_id)!;

  // One transaction: a refused charge leaves no run, and a failed insert takes no credits. Each charge
  // names its variant, so the refund of a failed variant gives back that variant's own charge.
  const { run, jobs } = db().transaction(() => {
    const run = createRun(
      input.workspaceId,
      input.inputText,
      templates.map((t) => t.id),
      input.variantsPerTemplate,
      { title: input.title || null, sourceId: input.sourceId ?? null, toneKey, feel: input.feel || null },
    );
    for (const template of templates) {
      for (let i = 0; i < input.variantsPerTemplate; i++) {
        createVariant(run.id, template.id, i, key);
      }
    }
    setRunStatus(run.id, "running");

    const variants = listVariantsForRun(run.id);
    const charges =
      input.workspaceId !== null
        ? chargeCreditsBatch(
            input.workspaceId,
            variants.map((variant) => chargeOfVariant(variant, templateOf(variant), `${templateOf(variant).name} carousel`)),
          )
        : [];
    return { run, jobs: variants.map((variant, idx) => ({ variant, chargeId: charges[idx]?.ledgerId ?? null })) };
  }).immediate();

  for (const { variant, chargeId } of jobs) {
    enqueueVariant(variant, templateOf(variant), input.inputText, input.workspaceId, chargeId);
  }
  return run;
}

/** True when a variant is not at work: it passed, or it failed. */
export const isDone = (status: string) => status === "passed" || status === "failed_validation";

/** Queues one variant job. When a charged variant fails, its credits are automatically refunded. */
function enqueueVariant(
  variant: CarouselVariant,
  template: TemplateRecord,
  inputText: string,
  workspaceId: number | null,
  chargeId: number | null,
): void {
  void queue
    .enqueue(async () => {
      try {
        await runVariantJob(variant, template, inputText);
      } catch (err) {
        const message = (err as Error).message ?? String(err);
        console.error(`[variant ${variant.id}] ${message}`);
        updateVariant(variant.id, { status: "failed_validation", error: message });
      }
      if (workspaceId !== null && chargeId !== null) {
        const finalStatus = getVariant(variant.id)?.status;
        if (finalStatus !== "passed") {
          refundCharge(workspaceId, chargeId, `Auto-refund: ${template.name} failed`);
        }
      }
    })
    .finally(() => settleRun(variant.run_id));
}

/** Sets the status of a run when each of its variants is done. A rerun can still be at work. */
export function settleRun(runId: number): void {
  const finished = listVariantsForRun(runId);
  if (!finished.every((v) => isDone(v.status))) return;
  const passed = finished.filter((v) => v.status === "passed").length;
  setRunStatus(runId, passed ? "complete" : "failed");
  console.log(`[run ${runId}] done — ${passed}/${finished.length} variants passed`);
}

/**
 * Runs one finished variant again with the same input, style and archetype.
 * The model writes new wording. Throws when the variant is still at work.
 */
export function rerunVariant(variantId: number): void {
  const variant = getVariant(variantId);
  if (!variant) throw new Error("version not found");
  if (!isDone(variant.status)) throw new Error("this version is still in progress");
  const run = getRun(variant.run_id);
  const template = getTemplate(variant.template_id);
  if (!run || !template) throw new Error("the carousels or their style are gone");
  const workspaceId = run.workspace_id;
  // One transaction: a failed reset takes no credits.
  const chargeId = db().transaction((): number | null => {
    const charge =
      workspaceId !== null ? chargeCredits(workspaceId, chargeOfVariant(variant, template, `Rerun ${template.name}`)) : null;
    resetVariant(variant.id);
    setRunStatus(run.id, "running");
    return charge?.ledgerId ?? null;
  }).immediate();
  enqueueVariant(getVariant(variant.id)!, template, run.input_text, workspaceId, chargeId);
}

export const INTERRUPTED_ERROR = "The server stopped before this version was done. Any credits that it used came back. Run it again.";

/**
 * Fails each variant that a stop of the server left unfinished, gives back its carousel charge, and
 * settles its run. The queue keeps its jobs in memory, so a restart, a deploy or a crash loses them.
 * Call it once at start-up, before the server takes requests. It assumes one app process for each
 * database, which the Render handover makes sure of. Returns the number of variants that it failed.
 */
export function failInterruptedVariants(): number {
  const unfinished = listUnfinishedVariants();
  for (const variant of unfinished) {
    updateVariant(variant.id, { status: "failed_validation", error: INTERRUPTED_ERROR });
    const workspaceId = getRun(variant.run_id)?.workspace_id ?? null;
    if (workspaceId === null) continue;
    // The newest carousel charge of the variant belongs to the attempt that the stop cut off.
    const chargeId = latestChargeFor(workspaceId, { type: "variant", id: variant.id }, CAROUSEL_ACTIONS);
    if (chargeId !== null) refundCharge(workspaceId, chargeId, "Auto-refund: the server stopped during the job");
  }
  for (const runId of new Set(unfinished.map((v) => v.run_id))) settleRun(runId);
  return unfinished.length;
}
