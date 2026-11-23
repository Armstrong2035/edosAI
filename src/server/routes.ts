import express from "express";
import path from "node:path";
import { previewFile, previewKeys } from "../render/previews.js";
import { describeSteps, effectiveRange, fitProblem, slideRangeText } from "../templates/archetype.js";
import {
  ArchetypeInputError,
  createArchetype,
  deleteArchetype,
  getArchetype,
  listArchetypes,
  parseArchetypeInput,
  updateArchetype,
} from "../archetypes/store.js";
import { slotsForSlide, softLimitFor } from "../templates/inject.js";
import type { Archetype, SlotSchema, TemplateRecord } from "../types.js";
import fs from "node:fs";
import { config, usingMockLLM, visionEnabled } from "../config.js";
import {
  createSource,
  getRun,
  getTemplate,
  listRunsForSource,
  sourceExists,
  getVariant,
  listRuns,
  listSlidesForVariant,
  listTemplates,
  listVariantsForRun,
  listVisionChecksForVariant,
} from "../db/repo.js";
import { startRun } from "../pipeline/runner.js";
import { MAX_IDEAS, MAX_SOURCE_CHARS, findIdeas } from "../llm/ideas.js";
import { toAbsolute } from "../storage/paths.js";

export const api = express.Router();

api.get("/health", (_req, res) => {
  res.json({
    ok: true,
    contentSource: usingMockLLM ? "mock" : "deepseek",
    visionCheck: visionEnabled ? `${config.vision.model} @ ${config.vision.sampleRate}` : "off",
    jobConcurrency: config.jobConcurrency,
    renderConcurrency: config.renderConcurrency,
  });
});

api.get("/templates", (_req, res) => {
  res.json(
    listTemplates().map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      group: t.slot_schema.group ?? null,
      description: t.slot_schema.description ?? "",
      kind: t.slot_schema.kind ?? "html",
      width: t.width,
      height: t.height,
      min_slides: t.slot_schema.min_slides,
      max_slides: t.slot_schema.max_slides,
      slots: Object.entries(t.slot_schema.slots).map(([name, def]) => ({
        name,
        type: def.type,
        soft_char_limit: def.soft_char_limit ?? null,
        applies_to: def.applies_to,
      })),
      slide_types: t.slot_schema.slide_types
        ? Object.entries(t.slot_schema.slide_types).map(([name, def]) => ({
            name,
            slots: def.slots,
          }))
        : null,
      thumbnail_url: t.thumbnail_path ? versioned(`/storage/${t.thumbnail_path}`, toAbsolute(t.thumbnail_path)) : null,
      // One image per slide type, or per role in an older style.
      previews: previewKeys(t).map((k) => {
        const file = previewFile(t.slug, k.key);
        return {
          key: k.key,
          label: k.label,
          slots: k.slots,
          image_url: fs.existsSync(file)
            ? versioned(`/storage/thumbnails/${t.slug}/${encodeURIComponent(path.basename(file))}`, file)
            : null,
        };
      }),
    })),
  );
});

/* ------------------------------------------------------------ archetypes */

/** An archetype as the dashboard shows it, with its fit to each active style. */
function archetypeOut(a: Archetype, templates: TemplateRecord[]) {
  return {
    ...a,
    range_text: slideRangeText(a),
    sequence: a.steps ? describeSteps(a.steps) : null,
    fits: templates.map((t) => {
      const problem = fitProblem(t.slot_schema, t.name, a);
      return { template_id: t.id, ok: !problem, problem, count: problem ? null : effectiveRange(t.slot_schema, a) };
    }),
  };
}

api.get("/archetypes", (_req, res) => {
  const templates = listTemplates();
  res.json(listArchetypes().map((a) => archetypeOut(a, templates)));
});

/**
 * Checks the body of a create or a change. Sends a 400 and returns null when
 * it is not valid, or when the archetype fits none of the styles.
 */
function archetypeBody(req: express.Request, res: express.Response): Omit<Archetype, "key"> | null {
  try {
    const fields = parseArchetypeInput(req.body);
    const templates = listTemplates();
    const probe = { key: "", ...fields };
    if (templates.length && templates.every((t) => fitProblem(t.slot_schema, t.name, probe))) {
      res.status(400).json({ error: `"${fields.name}" fits none of the styles. ${fitProblem(templates[0]!.slot_schema, templates[0]!.name, probe)}` });
      return null;
    }
    return fields;
  } catch (err) {
    res.status(err instanceof ArchetypeInputError ? 400 : 500).json({ error: (err as Error).message });
    return null;
  }
}

api.post("/archetypes", (req, res) => {
  const fields = archetypeBody(req, res);
  if (!fields) return;
  res.status(201).json(archetypeOut(createArchetype(fields), listTemplates()));
});

api.put("/archetypes/:key", (req, res) => {
  if (!getArchetype(req.params.key)) {
    res.status(404).json({ error: "archetype not found" });
    return;
  }
  const fields = archetypeBody(req, res);
  if (!fields) return;
  res.json(archetypeOut(updateArchetype(req.params.key, fields)!, listTemplates()));
});

