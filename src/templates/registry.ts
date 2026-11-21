import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { deactivateMissingTemplates, listTemplates, upsertTemplate } from "../db/repo.js";
import { clearTemplateAssetCache, compileImageTemplate } from "./imageTemplate.js";
import type { SlotSchema, TemplateKind, TemplateRecord } from "../types.js";

const REQUIRED_PLACEHOLDER = /\{\{\s*slide_role\s*\}\}/;
const BACKGROUND_NAMES = ["background.png", "background.jpg", "background.jpeg", "background.webp"];

/** A template is `image` when it ships a background, and `html` otherwise. */
function detectKind(dir: string, schema: Partial<SlotSchema>): TemplateKind {
  if (schema.kind) return schema.kind;
  if (schema.background) return "image";
  if (BACKGROUND_NAMES.some((n) => fs.existsSync(path.join(dir, n)))) return "image";
  return "html";
}

function findBackground(dir: string, schema: Partial<SlotSchema>): string | null {
  if (schema.background) {
    const explicit = path.join(dir, schema.background);
    return fs.existsSync(explicit) ? explicit : null;
  }
  const found = BACKGROUND_NAMES.map((n) => path.join(dir, n)).find((p) => fs.existsSync(p));
  return found ?? null;
}

/**
 * Validates a schema and throws a message naming the slot and the problem.
 * Exported so the editor can reject a bad box before it writes the file.
 */
export function validateSchema(slug: string, raw: unknown, kind: TemplateKind): SlotSchema {
  const s = raw as Partial<SlotSchema>;
  const fail = (msg: string): never => {
    throw new Error(`templates/${slug}/schema.json: ${msg}`);
  };

  if (typeof s.template_id !== "string") fail("template_id must be a string");
  if (typeof s.width !== "number" || typeof s.height !== "number") {
    fail("width and height must be numbers");
  }
  if (typeof s.min_slides !== "number" || typeof s.max_slides !== "number") {
    fail("min_slides and max_slides must be numbers");
  }
  if (s.min_slides! < 1 || s.max_slides! < s.min_slides!) {
    fail("require 1 <= min_slides <= max_slides");
  }
  if (!s.slots || typeof s.slots !== "object") fail("slots must be an object");

  for (const [name, def] of Object.entries(s.slots!)) {
    if (!["short_text", "paragraph", "auto"].includes(def.type)) {
      fail(`slot "${name}" has unknown type "${def.type}"`);
    }
    if (
      !["slide_1_only", "middle_slides", "last_slide_only", "all_slides"].includes(def.applies_to)
    ) {
      fail(`slot "${name}" has unknown applies_to "${def.applies_to}"`);
    }
    if (def.guidance !== undefined && typeof def.guidance !== "string") {
      fail(`slot "${name}" has a guidance value that is not a string`);
    }
    if (def.type === "auto" && def.guidance) {
      fail(`slot "${name}" is auto, so the system fills it and guidance has no effect`);
    }

    if (kind !== "image") continue;

    // An image template positions text itself, so every slot that the model
    // fills needs a box. Catch a missing or off-canvas box here, not in a
    // screenshot an hour later.
    if (def.type !== "auto" && !def.box) {
      fail(`slot "${name}" needs a "box" ({x,y,w,h}) because this is an image template`);
    }
    if (!def.box) continue;

    const { x, y, w, h } = def.box;
    if ([x, y, w, h].some((v) => typeof v !== "number" || Number.isNaN(v))) {
      fail(`slot "${name}" has a box with a non-numeric value`);
    }
    if (w <= 0 || h <= 0) fail(`slot "${name}" has a box with a zero or negative size`);
    if (x < 0 || y < 0 || x + w > s.width! || y + h > s.height!) {
      fail(
        `slot "${name}" box (${x},${y} ${w}x${h}) falls outside the ${s.width}x${s.height} canvas`,
      );
    }
    if (def.type !== "auto") {
      if (!def.style || typeof def.style.size !== "number") {
        fail(`slot "${name}" needs a "style" with a numeric "size"`);
      }
      if (def.style!.minSize !== undefined && def.style!.minSize > def.style!.size) {
        fail(`slot "${name}" has a style.minSize larger than its style.size`);
      }
    }
  }

  return s as SlotSchema;
}

