import { db } from "./index.js";
import { setModelCallRecorder, type ModelCallReport } from "../llm/gateway.js";
import type {
  CarouselVariant,
  CoverOptionRecord,
  GenerationRun,
  ModelCallRecord,
  RunStatus,
  SlideAddition,
  SlideContent,
  SlideRecord,
  SlotFit,
  SlotSchema,
  TemplateRecord,
  VariantStatus,
  VisionVerdict,
} from "../types.js";

/* ------------------------------------------------------------------ templates */

interface TemplateRow {
  id: number;
  workspace_id: number | null;
  slug: string;
  name: string;
  html_path: string;
  width: number;
  height: number;
  slot_schema: string;
  thumbnail_path: string | null;
}

function toTemplate(row: TemplateRow): TemplateRecord {
  return { ...row, slot_schema: JSON.parse(row.slot_schema) as SlotSchema };
}

/**
 * Writes the row of a template folder. A new row has no workspace: the code
 * that made the folder gives it one with setTemplateWorkspace, and a folder
 * that a developer added goes to the owner workspace at the next start. A
 * sync never changes the workspace of a row.
 */
export function upsertTemplate(t: {
  slug: string;
  name: string;
  html_path: string;
  width: number;
  height: number;
  slot_schema: SlotSchema;
}): TemplateRecord {
  db()
    .prepare(
      `INSERT INTO templates (slug, name, html_path, width, height, slot_schema, active)
       VALUES (@slug, @name, @html_path, @width, @height, @slot_schema, 1)
       ON CONFLICT(slug) DO UPDATE SET
         name = excluded.name,
         html_path = excluded.html_path,
         width = excluded.width,
         height = excluded.height,
         slot_schema = excluded.slot_schema,
         active = 1`,
    )
    .run({ ...t, slot_schema: JSON.stringify(t.slot_schema) });

  return getTemplateBySlug(t.slug)!;
}

/**
 * Hides templates whose directory has gone, so a deleted or renamed template
 * leaves the picker. The row itself stays, because past runs reference it and
 * still need a readable name.
 */
export function deactivateMissingTemplates(liveSlugs: string[]): number {
  const placeholders = liveSlugs.map(() => "?").join(",");
  const sql = liveSlugs.length
    ? `UPDATE templates SET active = 0 WHERE active = 1 AND slug NOT IN (${placeholders})`
    : `UPDATE templates SET active = 0 WHERE active = 1`;

  return db().prepare(sql).run(...liveSlugs).changes;
}

export function getTemplateBySlug(slug: string): TemplateRecord | null {
  const row = db().prepare(`SELECT * FROM templates WHERE slug = ?`).get(slug) as
    | TemplateRow
    | undefined;
  return row ? toTemplate(row) : null;
}

export function getTemplate(id: number): TemplateRecord | null {
  const row = db().prepare(`SELECT * FROM templates WHERE id = ?`).get(id) as
    | TemplateRow
    | undefined;
  return row ? toTemplate(row) : null;
}

/** The styles of one workspace that still exist on disk. This is what the picker shows. */
export function listTemplates(workspaceId: number): TemplateRecord[] {
  const rows = db()
    .prepare(`SELECT * FROM templates WHERE active = 1 AND workspace_id = ? ORDER BY id`)
    .all(workspaceId) as TemplateRow[];
  return rows.map(toTemplate);
}

/** Every template on disk, of every workspace, for the start-up work and the terminal tools. */
export function listAllTemplates(): TemplateRecord[] {
  const rows = db().prepare(`SELECT * FROM templates WHERE active = 1 ORDER BY id`).all() as TemplateRow[];
  return rows.map(toTemplate);
}

/** Gives a new style to the workspace that made it. */
export function setTemplateWorkspace(slug: string, workspaceId: number | null): void {
  db().prepare(`UPDATE templates SET workspace_id = ? WHERE slug = ?`).run(workspaceId, slug);
}

/** Gives each template with no workspace, such as a folder that a developer added, to the workspace. */
export function assignUnownedTemplates(workspaceId: number): number {
  return db().prepare(`UPDATE templates SET workspace_id = ? WHERE workspace_id IS NULL`).run(workspaceId).changes;
}

export function setTemplateThumbnail(id: number, thumbnailPath: string): void {
  db().prepare(`UPDATE templates SET thumbnail_path = ? WHERE id = ?`).run(thumbnailPath, id);
}