/** Past runs keep the key. They show it as a deleted archetype. */
api.delete("/archetypes/:key", (req, res) => {
  if (!deleteArchetype(req.params.key)) {
    res.status(404).json({ error: "archetype not found" });
    return;
  }
  res.json({ ok: true });
});

/**
 * Past runs, newest first, with the styles and the archetype of each.
 *
 * Filters, all optional: q (words in the input text), status, template (a
 * template id) and archetype (a key, or "auto" for "Let the model choose").
 * limit defaults to 25, and the Run history screen asks for more.
 */
api.get("/runs", (req, res) => {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const q = str(req.query.q).toLowerCase();
  const status = str(req.query.status);
  const templateId = Number(str(req.query.template)) || null;
  const archetype = str(req.query.archetype);
  const limit = Math.min(1000, Math.max(1, Number(str(req.query.limit)) || 25));
  const filtered = Boolean(q || status || templateId || archetype);

  const names = new Map(listArchetypes().map((a) => [a.key, a.name]));
  const rows = listRuns(filtered ? 1000 : limit).map((run) => {
    const variants = listVariantsForRun(run.id);
    const styles = [...new Set(variants.map((v) => v.template_id))].map((id) => {
      const t = getTemplate(id);
      const key = variants.find((v) => v.template_id === id)?.archetype ?? null;
      return {
        id,
        name: t?.name ?? `Template ${id}`,
        group: t?.slot_schema.group ?? null,
        // "auto" lets the filter find runs with no picked archetype.
        archetype: key ?? "auto",
        archetype_name: key ? (names.get(key) ?? `${key} (deleted)`) : "Let the model choose",
      };
    });
    return { run, variants, styles };
  });

  const matches = rows.filter(({ run, styles }) => {
    if (q && !`${run.title ?? ""}\n${run.input_text}`.toLowerCase().includes(q)) return false;
    if (status && run.status !== status) return false;
    if (templateId && !styles.some((s) => s.id === templateId)) return false;
    if (archetype && !styles.some((s) => s.archetype === archetype)) return false;
    return true;
  });

  res.json(
    matches.slice(0, limit).map(({ run, variants, styles }) => ({
      id: run.id,
      created_at: run.created_at,
      status: run.status,
      excerpt: run.input_text.slice(0, 140),
      title: run.title,
      source_id: run.source_id,
      variants_per_template: run.variants_per_template,
      styles,
      counts: {
        total: variants.length,
        passed: variants.filter((v) => v.status === "passed").length,
        failed: variants.filter((v) => v.status === "failed_validation").length,
      },
    })),
  );
});

/**
 * Finds the separate ideas in a long text, such as a transcript. It keeps the
 * text as a source, so that the runs from its ideas stay together.
 */
api.post("/ideas", async (req, res) => {
  const body = req.body as { input_text?: unknown; max_ideas?: unknown };
  const text = typeof body.input_text === "string" ? body.input_text.trim() : "";
  if (text.length < 200) {
    res.status(400).json({ error: "input_text must be at least 200 characters to hold more than one idea" });
    return;
  }
  if (text.length > MAX_SOURCE_CHARS) {
    res.status(400).json({ error: `input_text must be at most ${MAX_SOURCE_CHARS} characters` });
    return;
  }
  const max = body.max_ideas === undefined ? 5 : Number(body.max_ideas);
  if (!Number.isInteger(max) || max < 1 || max > MAX_IDEAS) {
    res.status(400).json({ error: `max_ideas must be an integer from 1 to ${MAX_IDEAS}` });
    return;
  }
  try {
    const ideas = await findIdeas(text, max, listArchetypes());
    res.json({ source_id: createSource(text), ideas });
  } catch (err) {
    res.status(502).json({ error: `The model did not find the ideas. ${(err as Error).message}` });
  }
});

