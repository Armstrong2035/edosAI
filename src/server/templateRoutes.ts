import express from "express";
import fs from "node:fs";
import path from "node:path";
import { brandView, moveStyle } from "../brands/service.js";
import { config } from "../config.js";
import { getTemplateBySlug, listTemplates, setTemplateWorkspace } from "../db/repo.js";
import { renderSlide } from "../render/renderer.js";
import { compileImageTemplate, sampleContentFor } from "../templates/imageTemplate.js";
import { readTemplateHtml, syncTemplates, validateSchema } from "../templates/registry.js";
import {
  MAX_IMAGE_BYTES,
  MAX_IMAGE_MB,
  SLUG_PATTERN,
  createImageTemplate,
  readSchema,
  templateDirFor,
  writeSchema,
} from "../templates/scaffold.js";
import { refreshThumbnail } from "./bootstrap.js";
import { readBrandId, sendBrandError } from "./brandRoutes.js";
import { RecreateError, referenceFile, writeRecreatedTemplate, type RecreateInput } from "../templates/recreate.js";
import type { SlideContent, SlotSchema } from "../types.js";
import { workspaceOf } from "./workspace.js";

export const templateApi = express.Router();

function fail(res: express.Response, status: number, message: string): void {
  res.status(status).json({ error: message });
}

/**
 * Each route with a slug opens only a style of the workspace. A style of
 * another workspace gets the same 404 as a style that does not exist.
 */
templateApi.param("slug", (_req, res, next, slug: string) => {
  const template = getTemplateBySlug(slug);
  if (!template || template.workspace_id !== workspaceOf(res)) return fail(res, 404, `No template named "${slug}".`);
  next();
});

/**
 * The brand that a new style joins, from the brand_id of a request: a brand
 * id, or null for no brand. It throws a BrandError for a brand that does not
 * exist, so the route refuses the request before it writes a template.
 */
function brandForNewStyle(workspaceId: number, raw: unknown): number | null {
  const id = raw === undefined ? null : readBrandId(raw);
  if (id !== null) brandView(workspaceId, id);
  return id;
}

/**
 * Picks the folder slug for a new style in `workspaceId`. If this workspace
 * already has an active style with `wanted`, it refuses with a conflict error.
 * If another workspace or a retired row holds `wanted`, it suffixes `-2`, `-3`,
 * and so on, without revealing that the name exists elsewhere.
 */
function slugForNewStyle(workspaceId: number, wanted: string): string {
  const clean = wanted.trim();
  if (!SLUG_PATTERN.test(clean)) return clean;
  if (listTemplates(workspaceId).some((t) => t.slug === clean)) {
    throw new RecreateError(`A style named "${clean}" already exists. Pick another short name.`);
  }
  const isFree = (candidate: string) =>
    !fs.existsSync(templateDirFor(candidate)) && getTemplateBySlug(candidate) === null;
  if (isFree(clean)) return clean;
  for (let n = 2; n <= 99; n++) {
    const candidate = `${clean.slice(0, 45).replace(/-+$/g, "")}-${n}`;
    if (SLUG_PATTERN.test(candidate) && isFree(candidate)) return candidate;
  }
  throw new RecreateError(`Could not reserve a free short name for "${clean}". Pick another short name.`);
}

/** Gives a new style to the workspace and puts it into its brand, then loads it and draws its thumbnail. */
async function finishNewStyle(workspaceId: number, slug: string, brandId: number | null) {
  syncTemplates();
  // A new folder syncs with no workspace, so no other workspace can see it before this line.
  setTemplateWorkspace(slug, workspaceId);
  // The group in schema.json names the brand, so the brand service writes it.
  if (brandId !== null) moveStyle(workspaceId, slug, brandId);
  const template = getTemplateBySlug(slug);
  if (template) await refreshThumbnail(template);
  return template;
}

/** Creates an image template from an uploaded design export with no text, for a brand or for none. */
templateApi.post("/", async (req, res) => {
  const body = req.body as {
    slug?: string;
    name?: string;
    filename?: string;
    image_base64?: string;
    brand_id?: unknown;
  };
  const ws = workspaceOf(res);
  let brandId: number | null;
  try {
    brandId = brandForNewStyle(ws, body.brand_id);
  } catch (err) {
    return sendBrandError(res, err);
  }

  if (typeof body.image_base64 !== "string" || body.image_base64 === "") {
    return fail(res, 400, "No image was uploaded.");
  }

  const base64 = body.image_base64.replace(/^data:[^;]+;base64,/, "");
  const buffer = Buffer.from(base64, "base64");
  if (buffer.byteLength === 0) return fail(res, 400, "The uploaded image was empty.");
  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    return fail(res, 413, `That image is larger than ${MAX_IMAGE_MB}MB.`);
  }

  const extension = path.extname(body.filename ?? "").toLowerCase() || ".png";

  try {
    const slug = slugForNewStyle(ws, body.slug ?? "");
    const { schema } = await createImageTemplate({
      slug,
      name: body.name,
      buffer,
      extension,
    });

    const template = await finishNewStyle(ws, schema.template_id, brandId);
    res.status(201).json({ slug: schema.template_id, id: template?.id ?? null, width: schema.width, height: schema.height });
  } catch (err) {
    fail(res, 400, (err as Error).message);
  }
});

