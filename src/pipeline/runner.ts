import { config } from "../config.js";
import {
  createRun,
  createVariant,
  getTemplate,
  listVariantsForRun,
  setRunStatus,
  updateVariant,
} from "../db/repo.js";
import { getArchetype } from "../archetypes/store.js";
import { fitProblem } from "../templates/archetype.js";
import { JobQueue } from "./queue.js";
import { runVariantJob } from "./variantJob.js";
import type { GenerationRun } from "../types.js";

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
    if (!archetype) throw new Error(`there is no archetype "${key}"`);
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

  const variants = listVariantsForRun(run.id);
  const jobs = variants.map((variant) => {
    const template = templates.find((t) => t.id === variant.template_id)!;
    return queue.enqueue(async () => {
      try {
        await runVariantJob(variant, template, input.inputText);
      } catch (err) {
        const message = (err as Error).message ?? String(err);
        console.error(`[variant ${variant.id}] ${message}`);
        updateVariant(variant.id, { status: "failed_validation", error: message });
      }
    });
  });

  void Promise.allSettled(jobs).then(() => {
    const finished = listVariantsForRun(run.id);
    const anyPassed = finished.some((v) => v.status === "passed");
    setRunStatus(run.id, anyPassed ? "complete" : "failed");
    console.log(
      `[run ${run.id}] done — ${finished.filter((v) => v.status === "passed").length}/${
        finished.length
      } variants passed`,
    );
  });

  return run;
}
