import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { previewFile, previewKeys, previewsStale } from "../render/previews.js";
import { thumbnailPath } from "../storage/paths.js";
import type { ArchetypeDef, SlotSchema, TemplateKind, TemplateRecord } from "../types.js";
import { syncTemplates, validateSchema } from "./registry.js";

/**
 * Saves the archetypes of a typed template from the dashboard.
 *
 * The archetypes live in two files. schema.json is what the app reads. An
 * imported template also has a slots.map.json in design-sources/, and
 * `npm run import-html` copies its archetypes into schema.json. The save
 * writes both files, so a later import keeps the edits.
 *
 * Only the "archetypes" block of each file changes. The rest of the text,
 * with its comments and its layout, stays as the person wrote it.
 */

const DESIGN_SOURCES = path.join(config.root, "design-sources");
const MAX_ARCHETYPES = 40;
const MAX_STEPS = 20;

export class ArchetypeInputError extends Error {}

/** The files that hold a template's archetypes, relative to the repo root. */
export interface ArchetypeFiles {
  schema: string;
  map: string | null;
}

function templateDir(template: TemplateRecord): string {
  return path.dirname(path.resolve(config.root, template.html_path));
}

/** Every slots.map.json under design-sources/, with its template_id. */
function mapFiles(): { file: string; templateId: string }[] {
  if (!fs.existsSync(DESIGN_SOURCES)) return [];
  const found: { file: string; templateId: string }[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name === "slots.map.json") {
        try {
          const id = (JSON.parse(fs.readFileSync(full, "utf8")) as { template_id?: unknown }).template_id;
          if (typeof id === "string") found.push({ file: full, templateId: id });
        } catch {
          // A broken map file is the import's problem. Skip it here.
        }
      }
    }
  };
  walk(DESIGN_SOURCES);
  return found;
}

export function archetypeFiles(template: TemplateRecord): ArchetypeFiles {
  const schema = path.join(templateDir(template), "schema.json");
  const map = mapFiles().find((m) => m.templateId === template.slug)?.file ?? null;
  const rel = (f: string) => path.relative(config.root, f).split(path.sep).join("/");
  return { schema: rel(schema), map: map ? rel(map) : null };
}

/* ------------------------------------------------------------ input */

/** Checks the request body and turns it into the schema form of archetypes. */
export function parseArchetypes(raw: unknown): Record<string, ArchetypeDef> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ArchetypeInputError("archetypes must be an object of { <key>: { name, description, steps } }");
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > MAX_ARCHETYPES) throw new ArchetypeInputError(`a style can have ${MAX_ARCHETYPES} archetypes at most`);

  const out: Record<string, ArchetypeDef> = {};
  for (const [key, value] of entries) {
    const def = value as { name?: unknown; description?: unknown; steps?: unknown };
    if (!def || typeof def !== "object") throw new ArchetypeInputError(`archetype "${key}" must be an object`);
    const name = typeof def.name === "string" ? def.name.trim() : "";
    if (!name) throw new ArchetypeInputError(`archetype "${key}" needs a name`);
    if (name.length > 60) throw new ArchetypeInputError(`archetype "${key}": the name can have 60 characters at most`);
    const description = typeof def.description === "string" ? def.description.trim() : "";
    if (description.length > 200) {
      throw new ArchetypeInputError(`archetype "${key}": the description can have 200 characters at most`);
    }
    if (!Array.isArray(def.steps) || def.steps.length === 0) {
      throw new ArchetypeInputError(`archetype "${key}" needs one step or more`);
    }
    if (def.steps.length > MAX_STEPS) throw new ArchetypeInputError(`archetype "${key}" can have ${MAX_STEPS} steps at most`);

    const steps: ArchetypeDef["steps"] = def.steps.map((s: unknown, i: number) => {
      const step = (typeof s === "string" ? { type: s } : s) as { type?: unknown; min?: unknown; max?: unknown };
      if (!step || typeof step.type !== "string") {
        throw new ArchetypeInputError(`archetype "${key}", step ${i + 1}: the slide type is missing`);
      }
      const min = step.min === undefined ? 1 : step.min;
      const max = step.max === undefined ? min : step.max;
      if (!Number.isInteger(min) || !Number.isInteger(max)) {
        throw new ArchetypeInputError(`archetype "${key}", step ${i + 1}: the repeat range must be whole numbers`);
      }
      // The short form is the one the map files use for a step that occurs once.
      return min === 1 && max === 1 ? step.type : { type: step.type, min: min as number, max: max as number };
    });

    out[key] = { name, ...(description ? { description } : {}), steps };
  }
  return out;
}

/* ------------------------------------------------------------ JSON text */

/** The end index (exclusive) of the JSON value that starts at `at`. */
function valueEnd(text: string, at: number): number {
  const open = text[at];
  if (open === '"') {
    for (let i = at + 1; i < text.length; i++) {
      if (text[i] === "\\") i++;
      else if (text[i] === '"') return i + 1;
    }
    throw new Error("a string in the JSON file has no end");
  }
  if (open === "{" || open === "[") {
    let depth = 0;
    for (let i = at; i < text.length; i++) {
      const c = text[i];
      if (c === '"') i = valueEnd(text, i) - 1;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        depth--;
        if (depth === 0) return i + 1;
      }
    }
    throw new Error("an object in the JSON file has no end");
  }
  const m = /^[^,}\]\s]+/.exec(text.slice(at));
  if (!m) throw new Error("the JSON file has a value that is not valid");
  return at + m[0].length;
}

