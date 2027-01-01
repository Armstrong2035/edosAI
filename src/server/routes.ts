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
import { renderCodeArtDataUri, slidePaletteIndex, slotsForSlide, softLimitFor } from "../templates/inject.js";
import {
  isCodeArtMode,
  isPhotoArtMode,
  type Archetype,
  type CoverOptionRecord,
  type GenerationRun,
  type SlotSchema,
  type TemplateRecord,
} from "../types.js";
import fs from "node:fs";
import { config, imagesEnabled, slideWriter, usingMockLLM, visionEnabled } from "../config.js";
import { fitsEveryStyle, readStyleIds, sameStyles, stylesOf } from "../templates/styleList.js";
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
import { coverOptionsOf, makeCoverOptions, useCoverOption, type CoverErrorCode } from "../pipeline/covers.js";
import { rerunVariant, startRun } from "../pipeline/runner.js";
import {
  type TouchupResult,
  editSlideText,
  readSlotTexts,
  replaceSlideArt,
} from "../pipeline/touchup.js";
import { IDEA_REASON_CHARS, MAX_FEEL_CHARS, MAX_SOURCE_CHARS, MIN_SOURCE_CHARS } from "../behaviour/limits.js";
import { TOOLS } from "../tools/registry.js";
import { cleanRanges, formatTime, parseTranscript, textOf, timeText, timesOf } from "../transcripts/parse.js";
import {
  type IdeaRecord,
  type Transcript,
  addArcs,
  createTranscript,
  deleteTranscript,
  getIdea,
  getTranscript,
  ideaForRun,
  listIdeas,
  listTranscripts,
  stylesOfIdea,
  updateIdea,
  updateTranscript,
} from "../transcripts/store.js";
import { toAbsolute, versioned } from "../storage/paths.js";
import { ownerWorkspaceId } from "../accounts/workspaces.js";
import { carouselCreditCost, CREDIT_RATES, isPremiumImageTemplate, slideImageCreditCost } from "../credits/rates.js";
import { normalizeToneKey } from "../tones/store.js";
import { ToneError } from "../tones/types.js";
import { chargeCredits, getCreditSummary, refundCharge } from "../credits/store.js";
import { sendCreditError } from "./creditErrors.js";
import { YOUTUBE_STATUS } from "./youtubeErrors.js";
import { owned, ownedRun, ownedVariant, workspaceOf } from "./workspace.js";

/**
 * The main API. Each route reads the workspace of the signed-in user with
 * workspaceOf, and a row from another workspace gets a 404.
 */
export const api = express.Router();

/**
 * The services that the server uses. Only the owner workspace (admin: true)
 * sees the details. The screen of every other user shows a note only when a
 * service that it needs is off.
 */
api.get("/health", (_req, res) => {
  res.json({
    ok: true,
    admin: ownerWorkspaceId() === workspaceOf(res),
    contentSource: slideWriter.provider === "mock" && usingMockLLM ? "mock" : slideWriter.provider,
    slideWriter: slideWriter.provider === "mock" ? "mock" : `${slideWriter.model} (${slideWriter.provider})`,
    visionCheck: visionEnabled ? `${config.vision.model} @ ${config.vision.sampleRate}` : "off",
    visual3d: imagesEnabled ? config.images.model : "mock",
    research: config.enableResearch,
    intelScanner: config.intel.apifyToken ? "apify" : usingMockLLM ? "mock" : "needs_apify_token",
    visionDeconstruct: config.vision.apiKey !== "" ? config.vision.model : usingMockLLM ? "mock" : "text_fallback",
    jobConcurrency: config.jobConcurrency,
    renderConcurrency: config.renderConcurrency,
  });
});

/** Credit balance, standard usage, plan, rates and ledger history for the active workspace. */
api.get("/credits", (req, res) => {
  const limit = req.query.limit !== undefined ? Number(req.query.limit) : 50;
  res.json(getCreditSummary(workspaceOf(res), limit));
});

