import fs from "node:fs";
import { ownerWorkspaceId } from "../accounts/workspaces.js";
import { adoptStyleGroups } from "../brands/service.js";
import { assignUnownedTemplates, installModelCallRecorder, listAllTemplates, setTemplateThumbnail } from "../db/repo.js";
import { syncTemplates } from "../templates/registry.js";
import { previewsStale, renderPreviews } from "../render/previews.js";
import { ensureStorage, thumbnailPath, toStorageRelative } from "../storage/paths.js";
import type { TemplateRecord } from "../types.js";

/**
 * Renders a template's previews (one per slide type or role) and uses the
 * first one as its picker thumbnail. Never throws.
 */
export async function refreshThumbnail(template: TemplateRecord): Promise<void> {
  const target = thumbnailPath(template.slug);
  try {
    const [first] = await renderPreviews(template);
    if (!first) throw new Error("the template has no slide type or role to preview");
    fs.copyFileSync(first, target);
    setTemplateThumbnail(template.id, toStorageRelative(target));
  } catch (err) {
    console.warn(`[thumbnails] ${template.slug} failed: ${(err as Error).message}`);
  }
}

/**
 * Seeds templates from disk. Renders the previews and the thumbnail of each
 * template that has none, or whose files changed since the last render.
 */
export async function bootstrap({ force = false } = {}): Promise<void> {
  ensureStorage();
  installModelCallRecorder();
  syncTemplates();
  const owner = ownerWorkspaceId();
  if (owner !== null) {
    const claimed = assignUnownedTemplates(owner);
    if (claimed > 0) console.log(`[templates] assigned ${claimed} style(s) from templates/ to workspace ${owner}`);
  }
  // A style group with no brand record, such as one from a copied template folder, becomes a brand.
  for (const name of adoptStyleGroups()) console.log(`[brands] added the brand "${name}" for its styles`);

  for (const template of listAllTemplates()) {
    const fresh =
      template.thumbnail_path && fs.existsSync(thumbnailPath(template.slug)) && !previewsStale(template);
    if (!force && fresh) continue;
    await refreshThumbnail(template);
    console.log(`[thumbnails] rendered ${template.slug}`);
  }
}