/* ----------------------------------------------------------------------- runs */

interface RunRow {
  id: number;
  workspace_id: number | null;
  input_text: string;
  title: string | null;
  source_id: number | null;
  selected_template_ids: string;
  variants_per_template: number;
  tone_key: string | null;
  feel: string | null;
  status: RunStatus;
  posted_at: string | null;
  created_at: string;
}

function toRun(row: RunRow): GenerationRun {
  return { ...row, selected_template_ids: JSON.parse(row.selected_template_ids) as number[] };
}

export function createRun(
  workspaceId: number | null,
  inputText: string,
  templateIds: number[],
  variantsPerTemplate: number,
  idea: { title: string | null; sourceId: number | null; toneKey?: string | null; feel?: string | null } = {
    title: null,
    sourceId: null,
  },
): GenerationRun {
  const info = db()
    .prepare(
      `INSERT INTO generation_runs (workspace_id, input_text, selected_template_ids, variants_per_template, tone_key, feel, status, title, source_id)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    )
    .run(
      workspaceId,
      inputText,
      JSON.stringify(templateIds),
      variantsPerTemplate,
      idea.toneKey || null,
      idea.feel || null,
      idea.title,
      idea.sourceId,
    );
  return getRun(Number(info.lastInsertRowid))!;
}

export function getRun(id: number): GenerationRun | null {
  const row = db().prepare(`SELECT * FROM generation_runs WHERE id = ?`).get(id) as
    | RunRow
    | undefined;
  return row ? toRun(row) : null;
}

export function listRuns(workspaceId: number, limit = 25): GenerationRun[] {
  const rows = db()
    .prepare(`SELECT * FROM generation_runs WHERE workspace_id = ? ORDER BY id DESC LIMIT ?`)
    .all(workspaceId, limit) as RunRow[];
  return rows.map(toRun);
}

/** The runs that came from one long text, in the order they started. */
export function listRunsForSource(sourceId: number): GenerationRun[] {
  const rows = db()
    .prepare(`SELECT * FROM generation_runs WHERE source_id = ? ORDER BY id`)
    .all(sourceId) as RunRow[];
  return rows.map(toRun);
}

/* -------------------------------------------------------------------- sources */

/** True when the long text exists and belongs to the workspace. */
export function sourceExists(workspaceId: number, id: number): boolean {
  return !!db().prepare(`SELECT 1 FROM sources WHERE id = ? AND workspace_id = ?`).get(id, workspaceId);
}

export function setRunStatus(id: number, status: RunStatus): void {
  db().prepare(`UPDATE generation_runs SET status = ? WHERE id = ?`).run(status, id);
}

/** Marks a run as posted now, or clears the mark. */
export function setRunPosted(id: number, posted: boolean): void {
  db()
    .prepare(`UPDATE generation_runs SET posted_at = CASE WHEN ? THEN datetime('now') ELSE NULL END WHERE id = ?`)
    .run(posted ? 1 : 0, id);
}

/* ------------------------------------------------------------------- variants */

interface VariantRow {
  id: number;
  run_id: number;
  template_id: number;
  variant_index: number;
  slide_count: number | null;
  deepseek_raw_response: string | null;
  status: VariantStatus;
  zip_path: string | null;
  error: string | null;
  archetype: string | null;
}

function toVariant(row: VariantRow): CarouselVariant {
  return {
    ...row,
    deepseek_raw_response: row.deepseek_raw_response
      ? (JSON.parse(row.deepseek_raw_response) as unknown)
      : null,
  };
}

export function createVariant(
  runId: number,
  templateId: number,
  variantIndex: number,
  archetype: string | null = null,
): CarouselVariant {
  const info = db()
    .prepare(
      `INSERT INTO carousel_variants (run_id, template_id, variant_index, status, archetype)
       VALUES (?, ?, ?, 'pending', ?)`,
    )
    .run(runId, templateId, variantIndex, archetype);
  return getVariant(Number(info.lastInsertRowid))!;
}

export function getVariant(id: number): CarouselVariant | null {
  const row = db().prepare(`SELECT * FROM carousel_variants WHERE id = ?`).get(id) as
    | VariantRow
    | undefined;
  return row ? toVariant(row) : null;
}

export function listVariantsForRun(runId: number): CarouselVariant[] {
  const rows = db()
    .prepare(
      `SELECT * FROM carousel_variants WHERE run_id = ? ORDER BY template_id, variant_index`,
    )
    .all(runId) as VariantRow[];
  return rows.map(toVariant);
}

/** Every variant that is not done: it waits in the queue or is at work. */
export function listUnfinishedVariants(): CarouselVariant[] {
  const rows = db()
    .prepare(`SELECT * FROM carousel_variants WHERE status NOT IN ('passed', 'failed_validation') ORDER BY id`)
    .all() as VariantRow[];
  return rows.map(toVariant);
}

export function updateVariant(
  id: number,
  patch: Partial<{
    slide_count: number;
    deepseek_raw_response: unknown;
    status: VariantStatus;
    zip_path: string;
    error: string | null;
  }>,
): void {
  const sets: string[] = [];
  const values: unknown[] = [];

  if (patch.slide_count !== undefined) {
    sets.push("slide_count = ?");
    values.push(patch.slide_count);
  }
  if (patch.deepseek_raw_response !== undefined) {
    sets.push("deepseek_raw_response = ?");
    values.push(JSON.stringify(patch.deepseek_raw_response));
  }
  if (patch.status !== undefined) {
    sets.push("status = ?");
    values.push(patch.status);
  }
  if (patch.zip_path !== undefined) {
    sets.push("zip_path = ?");
    values.push(patch.zip_path);
  }
  if (patch.error !== undefined) {
    sets.push("error = ?");
    values.push(patch.error);
  }
  if (sets.length === 0) return;

  values.push(id);
  db().prepare(`UPDATE carousel_variants SET ${sets.join(", ")} WHERE id = ?`).run(...values);
}

/** Clears a variant for a rerun. Its slides and their vision checks go. */
export function resetVariant(id: number): void {
  db().transaction(() => {
    db().prepare(`DELETE FROM slides WHERE variant_id = ?`).run(id);
    db()
      .prepare(
        `UPDATE carousel_variants
         SET status = 'pending', slide_count = NULL, deepseek_raw_response = NULL, zip_path = NULL, error = NULL
         WHERE id = ?`,
      )
      .run(id);
  }).immediate();
}

/* --------------------------------------------------------------------- slides */

interface SlideRow {
  id: number;
  variant_id: number;
  slide_index: number;
  content_json: string;
  image_path: string | null;
  fit: string | null;
  edited: string | null;
  additions: string | null;
}

function toSlide(row: SlideRow): SlideRecord {
  return {
    ...row,
    content_json: JSON.parse(row.content_json) as SlideContent,
    fit: row.fit ? (JSON.parse(row.fit) as SlotFit[]) : null,
    edited: row.edited ? (JSON.parse(row.edited) as string[]) : [],
    additions: row.additions ? (JSON.parse(row.additions) as SlideAddition[]) : [],
  };
}

export function upsertSlide(
  variantId: number,
  slideIndex: number,
  content: SlideContent,
): SlideRecord {
  db()
    .prepare(
      `INSERT INTO slides (variant_id, slide_index, content_json)
       VALUES (?, ?, ?)
       ON CONFLICT(variant_id, slide_index) DO UPDATE SET content_json = excluded.content_json`,
    )
    .run(variantId, slideIndex, JSON.stringify(content));

  const row = db()
    .prepare(`SELECT * FROM slides WHERE variant_id = ? AND slide_index = ?`)
    .get(variantId, slideIndex) as SlideRow;
  return toSlide(row);
}

/** Keeps the result of one render of a slide: its image and the fit of its text slots. */
export function saveSlideRender(slideId: number, imagePath: string, fit: SlotFit[]): void {
  db().prepare(`UPDATE slides SET image_path = ?, fit = ? WHERE id = ?`).run(imagePath, JSON.stringify(fit), slideId);
}

/** Sets the text of a slide that goes beyond the input text. */
export function setSlideAdditions(slideId: number, additions: SlideAddition[]): void {
  db()
    .prepare(`UPDATE slides SET additions = ? WHERE id = ?`)
    .run(additions.length ? JSON.stringify(additions) : null, slideId);
}

/** Sets the slots of a slide that a person changed by hand. */
export function setSlideEdited(slideId: number, slots: string[]): void {
  db().prepare(`UPDATE slides SET edited = ? WHERE id = ?`).run(slots.length ? JSON.stringify(slots) : null, slideId);
}

export function listSlidesForVariant(variantId: number): SlideRecord[] {
  const rows = db()
    .prepare(`SELECT * FROM slides WHERE variant_id = ? ORDER BY slide_index`)
    .all(variantId) as SlideRow[];
  return rows.map(toSlide);
}

/* -------------------------------------------------------------- cover options */

interface CoverOptionRow {
  id: number;
  slide_id: number;
  option_index: number;
  slots_json: string;
  additions: string | null;
  image_path: string;
}

function toCoverOption(row: CoverOptionRow): CoverOptionRecord {
  return {
    id: row.id,
    slide_id: row.slide_id,
    option_index: row.option_index,
    slots: JSON.parse(row.slots_json) as Record<string, string>,
    additions: row.additions ? (JSON.parse(row.additions) as SlideAddition[]) : [],
    image_path: row.image_path,
  };
}

/** Replaces the cover options of a slide with a new set, in one transaction. */
export function replaceCoverOptions(
  slideId: number,
  options: Array<{ slots: Record<string, string>; additions: SlideAddition[]; image_path: string }>,
): CoverOptionRecord[] {
  const insert = db().prepare(
    `INSERT INTO cover_options (slide_id, option_index, slots_json, additions, image_path) VALUES (?, ?, ?, ?, ?)`,
  );
  db().transaction(() => {
    db().prepare(`DELETE FROM cover_options WHERE slide_id = ?`).run(slideId);
    options.forEach((option, i) => {
      insert.run(slideId, i, JSON.stringify(option.slots), option.additions.length ? JSON.stringify(option.additions) : null, option.image_path);
    });
  }).immediate();
  return listCoverOptions(slideId);
}

export function listCoverOptions(slideId: number): CoverOptionRecord[] {
  const rows = db()
    .prepare(`SELECT * FROM cover_options WHERE slide_id = ? ORDER BY option_index`)
    .all(slideId) as CoverOptionRow[];
  return rows.map(toCoverOption);
}

/* -------------------------------------------------------------- vision checks */

/** Removes the verdicts of a slide, because they describe an image that a touch-up replaced. */
export function clearVisionChecks(slideId: number): void {
  db().prepare(`DELETE FROM vision_checks WHERE slide_id = ?`).run(slideId);
}

export function recordVisionCheck(slideId: number, verdict: VisionVerdict): void {
  db()
    .prepare(`INSERT INTO vision_checks (slide_id, verdict, issues, note) VALUES (?, ?, ?, ?)`)
    .run(slideId, verdict.verdict, JSON.stringify(verdict.issues), verdict.note);
}

export function listVisionChecksForVariant(
  variantId: number,
): Array<{ slide_index: number; verdict: string; issues: string[]; note: string | null }> {
  const rows = db()
    .prepare(
      `SELECT s.slide_index, v.verdict, v.issues, v.note
         FROM vision_checks v
         JOIN slides s ON s.id = v.slide_id
        WHERE s.variant_id = ?
        ORDER BY s.slide_index`,
    )
    .all(variantId) as Array<{
    slide_index: number;
    verdict: string;
    issues: string;
    note: string | null;
  }>;

  return rows.map((r) => ({ ...r, issues: JSON.parse(r.issues) as string[] }));
}

/* --------------------------------------------------------------- model calls */

export function recordModelCall(call: ModelCallReport): number {
  const info = db()
    .prepare(
      `INSERT INTO model_calls (
         tool, provider, requested_model, response_model, system_fingerprint,
         temperature, prompt_fingerprint, attempt, duration_ms,
         input_tokens, cached_tokens, output_tokens, cost_usd, status, error
       ) VALUES (
         @tool, @provider, @requestedModel, @responseModel, @systemFingerprint,
         @temperature, @promptFingerprint, @attempt, @durationMs,
         @inputTokens, @cachedTokens, @outputTokens, @costUsd, @status, @error
       )`,
    )
    .run(call);
  return Number(info.lastInsertRowid);
}

export function listModelCalls(limit = 100): ModelCallRecord[] {
  return db()
    .prepare(`SELECT * FROM model_calls ORDER BY id DESC LIMIT ?`)
    .all(limit) as ModelCallRecord[];
}

/** Connects the model gateway in src/llm/ to the `model_calls` table. */
export function installModelCallRecorder(): void {
  setModelCallRecorder((call) => {
    recordModelCall(call);
  });
}
