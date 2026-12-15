import fs from "node:fs";
import path from "node:path";
import { MAX_IMAGE_BYTES, MAX_IMAGE_MB, templateDirFor, SLUG_PATTERN, writeSchema } from "./scaffold.js";
import type { AppliesTo, FontFace, SlotDef, SlotSchema, SlotStyle } from "../types.js";

/**
 * Builds an image template from images of a finished design.
 *
 * The browser finds the text in each image, removes it, and sends the clean
 * backgrounds with one box for each line block that becomes a slot. This file
 * checks that input and writes the template directory:
 *
 *   background.png            the main background
 *   background-<role>.png     one per slide role, when the roles differ
 *   reference/<role>.png      the original images, for the side-by-side compare
 *   schema.json
 */

/** Which slides an uploaded image stands for. */
export type ImageRole = "every" | "cover" | "rest" | "middle" | "last";

const APPLIES: Record<ImageRole, AppliesTo> = {
  every: "all_slides",
  cover: "slide_1_only",
  rest: "all_but_first",
  middle: "middle_slides",
  last: "last_slide_only",
};

/** The render roles that each image role covers. */
const RENDER_ROLES: Record<ImageRole, Array<"first" | "middle" | "last">> = {
  every: ["first", "middle", "last"],
  cover: ["first"],
  rest: ["middle", "last"],
  middle: ["middle"],
  last: ["last"],
};

