import { db } from "../db/index.js";
import { type Ranges, type Segment, textOf } from "./parse.js";
import type { Idea } from "../types.js";

/**
 * Transcripts and their ideas. A transcript is a row of the sources table.
 * An idea stays a draft until the person approves it. Approval starts the run
 * for that idea and stores the run id.
 */

export type IdeaStatus = "draft" | "approved" | "rejected";

export interface Transcript {
  id: number;
  title: string;
  text: string;
  timed: boolean;
  segments: Segment[];
  template_id: number | null;
  variants: number;
  created_at: string;
}

export interface IdeaRecord {
  id: number;
  source_id: number;
  position: number;
  title: string;
  summary: string;
  /** The input text of the run. It comes from the ranges until the person edits it. */
  text: string;
  ranges: Ranges;
  archetype: string | null;
  /** The archetype that the model suggested, or null. */
  suggested: string | null;
  /** Why the model suggested it. Empty without a suggestion. */
  suggested_reason: string;
  status: IdeaStatus;
  run_id: number | null;
  /** True when the person changed the text by hand. */
  text_edited: boolean;
  updated_at: string;
}

interface SourceRow {
  id: number;
  title: string | null;
  text: string;
  timed: number | null;
  segments: string | null;
  template_id: number | null;
  variants: number | null;
  created_at: string;
}

function toTranscript(r: SourceRow): Transcript {
  return {
    id: r.id,
    title: r.title ?? `Transcript ${r.id}`,
    text: r.text,
    timed: !!r.timed,
    segments: r.segments ? (JSON.parse(r.segments) as Segment[]) : [],
    template_id: r.template_id,
    variants: r.variants ?? 2,
    created_at: r.created_at,
  };
}

interface IdeaRow extends Omit<IdeaRecord, "ranges" | "text_edited"> {
  ranges: string;
  text_edited: number;
}

const toIdea = (r: IdeaRow): IdeaRecord => ({ ...r, ranges: JSON.parse(r.ranges) as Ranges, text_edited: !!r.text_edited });

export function createTranscript(input: {
  text: string;
  title: string;
  timed: boolean;
  segments: Segment[];
  templateId: number | null;
  variants: number;
}): number {
  const info = db()
    .prepare(`INSERT INTO sources (text, title, timed, segments, template_id, variants) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(input.text, input.title, input.timed ? 1 : 0, JSON.stringify(input.segments), input.templateId, input.variants);
  return Number(info.lastInsertRowid);
}

export function getTranscript(id: number): Transcript | null {
  const r = db().prepare(`SELECT * FROM sources WHERE id = ?`).get(id) as SourceRow | undefined;
  return r && r.segments ? toTranscript(r) : null;
}

/** The transcripts, newest first. A source from before transcripts had no segments, and is not listed. */
export function listTranscripts(): Transcript[] {
  const rows = db().prepare(`SELECT * FROM sources WHERE segments IS NOT NULL ORDER BY id DESC`).all() as SourceRow[];
  return rows.map(toTranscript);
}

export function updateTranscript(id: number, f: { title?: string; templateId?: number; variants?: number }): void {
  if (f.title !== undefined) db().prepare(`UPDATE sources SET title = ? WHERE id = ?`).run(f.title, id);
  if (f.templateId !== undefined) db().prepare(`UPDATE sources SET template_id = ? WHERE id = ?`).run(f.templateId, id);
  if (f.variants !== undefined) db().prepare(`UPDATE sources SET variants = ? WHERE id = ?`).run(f.variants, id);
}

export function deleteTranscript(id: number): void {
  db().transaction(() => {
    db().prepare(`DELETE FROM ideas WHERE source_id = ?`).run(id);
    db().prepare(`UPDATE generation_runs SET source_id = NULL WHERE source_id = ?`).run(id);
    db().prepare(`DELETE FROM sources WHERE id = ?`).run(id);
  })();
}

export function addIdeas(sourceId: number, ideas: Idea[], segments: Segment[]): void {
  const start = (db().prepare(`SELECT COALESCE(MAX(position), 0) AS p FROM ideas WHERE source_id = ?`).get(sourceId) as { p: number }).p;
  const insert = db().prepare(
    `INSERT INTO ideas (source_id, position, title, summary, text, ranges, archetype, suggested, suggested_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  db().transaction(() => {
    ideas.forEach((i, k) => {
      insert.run(sourceId, start + k + 1, i.title, i.summary, textOf(segments, i.ranges), JSON.stringify(i.ranges), i.archetype, i.archetype, i.archetype_reason);
    });
  })();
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
    Pick<IdeaRecord, "title" | "summary" | "text" | "ranges" | "archetype" | "suggested" | "suggested_reason" | "status" | "run_id" | "text_edited">
  >,
): void {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined) continue;
    sets.push(`${k} = ?`);
    values.push(k === "ranges" ? JSON.stringify(v) : typeof v === "boolean" ? (v ? 1 : 0) : v);
  }
  if (!sets.length) return;
  db()
    .prepare(`UPDATE ideas SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ?`)
    .run(...values, id);
}
