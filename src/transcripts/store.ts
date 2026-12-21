import { db } from "../db/index.js";
import { type Ranges, type Segment, textOf } from "./parse.js";
import type { Arc, TranscriptSection } from "../types.js";

/**
 * Transcripts and their arcs or ideas. A transcript is a row of the sources
 * table. The arc finder splits each new transcript into arcs. A transcript
 * from before arcs keeps the ideas that the idea finder found.
 *
 * Arcs and ideas share the ideas table and the review, because the review is
 * the same for both. An arc stays a draft until the person approves it.
 * Approval starts the run for that arc and stores the run id.
 *
 * A transcript has a list of styles. An arc uses that list until the person
 * gives the arc its own list, so a change to the transcript list reaches every
 * arc that the person did not change.
 */

export type IdeaStatus = "draft" | "approved" | "rejected";

/** arc: found by find_arcs. idea: found by find_ideas, before arcs. */
export type IdeaKind = "arc" | "idea";

export interface Transcript {
  id: number;
  /** The workspace that owns the transcript. Null for one from before workspaces, until a claim. */
  workspace_id: number | null;
  title: string;
  text: string;
  timed: boolean;
  segments: Segment[];
  /** The map from the arc finder. Empty for a transcript from before arcs. */
  sections: TranscriptSection[];
  /** What the transcript holds: arcs, or ideas when it is from before arcs. */
  kind: IdeaKind;
  /** The styles for the runs of its arcs. */
  template_ids: number[];
  variants: number;
  /** Optional per-transcript writing tone override. */
  tone_key: string | null;
  /** How the runs of its ideas must feel, or null for no wish. */
  feel: string | null;
  created_at: string;
}

/** One arc or idea of a transcript. */
export interface IdeaRecord {
  id: number;
  source_id: number;
  kind: IdeaKind;
  position: number;
  title: string;
  /** One sentence. For an arc, its central idea. */
  summary: string;
  /** The input text of the run. It comes from the ranges until the person edits it. */
  text: string;
  /** The segments of the text. For an arc, its primary segments. */
  ranges: Ranges;
  /** The segments that give the setting of an arc. They are not in the run text. Empty for an idea. */
  context: Ranges;
  archetype: string | null;
  /** The archetype that the model suggested, or null. */
  suggested: string | null;
  /** Why the model suggested it. Empty without a suggestion. */
  suggested_reason: string;
  status: IdeaStatus;
  run_id: number | null;
  /** True when the person changed the text by hand. */
  text_edited: boolean;
  /** The styles of this arc, or null when it uses the styles of its transcript. */
  template_ids: number[] | null;
  updated_at: string;
}

interface SourceRow {
  id: number;
  workspace_id: number | null;
  title: string | null;
  text: string;
  timed: number | null;
  segments: string | null;
  sections: string | null;
  template_ids: string | null;
  variants: number | null;
  tone_key: string | null;
  feel: string | null;
  created_at: string;
}

/** A JSON list of style ids from the database. Anything that is not a whole number is left out. */
function idList(raw: string): number[] {
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed.filter((n): n is number => Number.isInteger(n)) : [];
}

function toTranscript(r: SourceRow): Transcript {
  return {
    id: r.id,
    workspace_id: r.workspace_id,
    title: r.title ?? `Transcript ${r.id}`,
    text: r.text,
    timed: !!r.timed,
    segments: r.segments ? (JSON.parse(r.segments) as Segment[]) : [],
    sections: r.sections ? (JSON.parse(r.sections) as TranscriptSection[]) : [],
    // Only the arc finder makes a map, so a transcript with a map holds arcs.
    kind: r.sections ? "arc" : "idea",
    template_ids: r.template_ids ? idList(r.template_ids) : [],
    variants: r.variants ?? 1,
    tone_key: r.tone_key ?? null,
    feel: r.feel ?? null,
    created_at: r.created_at,
  };
}

interface IdeaRow extends Omit<IdeaRecord, "ranges" | "context" | "text_edited" | "template_ids"> {
  ranges: string;
  context: string;
  text_edited: number;
  template_ids: string | null;
}

const toIdea = (r: IdeaRow): IdeaRecord => ({
  ...r,
  ranges: JSON.parse(r.ranges) as Ranges,
  context: JSON.parse(r.context) as Ranges,
  text_edited: !!r.text_edited,
  template_ids: r.template_ids === null ? null : idList(r.template_ids),
});

/** The styles that the run of an arc uses: its own list, or the list of its transcript. */
export function stylesOfIdea(t: Transcript, idea: IdeaRecord): number[] {
  return idea.template_ids ?? t.template_ids;
}

