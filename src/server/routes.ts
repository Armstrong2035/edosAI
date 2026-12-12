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
import { rerunVariant, startRun } from "../pipeline/runner.js";
import { DEFAULT_IDEAS, IDEA_REASON_CHARS, MAX_IDEAS, MAX_SOURCE_CHARS, MIN_SOURCE_CHARS } from "../behaviour/limits.js";
import { TOOLS } from "../tools/registry.js";
import type { YoutubeErrorCode } from "../tools/fetch_youtube_transcript/tool.js";
import { cleanRanges, formatTime, parseTranscript, textOf, timesOf } from "../transcripts/parse.js";
import {
  type IdeaRecord,
  type Transcript,
  addIdeas,
  createTranscript,
  deleteTranscript,
  getIdea,
  getTranscript,
  ideaForRun,
  listIdeas,
  listTranscripts,
  updateIdea,
  updateTranscript,
} from "../transcripts/store.js";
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

/* ------------------------------------------------------------ transcripts */

/** The HTTP status for each error of the YouTube tool. */
const YOUTUBE_STATUS: Record<YoutubeErrorCode, number> = {
  bad_link: 400,
  blocked: 429,
  captions_off: 422,
  unavailable: 422,
  no_captions: 422,
  failed: 502,
};

/**
 * Fetches the captions of a YouTube link. It returns timed transcript text
 * that the create form shows, so the person can split it like any other text.
 */
api.post("/youtube/transcript", async (req, res) => {
  const url = typeof (req.body as { url?: unknown }).url === "string" ? (req.body as { url: string }).url.trim() : "";
  if (!url) {
    res.status(400).json({ error: "send a YouTube link in the url field" });
    return;
  }
  const out = await TOOLS.fetch_youtube_transcript({ link: url });
  if (!out.ok) {
    const { code, message } = out.error;
    res.status(YOUTUBE_STATUS[code]).json({ error: code === "failed" ? `The transcript fetch failed. ${message}` : message });
    return;
  }
  res.json(out.transcript);
});

/** The idea of a run, with its place in the transcript. Null for a run from one text. */
function ideaInfo(runId: number) {
  const idea = ideaForRun(runId);
  if (!idea) return null;
  const t = getTranscript(idea.source_id);
  const times = t ? timesOf(t.segments, idea.ranges) : { start: null, end: null };
  return { id: idea.id, transcript_id: idea.source_id, position: idea.position, ...times, time_text: timeText(times) };
}

const timeText = (t: { start: number | null; end: number | null }) =>
  t.start === null ? "" : `${formatTime(t.start)}–${formatTime(t.end)}`;

function ideaOut(t: Transcript, i: IdeaRecord) {
  const times = timesOf(t.segments, i.ranges);
  const run = i.run_id ? getRun(i.run_id) : null;
  const variants = run ? listVariantsForRun(run.id) : [];
  return {
    ...i,
    ...times,
    time_text: timeText(times),
    // The text that the ranges give, so that the browser can show a hand edit.
    range_text: textOf(t.segments, i.ranges),
    run: run
      ? {
          id: run.id,
          status: run.status,
          passed: variants.filter((v) => v.status === "passed").length,
          total: variants.length,
        }
      : null,
  };
}

function transcriptOut(t: Transcript, withIdeas: boolean) {
  const ideas = listIdeas(t.id);
  const count = (s: string) => ideas.filter((i) => i.status === s).length;
  const last = t.segments[t.segments.length - 1];
  return {
    id: t.id,
    title: t.title,
    created_at: t.created_at,
    timed: t.timed,
    duration: t.timed && last ? last.end : null,
    duration_text: t.timed && last ? formatTime(last.end) : "",
    characters: t.text.length,
    template_id: t.template_id,
    variants: t.variants,
    counts: { draft: count("draft"), approved: count("approved"), rejected: count("rejected"), total: ideas.length },
    // True while the run of an approved idea is at work.
    running: ideas.some((i) => {
      const r = i.run_id ? getRun(i.run_id) : null;
      return !!r && (r.status === "pending" || r.status === "running");
    }),
    ...(withIdeas ? { segments: t.segments, ideas: ideas.map((i) => ideaOut(t, i)) } : {}),
  };
}

