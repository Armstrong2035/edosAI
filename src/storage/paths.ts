import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";

/**
 * Everything the pipeline writes lives under storage/ and is recorded in the
 * database as a storage-relative POSIX path, so the same value works as both a
 * filesystem lookup and a URL under the /storage mount.
 */

export function toStorageRelative(absolutePath: string): string {
  return path.relative(config.storageDir, absolutePath).split(path.sep).join("/");
}

export function toAbsolute(storageRelative: string): string {
  return path.join(config.storageDir, storageRelative);
}

export function variantDir(runId: number, templateSlug: string, variantIndex: number): string {
  const dir = path.join(
    config.storageDir,
    "runs",
    String(runId),
    `${templateSlug}-v${variantIndex + 1}`,
  );
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function variantZipPath(
  runId: number,
  templateSlug: string,
  variantIndex: number,
): string {
  const dir = path.join(config.storageDir, "runs", String(runId));
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${templateSlug}-v${variantIndex + 1}.zip`);
}

export function thumbnailPath(templateSlug: string): string {
  const dir = path.join(config.storageDir, "thumbnails");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${templateSlug}.png`);
}

export function ensureStorage(): void {
  fs.mkdirSync(config.storageDir, { recursive: true });
}
