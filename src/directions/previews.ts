import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import type { DesignDirectionMeta, DirectionEditionKey } from "./types.js";

/**
 * The sample slides of a theme. scripts/render-theme-previews.ts writes them, and the
 * theme form shows them, so that a person sees the theme before they make styles from it.
 */

/** The folder of the sample slides of one edition of a theme, under public/. */
export function themePreviewDir(themeId: string, edition: DirectionEditionKey): string {
  return path.join(config.publicDir, "themes", themeId, edition);
}

/** The file name of a sample slide: its number in the carousel. */
export function themePreviewFile(slideIndex: number): string {
  return `${slideIndex}.webp`;
}

const PREVIEW_FILE = /^(\d+)\.webp$/;

/**
 * The URLs of the sample slides of each edition of a theme, in slide order. An edition
 * with no sample slides is not in the result. Each URL has the file time, so that a
 * browser gets the new image after the script renders the slides again.
 */
export function themePreviewUrls(meta: DesignDirectionMeta): Partial<Record<DirectionEditionKey, string[]>> {
  const urls: Partial<Record<DirectionEditionKey, string[]>> = {};
  for (const edition of meta.editions) {
    const dir = themePreviewDir(meta.id, edition.key);
    if (!fs.existsSync(dir)) continue;
    const slides = fs
      .readdirSync(dir)
      .map((file) => ({ file, number: Number(PREVIEW_FILE.exec(file)?.[1] ?? NaN) }))
      .filter((slide) => Number.isInteger(slide.number))
      .sort((a, b) => a.number - b.number);
    if (slides.length === 0) continue;
    urls[edition.key] = slides.map(({ file }) => {
      const version = Math.round(fs.statSync(path.join(dir, file)).mtimeMs);
      return `/themes/${meta.id}/${edition.key}/${file}?v=${version}`;
    });
  }
  return urls;
}
