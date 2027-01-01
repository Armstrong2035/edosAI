import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { config } from "../config.js";
import { INTEL_SLIDES_PER_POST } from "../behaviour/limits.js";
import { toStorageRelative } from "../storage/paths.js";

/**
 * Downloads and caches the slide images of social posts: the top outlier posts
 * of a study under `storage/intel/studies/<studyId>/<postId>/`, and the posts
 * of a research find under its own folder. Social CDN links expire, so the
 * copies stay readable for OpenAI vision, later dashboard review, and
 * same-origin canvas import into the Template Editor.
 */

function extensionForBuffer(buf: Buffer): string | null {
  if (buf.byteLength < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return ".png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return ".jpg";
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return ".webp";
  }
  return null;
}

/** Writes a clean offline 1080x1350 slide placeholder PNG for mock:// URLs. */
function buildMockSlidePng(slideNumber: number): Buffer {
  const width = 540;
  const height = 675;
  const png = new PNG({ width, height });
  const bg = slideNumber === 1 ? [0x1c, 0x2e, 0x26] : [0x17, 0x20, 0x2b];
  const fg = [0xf2, 0xea, 0xd3];
  const accent = [0xd9, 0xb8, 0x6a];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) * 4;
      let color = bg;
      if (x >= 56 && x <= 210 && y >= 150 && y <= 164) color = accent;
      else if (x >= 56 && x <= 460 && y >= 200 && y <= 238) color = fg;
      else if (x >= 56 && x <= 390 && y >= 256 && y <= 292) color = fg;
      else if (slideNumber > 1 && x >= 56 && x <= 440 && y >= 340 && y <= 360) color = fg;
      png.data[idx] = color[0]!;
      png.data[idx + 1] = color[1]!;
      png.data[idx + 2] = color[2]!;
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

export function studyStorageDir(studyId: number): string {
  return path.join(config.storageDir, "intel", "studies", String(studyId));
}

export interface CachedSlides {
  absolutePaths: string[];
  storagePaths: string[];
}

/** Caches the slides of one study post under the folder of its study. */
export function cachePostSlides(studyId: number, postId: number, slideUrls: string[]): Promise<CachedSlides> {
  return cacheSlides(path.join(studyStorageDir(studyId), String(postId)), slideUrls, INTEL_SLIDES_PER_POST);
}

/** Downloads the first `limit` slides into `dir`, in slide order. */
export async function cacheSlides(dir: string, slideUrls: string[], limit: number): Promise<CachedSlides> {
  const urls = slideUrls.slice(0, limit);
  if (urls.length === 0) return { absolutePaths: [], storagePaths: [] };

  fs.mkdirSync(dir, { recursive: true });

  const absolutePaths: string[] = [];
  const storagePaths: string[] = [];

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i]!;
    const label = `slide-${String(i + 1).padStart(2, "0")}`;

    if (url.startsWith("mock://")) {
      const target = path.join(dir, `${label}.png`);
      fs.writeFileSync(target, buildMockSlidePng(i + 1));
      absolutePaths.push(target);
      storagePaths.push(toStorageRelative(target));
      continue;
    }

    try {
      const res = await fetch(url, {
        headers: { "user-agent": "Mozilla/5.0 (compatible; EdosIntel/1.0)" },
        signal: AbortSignal.timeout(config.intel.imageTimeoutSeconds * 1000),
      });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > config.intel.maxImageBytes) continue;
      const ext = extensionForBuffer(buf);
      if (!ext) continue;

      const target = path.join(dir, `${label}${ext}`);
      fs.writeFileSync(target, buf);
      absolutePaths.push(target);
      storagePaths.push(toStorageRelative(target));
    } catch {
      // Skip individual broken or expired CDN URLs without failing the study or the find.
    }
  }

  return { absolutePaths, storagePaths };
}
