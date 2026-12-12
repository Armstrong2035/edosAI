import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { withPage } from "../render/browser.js";
import type { SlotSchema } from "../types.js";

/**
 * Turns a design export into a starter template.
 *
 * Shared by the CLI (`npm run new-template`) and the dashboard editor, so the
 * two cannot produce different starting points.
 */

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,48}$/;

/** The largest image that a person can upload for a template: a design export or an image of a slide. */
export const MAX_IMAGE_MB = 20;
export const MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024;

const EXT_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

/** Guards every path built from user input. */
export function templateDirFor(slug: string): string {
  if (!SLUG_PATTERN.test(slug)) {
    throw new Error(`Invalid slug "${slug}". Use lower-case letters, digits and dashes.`);
  }
  const dir = path.join(config.templatesDir, slug);
  const resolved = path.resolve(dir);
  if (path.dirname(resolved) !== path.resolve(config.templatesDir)) {
    throw new Error(`Invalid slug "${slug}".`);
  }
  return resolved;
}

export interface ImageFacts {
  width: number;
  height: number;
  /** True when the artwork behind the text is light, so the text should be dark. */
  light: boolean;
}

/** Reads the true pixel size and samples the middle band for its brightness. */
export async function inspectImage(buffer: Buffer, ext: string): Promise<ImageFacts> {
  const mime = EXT_MIME[ext.toLowerCase()];
  if (!mime) {
    throw new Error(`Unsupported image type "${ext}". Use .png, .jpg or .webp.`);
  }
  const uri = `data:${mime};base64,${buffer.toString("base64")}`;

  return withPage(async (page) => {
    const facts = await page.evaluate(async (src: string) => {
      const img = new Image();
      img.src = src;
      await img.decode();

      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return { width: img.naturalWidth, height: img.naturalHeight, light: false };
      ctx.drawImage(img, 0, 0);

      // The middle band is where the text lands, so judge brightness there.
      const y0 = Math.floor(img.naturalHeight * 0.3);
      const band = ctx.getImageData(0, y0, img.naturalWidth, Math.floor(img.naturalHeight * 0.4));

      let total = 0;
      let count = 0;
      for (let i = 0; i < band.data.length; i += 4 * 97) {
        total +=
          0.2126 * (band.data[i] ?? 0) +
          0.7152 * (band.data[i + 1] ?? 0) +
          0.0722 * (band.data[i + 2] ?? 0);
        count += 1;
      }

      return {
        width: img.naturalWidth,
        height: img.naturalHeight,
        light: count > 0 && total / count > 128,
      };
    }, uri);

    if (!facts.width || !facts.height) {
      throw new Error("Could not read the image. Is the file a valid PNG, JPG or WEBP?");
    }
    return facts;
  });
}

export function buildStarterSchema(input: {
  slug: string;
  name: string;
  backgroundFile: string;
  facts: ImageFacts;
}): SlotSchema {
  const { slug, name, backgroundFile, facts } = input;
  const { width, height, light } = facts;

  const ink = light ? "#141821" : "#F5F7FB";
  const muted = light ? "#5A6472" : "#C3D0E4";
  const accent = light ? "#B4530A" : "#F0A202";

  const m = Math.round(width * 0.083);
  const w = width - m * 2;
  const r = (v: number) => Math.round(v);

  return {
    template_id: slug,
    name,
    kind: "image",
    background: backgroundFile,
    width,
    height,
    min_slides: 3,
    max_slides: 7,
    slots: {
      hook: {
        type: "short_text",
        soft_char_limit: 58,
        applies_to: "slide_1_only",
        box: { x: m, y: r(height * 0.32), w, h: r(height * 0.34) },
        style: {
          size: r(width * 0.096),
          minSize: r(width * 0.048),
          weight: 800,
          color: ink,
          align: "left",
          valign: "center",
          lineHeight: 1.05,
          letterSpacing: -0.03,
        },
        guidance:
          "One sharp claim that stops the scroll. Address the reader as 'you' where it fits. Name the cost or the thing that breaks. No question, no colon. Six to nine words.",
      },
      body: {
        type: "paragraph",
        soft_char_limit: 210,
        applies_to: "middle_slides",
        box: { x: m, y: r(height * 0.29), w, h: r(height * 0.42) },
        style: {
          size: r(width * 0.043),
          minSize: r(width * 0.024),
          weight: 400,
          color: muted,
          align: "left",
          valign: "center",
          lineHeight: 1.42,
        },
        guidance:
          "One idea per slide in two or three short sentences. Lead with the point, then support it. Do not repeat the hook.",
      },
      cta: {
        type: "short_text",
        soft_char_limit: 40,
        applies_to: "last_slide_only",
        box: { x: m, y: r(height * 0.35), w, h: r(height * 0.28) },
        style: {
          size: r(width * 0.072),
          minSize: r(width * 0.037),
          weight: 800,
          color: accent,
          align: "left",
          valign: "center",
          lineHeight: 1.1,
          letterSpacing: -0.02,
        },
        guidance:
          "One imperative line naming the single next action. Three to five words. No sign-off, no hashtag.",
      },
      slide_number: {
        type: "auto",
        applies_to: "all_slides",
        box: { x: m, y: r(height * 0.895), w: r(width * 0.28), h: r(height * 0.03) },
        style: {
          size: r(width * 0.022),
          weight: 600,
          color: muted,
          align: "left",
          valign: "center",
          letterSpacing: 0.2,
        },
      },
    },
  };
}

/** Writes a new image template to disk. Fails if the slug is already used. */
export async function createImageTemplate(input: {
  slug: string;
  name?: string;
  buffer: Buffer;
  extension: string;
}): Promise<{ dir: string; schema: SlotSchema }> {
  const dir = templateDirFor(input.slug);
  if (fs.existsSync(dir)) {
    throw new Error(`A template named "${input.slug}" already exists.`);
  }

  const ext = input.extension.toLowerCase().startsWith(".")
    ? input.extension.toLowerCase()
    : `.${input.extension.toLowerCase()}`;

  const facts = await inspectImage(input.buffer, ext);
  const backgroundFile = `background${ext}`;
  const schema = buildStarterSchema({
    slug: input.slug,
    name: input.name?.trim() || input.slug,
    backgroundFile,
    facts,
  });

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, backgroundFile), input.buffer);
  writeSchema(input.slug, schema);

  return { dir, schema };
}

/** Writes schema.json for an existing template. */
export function writeSchema(slug: string, schema: SlotSchema): void {
  const dir = templateDirFor(slug);
  fs.writeFileSync(path.join(dir, "schema.json"), JSON.stringify(schema, null, 2) + "\n");
}

export function readSchema(slug: string): SlotSchema {
  const file = path.join(templateDirFor(slug), "schema.json");
  return JSON.parse(fs.readFileSync(file, "utf8")) as SlotSchema;
}