/** A style as the dashboard and the MCP server read it. */
function styleOut(t: TemplateRecord) {
  return {
    id: t.id,
    slug: t.slug,
    name: t.name,
    group: t.slot_schema.group ?? null,
    direction: t.slot_schema.direction ?? null,
    visuals: t.slot_schema.visuals ?? null,
    credit_cost: carouselCreditCost(t).credits,
    is_premium: isPremiumImageTemplate(t),
    // The slide editor shows the price of one new picture, and its hint for a photo or a cutout.
    slide_image_cost: slideImageCreditCost(t.slot_schema.visuals?.mode).credits,
    art_is_photo: isPhotoArtMode(t.slot_schema.visuals?.mode),
    // Code draws the shapes and the charts, so a new one is free.
    art_is_code: isCodeArtMode(t.slot_schema.visuals?.mode),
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
  };
}

export type StyleResponse = ReturnType<typeof styleOut>;

api.get("/templates", (_req, res) => {
  res.json(listTemplates(workspaceOf(res)).map(styleOut));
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

export type FormatResponse = ReturnType<typeof archetypeOut>;

api.get("/archetypes", (_req, res) => {
  const ws = workspaceOf(res);
  const templates = listTemplates(ws);
  res.json(listArchetypes(ws).map((a) => archetypeOut(a, templates)));
});

/**
 * Checks the body of a create or a change. Sends a 400 and returns null when
 * it is not valid, or when the archetype fits none of the styles.
 */
function archetypeBody(req: express.Request, res: express.Response): Omit<Archetype, "key"> | null {
  try {
    const fields = parseArchetypeInput(req.body);
    const templates = listTemplates(workspaceOf(res));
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
  const ws = workspaceOf(res);
  const fields = archetypeBody(req, res);
  if (!fields) return;
  res.status(201).json(archetypeOut(createArchetype(ws, fields), listTemplates(ws)));
});

api.put("/archetypes/:key", (req, res) => {
  const ws = workspaceOf(res);
  if (!getArchetype(ws, req.params.key)) {
    res.status(404).json({ error: "format not found" });
    return;
  }
  const fields = archetypeBody(req, res);
  if (!fields) return;
  res.json(archetypeOut(updateArchetype(ws, req.params.key, fields)!, listTemplates(ws)));
});

/** Past runs keep the key. They show it as a deleted archetype. */
api.delete("/archetypes/:key", (req, res) => {
  if (!deleteArchetype(workspaceOf(res), req.params.key)) {
    res.status(404).json({ error: "format not found" });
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

  const ws = workspaceOf(res);
  const names = new Map(listArchetypes(ws).map((a) => [a.key, a.name]));
  const rows = listRuns(ws, filtered ? 1000 : limit).map((run) => {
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

/** The arc or idea of a run, with its place in the transcript. Null for a run from one text. */
function ideaInfo(runId: number) {
  const idea = ideaForRun(runId);
  if (!idea) return null;
  const t = getTranscript(idea.source_id);
  const times = t ? timesOf(t.segments, idea.ranges) : { start: null, end: null };
  return { id: idea.id, kind: idea.kind, transcript_id: idea.source_id, position: idea.position, ...times, time_text: timeText(times) };
}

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
    // The setting of an arc, for the person to read. The run does not get it.
    context_text: i.context.length ? textOf(t.segments, i.context) : "",
    context_time_text: i.context.length ? timeText(timesOf(t.segments, i.context)) : "",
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
    kind: t.kind,
    title: t.title,
    created_at: t.created_at,
    timed: t.timed,
    duration: t.timed && last ? last.end : null,
    duration_text: t.timed && last ? formatTime(last.end) : "",
    characters: t.text.length,
    template_ids: t.template_ids,
    variants: t.variants,
    tone_key: t.tone_key,
    feel: t.feel,
    counts: { draft: count("draft"), approved: count("approved"), rejected: count("rejected"), total: ideas.length },
    // True while the run of an approved idea is at work.
    running: ideas.some((i) => {
      const r = i.run_id ? getRun(i.run_id) : null;
      return !!r && (r.status === "pending" || r.status === "running");
    }),
    ...(withIdeas ? { segments: t.segments, sections: t.sections, ideas: ideas.map((i) => ideaOut(t, i)) } : {}),
  };
}

export type IdeaResponse = ReturnType<typeof ideaOut>;
export type TranscriptResponse = ReturnType<typeof transcriptOut>;

/** The archetypes of the workspace that each style of a list can use. The model suggests only these. */
function usableArchetypes(workspaceId: number, templateIds: number[]): Archetype[] {
  const styles = stylesOf(templateIds);
  return listArchetypes(workspaceId).filter((a) => fitsEveryStyle(a, styles));
}

/**
 * Clears the archetype of a draft arc when it does not fit each of its
 * styles, because approval would refuse it. The model then chooses.
 */
function clearUnfitArchetype(workspaceId: number, t: Transcript, idea: IdeaRecord): void {
  if (idea.status !== "draft" || !idea.archetype) return;
  const archetype = getArchetype(workspaceId, idea.archetype);
  if (archetype && fitsEveryStyle(archetype, stylesOf(stylesOfIdea(t, idea)))) return;
  updateIdea(idea.id, { archetype: null });
}

/**
 * Reads the feel of a run: one line about how the carousel must feel, or null
 * for no wish. It returns the message that says what is wrong.
 */
function readFeel(raw: unknown): { feel: string | null } | string {
  if (raw === undefined || raw === null) return { feel: null };
  if (typeof raw !== "string") return "feel must be a string";
  const feel = raw.replace(/\s+/g, " ").trim();
  if (feel.length > MAX_FEEL_CHARS) return `the feel must have at most ${MAX_FEEL_CHARS} characters`;
  return { feel: feel || null };
}

/** Reads a style list of the workspace and a variant count, as the run settings send them. */
function runSettings(
  workspaceId: number,
  body: { template_ids?: unknown; variants?: unknown },
): { templateIds?: number[]; variants?: number } | string {
  const out: { templateIds?: number[]; variants?: number } = {};
  if (body.template_ids !== undefined) {
    const ids = readStyleIds(body.template_ids, workspaceId);
    if (typeof ids === "string") return ids;
    out.templateIds = ids;
  }
  if (body.variants !== undefined) {
    const n = Number(body.variants);
    if (!Number.isInteger(n) || n < 1 || n > 10) return "variants must be an integer from 1 to 10";
    out.variants = n;
  }
  return out;
}

api.get("/transcripts", (_req, res) => {
  res.json(listTranscripts(workspaceOf(res)).map((t) => transcriptOut(t, false)));
});

/**
 * Cuts a transcript into segments and finds the arcs in it. The arcs are
 * drafts. Nothing is generated until the person approves an arc.
 */
api.post("/transcripts", async (req, res) => {
  const ws = workspaceOf(res);
  const body = req.body as {
    input_text?: unknown;
    template_ids?: unknown;
    variants?: unknown;
    title?: unknown;
    tone_key?: unknown;
    feel?: unknown;
  };
  let toneKey: string | null = null;
  try {
    toneKey = normalizeToneKey(ws, body.tone_key) || null;
  } catch (err) {
    res.status(400).json({ error: err instanceof ToneError ? err.message : (err as Error).message });
    return;
  }
  const feel = readFeel(body.feel);
  if (typeof feel === "string") {
    res.status(400).json({ error: feel });
    return;
  }
  const text = typeof body.input_text === "string" ? body.input_text.trim() : "";
  if (text.length < MIN_SOURCE_CHARS) {
    res.status(400).json({ error: `the transcript must have at least ${MIN_SOURCE_CHARS} characters` });
    return;
  }
  if (text.length > MAX_SOURCE_CHARS) {
    res.status(400).json({ error: `the transcript must have at most ${MAX_SOURCE_CHARS} characters` });
    return;
  }
  const settings = runSettings(ws, body);
  if (typeof settings === "string") {
    res.status(400).json({ error: settings });
    return;
  }
  const parsed = parseTranscript(text);
  if (parsed.segments.length === 0) {
    res.status(400).json({ error: "the transcript has no text" });
    return;
  }
  let chargeId = 0;
  try {
    chargeId = chargeCredits(ws, {
      amount: CREDIT_RATES.extract_ideas,
      action: "extract_ideas",
      note: "Find ideas in a talk",
    }).ledgerId;
  } catch (err) {
    if (sendCreditError(res, err)) return;
    throw err;
  }
  const found = await TOOLS.find_arcs({ segments: parsed.segments });
  if (!found.ok) {
    refundCharge(ws, chargeId, "Auto-refund: finding ideas failed");
    res.status(502).json({ error: found.error.message });
    return;
  }
  try {
    const first = parsed.segments[0]!.text;
    // A YouTube fetch names the video. Other texts take the title of the first idea,
    // because the first words of a talk are often a greeting or the name of a speaker.
    const givenTitle =
      typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    const firstIdea = found.arcs[0]?.title.trim() ?? "";
    const id = createTranscript({
      workspaceId: ws,
      text,
      title: givenTitle || firstIdea || (first.length > 60 ? `${first.slice(0, 57).trim()}…` : first),
      timed: parsed.timed,
      segments: parsed.segments,
      sections: found.sections,
      templateIds: settings.templateIds ?? [],
      variants: settings.variants ?? 1,
      toneKey,
      feel: feel.feel,
    });
    addArcs(id, found.arcs, parsed.segments);
    res.status(201).json({ id });
  } catch (err) {
    refundCharge(ws, chargeId, "Auto-refund: transcript was not saved");
    // The handler is async, so Express does not catch a database error here.
    res.status(500).json({ error: `The transcript was not saved. ${(err as Error).message}` });
  }
});

api.get("/transcripts/:id", (req, res) => {
  const t = owned(res, getTranscript(Number(req.params.id)), "transcript");
  if (!t) return;
  res.json(transcriptOut(t, true));
});

api.put("/transcripts/:id", (req, res) => {
  const ws = workspaceOf(res);
  const t = owned(res, getTranscript(Number(req.params.id)), "transcript");
  if (!t) return;
  const body = req.body as { title?: unknown; template_ids?: unknown; variants?: unknown };
  const settings = runSettings(ws, body);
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
  const fresh = getTranscript(t.id)!;
  // New styles reach each arc that uses the styles of the transcript.
  if (settings.templateIds) {
    for (const idea of listIdeas(t.id).filter((i) => i.template_ids === null)) clearUnfitArchetype(ws, fresh, idea);
  }
  res.json(transcriptOut(fresh, true));
});

api.delete("/transcripts/:id", (req, res) => {
  const t = owned(res, getTranscript(Number(req.params.id)), "transcript");
  if (!t) return;
  deleteTranscript(t.id);
  res.status(204).end();
});

/** Finds a draft arc or idea of the workspace and its transcript, or sends the error. */
function draftIdea(req: express.Request, res: express.Response): { idea: IdeaRecord; t: Transcript } | null {
  const idea = getIdea(Number(req.params.id));
  const t = idea ? getTranscript(idea.source_id) : null;
  if (!idea || !t || t.workspace_id !== workspaceOf(res)) {
    res.status(404).json({ error: "idea not found" });
    return null;
  }
  if (idea.status === "approved") {
    res.status(409).json({ error: "this idea is approved and its carousels are on the way, so it can't change" });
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
  const ws = workspaceOf(res);
  const { idea, t } = found;
  const body = req.body as {
    title?: unknown;
    summary?: unknown;
    text?: unknown;
    ranges?: unknown;
    archetype?: unknown;
    suggestion?: { archetype?: unknown; reason?: unknown };
    template_ids?: unknown;
  };
  const f: Parameters<typeof updateIdea>[1] = {};
  // A list gives the arc its own styles. Null, or the list of the transcript, gives it the styles of its transcript again.
  if (body.template_ids !== undefined) {
    const ids = body.template_ids === null ? null : readStyleIds(body.template_ids, ws);
    if (typeof ids === "string") {
      res.status(400).json({ error: ids });
      return;
    }
    f.template_ids = ids && !sameStyles(ids, t.template_ids) ? ids : null;
  }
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
    if (key && !getArchetype(ws, key)) {
      res.status(400).json({ error: `there is no format "${key}"` });
      return;
    }
    f.archetype = key;
  }
  // A refine preview that the person used brings its suggestion and reason.
  if (body.suggestion && typeof body.suggestion.archetype === "string" && getArchetype(ws, body.suggestion.archetype)) {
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
      res.status(400).json({ error: "an idea needs at least 40 characters of text" });
      return;
    }
    f.text = text;
    f.text_edited = text !== textOf(t.segments, f.ranges ?? idea.ranges);
  }
  updateIdea(idea.id, f);
  if (f.template_ids !== undefined) clearUnfitArchetype(ws, t, getIdea(idea.id)!);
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
  const ws = workspaceOf(res);
  let chargeId = 0;
  try {
    chargeId = chargeCredits(ws, {
      amount: CREDIT_RATES.refine_idea,
      action: "refine_idea",
      note: `Refine idea: ${idea.title}`,
      refType: "idea",
      refId: idea.id,
    }).ledgerId;
  } catch (err) {
    if (sendCreditError(res, err)) return;
    throw err;
  }
  const refined = await TOOLS.refine_idea({
    segments: t.segments,
    idea,
    otherRanges: others.map((r) => [r]),
    note,
    archetypes: usableArchetypes(ws, stylesOfIdea(t, idea)),
  });
  if (!refined.ok) {
    refundCharge(ws, chargeId, "Auto-refund: idea refine failed");
    res.status(502).json({ error: refined.error.message });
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
    refundCharge(ws, chargeId, "Auto-refund: idea rewrite was not saved");
    // The handler is async, so Express does not catch a database error here.
    res.status(500).json({ error: `The rewrite was not saved. ${(err as Error).message}` });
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
    res.status(409).json({ error: "you can only approve an idea that is in review. Restore it first" });
    return;
  }
  const templateIds = stylesOf(stylesOfIdea(t, idea)).map((s) => s.id);
  if (!templateIds.length) {
    res.status(400).json({ error: "pick at least one style for this idea first" });
    return;
  }
  if (idea.text.trim().length < 40) {
    res.status(400).json({ error: "an idea needs at least 40 characters of text" });
    return;
  }
  try {
    const run = startRun({
      workspaceId: workspaceOf(res),
      inputText: idea.text,
      templateIds,
      variantsPerTemplate: t.variants,
      archetype: idea.archetype,
      title: idea.title,
      sourceId: t.id,
      toneKey: t.tone_key,
      feel: t.feel,
    });
    updateIdea(idea.id, { status: "approved", run_id: run.id });
    res.status(201).json(ideaOut(t, getIdea(idea.id)!));
  } catch (err) {
    if (sendCreditError(res, err)) return;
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
    tone_key?: unknown;
    feel?: unknown;
  };

  const inputText = typeof body.input_text === "string" ? body.input_text.trim() : "";
  if (inputText.length < 40) {
    res.status(400).json({ error: "input_text must be at least 40 characters" });
    return;
  }

  const ws = workspaceOf(res);
  const templateIds = readStyleIds(body.template_ids, ws);
  if (typeof templateIds === "string") {
    res.status(400).json({ error: templateIds });
    return;
  }

  const variants = Number(body.variants_per_template);
  if (!Number.isInteger(variants) || variants < 1 || variants > 10) {
    res.status(400).json({ error: "variants_per_template must be an integer from 1 to 10" });
    return;
  }

  // One shared archetype for every style. Empty or null lets the model choose.
  if (body.archetype !== undefined && body.archetype !== null && typeof body.archetype !== "string") {
    res.status(400).json({ error: "archetype must be a format key or null" });
    return;
  }
  const archetype = (body.archetype as string | null | undefined) || null;

  // A run from an idea names the idea and the long text it came from.
  const title = typeof body.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 120) || null : null;
  let sourceId: number | null = null;
  if (body.source_id !== undefined && body.source_id !== null) {
    sourceId = Number(body.source_id);
    if (!Number.isInteger(sourceId) || !sourceExists(ws, sourceId)) {
      res.status(400).json({ error: `unknown source id ${String(body.source_id)}` });
      return;
    }
  }

  let toneKey: string | null = null;
  try {
    toneKey = normalizeToneKey(ws, body.tone_key) || null;
  } catch (err) {
    res.status(400).json({ error: err instanceof ToneError ? err.message : (err as Error).message });
    return;
  }

  const feel = readFeel(body.feel);
  if (typeof feel === "string") {
    res.status(400).json({ error: feel });
    return;
  }

  try {
    const run = startRun({
      workspaceId: ws,
      inputText,
      templateIds,
      variantsPerTemplate: variants,
      archetype,
      title,
      sourceId,
      toneKey,
      feel: feel.feel,
    });
    res.status(201).json({ id: run.id });
  } catch (err) {
    if (sendCreditError(res, err)) return;
    res.status(400).json({ error: (err as Error).message });
  }
});

api.get("/runs/:id", (req, res) => {
  const run = ownedRun(res, Number(req.params.id));
  if (!run) return;
  res.json(runOut(run, workspaceOf(res)));
});

/** A run with its versions, grouped by style, as the dashboard and the MCP server read it. */
function runOut(run: GenerationRun, ws: number) {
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

  const talk = run.source_id ? getTranscript(run.source_id) : null;
  return {
    id: run.id,
    status: run.status,
    created_at: run.created_at,
    input_text: run.input_text,
    title: run.title,
    feel: run.feel,
    // The transcript of the run, for the link back to it, and its other runs, for the links between them.
    source: run.source_id
      ? {
          id: run.source_id,
          transcript: !!talk,
          title: talk?.title ?? null,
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
        archetype: archetypeInfo(ws, archetypeByTemplate.get(templateId) ?? null),
        typed: !!template?.slot_schema.slide_types,
        variants,
      };
    }),
  };
}

