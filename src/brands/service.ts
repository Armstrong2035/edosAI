import fs from "node:fs";
import path from "node:path";
import { listTemplates } from "../db/repo.js";
import { getDirection } from "../directions/registry.js";
import type { BrandDirectionInput } from "../directions/types.js";
import { brandDir, brandMascotPath, toStorageRelative, versioned } from "../storage/paths.js";
import { syncTemplates } from "../templates/registry.js";
import { readSchema, templateDirFor, writeSchema } from "../templates/scaffold.js";
import type { TemplateRecord } from "../types.js";
import * as store from "./store.js";
import { BrandError, type BrandInput, type BrandRecord, type BrandView } from "./types.js";

/**
 * Brand operations. A style is in a brand when its schema.json names the brand
 * as `group`, so an operation that changes the styles of a brand writes the
 * template files and then syncs the templates table.
 */

const groupKey = (name: string) => name.trim().toLowerCase();

/** The active styles of each group, by the lower-case group name. */
function stylesByGroup(): Map<string, TemplateRecord[]> {
  const groups = new Map<string, TemplateRecord[]>();
  for (const t of listTemplates()) {
    const group = t.slot_schema.group?.trim();
    if (!group) continue;
    const list = groups.get(groupKey(group)) ?? [];
    list.push(t);
    groups.set(groupKey(group), list);
  }
  return groups;
}

function toView(brand: BrandRecord, styles: TemplateRecord[]): BrandView {
  const direction = brand.direction_id ? getDirection(brand.direction_id) : null;
  const settings = brand.direction_settings;
  const preset = direction?.palettePresets.find((p) => p.id === settings.palette_preset_id);
  const font = direction?.fontPairings.find((f) => f.id === settings.font_pairing_id);
  const mascot = brandMascotPath(brand.id);
  return {
    ...brand,
    style_ids: styles.map((s) => s.id),
    palette: brand.colors.length ? brand.colors : [...(preset?.grounds ?? [])],
    direction_name: direction?.name ?? null,
    font_label: font?.label ?? null,
    mascot_url: fs.existsSync(mascot) ? versioned(`/storage/${toStorageRelative(mascot)}`, mascot) : null,
  };
}

function requireBrand(id: number): BrandRecord {
  const brand = store.getBrand(id);
  if (!brand) throw new BrandError("not_found", `No brand with id ${id}.`);
  return brand;
}

function stylesOf(brand: BrandRecord): TemplateRecord[] {
  return stylesByGroup().get(groupKey(brand.name)) ?? [];
}

/** Refuses a name that another brand uses. Case does not count. */
function assertNameFree(name: string, ownId: number | null): void {
  const other = store.findBrandByName(name);
  if (other && other.id !== ownId) {
    throw new BrandError("conflict", `A brand named "${other.name}" already exists.`);
  }
}

/**
 * Writes a new group into the schema.json of each style, or removes the group
 * when it is null, and then syncs the templates table. When one write fails,
 * the files that changed get their old text back.
 */
function rewriteGroups(slugs: string[], group: string | null): void {
  const originals = new Map<string, string>();
  try {
    for (const slug of slugs) {
      const file = path.join(templateDirFor(slug), "schema.json");
      originals.set(slug, fs.readFileSync(file, "utf8"));
      const schema = readSchema(slug);
      if (group === null) delete schema.group;
      else schema.group = group;
      writeSchema(slug, schema);
    }
  } catch (err) {
    for (const [slug, text] of originals) {
      try {
        fs.writeFileSync(path.join(templateDirFor(slug), "schema.json"), text);
      } catch (restoreErr) {
        console.error(`[brands] could not restore the schema of "${slug}": ${(restoreErr as Error).message}`);
      }
    }
    throw err;
  } finally {
    syncTemplates();
  }
}

/** Every brand, with the ids of its styles. */
export function listBrands(): BrandView[] {
  const groups = stylesByGroup();
  return store.listBrandRecords().map((b) => toView(b, groups.get(groupKey(b.name)) ?? []));
}

