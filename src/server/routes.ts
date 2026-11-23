import express from "express";
import path from "node:path";
import { previewFile, previewKeys } from "../render/previews.js";
import { allowedCount, describeArchetype, stepsOf } from "../templates/archetype.js";
import { ArchetypeInputError, archetypeFiles, parseArchetypes, saveArchetypes } from "../templates/archetypeStore.js";
import { slotsForSlide, softLimitFor } from "../templates/inject.js";
import type { SlotSchema, TemplateRecord } from "../types.js";
import fs from "node:fs";
import { config, usingMockLLM, visionEnabled } from "../config.js";
import {
  getRun,
  getTemplate,
  getVariant,
  listRuns,
  listSlidesForVariant,
  listTemplates,
  listVariantsForRun,
  listVisionChecksForVariant,
} from "../db/repo.js";
import { startRun } from "../pipeline/runner.js";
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
      // The run form offers these. "count" is the slide range the archetype
      // allows inside this template's own range.
      archetypes: Object.entries(t.slot_schema.archetypes ?? {}).map(([key, def]) => ({
        key,
        name: def.name ?? key,
        description: def.description ?? "",
        sequence: describeArchetype(def),
        steps: stepsOf(def),
        count: allowedCount(t.slot_schema, def),
      })),
      // Where the Archetypes screen saves. Null for a style with fixed roles.
      archetype_files: t.slot_schema.slide_types ? archetypeFiles(t) : null,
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

/**
 * Replaces the archetypes of a typed template. The body is
 * { archetypes: { <key>: { name, description?, steps: [{ type, min, max }] } } }.
 * The whole block is sent, so a missing key deletes that archetype.
 */
api.put("/templates/:id/archetypes", (req, res) => {
  const template = getTemplate(Number(req.params.id));
  if (!template) {
    res.status(404).json({ error: "template not found" });
    return;
  }
  try {
    const files = saveArchetypes(template, parseArchetypes(req.body?.archetypes));
    const fresh = getTemplate(template.id)!;
    res.json({
      ok: true,
      files,
      archetypes: Object.entries(fresh.slot_schema.archetypes ?? {}).map(([key, def]) => ({
        key,
        name: def.name ?? key,
        description: def.description ?? "",
        sequence: describeArchetype(def),
        steps: stepsOf(def),
        count: allowedCount(fresh.slot_schema, def),
      })),
    });
  } catch (err) {
    if (err instanceof ArchetypeInputError) {
      res.status(400).json({ error: err.message });
      return;
    }
    console.error(`[archetypes] save failed for ${template.slug}:`, err);
    res.status(500).json({ error: (err as Error).message });
  }
});

/**
 * Past runs, newest first, with the style and archetype of each.
 *
 * Filters, all optional: q (words in the input text), status, template (a
 * template id) and archetype (a key, "auto" for "Let the model choose", or
 * "roles" for an older style). limit defaults to 25, and the Run history
 * screen asks for more.
 */
api.get("/runs", (req, res) => {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const q = str(req.query.q).toLowerCase();
  const status = str(req.query.status);
  const templateId = Number(str(req.query.template)) || null;
  const archetype = str(req.query.archetype);
  const limit = Math.min(1000, Math.max(1, Number(str(req.query.limit)) || 25));
  const filtered = Boolean(q || status || templateId || archetype);

  const rows = listRuns(filtered ? 1000 : limit).map((run) => {
    const variants = listVariantsForRun(run.id);
    const styles = [...new Set(variants.map((v) => v.template_id))].map((id) => {
      const t = getTemplate(id);
      const key = variants.find((v) => v.template_id === id)?.archetype ?? null;
      const typed = !!t?.slot_schema.slide_types;
      return {
        id,
        name: t?.name ?? `Template ${id}`,
        group: t?.slot_schema.group ?? null,
        // "roles" and "auto" let the filter find runs with no picked archetype.
        archetype: typed ? (key ?? "auto") : "roles",
        archetype_name: !typed
          ? "Fixed roles"
          : key
            ? (t?.slot_schema.archetypes?.[key]?.name ?? key)
            : "Let the model choose",
      };
    });
    return { run, variants, styles };
  });

  const matches = rows.filter(({ run, styles }) => {
    if (q && !run.input_text.toLowerCase().includes(q)) return false;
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

api.post("/runs", (req, res) => {
  const body = req.body as {
    input_text?: unknown;
    template_ids?: unknown;
    variants_per_template?: unknown;
    archetypes?: unknown;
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

  // { "<template id>": "<archetype key>" }. A template that is not listed
  // lets the model choose the slide types.
  const archetypes: Record<number, string> = {};
  if (body.archetypes !== undefined && body.archetypes !== null) {
    if (typeof body.archetypes !== "object" || Array.isArray(body.archetypes)) {
      res.status(400).json({ error: "archetypes must be an object of { template_id: archetype }" });
      return;
    }
    for (const [id, key] of Object.entries(body.archetypes as Record<string, unknown>)) {
      if (key === "" || key === null) continue;
      if (typeof key !== "string") {
        res.status(400).json({ error: `the archetype for template ${id} must be a string` });
        return;
      }
      archetypes[Number(id)] = key;
    }
  }

  try {
    const run = startRun({ inputText, templateIds, variantsPerTemplate: variants, archetypes });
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
        archetype: archetypeInfo(template, archetypeByTemplate.get(templateId) ?? null),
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

/** The archetype a run used, in the shape the dashboard shows. */
function archetypeInfo(template: TemplateRecord | null, key: string | null) {
  const def = key ? template?.slot_schema.archetypes?.[key] : undefined;
  if (!template || !key || !def) return null;
  return {
    key,
    name: def.name ?? key,
    sequence: describeArchetype(def),
    steps: stepsOf(def),
  };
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
