import express from "express";
import fs from "node:fs";
import path from "node:path";
import { getBrand } from "../brands/store.js";
import { config } from "../config.js";
import { getRun, getTemplateBySlug } from "../db/repo.js";
import { getStudy } from "../intel/store.js";
import { workspaceOf } from "./workspace.js";

/**
 * Workspace-checked static serving for `/storage/*`.
 *
 * The SQLite database (`carousel.db`, `-wal`, `-shm`) sits inside `storageDir`,
 * and rendered slides, brand mascots, thumbnails and cached study images belong
 * to individual workspaces. This router serves only known image paths owned by
 * the caller's workspace and returns 404 for everything else.
 */

export const storageApi = express.Router();

const SAFE_SEGMENT = /^[a-zA-Z0-9._-]+$/;
const ALLOWED_IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function safeSegment(value: string): boolean {
  return SAFE_SEGMENT.test(value) && value !== "." && value !== "..";
}

function positiveId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function sendOwnedImage(res: express.Response, relativeSegments: string[]): void {
  if (!relativeSegments.every(safeSegment)) {
    res.status(404).end();
    return;
  }
  const filename = relativeSegments[relativeSegments.length - 1] ?? "";
  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(ext)) {
    res.status(404).end();
    return;
  }

  const root = path.resolve(config.storageDir);
  const target = path.resolve(root, ...relativeSegments);
  if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
    res.status(404).end();
    return;
  }

  res.setHeader("Cache-Control", "private, max-age=3600");
  res.sendFile(target);
}

/** Sends one file under `runs/<runId>/` when the caller's workspace owns the run. */
function sendRunImage(res: express.Response, rawRunId: string, segments: string[]): void {
  const runId = positiveId(rawRunId);
  if (!runId || getRun(runId)?.workspace_id !== workspaceOf(res)) {
    res.status(404).end();
    return;
  }
  sendOwnedImage(res, ["runs", String(runId), ...segments]);
}

/** Rendered slide images and 3D cutout media of one generation run. */
storageApi.get("/runs/:runId/:variant/:file", (req, res) => {
  sendRunImage(res, req.params.runId, [req.params.variant, req.params.file]);
});

/** The previews of the cover options of one variant (src/pipeline/covers.ts). */
storageApi.get("/runs/:runId/:variant/covers/:file", (req, res) => {
  sendRunImage(res, req.params.runId, [req.params.variant, "covers", req.params.file]);
});

/** Mascot character sheet of one brand. */
storageApi.get("/brands/:brandId/:file", (req, res) => {
  const brandId = positiveId(req.params.brandId);
  if (!brandId || !getBrand(workspaceOf(res), brandId)) {
    res.status(404).end();
    return;
  }
  sendOwnedImage(res, ["brands", String(brandId), req.params.file]);
});

/** Cached social slide images of one Research report. */
storageApi.get("/intel/studies/:studyId/:postId/:file", (req, res) => {
  const studyId = positiveId(req.params.studyId);
  if (!studyId || getStudy(studyId)?.workspace_id !== workspaceOf(res)) {
    res.status(404).end();
    return;
  }
  sendOwnedImage(res, ["intel", "studies", String(studyId), req.params.postId, req.params.file]);
});

/** Picker thumbnail of one style (`/storage/thumbnails/<slug>.png`). */
storageApi.get("/thumbnails/:file", (req, res) => {
  const file = req.params.file;
  if (!file.toLowerCase().endsWith(".png")) {
    res.status(404).end();
    return;
  }
  const slug = file.slice(0, -4);
  if (!slug || getTemplateBySlug(slug)?.workspace_id !== workspaceOf(res)) {
    res.status(404).end();
    return;
  }
  sendOwnedImage(res, ["thumbnails", file]);
});

/** Per-slide-type preview images of one style (`/storage/thumbnails/<slug>/<key>.png`). */
storageApi.get("/thumbnails/:slug/:file", (req, res) => {
  const slug = req.params.slug;
  if (getTemplateBySlug(slug)?.workspace_id !== workspaceOf(res)) {
    res.status(404).end();
    return;
  }
  sendOwnedImage(res, ["thumbnails", slug, req.params.file]);
});

/** Box-editor preview renders of one style (`/storage/_preview/<slug>/<file>`). */
storageApi.get("/_preview/:slug/:file", (req, res) => {
  const slug = req.params.slug;
  if (getTemplateBySlug(slug)?.workspace_id !== workspaceOf(res)) {
    res.status(404).end();
    return;
  }
  sendOwnedImage(res, ["_preview", slug, req.params.file]);
});

storageApi.use((_req, res) => {
  res.status(404).end();
});