/** The archetypes that a style can use. The model suggests only these. */
function usableArchetypes(templateId: number | null): Archetype[] {
  const style = templateId ? getTemplate(templateId) : null;
  return listArchetypes().filter((a) => !style || !fitProblem(style.slot_schema, style.name, a));
}

/** Reads a style id and a variant count, as the run form sends them. */
function runSettings(body: { template_id?: unknown; variants?: unknown }): { templateId?: number; variants?: number } | string {
  const out: { templateId?: number; variants?: number } = {};
  if (body.template_id !== undefined) {
    const id = Number(body.template_id);
    if (!Number.isInteger(id) || !getTemplate(id)) return `unknown template id ${String(body.template_id)}`;
    out.templateId = id;
  }
  if (body.variants !== undefined) {
    const n = Number(body.variants);
    if (!Number.isInteger(n) || n < 1 || n > 10) return "variants must be an integer from 1 to 10";
    out.variants = n;
  }
  return out;
}

api.get("/transcripts", (_req, res) => {
  res.json(listTranscripts().map((t) => transcriptOut(t, false)));
});

/**
 * Cuts a transcript into segments and finds the ideas in it. The ideas are
 * drafts. Nothing is generated until the person approves an idea.
 */
api.post("/transcripts", async (req, res) => {
  const body = req.body as { input_text?: unknown; max_ideas?: unknown; template_id?: unknown; variants?: unknown; title?: unknown };
  const text = typeof body.input_text === "string" ? body.input_text.trim() : "";
  if (text.length < MIN_SOURCE_CHARS) {
    res.status(400).json({ error: `the transcript must have at least ${MIN_SOURCE_CHARS} characters` });
    return;
  }
  if (text.length > MAX_SOURCE_CHARS) {
    res.status(400).json({ error: `the transcript must have at most ${MAX_SOURCE_CHARS} characters` });
    return;
  }
  const max = body.max_ideas === undefined ? DEFAULT_IDEAS : Number(body.max_ideas);
  if (!Number.isInteger(max) || max < 1 || max > MAX_IDEAS) {
    res.status(400).json({ error: `max_ideas must be an integer from 1 to ${MAX_IDEAS}` });
    return;
  }
  const settings = runSettings(body);
  if (typeof settings === "string") {
    res.status(400).json({ error: settings });
    return;
  }
  const parsed = parseTranscript(text);
  if (parsed.segments.length === 0) {
    res.status(400).json({ error: "the transcript has no text" });
    return;
  }
  const found = await TOOLS.find_ideas({
    segments: parsed.segments,
    maxIdeas: max,
    archetypes: usableArchetypes(settings.templateId ?? null),
  });
  if (!found.ok) {
    res.status(502).json({ error: `The model did not split the transcript. ${found.error.message}` });
    return;
  }
  try {
    const first = parsed.segments[0]!.text;
    // A YouTube fetch names the video. Other texts keep the first words.
    const givenTitle =
      typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    const id = createTranscript({
      text,
      title: givenTitle || (first.length > 60 ? `${first.slice(0, 57).trim()}…` : first),
      timed: parsed.timed,
      segments: parsed.segments,
      templateId: settings.templateId ?? null,
      variants: settings.variants ?? 2,
    });
    addIdeas(id, found.ideas, parsed.segments);
    res.status(201).json({ id });
  } catch (err) {
    // The handler is async, so Express does not catch a database error here.
    res.status(500).json({ error: `The transcript was not saved. ${(err as Error).message}` });
  }
});

api.get("/transcripts/:id", (req, res) => {
  const t = getTranscript(Number(req.params.id));
  if (!t) {
    res.status(404).json({ error: "transcript not found" });
    return;
  }
  res.json(transcriptOut(t, true));
});