/**
 * Makes an image template from images of a finished design, for a brand or
 * for none. The browser has found the text, removed it, and placed a box for
 * each slot.
 */
templateApi.post("/recreate", async (req, res) => {
  const ws = workspaceOf(res);
  let brandId: number | null;
  try {
    brandId = brandForNewStyle(ws, (req.body as { brand_id?: unknown }).brand_id);
  } catch (err) {
    return sendBrandError(res, err);
  }
  try {
    const incoming = (req.body ?? {}) as RecreateInput;
    const slug = slugForNewStyle(ws, typeof incoming.slug === "string" ? incoming.slug : "");
    const schema = writeRecreatedTemplate({ ...incoming, slug });
    const template = await finishNewStyle(ws, schema.template_id, brandId);
    if (!template) return fail(res, 500, "The template was written, but the registry did not load it.");
    res.status(201).json({ slug: schema.template_id, id: template.id });
  } catch (err) {
    fail(res, err instanceof RecreateError ? 400 : 500, (err as Error).message);
  }
});

/** The original image for one slide role of a recreated template. */
templateApi.get("/:slug/reference/:role", (req, res) => {
  try {
    const file = referenceFile(req.params.slug, req.params.role);
    if (!file) return fail(res, 404, "This template has no original image for that slide.");
    res.sendFile(file);
  } catch {
    fail(res, 404, "Not found.");
  }
});

/** Everything the editor needs to draw the canvas. */
templateApi.get("/:slug/edit", (req, res) => {
  const slug = req.params.slug;
  try {
    const schema = readSchema(slug);
    res.json({
      slug,
      schema,
      background_url: `/api/templates/${slug}/background?t=${Date.now()}`,
      editable: schema.kind === "image",
    });
  } catch {
    fail(res, 404, `No template named "${slug}".`);
  }
});

/** Streams the background so the templates directory stays unexposed. */
templateApi.get("/:slug/background", (req, res) => {
  try {
    const schema = readSchema(req.params.slug);
    const file = path.join(templateDirFor(req.params.slug), schema.background ?? "background.png");
    if (!fs.existsSync(file)) return fail(res, 404, "This template has no background image.");
    res.sendFile(file);
  } catch {
    fail(res, 404, "Not found.");
  }
});

/** Validates, writes schema.json, reloads the registry, redraws the thumbnail. */
templateApi.put("/:slug/schema", async (req, res) => {
  const slug = req.params.slug;
  const incoming = (req.body as { schema?: unknown }).schema;

  if (!incoming || typeof incoming !== "object") {
    return fail(res, 400, "No schema was sent.");
  }

  try {
    const dir = templateDirFor(slug);
    if (!fs.existsSync(dir)) return fail(res, 404, `No template named "${slug}".`);

    const schema = validateSchema(slug, incoming, "image");

    // Compile before writing, so a bad box or a missing font is refused rather
    // than saved and then discovered halfway through a run.
    compileImageTemplate(schema, dir);

    writeSchema(slug, schema);
    syncTemplates();

    const template = getTemplateBySlug(slug);
    if (template) await refreshThumbnail(template);

    res.json({ ok: true, slug });
  } catch (err) {
    fail(res, 400, (err as Error).message);
  }
});

/** Renders the three slide roles with sample copy. No model call, so it is free. */
templateApi.post("/:slug/preview", async (req, res) => {
  const slug = req.params.slug;
  const withBoxes = (req.body as { boxes?: boolean }).boxes !== false;

  const template = getTemplateBySlug(slug);
  if (!template) return fail(res, 404, `No template named "${slug}".`);

  try {
    const outDir = path.join(config.storageDir, "_preview", slug);
    fs.mkdirSync(outDir, { recursive: true });

    const html = readTemplateHtml(template, { debugBoxes: withBoxes });
    const stamp = Date.now();
    const roles = ["first", "middle", "last"];
    const images: Array<{ role: string; url: string; overflow: string[] }> = [];

    for (const [index, role] of roles.entries()) {
      const slideIndex = index + 1;
      const content = sampleContentFor(template.slot_schema, slideIndex, 3) as SlideContent;
      const file = path.join(outDir, `${slideIndex}-${role}.png`);
      const result = await renderSlide(template, html, content, 3, file);

      images.push({
        role,
        url: `/storage/_preview/${slug}/${slideIndex}-${role}.png?t=${stamp}`,
        overflow: result.overflow.offenders.map((o) => o.slot),
      });
    }

    res.json({ images });
  } catch (err) {
    fail(res, 400, (err as Error).message);
  }
});

/** Deletes the template directory. The database row is retired, not removed. */
templateApi.delete("/:slug", (req, res) => {
  const slug = req.params.slug;
  try {
    const dir = templateDirFor(slug);
    if (!fs.existsSync(dir)) return fail(res, 404, `No template named "${slug}".`);

    // Only ever removes a directory directly inside templates/, and templateDirFor
    // has already rejected any slug that could escape it.
    fs.rmSync(dir, { recursive: true, force: true });
    syncTemplates();

    res.json({ ok: true, remaining: listTemplates(workspaceOf(res)).map((t) => t.slug) });
  } catch (err) {
    fail(res, 400, (err as Error).message);
  }
});

export type { SlotSchema };
