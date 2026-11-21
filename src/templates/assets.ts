import fs from "node:fs";
import path from "node:path";

/**
 * Turns template files (backgrounds and fonts) into data URIs.
 *
 * The renderer has no network, so every asset is embedded in the page.
 */

export const IMAGE_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export const FONT_MIME: Record<string, string> = {
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
};

/** Reading and base64-encoding a 1MB background on every slide is wasteful. */
const dataUriCache = new Map<string, string>();

export function dataUri(file: string, mimeByExt: Record<string, string>, label: string): string {
  const cached = dataUriCache.get(file);
  if (cached) return cached;

  const ext = path.extname(file).toLowerCase();
  const mime = mimeByExt[ext];
  if (!mime) {
    throw new Error(`${label}: unsupported file type "${ext}" (${path.basename(file)})`);
  }
  if (!fs.existsSync(file)) {
    throw new Error(`${label}: file not found — ${file}`);
  }

  const uri = `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
  dataUriCache.set(file, uri);
  return uri;
}

/** Clears the asset cache so an edited background or font shows up without a restart. */
export function clearTemplateAssetCache(): void {
  dataUriCache.clear();
}