api.post("/runs", (req, res) => {
  const body = req.body as {
    input_text?: unknown;
    template_ids?: unknown;
    variants_per_template?: unknown;
    archetype?: unknown;
    title?: unknown;
    source_id?: unknown;
  };

  const inputText = typeof body.input_text === "string" ? body.input_text.trim() : "";
  if (inputText.length < 40) {
    res.status(400).json({ error: "input_text must be at least 40 characters" });
    return;
  }

  const templateIds = Array.isArray(body.template_ids)
    ? body.template_ids.map(Number).filter((n) => Number.isInteger(n))
    : [];
  if (templateIds.length === 0) {
    res.status(400).json({ error: "select at least one template" });
    return;
  }
  for (const id of templateIds) {
    if (!getTemplate(id)) {
      res.status(400).json({ error: `unknown template id ${id}` });
      return;
    }
  }

  const variants = Number(body.variants_per_template);
  if (!Number.isInteger(variants) || variants < 1 || variants > 10) {
    res.status(400).json({ error: "variants_per_template must be an integer from 1 to 10" });
    return;
  }

  // One shared archetype for every style. Empty or null lets the model choose.
  if (body.archetype !== undefined && body.archetype !== null && typeof body.archetype !== "string") {
    res.status(400).json({ error: "archetype must be an archetype key or null" });
    return;
  }
  const archetype = (body.archetype as string | null | undefined) || null;

  // A run from an idea names the idea and the long text it came from.
  const title = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 120) || null : null;
  let sourceId: number | null = null;
  if (body.source_id !== undefined && body.source_id !== null) {
    sourceId = Number(body.source_id);
    if (!Number.isInteger(sourceId) || !sourceExists(sourceId)) {
      res.status(400).json({ error: `unknown source id ${String(body.source_id)}` });
      return;
    }
  }

  try {
    const run = startRun({ inputText, templateIds, variantsPerTemplate: variants, archetype, title, sourceId });
    res.status(201).json({ id: run.id });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

api.get("/runs/:id", (req, res) => {
  const run = getRun(Number(req.params.id));
  if (!run) {
    res.status(404).json({ error: "run not found" });
    return;
  }

  // Grouped by template — the results grid compares variants side by side.
  const byTemplate = new Map<number, ReturnType<typeof buildVariant>[]>();

  const archetypeByTemplate = new Map<number, string | null>();
  for (const variant of listVariantsForRun(run.id)) {
    const list = byTemplate.get(variant.template_id) ?? [];
    list.push(buildVariant(variant, getTemplate(variant.template_id)));
    byTemplate.set(variant.template_id, list);
    // Every variant of one template in a run uses the same archetype.
    if (!archetypeByTemplate.has(variant.template_id)) {
      archetypeByTemplate.set(variant.template_id, variant.archetype);
    }
  }

  res.json({
    id: run.id,
    status: run.status,
    created_at: run.created_at,
    input_text: run.input_text,
    title: run.title,
    // The other runs from the same long text, for the links between them.
    source: run.source_id
      ? {
          id: run.source_id,
          runs: listRunsForSource(run.source_id).map((r) => ({ id: r.id, title: r.title, status: r.status })),
        }
      : null,
    variants_per_template: run.variants_per_template,
    groups: [...byTemplate.entries()].map(([templateId, variants]) => {
      const template = getTemplate(templateId);
      return {
        template_id: templateId,
        template_name: template?.name ?? `Template ${templateId}`,
        template_slug: template?.slug ?? "",
        template_group: template?.slot_schema.group ?? null,
        width: template?.width ?? 0,
        height: template?.height ?? 0,
        // null when the model chose the types, or the style has none.
        archetype: archetypeInfo(archetypeByTemplate.get(templateId) ?? null),
        typed: !!template?.slot_schema.slide_types,
        variants,
      };
    }),
  });
});

/**
 * Adds the file's change time to a storage URL. Storage files are cached for
 * an hour, so without it a browser shows an old preview after a re-render.
 */
function versioned(url: string, file: string): string {
  try {
    return `${url}?v=${Math.round(fs.statSync(file).mtimeMs)}`;
  } catch {
    return url;
  }
}

/** The archetype a run used, in the shape the dashboard shows. Null when the model chose. */
function archetypeInfo(key: string | null) {
  if (!key) return null;
  const a = getArchetype(key);
  if (!a) return { key, name: key, deleted: true, instruction: "", steps: null, sequence: null };
  return { ...a, deleted: false, sequence: a.steps ? describeSteps(a.steps) : null };
}

/**
 * The words of one slide, slot by slot, in the order of its type, with the
 * soft limit of each slot. The dashboard shows them under "Show text".
 */
function slideSlots(schema: SlotSchema, content: Record<string, unknown>, slideCount: number) {
  const index = Number(content.slide_index);
  const type = typeof content.type === "string" ? content.type : undefined;
  return slotsForSlide(schema, index, slideCount, type).map((name) => ({
    name,
    text: typeof content[name] === "string" ? (content[name] as string) : "",
    limit: softLimitFor(schema, name, type),
    guidance: schema.slots[name]?.guidance ?? "",
  }));
}

function buildVariant(
  variant: ReturnType<typeof getVariant> & object,
  template: TemplateRecord | null,
) {
  const slides = listSlidesForVariant(variant.id);
  const vision = listVisionChecksForVariant(variant.id);
  const slideCount = variant.slide_count ?? slides.length;

  return {
    id: variant.id,
    variant_index: variant.variant_index,
    status: variant.status,
    slide_count: variant.slide_count,
    error: variant.error,
    zip_url: variant.zip_path ? `/api/variants/${variant.id}/zip` : null,
    archetype: variant.archetype,
    slides: slides.map((s) => ({
      slide_index: s.slide_index,
      type: typeof s.content_json.type === "string" ? s.content_json.type : null,
      slots: template ? slideSlots(template.slot_schema, s.content_json, slideCount) : [],
      image_url: s.image_path ? `/storage/${s.image_path}` : null,
    })),
    vision_checks: vision,
  };
}

api.get("/variants/:id/zip", (req, res) => {
  const variant = getVariant(Number(req.params.id));
  if (!variant?.zip_path) {
    res.status(404).json({ error: "no zip for this variant" });
    return;
  }

  const absolute = toAbsolute(variant.zip_path);
  if (!fs.existsSync(absolute)) {
    res.status(404).json({ error: "zip file missing on disk" });
    return;
  }

  res.download(absolute);
});
