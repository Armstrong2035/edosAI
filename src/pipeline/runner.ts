import { config } from "../config.js";
import {
  createRun,
  createVariant,
  getRun,
  getTemplate,
  getVariant,
  resetVariant,
  listVariantsForRun,
  setRunStatus,
  updateVariant,
} from "../db/repo.js";
import { getArchetype } from "../archetypes/store.js";
import { fitProblem } from "../templates/archetype.js";
import { JobQueue } from "./queue.js";
import { runVariantJob } from "./variantJob.js";
import type { CarouselVariant, GenerationRun, TemplateRecord } from "../types.js";

export const queue = new JobQueue(config.jobConcurrency);

export interface StartRunInput {
  inputText: string;
  templateIds: number[];
  variantsPerTemplate: number;
  /** The key of a shared archetype, for every template. Null lets the model choose. */
  archetype?: string | null;
  /** The idea name, when the run comes from a long text. */
  title?: string | null;
  /** The long text that the idea came from. */
  sourceId?: number | null;
}

/**
 * Creates a run and its variants, then fans the variants out onto the queue.
 * Returns as soon as the work is queued — callers poll the run for progress.
 */
export function startRun(input: StartRunInput): GenerationRun {
  const templates = input.templateIds
    .map((id) => getTemplate(id))
    .filter((t): t is NonNullable<typeof t> => t !== null);

  if (templates.length === 0) {
    throw new Error("No valid templates selected");
  }

  // Refuse an archetype that does not fit a selected style before any work
  // is queued, so the error reaches the person who started the run.
  const key = input.archetype || null;
  if (key) {
    const archetype = getArchetype(key);
    if (!archetype) throw new Error(`there is no format "${key}"`);
    for (const template of templates) {
      const problem = fitProblem(template.slot_schema, template.name, archetype);
      if (problem) throw new Error(problem);
    }
  }

  const run = createRun(
    input.inputText,
    templates.map((t) => t.id),
    input.variantsPerTemplate,
    { title: input.title || null, sourceId: input.sourceId ?? null },
  );

  for (const template of templates) {
    for (let i = 0; i < input.variantsPerTemplate; i++) {
      createVariant(run.id, template.id, i, key);
    }
  }

  setRunStatus(run.id, "running");

  for (const variant of listVariantsForRun(run.id)) {
    const template = templates.find((t) => t.id === variant.template_id)!;
    enqueueVariant(variant, template, input.inputText);
  }

  return run;
}

/** True when a variant is not at work: it passed, or it failed. */
export const isDone = (status: string) => status === "passed" || status === "failed_validation";

/** Queues one variant job. When the last variant of the run is done, the run gets its status. */
function enqueueVariant(variant: CarouselVariant, template: TemplateRecord, inputText: string): void {
  void queue
    .enqueue(async () => {
      try {
        await runVariantJob(variant, template, inputText);
      } catch (err) {
        const message = (err as Error).message ?? String(err);
        console.error(`[variant ${variant.id}] ${message}`);
        updateVariant(variant.id, { status: "failed_validation", error: message });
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
  resetVariant(variant.id);
  setRunStatus(run.id, "running");
  enqueueVariant(getVariant(variant.id)!, template, run.input_text);
}