/** The fonts that a recreated template can use. The files are in templates/_fonts. */
export const BUNDLED_FONTS: Record<string, FontFace[]> = {
  Geist: [
    { family: "Geist", file: "../_fonts/geist-sans-latin-400-normal.woff2", weight: 400 },
    { family: "Geist", file: "../_fonts/geist-sans-latin-600-normal.woff2", weight: 600 },
  ],
  "EB Garamond": [
    { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-400-normal.woff2", weight: 400 },
    { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-500-normal.woff2", weight: 500 },
    { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-600-normal.woff2", weight: 600 },
    { family: "EB Garamond", file: "../_fonts/eb-garamond-latin-400-italic.woff2", weight: 400, style: "italic" },
  ],
  Cinzel: [
    { family: "Cinzel", file: "../_fonts/cinzel-latin-500-normal.woff2", weight: 500 },
    { family: "Cinzel", file: "../_fonts/cinzel-latin-600-normal.woff2", weight: 600 },
    { family: "Cinzel", file: "../_fonts/cinzel-latin-700-normal.woff2", weight: 700 },
  ],
};
/** System families need no file. */
const SYSTEM_FONTS = new Set(["Segoe UI", "Georgia"]);

export interface RecreateSlot {
  name: string;
  role: ImageRole;
  kind: "short_text" | "paragraph";
  limit: number;
  guidance: string;
  box: { x: number; y: number; w: number; h: number };
  style: SlotStyle;
}

export interface RecreateInput {
  slug: string;
  name: string;
  width: number;
  height: number;
  images: Array<{ role: ImageRole; clean: string; original: string }>;
  slots: RecreateSlot[];
}

export class RecreateError extends Error {}

function pngBuffer(dataUri: unknown, label: string): Buffer {
  if (typeof dataUri !== "string" || !dataUri.startsWith("data:image/png;base64,")) {
    throw new RecreateError(`${label} must be a PNG data URI`);
  }
  const buf = Buffer.from(dataUri.slice("data:image/png;base64,".length), "base64");
  if (buf.byteLength < 100) throw new RecreateError(`${label} is empty`);
  if (buf.byteLength > MAX_IMAGE_BYTES) throw new RecreateError(`${label} is larger than ${MAX_IMAGE_MB} MB`);
  return buf;
}

/**
 * Checks that the image roles cover each slide exactly once: one image for
 * every slide, or a cover with the rest, or a cover, the middle and the last.
 */
export function roleProblem(roles: ImageRole[]): string | null {
  const covered = roles.flatMap((r) => RENDER_ROLES[r]);
  const twice = ["first", "middle", "last"].find((r) => covered.filter((c) => c === r).length > 1);
  if (twice) return `two images are for the ${twice === "first" ? "cover" : twice === "middle" ? "middle slides" : "last slide"}`;
  const missing = ["first", "middle", "last"].filter((r) => !covered.includes(r as "first"));
  if (missing.length) {
    return `no image is for the ${missing.map((m) => (m === "first" ? "cover" : m === "middle" ? "middle slides" : "last slide")).join(" or the ")}`;
  }
  return null;
}

const clampInt = (v: unknown, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

/** Checks the input from the browser and returns a clean schema. Throws RecreateError. */
export function buildRecreatedSchema(input: RecreateInput): SlotSchema {
  if (!SLUG_PATTERN.test(input.slug)) throw new RecreateError("The short name must use lower-case letters, digits and dashes.");
  const name = String(input.name || "").trim().slice(0, 80) || input.slug;
  const width = clampInt(input.width, 200, 4000);
  const height = clampInt(input.height, 200, 4000);
  if (!Array.isArray(input.images) || input.images.length < 1 || input.images.length > 3) {
    throw new RecreateError("Send one to three images.");
  }
  const roles = input.images.map((i) => i.role);
  if (roles.some((r) => !(r in APPLIES))) throw new RecreateError("An image has an unknown role.");
  const problem = roleProblem(roles);
  if (problem) throw new RecreateError(`The images do not fit the slides: ${problem}.`);

  if (!Array.isArray(input.slots) || input.slots.length === 0) throw new RecreateError("Keep at least one text box.");
  const slots: Record<string, SlotDef> = {};
  const fonts = new Map<string, FontFace[]>();
  for (const s of input.slots) {
    const slotName = String(s.name || "").trim();
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(slotName)) {
      throw new RecreateError(`"${slotName}" is not a valid text box name. Use lower-case letters, digits and underscores, and start with a letter.`);
    }
    if (slots[slotName]) throw new RecreateError(`Two text boxes are named "${slotName}". Give each one its own name.`);
    if (!roles.includes(s.role)) throw new RecreateError(`The text box "${slotName}" is on an image that is not in the set.`);
    const x = clampInt(s.box?.x, 0, width - 10);
    const y = clampInt(s.box?.y, 0, height - 10);
    const box = { x, y, w: clampInt(s.box?.w, 10, width - x), h: clampInt(s.box?.h, 10, height - y) };
    const st = s.style || ({} as SlotStyle);
    const size = clampInt(st.size, 8, 400);
    const family = typeof st.family === "string" ? st.family : "Segoe UI";
    if (!BUNDLED_FONTS[family] && !SYSTEM_FONTS.has(family)) throw new RecreateError(`The font "${family}" is not available.`);
    if (BUNDLED_FONTS[family]) fonts.set(family, BUNDLED_FONTS[family]);
    // Use the nearest weight that the family has.
    const weights = BUNDLED_FONTS[family]?.filter((f) => f.style !== "italic").map((f) => f.weight ?? 400) ?? [400, 700];
    const wanted = clampInt(st.weight ?? 400, 100, 900);
    const weight = weights.reduce((a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a), weights[0]!);
    const style: SlotStyle = {
      family,
      size,
      minSize: clampInt(st.minSize ?? size * 0.5, 8, size),
      weight,
      color: /^#[0-9a-fA-F]{6}$/.test(String(st.color)) ? st.color : "#111111",
      align: st.align === "center" || st.align === "right" ? st.align : "left",
      valign: st.valign === "center" || st.valign === "bottom" ? st.valign : "top",
      lineHeight: Math.max(0.9, Math.min(2.2, Number(st.lineHeight) || 1.2)),
    };
    if (st.transform === "uppercase") style.transform = "uppercase";
    slots[slotName] = {
      type: s.kind === "paragraph" ? "paragraph" : "short_text",
      soft_char_limit: clampInt(s.limit, 6, 600),
      applies_to: APPLIES[s.role],
      box,
      style,
      guidance: String(s.guidance || "").slice(0, 400) || undefined,
    };
  }

  // Every slide needs a slot, or the model has nothing to write there.
  for (const role of ["first", "middle", "last"] as const) {
    const has = input.slots.some((s) => RENDER_ROLES[s.role].includes(role));
    if (!has) {
      throw new RecreateError(`The ${role === "first" ? "cover" : role === "middle" ? "middle slides" : "last slide"} has no text box. Keep at least one text box on its image.`);
    }
  }

  const backgrounds: Partial<Record<"first" | "middle" | "last", string>> = {};
  if (roles.length > 1) for (const img of input.images) for (const r of RENDER_ROLES[img.role]) backgrounds[r] = `background-${r}.png`;

  const schema: SlotSchema = {
    template_id: input.slug,
    name,
    description: "Made from images of a design.",
    kind: "image",
    background: "background.png",
    ...(roles.length > 1 ? { backgrounds } : {}),
    ...(fonts.size ? { fonts: [...fonts.values()].flat() } : {}),
    width,
    height,
    min_slides: 3,
    max_slides: 10,
    slots,
  };
  return schema;
}

/** Writes the template directory. Fails when the slug is in use. */
export function writeRecreatedTemplate(input: RecreateInput): SlotSchema {
  const schema = buildRecreatedSchema(input);
  const dir = templateDirFor(input.slug);
  if (fs.existsSync(dir)) throw new RecreateError(`A style named "${input.slug}" already exists. Pick another short name.`);

  // Decode every image before the first write, so a bad image leaves no directory.
  const files = new Map<string, Buffer>();
  const roles = input.images.map((i) => i.role);
  input.images.forEach((img, k) => {
    const clean = pngBuffer(img.clean, `Image ${k + 1}`);
    const original = pngBuffer(img.original, `Image ${k + 1} (original)`);
    for (const r of RENDER_ROLES[img.role]) {
      if (roles.length > 1) files.set(`background-${r}.png`, clean);
      files.set(path.join("reference", `${r}.png`), original);
    }
  });
  // The main background is the middle one, because most slides are middle slides.
  const main = input.images.find((i) => RENDER_ROLES[i.role].includes("middle"))!;
  files.set("background.png", pngBuffer(main.clean, "The main image"));

  fs.mkdirSync(path.join(dir, "reference"), { recursive: true });
  for (const [file, buf] of files) fs.writeFileSync(path.join(dir, file), buf);
  writeSchema(input.slug, schema);
  return schema;
}

/** The path of the original image for one render role, or null. */
export function referenceFile(slug: string, role: string): string | null {
  if (!["first", "middle", "last"].includes(role)) return null;
  const file = path.join(templateDirFor(slug), "reference", `${role}.png`);
  return fs.existsSync(file) ? file : null;
}