export function brandView(id: number): BrandView {
  const brand = requireBrand(id);
  return toView(brand, stylesOf(brand));
}

/**
 * Gives a brand record to each style group that has none, such as the group of
 * a template folder from another install. It returns the names it added.
 */
export function adoptStyleGroups(): string[] {
  const added: string[] = [];
  for (const styles of stylesByGroup().values()) {
    const name = styles[0]!.slot_schema.group!.trim();
    if (store.findBrandByName(name)) continue;
    store.insertBrand({ name, handle: "", website: "", brief: "", colors: [] });
    added.push(name);
  }
  return added;
}

export function createBrand(input: BrandInput): BrandView {
  assertNameFree(input.name, null);
  return brandView(store.insertBrand(input));
}

/** Saves the details. A new name is written into the schema.json of each style of the brand. */
export function editBrand(id: number, input: BrandInput): BrandView {
  const brand = requireBrand(id);
  assertNameFree(input.name, id);
  const slugs = stylesOf(brand).map((s) => s.slug);
  store.updateBrand(id, input);
  if (input.name !== brand.name && slugs.length) {
    try {
      rewriteGroups(slugs, input.name);
    } catch (err) {
      store.updateBrand(id, { name: brand.name });
      throw err;
    }
  }
  return brandView(id);
}

/**
 * Sets the writing style of a brand. The source says where it came from, such
 * as a Research report. An empty style has no source.
 */
export function setWritingStyle(id: number, text: string, source: string): BrandView {
  requireBrand(id);
  store.setBrandWritingStyle(id, text, text ? source : "");
  return brandView(id);
}

/** Deletes the brand. Its styles stay, with no brand. */
export function removeBrand(id: number): void {
  const brand = requireBrand(id);
  const slugs = stylesOf(brand).map((s) => s.slug);
  if (slugs.length) rewriteGroups(slugs, null);
  store.deleteBrand(id);
  fs.rmSync(brandDir(id), { recursive: true, force: true });
}

/** Puts a style in a brand, or takes it out of its brand when brandId is null. */
export function moveStyle(slug: string, brandId: number | null): void {
  if (!listTemplates().some((t) => t.slug === slug)) {
    throw new BrandError("not_found", `No style named "${slug}".`);
  }
  const brand = brandId === null ? null : requireBrand(brandId);
  rewriteGroups([slug], brand ? brand.name : null);
}

/**
 * The exact brand name for the styles of a direction compile. A compile for a
 * brand uses its name. A typed name that matches a brand uses the spelling of
 * that brand, so that the new styles join it.
 */
export function directionBrandName(typedName: string, brandId: number | null): string {
  if (brandId !== null) return requireBrand(brandId).name;
  return store.findBrandByName(typedName)?.name ?? typedName;
}

/**
 * Saves the brand details of a direction compile, and its mascot sheet. The
 * compiled styles already name the brand as their group.
 */
export function saveDirectionBrand(input: BrandDirectionInput, characterSheet: Buffer | null): BrandView {
  const existing = store.findBrandByName(input.brandName);
  const fields: store.BrandFields = {
    name: input.brandName,
    handle: input.handle,
    website: input.website,
    brief: input.brandBrief,
    colors: input.colors,
    // A compile with no logo keeps the logo that the brand has.
    logo: input.logoDataUri ?? existing?.logo ?? null,
    direction_id: input.directionId,
    direction_settings: {
      palette_preset_id: input.palettePresetId,
      font_pairing_id: input.fontPairingId,
      rounded_corners: input.roundedCorners,
      visual_mode: input.visualMode,
      character_brief: input.characterBrief,
    },
  };
  let id: number;
  if (existing) {
    store.updateBrand(existing.id, fields);
    id = existing.id;
  } else {
    id = store.insertBrand(fields);
  }
  if (characterSheet) {
    fs.mkdirSync(brandDir(id), { recursive: true });
    fs.writeFileSync(brandMascotPath(id), characterSheet);
  }
  return brandView(id);
}
