import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { deactivateMissingTemplates, listAllTemplates, upsertTemplate } from "../db/repo.js";
import { clearTemplateAssetCache, compileImageTemplate } from "./imageTemplate.js";
import { embedFonts, fontListProblem } from "./fonts.js";
import { BRAND_FIELD_PATTERN, BRAND_TEXT_FIELDS } from "./inject.js";
import { ART_MODES, type SlotSchema, type TemplateKind, type TemplateRecord } from "../types.js";

const REQUIRED_PLACEHOLDER = /\{\{\s*slide_role\s*\}\}/;
const TYPE_PLACEHOLDER = /\{\{\s*slide_type\s*\}\}/;

/** The system fills these, and a typed slide uses `type`. A model slot cannot take one. */
const RESERVED_SLOT_NAMES = new Set([
  "type",
  "slide_index",
  "slide_role",
  "slide_type",
  "slide_palette",
  "slide_number",
  "slide_count",
]);
const SLIDE_TYPE_NAME = /^[a-z][a-z0-9_]*$/;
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
  if (s.group !== undefined && (typeof s.group !== "string" || s.group.trim() === "")) {
    fail("group must be a non-empty string");
  }
  if (s.direction !== undefined && (typeof s.direction !== "string" || s.direction.trim() === "")) {
    fail("direction must be a non-empty string");
  }
  if (s.description !== undefined && typeof s.description !== "string") {
    fail("description must be a string");
  }
  if (s.palette !== undefined) {
    if (!Array.isArray(s.palette) || s.palette.length === 0) {
      fail("palette must be a non-empty array when provided");
    }
    const hex = /^#[0-9a-fA-F]{6}$/;
    for (let i = 0; i < s.palette!.length; i++) {
      const sw = s.palette![i];
      if (
        !sw ||
        typeof sw !== "object" ||
        !hex.test(sw.ground) ||
        !hex.test(sw.ink) ||
        !hex.test(sw.card_bg) ||
        !hex.test(sw.card_ink) ||
        !hex.test(sw.accent)
      ) {
        fail(`palette[${i}] must hold 6-digit hex colours for ground, ink, card_bg, card_ink and accent`);
      }
    }
  }
  if (s.visuals !== undefined) {
    if (!s.visuals || typeof s.visuals !== "object" || !ART_MODES.includes(s.visuals.mode)) {
      fail(`visuals.mode must be one of ${ART_MODES.map((m) => `"${m}"`).join(", ")}`);
    }
    if (s.visuals.character_brief !== undefined && typeof s.visuals.character_brief !== "string") {
      fail("visuals.character_brief must be a string");
    }
    if (s.visuals.character_sheet !== undefined && typeof s.visuals.character_sheet !== "string") {
      fail("visuals.character_sheet must be a string");
    }
    if (s.visuals.look !== undefined && typeof s.visuals.look !== "string") {
      fail("visuals.look must be a string");
    }
  }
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

  const fontProblem = fontListProblem(s.fonts);
  if (fontProblem) fail(fontProblem);

  const typed = s.slide_types !== undefined;
  if (typed) validateSlideTypes(s, fail);

  if ((s as { archetypes?: unknown }).archetypes !== undefined) {
    // Archetypes are shared now, in the archetypes table. Ignore the old block.
    console.warn(`[templates] ${slug}: schema.json has "archetypes", which is not used. Edit archetypes on the Archetypes screen.`);
  }

  if (s.slide_number_pad !== undefined) {
    const pad = s.slide_number_pad;
    if (typeof pad !== "number" || !Number.isInteger(pad) || pad < 0 || pad > 4) {
      fail("slide_number_pad must be a whole number from 0 to 4");
    }
  }

  for (const [name, def] of Object.entries(s.slots!)) {
    if (!["short_text", "paragraph", "image", "auto"].includes(def.type)) {
      fail(`slot "${name}" has unknown type "${def.type}"`);
    }
    if (kind === "image" && def.type === "image") {
      fail(`slot "${name}" has type "image", which is only supported in html templates`);
    }
    if (def.type !== "auto" && RESERVED_SLOT_NAMES.has(name)) {
      fail(`slot "${name}" uses a reserved name. The system fills that name.`);
    }
    // A typed template picks slots by slide type, so applies_to has no effect.
    // Default it, so that code which reads it still sees a valid value.
    if (typed && def.applies_to === undefined) def.applies_to = "all_slides";
    if (
      !["slide_1_only", "middle_slides", "last_slide_only", "all_slides", "all_but_first"].includes(def.applies_to)
    ) {
      fail(`slot "${name}" has unknown applies_to "${def.applies_to}"`);
    }
    if (def.guidance !== undefined && typeof def.guidance !== "string") {
      fail(`slot "${name}" has a guidance value that is not a string`);
    }
    if (def.type === "auto" && def.guidance) {
      fail(`slot "${name}" is auto, so the system fills it and guidance has no effect`);
    }
    if (def.fixed !== undefined) {
      const problem = fixedTextProblem(def.fixed);
      if (problem) fail(`slot "${name}" ${problem}`);
      if (def.type !== "short_text" && def.type !== "paragraph") {
        fail(`slot "${name}" has fixed text, so its type must be short_text or paragraph`);
      }
      if (def.guidance) fail(`slot "${name}" has fixed text, so Edos does not write it and guidance has no effect`);
    }
    if (def.quote !== undefined) {
      if (typeof def.quote !== "boolean") fail(`slot "${name}" has a quote value that is not true or false`);
      if (def.quote && def.type !== "short_text" && def.type !== "paragraph") {
        fail(`slot "${name}" is a quote, so its type must be short_text or paragraph`);
      }
      if (def.quote && def.fixed !== undefined) fail(`slot "${name}" cannot be a quote and have fixed text`);
    }
    if (def.figures !== undefined) {
      if (typeof def.figures !== "boolean") fail(`slot "${name}" has a figures value that is not true or false`);
      // An image slot holds figures only in a chart, where its brief holds the numbers.
      if (def.figures && def.type === "auto") fail(`slot "${name}" is auto, so it holds no figures of the writer`);
      if (def.figures && def.fixed !== undefined) fail(`slot "${name}" cannot hold figures and have fixed text`);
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

/** What is wrong with the fixed text of a slot, or null. */
function fixedTextProblem(fixed: unknown): string | null {
  if (typeof fixed !== "string" || !fixed.trim()) return "has a fixed value that is not a text";
  if (fixed.length > 200) return "has fixed text longer than 200 characters";
  for (const match of fixed.matchAll(BRAND_FIELD_PATTERN)) {
    if (!(BRAND_TEXT_FIELDS as readonly string[]).includes(match[1]!)) {
      return `names {brand.${match[1]}}. The brand fields are ${BRAND_TEXT_FIELDS.map((f) => `{brand.${f}}`).join(", ")}`;
    }
  }
  if (/[{}]/.test(fixed.replace(BRAND_FIELD_PATTERN, ""))) {
    return `has a "{" or "}" that is not part of a brand field such as {brand.handle}`;
  }
  return null;
}

/**
 * Checks the `slide_types` block of a typed template.
 *
 * Every type names real, model-written slots, and every model-written slot
 * belongs to at least one type. A slot that no type uses is a mistake: the
 * model would never fill it.
 */
function validateSlideTypes(s: Partial<SlotSchema>, fail: (msg: string) => never): void {
  const types = s.slide_types;
  if (!types || typeof types !== "object" || Array.isArray(types)) {
    fail("slide_types must be an object of { <type>: { slots: [...] } }");
  }
  const entries = Object.entries(types!);
  if (entries.length === 0) fail("slide_types is empty. Remove it, or declare a type.");

  const used = new Set<string>();

  for (const [type, def] of entries) {
    if (!SLIDE_TYPE_NAME.test(type)) {
      fail(`slide type "${type}" must be lowercase letters, digits and "_", from a letter`);
    }
    if (!def || !Array.isArray(def.slots) || def.slots.length === 0) {
      fail(`slide type "${type}" needs a non-empty "slots" array`);
    }
    for (const slot of def.slots) {
      const slotDef = s.slots![slot];
      if (!slotDef) fail(`slide type "${type}" uses slot "${slot}", which is not in "slots"`);
      if (slotDef!.type === "auto") {
        fail(`slide type "${type}" lists auto slot "${slot}". The system fills auto slots.`);
      }
      used.add(slot);
    }
    if (new Set(def.slots).size !== def.slots.length) {
      fail(`slide type "${type}" lists a slot more than once`);
    }
    if (def.guidance !== undefined && typeof def.guidance !== "string") {
      fail(`slide type "${type}" has a guidance value that is not a string`);
    }
    for (const [slot, limit] of Object.entries(def.soft_char_limits ?? {})) {
      if (!def.slots.includes(slot)) {
        fail(`slide type "${type}" sets a soft_char_limit for "${slot}", which it does not use`);
      }
      if (typeof limit !== "number" || limit <= 0) {
        fail(`slide type "${type}" has a soft_char_limit for "${slot}" that is not a positive number`);
      }
    }
  }

  for (const [name, def] of Object.entries(s.slots!)) {
    if (def.type !== "auto" && !used.has(name)) {
      fail(`slot "${name}" belongs to no slide type, so the model can never fill it`);
    }
  }
}

/** Checks an html template declares a placeholder for every slot it asks for. */
function validateHtml(slug: string, html: string, schema: SlotSchema): void {
  if (!REQUIRED_PLACEHOLDER.test(html)) {
    throw new Error(`templates/${slug}/template.html: missing {{slide_role}} placeholder`);
  }
  if (schema.slide_types && !TYPE_PLACEHOLDER.test(html)) {
    throw new Error(
      `templates/${slug}/template.html: schema declares slide_types but the HTML has no {{slide_type}} placeholder`,
    );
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
 * Reads and validates one template directory. It throws a message that names
 * the problem, and returns null when the directory has no design file.
 *
 * It does not touch the database, so a test can load a fixture from anywhere.
 */
export function loadTemplateDir(
  dir: string,
): { schema: SlotSchema; kind: TemplateKind; sourcePath: string } | null {
  const slug = path.basename(dir);
  const parsed = JSON.parse(
    fs.readFileSync(path.join(dir, "schema.json"), "utf8"),
  ) as Partial<SlotSchema>;
  const kind = detectKind(dir, parsed);
  const schema = validateSchema(slug, parsed, kind);
  schema.kind = kind;

  if (kind === "image") {
    const background = findBackground(dir, parsed);
    if (!background) {
      throw new Error(
        `templates/${slug}: no background image found. Add background.png, or name one in schema.json.`,
      );
    }
    schema.background = path.basename(background);
    // Compile once now, so a broken box fails at startup rather than in the
    // middle of a run.
    compileImageTemplate(schema, dir);
    return { schema, kind, sourcePath: background };
  }

  const htmlPath = path.join(dir, "template.html");
  if (!fs.existsSync(htmlPath)) return null;
  validateHtml(slug, fs.readFileSync(htmlPath, "utf8"), schema);
  return { schema, kind, sourcePath: htmlPath };
}

/**
 * Builds a TemplateRecord for a directory without the database. Tests and the
 * import tool use it for a template that is not in `templates/`.
 */
export function templateRecordFromDir(dir: string): TemplateRecord {
  const loaded = loadTemplateDir(dir);
  if (!loaded) throw new Error(`${dir}: no template.html or background image`);
  return {
    id: -1,
    workspace_id: null,
    slug: path.basename(dir),
    name: loaded.schema.name ?? path.basename(dir),
    html_path: path.relative(config.root, loaded.sourcePath),
    width: loaded.schema.width,
    height: loaded.schema.height,
    slot_schema: loaded.schema,
    thumbnail_path: null,
  };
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

    if (!fs.existsSync(path.join(dir, "schema.json"))) {
      console.warn(`[templates] skipping "${slug}": no schema.json`);
      continue;
    }

    try {
      const loaded = loadTemplateDir(dir);
      if (!loaded) {
        console.warn(`[templates] skipping "${slug}": needs template.html or a background image`);
        continue;
      }
      upsertTemplate({
        slug,
        name: loaded.schema.name ?? slug,
        html_path: path.relative(config.root, loaded.sourcePath),
        width: loaded.schema.width,
        height: loaded.schema.height,
        slot_schema: loaded.schema,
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

  const templates = listAllTemplates();
  console.log(
    `[templates] synced ${templates.length}: ` +
      templates.map((t) => `${t.slug}(${t.slot_schema.kind ?? "html"})`).join(", "),
  );
  return templates;
}

/** The character sheet of a style with a mascot, on disk. Null when the style has none. */
export function characterSheetPath(template: TemplateRecord): string | null {
  const sheet = template.slot_schema.visuals?.character_sheet;
  if (!sheet) return null;
  const file = path.join(path.dirname(path.resolve(config.root, template.html_path)), sheet);
  return fs.existsSync(file) ? file : null;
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
  // An html template declares its fonts in schema.json, the same way an image
  // template does. They are embedded here, so template.html stays readable.
  return embedFonts(fs.readFileSync(source, "utf8"), template.slot_schema, path.dirname(source));
}
