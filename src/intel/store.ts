import fs from "node:fs";
import { db } from "../db/index.js";
import { cleanHandle } from "../tools/scan_social_carousels/normalize.js";
import type {
  CarouselDeconstruction,
  CarouselStudyReport,
  IntelPostRecord,
  IntelStudyConfig,
  IntelStudyRecord,
  IntelStudyStatus,
  IntelWatchlistItem,
  RankedSocialPost,
  SocialMetrics,
  SocialPlatform,
  SocialPostKind,
  WritingStyle,
} from "../types.js";
import { studyStorageDir } from "./images.js";

/** SQLite data access for `intel_watchlist`, `intel_studies`, and `intel_posts`. */

const PLATFORMS: readonly SocialPlatform[] = ["tiktok", "instagram", "youtube"];

export class IntelInputError extends Error {}

export function isSocialPlatform(v: unknown): v is SocialPlatform {
  return typeof v === "string" && PLATFORMS.includes(v as SocialPlatform);
}

/* ---------------------------------------------------------------- watchlist */

interface WatchlistRow {
  id: number;
  platform: SocialPlatform;
  handle: string;
  label: string;
  active: number;
  created_at: string;
}

const toWatchlist = (r: WatchlistRow): IntelWatchlistItem => ({
  ...r,
  active: r.active === 1,
});

export function listWatchlist(workspaceId: number): IntelWatchlistItem[] {
  const rows = db()
    .prepare(`SELECT * FROM intel_watchlist WHERE workspace_id = ? ORDER BY active DESC, platform, handle`)
    .all(workspaceId) as WatchlistRow[];
  return rows.map(toWatchlist);
}

export function addWatchlistItem(workspaceId: number, input: {
  platform: unknown;
  handle: unknown;
  label?: unknown;
}): IntelWatchlistItem {
  if (!isSocialPlatform(input.platform)) {
    throw new IntelInputError("platform must be tiktok, instagram or youtube");
  }
  const handle = cleanHandle(typeof input.handle === "string" ? input.handle : "", input.platform);
  if (!handle || handle.length > 80) {
    throw new IntelInputError("give a valid account handle or channel URL");
  }
  const label = typeof input.label === "string" ? input.label.trim().slice(0, 80) : "";

  db()
    .prepare(
      `INSERT INTO intel_watchlist (workspace_id, platform, handle, label, active)
       VALUES (?, ?, ?, ?, 1)
       ON CONFLICT(workspace_id, platform, handle) DO UPDATE SET
         label = CASE WHEN excluded.label != '' THEN excluded.label ELSE intel_watchlist.label END,
         active = 1`,
    )
    .run(workspaceId, input.platform, handle, label);

  const row = db()
    .prepare(`SELECT * FROM intel_watchlist WHERE workspace_id = ? AND platform = ? AND handle = ?`)
    .get(workspaceId, input.platform, handle) as WatchlistRow;
  return toWatchlist(row);
}

export function updateWatchlistItem(
  workspaceId: number,
  id: number,
  patch: { active?: boolean; label?: string },
): IntelWatchlistItem | null {
  const current = db()
    .prepare(`SELECT * FROM intel_watchlist WHERE id = ? AND workspace_id = ?`)
    .get(id, workspaceId) as WatchlistRow | undefined;
  if (!current) return null;
  const active = patch.active !== undefined ? (patch.active ? 1 : 0) : current.active;
  const label = patch.label !== undefined ? patch.label.trim().slice(0, 80) : current.label;
  db().prepare(`UPDATE intel_watchlist SET active = ?, label = ? WHERE id = ?`).run(active, label, id);
  return toWatchlist(db().prepare(`SELECT * FROM intel_watchlist WHERE id = ?`).get(id) as WatchlistRow);
}

export function deleteWatchlistItem(workspaceId: number, id: number): boolean {
  return db().prepare(`DELETE FROM intel_watchlist WHERE id = ? AND workspace_id = ?`).run(id, workspaceId).changes > 0;
}

/* ------------------------------------------------------------------ studies */

interface StudyRow {
  id: number;
  workspace_id: number | null;
  title: string;
  status: IntelStudyStatus;
  step: string;
  config_json: string;
  summary_json: string | null;
  markdown: string | null;
  post_count: number;
  analyzed_count: number;
  error: string | null;
  writing_style_json: string | null;
  writing_style_error: string | null;
  created_at: string;
  completed_at: string | null;
}

const toStudy = (r: StudyRow): IntelStudyRecord => ({
  id: r.id,
  workspace_id: r.workspace_id,
  title: r.title,
  status: r.status,
  step: r.step,
  config: JSON.parse(r.config_json) as IntelStudyConfig,
  summary: r.summary_json ? (JSON.parse(r.summary_json) as CarouselStudyReport) : null,
  markdown: r.markdown,
  post_count: r.post_count,
  analyzed_count: r.analyzed_count,
  error: r.error,
  writing_style: r.writing_style_json ? (JSON.parse(r.writing_style_json) as WritingStyle) : null,
  writing_style_error: r.writing_style_error,
  created_at: r.created_at,
  completed_at: r.completed_at,
});

export function createStudy(workspaceId: number | null, title: string, studyConfig: IntelStudyConfig): IntelStudyRecord {
  const info = db()
    .prepare(
      `INSERT INTO intel_studies (workspace_id, title, status, step, config_json) VALUES (?, ?, 'pending', 'Queued', ?)`,
    )
    .run(workspaceId, title, JSON.stringify(studyConfig));
  return getStudy(Number(info.lastInsertRowid))!;
}