export type RunResponse = ReturnType<typeof runOut>;

/** The archetype a run used, in the shape the dashboard shows. Null when the model chose. */
function archetypeInfo(workspaceId: number, key: string | null) {
  if (!key) return null;
  const a = getArchetype(workspaceId, key);
  if (!a) return { key, name: key, deleted: true, instruction: "", steps: null, sequence: null };
  return { ...a, deleted: false, sequence: a.steps ? describeSteps(a.steps) : null };
}

/**
 * The words of one slide, slot by slot, in the order of its type, with the
 * soft limit of each slot. The dashboard shows them under "Show text".
 */
function slideSlots(schema: SlotSchema, content: Record<string, unknown>, slideCount: number, edited: string[]) {
  const index = Number(content.slide_index);
  const artMode = schema.visuals?.mode;
  const type = typeof content.type === "string" ? content.type : undefined;
  return slotsForSlide(schema, index, slideCount, type).map((name) => {
    const slotDef = schema.slots[name];
    const text = typeof content[name] === "string" ? (content[name] as string) : "";
    const mediaRel = typeof content[`_media_${name}`] === "string" ? (content[`_media_${name}`] as string) : "";
    const mediaAbs = mediaRel ? toAbsolute(mediaRel) : "";
    const mediaUrl =
      mediaRel && fs.existsSync(mediaAbs)
        ? versioned(`/storage/${mediaRel}`, mediaAbs)
        : slotDef?.type === "image" && isCodeArtMode(artMode)
          ? renderCodeArtDataUri(artMode, text, schema.palette?.[slidePaletteIndex(schema, index)])
          : null;
    return {
      name,
      kind: slotDef?.type ?? "short_text",
      text,
      limit: softLimitFor(schema, name, type),
      guidance: slotDef?.guidance ?? "",
      edited: edited.includes(name),
      media_url: mediaUrl,
    };
  });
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
      slots: template ? slideSlots(template.slot_schema, s.content_json, slideCount, s.edited) : [],
      // The fit of each text slot at the last render, for the touch-up. Null from before the fit was kept.
      fit: s.fit,
      edited: s.edited,
      // A hand edit makes the text the person's own, so it clears the marks of that slot.
      additions: s.additions.filter((a) => !s.edited.includes(a.slot)),
      image_url: s.image_path ? versioned(`/storage/${s.image_path}`, toAbsolute(s.image_path)) : null,
    })),
    vision_checks: vision,
  };
}