/** Checks an html template declares a placeholder for every slot it asks for. */
function validateHtml(slug: string, html: string, schema: SlotSchema): void {
  if (!REQUIRED_PLACEHOLDER.test(html)) {
    throw new Error(`templates/${slug}/template.html: missing {{slide_role}} placeholder`);
  }
  for (const [name, def] of Object.entries(schema.slots)) {
    if (def.type === "auto") continue;
    if (!new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`).test(html)) {
      throw new Error(
        `templates/${slug}/template.html: schema declares slot "${name}" but the HTML has no {{${name}}} placeholder`,
      );
    }
  }
}

/**
 * Seeds the templates table from the repo's templates/ directory.
 * Templates are dev-added files, never created through the app.
 */
export function syncTemplates(): TemplateRecord[] {
  if (!fs.existsSync(config.templatesDir)) {
    throw new Error(`Templates directory not found: ${config.templatesDir}`);
  }

  // An edited background or font must show up on the next sync.
  clearTemplateAssetCache();

  const slugs = fs
    .readdirSync(config.templatesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("_"))
    .map((e) => e.name)
    .sort();

  for (const slug of slugs) {
    const dir = path.join(config.templatesDir, slug);
    const schemaPath = path.join(dir, "schema.json");
    const htmlPath = path.join(dir, "template.html");

    if (!fs.existsSync(schemaPath)) {
      console.warn(`[templates] skipping "${slug}": no schema.json`);
      continue;
    }

    try {
      const parsed = JSON.parse(fs.readFileSync(schemaPath, "utf8")) as Partial<SlotSchema>;
      const kind = detectKind(dir, parsed);
      const schema = validateSchema(slug, parsed, kind);
      schema.kind = kind;

      let sourcePath: string;

      if (kind === "image") {
        const background = findBackground(dir, parsed);
        if (!background) {
          throw new Error(
            `templates/${slug}: no background image found. Add background.png, or name one in schema.json.`,
          );
        }
        schema.background = path.basename(background);
        sourcePath = background;
        // Compile once now, so a broken box or a missing font fails at startup
        // rather than in the middle of a run.
        compileImageTemplate(schema, dir);
      } else {
        if (!fs.existsSync(htmlPath)) {
          console.warn(`[templates] skipping "${slug}": needs template.html or a background image`);
          continue;
        }
        validateHtml(slug, fs.readFileSync(htmlPath, "utf8"), schema);
        sourcePath = htmlPath;
      }

      upsertTemplate({
        slug,
        name: schema.name ?? slug,
        html_path: path.relative(config.root, sourcePath),
        width: schema.width,
        height: schema.height,
        slot_schema: schema,
      });
    } catch (err) {
      // One bad template must not stop the others from loading.
      console.error(`[templates] "${slug}" failed to load: ${(err as Error).message}`);
    }
  }

  // A deleted or renamed directory must leave the picker, or a run could be
  // queued against a template whose files are gone.
  const retired = deactivateMissingTemplates(slugs);
  if (retired > 0) console.log(`[templates] retired ${retired} template(s) no longer on disk`);

  const templates = listTemplates();
  console.log(
    `[templates] synced ${templates.length}: ` +
      templates.map((t) => `${t.slug}(${t.slot_schema.kind ?? "html"})`).join(", "),
  );
  return templates;
}

/**
 * Returns the render-ready HTML for a template.
 *
 * An html template is read from disk. An image template is compiled from its
 * background and its boxes into the same contract.
 */
export function readTemplateHtml(
  template: TemplateRecord,
  options: { debugBoxes?: boolean } = {},
): string {
  const source = path.resolve(config.root, template.html_path);

  if (template.slot_schema.kind === "image") {
    return compileImageTemplate(template.slot_schema, path.dirname(source), options);
  }
  return fs.readFileSync(source, "utf8");
}
