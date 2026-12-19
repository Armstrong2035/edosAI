import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "../db/index.js";
import { brandDir, toStorageRelative, versioned } from "../storage/paths.js";
import { BrandError, type BrandAssetView } from "./types.js";

/**
 * Reusable photo & cutout library for each brand.
 *
 * Files are stored under `storage/brands/<brandId>/photo-<id>.<ext>`, which
 * `src/server/storageRoutes.ts` already serves with strict workspace ownership checks.
 */

export const MAX_BRAND_PHOTOS = 8;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

interface BrandAssetRow {
  id: number;
  workspace_id: number;
  brand_id: number;
  kind: string;
  label: string;
  file_name: string;
  created_at: string;
}

function detectImageFormat(buf: Buffer): { ext: ".png" | ".jpg" | ".webp"; mime: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: ".png", mime: "image/png" };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    return { ext: ".jpg", mime: "image/jpeg" };
  }
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return { ext: ".webp", mime: "image/webp" };
  }
  return null;
}

export function decodeBrandPhotoDataUrl(raw: unknown): { buffer: Buffer; ext: ".png" | ".jpg" | ".webp"; mime: string } {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new BrandError("invalid", "Upload a PNG, JPG or WEBP photo.");
  }
  const trimmed = raw.trim();
  const base64 = trimmed.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
  const buffer = Buffer.from(base64, "base64");
  if (buffer.byteLength === 0) {
    throw new BrandError("invalid", "The uploaded photo is empty.");
  }
  if (buffer.byteLength > MAX_PHOTO_BYTES) {
    throw new BrandError("invalid", "The photo is too large. Keep it under 5 MB.");
  }
  const fmt = detectImageFormat(buffer);
  if (!fmt) {
    throw new BrandError("invalid", "Use a PNG, JPG or WEBP image for a brand photo.");
  }
  return { buffer, ...fmt };
}

function toAssetView(row: BrandAssetRow): BrandAssetView | null {
  const full = path.join(brandDir(row.brand_id), row.file_name);
  if (!fs.existsSync(full)) return null;
  return {
    id: row.id,
    kind: row.kind === "cutout" ? "cutout" : "photo",
    label: row.label,
    url: versioned(`/storage/${toStorageRelative(full)}`, full),
    created_at: row.created_at,
  };
}

export function listBrandPhotos(workspaceId: number | null, brandId: number): BrandAssetView[] {
  if (workspaceId === null) return [];
  const rows = db()
    .prepare(
      `SELECT id, workspace_id, brand_id, kind, label, file_name, created_at
         FROM brand_assets
        WHERE workspace_id = ? AND brand_id = ? AND kind = 'photo'
        ORDER BY id DESC`,
    )
    .all(workspaceId, brandId) as BrandAssetRow[];
  return rows.map(toAssetView).filter((x): x is BrandAssetView => x !== null);
}

export function saveBrandPhoto(
  workspaceId: number,
  brandId: number,
  input: { dataUrl: unknown; label?: unknown },
): BrandAssetView {
  const existing = listBrandPhotos(workspaceId, brandId);
  if (existing.length >= MAX_BRAND_PHOTOS) {
    throw new BrandError("invalid", `A brand can keep up to ${MAX_BRAND_PHOTOS} photos. Remove one before adding another.`);
  }
  const { buffer, ext } = decodeBrandPhotoDataUrl(input.dataUrl);
  const label =
    typeof input.label === "string"
      ? input.label.replace(/\s+/g, " ").trim().slice(0, 60)
      : "";
  const fileName = `photo-${Date.now()}-${crypto.randomBytes(4).toString("hex")}${ext}`;
  const dir = brandDir(brandId);
  fs.mkdirSync(dir, { recursive: true });
  const fullPath = path.join(dir, fileName);
  fs.writeFileSync(fullPath, buffer);

  const info = db()
    .prepare(
      `INSERT INTO brand_assets (workspace_id, brand_id, kind, label, file_name)
       VALUES (?, ?, 'photo', ?, ?)`,
    )
    .run(workspaceId, brandId, label, fileName);

  const row = db()
    .prepare(`SELECT id, workspace_id, brand_id, kind, label, file_name, created_at FROM brand_assets WHERE id = ?`)
    .get(Number(info.lastInsertRowid)) as BrandAssetRow;
  return toAssetView(row)!;
}

export function removeBrandPhoto(workspaceId: number, brandId: number, assetId: number): void {
  const row = db()
    .prepare(`SELECT id, file_name FROM brand_assets WHERE id = ? AND workspace_id = ? AND brand_id = ?`)
    .get(assetId, workspaceId, brandId) as { id: number; file_name: string } | undefined;
  if (!row) {
    throw new BrandError("not_found", `No photo with id ${assetId}.`);
  }
  db().prepare(`DELETE FROM brand_assets WHERE id = ?`).run(row.id);
  fs.rmSync(path.join(brandDir(brandId), row.file_name), { force: true });
}

export function readBrandPhotoDataUri(workspaceId: number, brandId: number, assetId: number): string | null {
  const row = db()
    .prepare(
      `SELECT file_name FROM brand_assets
        WHERE id = ? AND workspace_id = ? AND brand_id = ? AND kind = 'photo'`,
    )
    .get(assetId, workspaceId, brandId) as { file_name: string } | undefined;
  if (!row) return null;
  const full = path.join(brandDir(brandId), row.file_name);
  if (!fs.existsSync(full)) return null;
  const buf = fs.readFileSync(full);
  const fmt = detectImageFormat(buf);
  if (!fmt) return null;
  return `data:${fmt.mime};base64,${buf.toString("base64")}`;
}
