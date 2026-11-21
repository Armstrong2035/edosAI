import fs from "node:fs";
import { listTemplates, setTemplateThumbnail } from "../db/repo.js";
import { readTemplateHtml, syncTemplates } from "../templates/registry.js";
import { renderThumbnail } from "../render/renderer.js";
import { ensureStorage, thumbnailPath, toStorageRelative } from "../storage/paths.js";
import type { TemplateRecord } from "../types.js";

/** Renders one template's picker thumbnail. Never throws. */
export async function refreshThumbnail(template: TemplateRecord): Promise<void> {
  const target = thumbnailPath(template.slug);
  try {
    await renderThumbnail(template, readTemplateHtml(template), target);
    setTemplateThumbnail(template.id, toStorageRelative(target));
  } catch (err) {
    console.warn(`[thumbnails] ${template.slug} failed: ${(err as Error).message}`);
  }
}

/** Seeds templates from disk and fills in any missing picker thumbnails. */
export async function bootstrap({ force = false } = {}): Promise<void> {
  ensureStorage();
  syncTemplates();

  for (const template of listTemplates()) {
    if (!force && template.thumbnail_path && fs.existsSync(thumbnailPath(template.slug))) continue;
    await refreshThumbnail(template);
    console.log(`[thumbnails] rendered ${template.slug}`);
  }
}