/** Saves a transcript. Give the sections when the arc finder split it. */
export function createTranscript(input: {
  workspaceId: number;
  text: string;
  title: string;
  timed: boolean;
  segments: Segment[];
  sections?: TranscriptSection[];
  templateIds: number[];
  variants: number;
  toneKey?: string | null;
  feel?: string | null;
}): number {
  const info = db()
    .prepare(
      `INSERT INTO sources (workspace_id, text, title, timed, segments, sections, template_ids, variants, tone_key, feel)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.workspaceId,
      input.text,
      input.title,
      input.timed ? 1 : 0,
      JSON.stringify(input.segments),
      input.sections ? JSON.stringify(input.sections) : null,
      JSON.stringify(input.templateIds),
      input.variants,
      input.toneKey || null,
      input.feel || null,
    );
  return Number(info.lastInsertRowid);
}

export function getTranscript(id: number): Transcript | null {
  const r = db().prepare(`SELECT * FROM sources WHERE id = ?`).get(id) as SourceRow | undefined;
  return r && r.segments ? toTranscript(r) : null;
}

/**
 * The transcripts of a workspace, newest first. A source from before
 * transcripts had no segments, and is not listed.
 */
export function listTranscripts(workspaceId: number): Transcript[] {
  const rows = db()
    .prepare(`SELECT * FROM sources WHERE segments IS NOT NULL AND workspace_id = ? ORDER BY id DESC`)
    .all(workspaceId) as SourceRow[];
  return rows.map(toTranscript);
}

export function updateTranscript(id: number, f: { title?: string; templateIds?: number[]; variants?: number }): void {
  if (f.title !== undefined) db().prepare(`UPDATE sources SET title = ? WHERE id = ?`).run(f.title, id);
  if (f.templateIds !== undefined) db().prepare(`UPDATE sources SET template_ids = ? WHERE id = ?`).run(JSON.stringify(f.templateIds), id);
  if (f.variants !== undefined) db().prepare(`UPDATE sources SET variants = ? WHERE id = ?`).run(f.variants, id);
}

export function deleteTranscript(id: number): void {
  db().transaction(() => {
    db().prepare(`DELETE FROM ideas WHERE source_id = ?`).run(id);
    db().prepare(`UPDATE generation_runs SET source_id = NULL WHERE source_id = ?`).run(id);
    db().prepare(`DELETE FROM sources WHERE id = ?`).run(id);
  }).immediate();
}

/** The last position in a transcript, so that new rows go after it. */
const lastPosition = (sourceId: number): number =>
  (db().prepare(`SELECT COALESCE(MAX(position), 0) AS p FROM ideas WHERE source_id = ?`).get(sourceId) as { p: number }).p;

/**
 * Saves the arcs of a transcript as drafts. The central idea goes in the
 * summary column. An arc has no archetype: the person chooses one before the
 * run, or the model chooses.
 */
export function addArcs(sourceId: number, arcs: Arc[], segments: Segment[]): void {
  const start = lastPosition(sourceId);
  const insert = db().prepare(
    `INSERT INTO ideas (source_id, kind, position, title, summary, text, ranges, context)
     VALUES (?, 'arc', ?, ?, ?, ?, ?, ?)`,
  );
  db().transaction(() => {
    arcs.forEach((a, k) => {
      insert.run(sourceId, start + k + 1, a.title, a.central_idea, textOf(segments, a.primary), JSON.stringify(a.primary), JSON.stringify(a.context));
    });
  }).immediate();
}

export function listIdeas(sourceId: number): IdeaRecord[] {
  const rows = db().prepare(`SELECT * FROM ideas WHERE source_id = ? ORDER BY position`).all(sourceId) as IdeaRow[];
  return rows.map(toIdea);
}

export function getIdea(id: number): IdeaRecord | null {
  const r = db().prepare(`SELECT * FROM ideas WHERE id = ?`).get(id) as IdeaRow | undefined;
  return r ? toIdea(r) : null;
}

export function ideaForRun(runId: number): IdeaRecord | null {
  const r = db().prepare(`SELECT * FROM ideas WHERE run_id = ?`).get(runId) as IdeaRow | undefined;
  return r ? toIdea(r) : null;
}

export function updateIdea(
  id: number,
  f: Partial<
    Pick<
      IdeaRecord,
      "title" | "summary" | "text" | "ranges" | "archetype" | "suggested" | "suggested_reason" | "status" | "run_id" | "text_edited" | "template_ids"
    >
  >,
): void {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined) continue;
    sets.push(`${k} = ?`);
    // A list is stored as JSON. A null style list means "the styles of the transcript".
    const isList = k === "ranges" || k === "template_ids";
    values.push(isList ? (v === null ? null : JSON.stringify(v)) : typeof v === "boolean" ? (v ? 1 : 0) : v);
  }
  if (!sets.length) return;
  db()
    .prepare(`UPDATE ideas SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`)
    .run(...values, id);
}