api.put("/transcripts/:id", (req, res) => {
  const t = getTranscript(Number(req.params.id));
  if (!t) {
    res.status(404).json({ error: "transcript not found" });
    return;
  }
  const body = req.body as { title?: unknown; template_id?: unknown; variants?: unknown };
  const settings = runSettings(body);
  if (typeof settings === "string") {
    res.status(400).json({ error: settings });
    return;
  }
  const title = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 120) : undefined;
  if (title === "") {
    res.status(400).json({ error: "the title must not be empty" });
    return;
  }
  updateTranscript(t.id, { ...settings, title });
  res.json(transcriptOut(getTranscript(t.id)!, true));
});

api.delete("/transcripts/:id", (req, res) => {
  const t = getTranscript(Number(req.params.id));
  if (!t) {
    res.status(404).json({ error: "transcript not found" });
    return;
  }
  deleteTranscript(t.id);
  res.status(204).end();
});

/** Finds a draft idea and its transcript, or sends the error. */
function draftIdea(req: express.Request, res: express.Response): { idea: IdeaRecord; t: Transcript } | null {
  const idea = getIdea(Number(req.params.id));
  const t = idea ? getTranscript(idea.source_id) : null;
  if (!idea || !t) {
    res.status(404).json({ error: "idea not found" });
    return null;
  }
  if (idea.status === "approved") {
    res.status(409).json({ error: "this idea is approved and its run started, so it cannot change" });
    return null;
  }
  return { idea, t };
}

/**
 * Changes a draft idea. New ranges give new text, unless the same request
 * sends text. Text without ranges is a hand edit.
 */
api.put("/ideas/:id", (req, res) => {
  const found = draftIdea(req, res);
  if (!found) return;
  const { idea, t } = found;
  const body = req.body as {
    title?: unknown;
    summary?: unknown;
    text?: unknown;
    ranges?: unknown;
    archetype?: unknown;
    suggestion?: { archetype?: unknown; reason?: unknown };
  };
  const f: Parameters<typeof updateIdea>[1] = {};
  if (typeof body.title === "string") {
    f.title = body.title.replace(/\s+/g, " ").trim().slice(0, 120);
    if (!f.title) {
      res.status(400).json({ error: "the title must not be empty" });
      return;
    }
  }
  if (typeof body.summary === "string") f.summary = body.summary.replace(/\s+/g, " ").trim().slice(0, 300);
  if (body.archetype !== undefined) {
    const key = body.archetype === null || body.archetype === "" ? null : String(body.archetype);
    if (key && !getArchetype(key)) {
      res.status(400).json({ error: `there is no archetype "${key}"` });
      return;
    }
    f.archetype = key;
  }
  // A refine preview that the person used brings its suggestion and reason.
  if (body.suggestion && typeof body.suggestion.archetype === "string" && getArchetype(body.suggestion.archetype)) {
    f.suggested = body.suggestion.archetype;
    f.suggested_reason = typeof body.suggestion.reason === "string" ? body.suggestion.reason.slice(0, IDEA_REASON_CHARS) : "";
  }
  if (body.ranges !== undefined) {
    try {
      f.ranges = cleanRanges(body.ranges, t.segments.length);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }
    f.text = textOf(t.segments, f.ranges);
    f.text_edited = false;
  }
  if (typeof body.text === "string") {
    const text = body.text.trim();
    if (text.length < 40) {
      res.status(400).json({ error: "the text of an idea must have at least 40 characters" });
      return;
    }
    f.text = text;
    f.text_edited = text !== textOf(t.segments, f.ranges ?? idea.ranges);
  }
  updateIdea(idea.id, f);
  res.json(ideaOut(t, getIdea(idea.id)!));
});

