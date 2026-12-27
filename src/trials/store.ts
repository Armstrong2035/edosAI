import { randomBytes } from "node:crypto";
import { db } from "../db/index.js";
import { addArcs, createTranscript } from "../transcripts/store.js";
import type { Segment } from "../transcripts/parse.js";
import type { Arc, TranscriptSection } from "../types.js";

/**
 * The tries of the landing page. A visitor with no account pastes a YouTube
 * link, and the arc finder finds the ideas of the talk. The try keeps the
 * transcript and the ideas, so that a claim can copy them into the workspace
 * of a new account with no second model call.
 *
 * A try of a video that another visitor tried uses the ideas of that try.
 * Such a try is "reused", and the daily limit of model calls does not count it.
 */

/** What a try finds in a talk. */
export interface TrialFindings {
  videoId: string;
  title: string;
  text: string;
  timed: boolean;
  segments: Segment[];
  sections: TranscriptSection[];
  arcs: Arc[];
}

export interface Trial extends TrialFindings {
  id: number;
  token: string;
  reused: boolean;
  claimedBy: number | null;
  sourceId: number | null;
}

interface TrialRow {
  id: number;
  token: string;
  video_id: string;
  title: string;
  text: string;
  timed: number;
  segments: string;
  sections: string;
  arcs: string;
  reused: number;
  claimed_by: number | null;
  source_id: number | null;
}

const toTrial = (r: TrialRow): Trial => ({
  id: r.id,
  token: r.token,
  videoId: r.video_id,
  title: r.title,
  text: r.text,
  timed: r.timed === 1,
  segments: JSON.parse(r.segments) as Segment[],
  sections: JSON.parse(r.sections) as TranscriptSection[],
  arcs: JSON.parse(r.arcs) as Arc[],
  reused: r.reused === 1,
  claimedBy: r.claimed_by,
  sourceId: r.source_id,
});

/** The SQLite time "this many days ago", for a created_at comparison. */
const daysAgo = (days: number) => `-${days} days`;

/** Saves a try and gives it a new secret token. */
export function saveTrial(visitor: string, found: TrialFindings, reused: boolean): Trial {
  const token = randomBytes(24).toString("base64url");
  const info = db()
    .prepare(
      `INSERT INTO trials (token, visitor, video_id, title, text, timed, segments, sections, arcs, reused)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      token,
      visitor,
      found.videoId,
      found.title,
      found.text,
      found.timed ? 1 : 0,
      JSON.stringify(found.segments),
      JSON.stringify(found.sections),
      JSON.stringify(found.arcs),
      reused ? 1 : 0,
    );
  return { ...found, id: Number(info.lastInsertRowid), token, reused, claimedBy: null, sourceId: null };
}

export function getTrial(token: string): Trial | null {
  const r = db().prepare(`SELECT * FROM trials WHERE token = ?`).get(token) as TrialRow | undefined;
  return r ? toTrial(r) : null;
}

/** The newest try of a video, or null. Old tries are deleted, so a try that is found is recent. */
export function latestTrialOfVideo(videoId: string): Trial | null {
  const r = db().prepare(`SELECT * FROM trials WHERE video_id = ? ORDER BY id DESC LIMIT 1`).get(videoId) as TrialRow | undefined;
  return r ? toTrial(r) : null;
}

/** The tries of one visitor in the last 24 hours. */
export function triesOfVisitorToday(visitor: string): number {
  return (
    db()
      .prepare(`SELECT COUNT(*) AS n FROM trials WHERE visitor = ? AND created_at >= datetime('now', '-1 day')`)
      .get(visitor) as { n: number }
  ).n;
}

/** The tries in the last 24 hours that called the arc finder. */
export function modelTriesToday(): number {
  return (
    db().prepare(`SELECT COUNT(*) AS n FROM trials WHERE reused = 0 AND created_at >= datetime('now', '-1 day')`).get() as {
      n: number;
    }
  ).n;
}

/** Deletes the tries that are older than the given number of days. */
export function deleteTrialsOlderThan(days: number): void {
  db().prepare(`DELETE FROM trials WHERE created_at < datetime('now', ?)`).run(daysAgo(days));
}

export type ClaimResult = { ok: true; sourceId: number; created: boolean } | { ok: false; reason: "taken" | "missing" };

/**
 * Copies a try into a workspace as a transcript with its arcs, and returns the
 * transcript id. The arcs are drafts with no styles, as from the create form.
 * A second claim by the same workspace returns the same transcript. A try that
 * another workspace claimed is "taken".
 */
export function claimTrial(token: string, workspaceId: number): ClaimResult {
  return db().transaction((): ClaimResult => {
    const trial = getTrial(token);
    if (!trial) return { ok: false, reason: "missing" };
    if (trial.claimedBy !== null && trial.claimedBy !== workspaceId) return { ok: false, reason: "taken" };
    // A claim that the person repeats, for example after a reload, opens the same transcript.
    // A deleted transcript sets source_id to NULL, so the try makes a new one.
    if (trial.claimedBy === workspaceId && trial.sourceId !== null) return { ok: true, sourceId: trial.sourceId, created: false };
    const sourceId = createTranscript({
      workspaceId,
      text: trial.text,
      title: trial.title,
      timed: trial.timed,
      segments: trial.segments,
      sections: trial.sections,
      templateIds: [],
      variants: 1,
    });
    addArcs(sourceId, trial.arcs, trial.segments);
    db().prepare(`UPDATE trials SET claimed_by = ?, source_id = ? WHERE id = ?`).run(workspaceId, sourceId, trial.id);
    return { ok: true, sourceId, created: true };
  }).immediate();
}