/** The HTTP status of each touch-up error, and of each cover option error. */
const TOUCHUP_STATUS: Record<CoverErrorCode, number> = {
  not_found: 404,
  busy: 409,
  invalid: 400,
  overflow: 422,
  art_failed: 502,
  render_failed: 500,
  no_credits: 402,
  write_failed: 502,
};

/** Sends the result of a touch-up: the variant again, with its new slide, or the error. */
function sendTouchup(res: express.Response, variantId: number, result: TouchupResult): void {
  if (!result.ok) {
    res.status(TOUCHUP_STATUS[result.code]).json({ error: result.message, code: result.code });
    return;
  }
  const variant = getVariant(variantId)!;
  res.json(buildVariant(variant, getTemplate(variant.template_id)));
}

/** Gives text slots of one slide of a finished variant new text by hand: { slots: { name: text } }. */
api.post("/variants/:id/slides/:slideIndex/text", async (req, res) => {
  const texts = readSlotTexts((req.body as { slots?: unknown } | undefined)?.slots);
  if (typeof texts === "string") {
    res.status(400).json({ error: texts, code: "invalid" });
    return;
  }
  const variant = ownedVariant(res, Number(req.params.id));
  if (!variant) return;
  sendTouchup(res, variant.id, await editSlideText(variant.id, Number(req.params.slideIndex), texts));
});