/** Asks the model to change a draft idea as the note says. */
api.post("/ideas/:id/refine", async (req, res) => {
  const found = draftIdea(req, res);
  if (!found) return;
  const { idea, t } = found;
  const note = typeof (req.body as { note?: unknown }).note === "string" ? (req.body as { note: string }).note.trim() : "";
  // With preview, the reply is a proposal. The person uses it or keeps the idea.
  const preview = (req.body as { preview?: unknown }).preview === true;
  if (note.length < 3 || note.length > 1000) {
    res.status(400).json({ error: "the note must have 3 to 1000 characters" });
    return;
  }
  const others = listIdeas(t.id)
    .filter((i) => i.id !== idea.id && i.status !== "rejected")
    .flatMap((i) => i.ranges);
  const refined = await TOOLS.refine_idea({
    segments: t.segments,
    idea,
    otherRanges: others.map((r) => [r]),
    note,
    archetypes: usableArchetypes(t.template_id),
  });
  if (!refined.ok) {
    res.status(502).json({ error: `The model did not refine the idea. ${refined.error.message}` });
    return;
  }
  const out = refined.idea;
  if (preview) {
    const times = timesOf(t.segments, out.ranges);
    res.json({ ...out, text: textOf(t.segments, out.ranges), ...times, time_text: timeText(times) });
    return;
  }
  try {
    updateIdea(idea.id, {
      title: out.title,
      summary: out.summary,
      ranges: out.ranges,
      text: textOf(t.segments, out.ranges),
      text_edited: false,
      archetype: out.archetype ?? idea.archetype,
      // A new suggestion replaces the old one and its reason.
      ...(out.archetype ? { suggested: out.archetype, suggested_reason: out.archetype_reason } : {}),
    });
    res.json(ideaOut(t, getIdea(idea.id)!));
  } catch (err) {
    // The handler is async, so Express does not catch a database error here.
    res.status(500).json({ error: `The refined idea was not saved. ${(err as Error).message}` });
  }
});

/** Rejects a draft idea, or brings a rejected idea back as a draft. */
api.post("/ideas/:id/status", (req, res) => {
  const found = draftIdea(req, res);
  if (!found) return;
  const status = (req.body as { status?: unknown }).status;
  if (status !== "draft" && status !== "rejected") {
    res.status(400).json({ error: "status must be draft or rejected" });
    return;
  }
  updateIdea(found.idea.id, { status });
  res.json(ideaOut(found.t, getIdea(found.idea.id)!));
});

/** Approves a draft idea and starts its run with the style of the transcript. */
api.post("/ideas/:id/approve", (req, res) => {
  const found = draftIdea(req, res);
  if (!found) return;
  const { idea, t } = found;
  if (idea.status !== "draft") {
    res.status(409).json({ error: "only a draft idea can be approved. Restore it first" });
    return;
  }
  if (!t.template_id || !getTemplate(t.template_id)) {
    res.status(400).json({ error: "pick a style for this transcript first" });
    return;
  }
  if (idea.text.trim().length < 40) {
    res.status(400).json({ error: "the text of an idea must have at least 40 characters" });
    return;
  }
  try {
    const run = startRun({
      inputText: idea.text,
      templateIds: [t.template_id],
      variantsPerTemplate: t.variants,
      archetype: idea.archetype,
      title: idea.title,
      sourceId: t.id,
    });
    updateIdea(idea.id, { status: "approved", run_id: run.id });
    res.status(201).json(ideaOut(t, getIdea(idea.id)!));
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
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
    // The other runs from the same transcript, for the links between them.
    source: run.source_id
      ? {
          id: run.source_id,
          transcript: !!getTranscript(run.source_id),
          runs: listRunsForSource(run.source_id).map((r) => ({ id: r.id, title: r.title, status: r.status })),
        }
      : null,
    idea: ideaInfo(run.id),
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

/** Runs one finished variant again. The model writes new wording. */
api.post("/variants/:id/rerun", (req, res) => {
  try {
    rerunVariant(Number(req.params.id));
    res.status(202).json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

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
