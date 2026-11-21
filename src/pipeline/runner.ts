import { config } from "../config.js";
import {
  createRun,
  createVariant,
  getTemplate,
  listVariantsForRun,
  setRunStatus,
  updateVariant,
} from "../db/repo.js";
import { JobQueue } from "./queue.js";
import { runVariantJob } from "./variantJob.js";
import type { GenerationRun } from "../types.js";

export const queue = new JobQueue(config.jobConcurrency);

export interface StartRunInput {
  inputText: string;
  templateIds: number[];
  variantsPerTemplate: number;
  /**
   * The archetype to use, by template id. A template that is not in the map
   * lets the model choose the slide types.
   */
  archetypes?: Record<number, string>;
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

  // Refuse an archetype that the template does not declare before any work
  // is queued, so the error reaches the person who started the run.
  for (const [id, name] of Object.entries(input.archetypes ?? {})) {
    const template = templates.find((t) => t.id === Number(id));
    if (!template) throw new Error(`an archetype is set for template ${id}, which is not selected`);
    if (!template.slot_schema.archetypes?.[name]) {
      throw new Error(`template "${template.slug}" has no archetype "${name}"`);
    }
  }

  const run = createRun(
    input.inputText,
    templates.map((t) => t.id),
    input.variantsPerTemplate,
  );

  for (const template of templates) {
    for (let i = 0; i < input.variantsPerTemplate; i++) {
      createVariant(run.id, template.id, i, input.archetypes?.[template.id] ?? null);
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