/**
 * Gives a 3D cutout "image" slot of one slide a new visual: a re-roll from a
 * new brief, or an upload. A green or magenta screen behind an upload is cut out.
 */
api.post("/variants/:id/slides/:slideIndex/visual", async (req, res) => {
  const body = (req.body ?? {}) as { slot?: unknown; visual_brief?: unknown; image_base64?: unknown };
  let upload: Buffer | null = null;
  if (typeof body.image_base64 === "string" && body.image_base64.trim()) {
    upload = Buffer.from(body.image_base64.replace(/^data:[^;]+;base64,/, ""), "base64");
    if (upload.byteLength === 0) {
      res.status(400).json({ error: "uploaded image is empty", code: "invalid" });
      return;
    }
  }
  const variant = ownedVariant(res, Number(req.params.id));
  if (!variant) return;
  const variantId = variant.id;
  const result = await replaceSlideArt(variantId, Number(req.params.slideIndex), {
    slot: typeof body.slot === "string" ? body.slot.trim() : "",
    brief: typeof body.visual_brief === "string" ? body.visual_brief.trim() : "",
    upload,
  });
  sendTouchup(res, variantId, result);
});

/** The cover options of a variant, for the slide 1 editor. */
function coverOptionsOut(options: CoverOptionRecord[]) {
  return {
    options: options.map((o) => ({
      id: o.id,
      option_index: o.option_index,
      slots: o.slots,
      additions: o.additions,
      image_url: versioned(`/storage/${o.image_path}`, toAbsolute(o.image_path)),
    })),
  };
}