/**
 * Replaces the value of a top-level key in a JSON object, as text. When the
 * key is missing, it goes before `before` (another top-level key), or at the
 * end of the object.
 */
export function setTopLevelKey(text: string, key: string, value: string, before?: string): string {
  const start = text.indexOf("{");
  if (start === -1) throw new Error("the file is not a JSON object");
  const found: Record<string, [number, number]> = {}; // key -> [key start, value start]
  let i = start + 1;
  for (;;) {
    while (/[\s,]/.test(text[i] ?? "")) i++;
    if (text[i] === "}" || i >= text.length) break;
    const keyEnd = valueEnd(text, i);
    const name = JSON.parse(text.slice(i, keyEnd)) as string;
    let v = keyEnd;
    while (/[\s:]/.test(text[v] ?? "")) v++;
    found[name] = [i, v];
    i = valueEnd(text, v);
  }
  const end = i; // the index of the closing brace

  const hit = found[key];
  if (hit) return text.slice(0, hit[1]) + value + text.slice(valueEnd(text, hit[1]));

  const pair = `${JSON.stringify(key)}: ${value}`;
  const anchor = before ? found[before] : undefined;
  if (anchor) return `${text.slice(0, anchor[0])}${pair},\n  ${text.slice(anchor[0])}`;
  const body = text.slice(0, end).replace(/\s*$/, "");
  const comma = body.endsWith("{") ? "" : ",";
  return `${body}${comma}\n  ${pair}\n${text.slice(end)}`;
}

/** The "archetypes" value in the compact layout of the map files. */
function compactArchetypes(archetypes: Record<string, ArchetypeDef>): string {
  const entries = Object.entries(archetypes).map(([key, def]) => {
    const lines = [`      "name": ${JSON.stringify(def.name ?? key)}`];
    if (def.description) lines.push(`      "description": ${JSON.stringify(def.description)}`);
    const steps = def.steps.map((s) =>
      typeof s === "string"
        ? JSON.stringify(s)
        : `{ "type": ${JSON.stringify(s.type)}, "min": ${s.min ?? 1}, "max": ${s.max ?? Math.max(s.min ?? 1, 1)} }`,
    );
    lines.push(`      "steps": [${steps.join(", ")}]`);
    return `    ${JSON.stringify(key)}: {\n${lines.join(",\n")}\n    }`;
  });
  return entries.length ? `{\n${entries.join(",\n")}\n  }` : "{}";
}

/** The "archetypes" value in the layout of JSON.stringify(_, null, 2). */
function expandedArchetypes(archetypes: Record<string, ArchetypeDef>): string {
  return JSON.stringify(archetypes, null, 2).replace(/\n/g, "\n  ");
}

/* ------------------------------------------------------------ save */

/**
 * Validates the new archetypes against the template, writes them to
 * schema.json and to the map file, and syncs the templates table.
 * Throws ArchetypeInputError when the archetypes are not valid.
 */
export function saveArchetypes(template: TemplateRecord, archetypes: Record<string, ArchetypeDef>): ArchetypeFiles {
  const files = archetypeFiles(template);
  const schemaFile = path.resolve(config.root, files.schema);
  const schemaText = fs.readFileSync(schemaFile, "utf8");
  const raw = JSON.parse(schemaText) as Partial<SlotSchema>;
  if (!raw.slide_types) throw new ArchetypeInputError("this style has fixed roles, so it cannot have archetypes");

  // Check the whole schema with the new block, as a sync does.
  const candidate = { ...raw, archetypes };
  try {
    validateSchema(template.slug, candidate, (raw.kind ?? "html") as TemplateKind);
  } catch (err) {
    throw new ArchetypeInputError((err as Error).message.replace(/^.*?schema\.json:\s*/, ""));
  }

  const nextSchema = setTopLevelKey(schemaText, "archetypes", expandedArchetypes(archetypes));
  let nextMap: string | null = null;
  const mapFile = files.map ? path.resolve(config.root, files.map) : null;
  if (mapFile) nextMap = setTopLevelKey(fs.readFileSync(mapFile, "utf8"), "archetypes", compactArchetypes(archetypes), "slides");

  // Make sure both files still parse before either is written.
  JSON.parse(nextSchema);
  if (nextMap) JSON.parse(nextMap);

  // Archetypes do not change how a slide looks. When the previews are current
  // now, mark them current again after the write, so no re-render occurs.
  const previewsFresh = !previewsStale(template);

  fs.writeFileSync(schemaFile, nextSchema);
  if (mapFile && nextMap) fs.writeFileSync(mapFile, nextMap);

  if (previewsFresh) {
    const now = new Date();
    const touched = [...previewKeys(template).map((k) => previewFile(template.slug, k.key)), thumbnailPath(template.slug)];
    for (const f of touched) if (fs.existsSync(f)) fs.utimesSync(f, now, now);
  }

  syncTemplates();
  return files;
}
