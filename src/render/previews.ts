import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { isTyped, slotsForSlide } from "../templates/inject.js";
import { sampleContentFor } from "../templates/imageTemplate.js";
import { readTemplateHtml } from "../templates/registry.js";
import type { SlideContent, TemplateRecord } from "../types.js";
import { renderSlide } from "./renderer.js";

/**
 * Preview images for the Styles library: one image for each slide type of a
 * typed style, or for each role (first, middle, last) of an older style.
 *
 * An imported style has the words of its original design in
 * fixtures/original-copy.json. The preview uses them, so it looks like the
 * design. Other styles use sample words.
 */

export interface PreviewKey {
  /** The slide type, or "first", "middle" or "last". */
  key: string;
  label: string;
  slots: string[];
  slideIndex: number;
  slideCount: number;
  type?: string;
}

/** "myth_truth" → "Myth truth". */
export function slideTypeLabel(type: string): string {
  const words = type.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function previewKeys(template: TemplateRecord): PreviewKey[] {
  const schema = template.slot_schema;
  if (isTyped(schema)) {
    const types = Object.keys(schema.slide_types!);
    return types.map((type, i) => ({
      key: type,
      label: slideTypeLabel(type),
      slots: slotsForSlide(schema, i + 1, types.length, type),
      slideIndex: i + 1,
      slideCount: types.length,
      type,
    }));
  }
  const roles = [
    { key: "first", label: "First slide", slideIndex: 1 },
    { key: "middle", label: "Middle slide", slideIndex: 2 },
    { key: "last", label: "Last slide", slideIndex: 3 },
  ];
  return roles.map((r) => ({ ...r, slots: slotsForSlide(schema, r.slideIndex, 3), slideCount: 3 }));
}

function templateDir(template: TemplateRecord): string {
  return path.dirname(path.resolve(config.root, template.html_path));
}

interface OriginalCopy {
  slide_count: number;
  slides: SlideContent[];
}

function originalCopy(template: TemplateRecord): OriginalCopy | null {
  const file = path.join(templateDir(template), "fixtures", "original-copy.json");
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as OriginalCopy;
  } catch {
    return null;
  }
}

/** The words for one preview, and the slide count to print on it. */
export function previewContent(
  template: TemplateRecord,
  key: PreviewKey,
): { content: SlideContent; slideCount: number } {
  const original = key.type ? originalCopy(template)?.slides.find((s) => s.type === key.type) : undefined;
  if (original) {
    return { content: original, slideCount: originalCopy(template)!.slide_count };
  }
  const content = sampleContentFor(
    template.slot_schema,
    key.slideIndex,
    key.slideCount,
    key.type,
  ) as SlideContent;
  return { content, slideCount: key.slideCount };
}

export function previewDir(slug: string): string {
  return path.join(config.storageDir, "thumbnails", slug);
}

export function previewFile(slug: string, key: string): string {
  return path.join(previewDir(slug), `${key}.png`);
}

/** The newest change time of the files that make up a template. */
function sourceTime(template: TemplateRecord): number {
  const dir = templateDir(template);
  const files = [path.resolve(config.root, template.html_path), path.join(dir, "schema.json")];
  const copy = path.join(dir, "fixtures", "original-copy.json");
  if (fs.existsSync(copy)) files.push(copy);
  return Math.max(...files.filter((f) => fs.existsSync(f)).map((f) => fs.statSync(f).mtimeMs));
}

/** True when a preview is missing, or older than the template files. */
export function previewsStale(template: TemplateRecord): boolean {
  const newest = sourceTime(template);
  return previewKeys(template).some((k) => {
    const file = previewFile(template.slug, k.key);
    return !fs.existsSync(file) || fs.statSync(file).mtimeMs < newest;
  });
}

/** Renders every preview of a template. Returns the files in order. */
export async function renderPreviews(template: TemplateRecord): Promise<string[]> {
  const html = readTemplateHtml(template);
  fs.rmSync(previewDir(template.slug), { recursive: true, force: true });
  fs.mkdirSync(previewDir(template.slug), { recursive: true });

  const files: string[] = [];
  for (const key of previewKeys(template)) {
    const { content, slideCount } = previewContent(template, key);
    const file = previewFile(template.slug, key.key);
    await renderSlide(template, html, content, slideCount, file);
    files.push(file);
  }
  return files;
}