export function getStudy(id: number): IntelStudyRecord | null {
  const row = db().prepare(`SELECT * FROM intel_studies WHERE id = ?`).get(id) as StudyRow | undefined;
  return row ? toStudy(row) : null;
}

export function listStudies(workspaceId: number, limit = 30): IntelStudyRecord[] {
  const rows = db()
    .prepare(`SELECT * FROM intel_studies WHERE workspace_id = ? ORDER BY id DESC LIMIT ?`)
    .all(workspaceId, limit) as StudyRow[];
  return rows.map(toStudy);
}

export function updateStudy(
  id: number,
  patch: Partial<{
    status: IntelStudyStatus;
    step: string;
    summary: CarouselStudyReport;
    markdown: string;
    post_count: number;
    analyzed_count: number;
    error: string | null;
    writing_style: WritingStyle | null;
    writing_style_error: string | null;
    completed: boolean;
  }>,
): void {
  const sets: string[] = [];
  const values: unknown[] = [];

  if (patch.status !== undefined) {
    sets.push("status = ?");
    values.push(patch.status);
  }
  if (patch.step !== undefined) {
    sets.push("step = ?");
    values.push(patch.step);
  }
  if (patch.summary !== undefined) {
    sets.push("summary_json = ?");
    values.push(JSON.stringify(patch.summary));
  }
  if (patch.markdown !== undefined) {
    sets.push("markdown = ?");
    values.push(patch.markdown);
  }
  if (patch.post_count !== undefined) {
    sets.push("post_count = ?");
    values.push(patch.post_count);
  }
  if (patch.analyzed_count !== undefined) {
    sets.push("analyzed_count = ?");
    values.push(patch.analyzed_count);
  }
  if (patch.error !== undefined) {
    sets.push("error = ?");
    values.push(patch.error);
  }
  if (patch.writing_style !== undefined) {
    sets.push("writing_style_json = ?");
    values.push(patch.writing_style ? JSON.stringify(patch.writing_style) : null);
  }
  if (patch.writing_style_error !== undefined) {
    sets.push("writing_style_error = ?");
    values.push(patch.writing_style_error);
  }
  if (patch.completed) {
    sets.push("completed_at = datetime('now')");
  }
  if (sets.length === 0) return;

  values.push(id);
  db().prepare(`UPDATE intel_studies SET ${sets.join(", ")} WHERE id = ?`).run(...values);
}

export function deleteStudy(id: number): boolean {
  const changed = db().prepare(`DELETE FROM intel_studies WHERE id = ?`).run(id).changes > 0;
  if (changed) {
    fs.rmSync(studyStorageDir(id), { recursive: true, force: true });
  }
  return changed;
}

/* -------------------------------------------------------------------- posts */

interface PostRow {
  id: number;
  study_id: number;
  platform: SocialPlatform;
  kind: SocialPostKind;
  external_id: string;
  url: string;
  author_handle: string;
  author_followers: number | null;
  title: string;
  caption: string;
  published_at: string | null;
  slide_urls_json: string;
  local_slides_json: string;
  metrics_json: string;
  engagement_value: number;
  outlier_multiplier: number;
  outlier_score: number;
  outlier_reason: string;
  analysis_json: string | null;
}

const toPost = (r: PostRow): IntelPostRecord => ({
  id: r.id,
  study_id: r.study_id,
  platform: r.platform,
  kind: r.kind,
  external_id: r.external_id,
  url: r.url,
  author_handle: r.author_handle,
  author_followers: r.author_followers,
  title: r.title,
  caption: r.caption,
  published_at: r.published_at,
  slide_urls: JSON.parse(r.slide_urls_json) as string[],
  local_slides: JSON.parse(r.local_slides_json) as string[],
  metrics: JSON.parse(r.metrics_json) as SocialMetrics,
  engagement_value: r.engagement_value,
  outlier_multiplier: r.outlier_multiplier,
  outlier_score: r.outlier_score,
  outlier_reason: r.outlier_reason,
  analysis: r.analysis_json ? (JSON.parse(r.analysis_json) as CarouselDeconstruction) : null,
});

export function saveRankedPosts(studyId: number, posts: RankedSocialPost[]): IntelPostRecord[] {
  const insert = db().prepare(
    `INSERT INTO intel_posts (
       study_id, platform, kind, external_id, url, author_handle, author_followers,
       title, caption, published_at, slide_urls_json, metrics_json,
       engagement_value, outlier_multiplier, outlier_score, outlier_reason
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  db().transaction(() => {
    for (const p of posts) {
      insert.run(
        studyId,
        p.platform,
        p.kind,
        p.externalId,
        p.url,
        p.authorHandle,
        p.authorFollowers,
        p.title,
        p.caption,
        p.publishedAt,
        JSON.stringify(p.slideUrls),
        JSON.stringify(p.metrics),
        p.engagementValue,
        p.outlierMultiplier,
        p.outlierScore,
        p.outlierReason,
      );
    }
  }).immediate();
  return listPostsForStudy(studyId);
}

export function setPostAnalysis(
  postId: number,
  localSlides: string[],
  analysis: CarouselDeconstruction | null,
): void {
  db()
    .prepare(`UPDATE intel_posts SET local_slides_json = ?, analysis_json = ? WHERE id = ?`)
    .run(JSON.stringify(localSlides), analysis ? JSON.stringify(analysis) : null, postId);
}

export function listPostsForStudy(studyId: number): IntelPostRecord[] {
  const rows = db()
    .prepare(`SELECT * FROM intel_posts WHERE study_id = ? ORDER BY outlier_score DESC, id ASC`)
    .all(studyId) as PostRow[];
  return rows.map(toPost);
}