/** The current cover options of a finished variant. */
api.get("/variants/:id/covers", (req, res) => {
  const variant = ownedVariant(res, Number(req.params.id));
  if (!variant) return;
  res.json(coverOptionsOut(coverOptionsOf(variant.id)));
});

/** Writes a new set of cover options for slide 1 of a finished variant. It replaces the old set. */
api.post("/variants/:id/covers", async (req, res) => {
  const variant = ownedVariant(res, Number(req.params.id));
  if (!variant) return;
  const made = await makeCoverOptions(variant.id);
  if (!made.ok) {
    res.status(TOUCHUP_STATUS[made.code]).json({ error: made.message, code: made.code });
    return;
  }
  res.status(201).json(coverOptionsOut(made.options));
});

/**
 * Puts one cover option on slide 1: { with_art: true } also makes new art from its brief.
 * It sends the variant again. art_error says why the new art was not made, when the text is in.
 */
api.post("/variants/:id/covers/:optionId/use", async (req, res) => {
  const variant = ownedVariant(res, Number(req.params.id));
  if (!variant) return;
  const withArt = (req.body as { with_art?: unknown } | undefined)?.with_art === true;
  const used = await useCoverOption(variant.id, Number(req.params.optionId), withArt);
  if (!used.ok) {
    res.status(TOUCHUP_STATUS[used.code]).json({ error: used.message, code: used.code });
    return;
  }
  const fresh = getVariant(variant.id)!;
  res.json({ ...buildVariant(fresh, getTemplate(fresh.template_id)), art_error: used.artError });
});

/** Runs one finished variant again. The model writes new wording. */
api.post("/variants/:id/rerun", (req, res) => {
  const variant = ownedVariant(res, Number(req.params.id));
  if (!variant) return;
  try {
    rerunVariant(variant.id);
    res.status(202).json({ ok: true });
  } catch (err) {
    if (sendCreditError(res, err)) return;
    res.status(400).json({ error: (err as Error).message });
  }
});

api.get("/variants/:id/zip", (req, res) => {
  const variant = ownedVariant(res, Number(req.params.id));
  if (!variant) return;
  if (!variant.zip_path) {
    res.status(404).json({ error: "no zip for this version" });
    return;
  }

  const absolute = toAbsolute(variant.zip_path);
  if (!fs.existsSync(absolute)) {
    res.status(404).json({ error: "zip file missing on disk" });
    return;
  }

  res.download(absolute);
});
