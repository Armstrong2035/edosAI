import fs from "node:fs";
import path from "node:path";
import { DEFAULT_TONE_ID } from "../behaviour/tones.js";
import { listAllTemplates, listTemplates } from "../db/repo.js";
import { getDirection } from "../directions/registry.js";
import type { BrandDirectionInput } from "../directions/types.js";
import { brandDir, brandMascotPath, toStorageRelative, versioned } from "../storage/paths.js";
import { syncTemplates } from "../templates/registry.js";
import { readSchema, templateDirFor, writeSchema } from "../templates/scaffold.js";
import { normalizeToneKey, toneNameForKey } from "../tones/store.js";
import { ToneError } from "../tones/types.js";
import type { TemplateRecord } from "../types.js";
import * as assets from "./assets.js";
import * as store from "./store.js";
import { BrandError, type BrandInput, type BrandRecord, type BrandView } from "./types.js";

/**
 * Brand operations. A style is in a brand when its schema.json names the brand
 * as `group`, so an operation that changes the styles of a brand writes the
 * template files and then syncs the templates table.
 *
 * Each operation takes the workspace. A brand holds only the styles of its own
 * workspace, so two workspaces can each have a brand with the same name.
 */

const groupKey = (name: string) => name.trim().toLowerCase();

/** The active styles of each group of the workspace, by the lower-case group name. */
function stylesByGroup(workspaceId: number): Map<string, TemplateRecord[]> {
  const groups = new Map<string, TemplateRecord[]>();
  for (const t of listTemplates(workspaceId)) {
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
  const resolvedToneName =
    toneNameForKey(brand.workspace_id, brand.tone_key) ??
    (brand.writing_style.trim() ? "Custom rules" : toneNameForKey(brand.workspace_id, DEFAULT_TONE_ID) ?? "Plain & Simple");
  return {
    ...brand,
    style_ids: styles.map((s) => s.id),
    palette: brand.colors.length ? brand.colors : [...(preset?.grounds ?? [])],
    direction_name: direction?.name ?? null,
    font_label: font?.label ?? null,
    mascot_url: fs.existsSync(mascot) ? versioned(`/storage/${toStorageRelative(mascot)}`, mascot) : null,
    photos: assets.listBrandPhotos(brand.workspace_id, brand.id),
    tone_name: resolvedToneName,
  };
}

function requireBrand(workspaceId: number, id: number): BrandRecord {
  const brand = store.getBrand(workspaceId, id);
  if (!brand) throw new BrandError("not_found", `No brand with id ${id}.`);
  return brand;
}

function stylesOf(workspaceId: number, brand: BrandRecord): TemplateRecord[] {
  return stylesByGroup(workspaceId).get(groupKey(brand.name)) ?? [];
}

/** Refuses a name that another brand of the workspace uses. Case does not count. */
function assertNameFree(workspaceId: number, name: string, ownId: number | null): void {
  const other = store.findBrandByName(workspaceId, name);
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

/** Every brand of the workspace, with the ids of its styles. */
export function listBrands(workspaceId: number): BrandView[] {
  const groups = stylesByGroup(workspaceId);
  return store.listBrandRecords(workspaceId).map((b) => toView(b, groups.get(groupKey(b.name)) ?? []));
}

export function brandView(workspaceId: number, id: number): BrandView {
  const brand = requireBrand(workspaceId, id);
  return toView(brand, stylesOf(workspaceId, brand));
}

/**
 * Gives a brand record to each style group that has none in the workspace of
 * its styles, such as the group of a template folder from another install. A
 * style with no workspace waits for a claim. It returns the names it added.
 */
export function adoptStyleGroups(): string[] {
  const added: string[] = [];
  const seen = new Set<string>();
  for (const t of listAllTemplates()) {
    const name = t.slot_schema.group?.trim();
    if (!name || t.workspace_id === null) continue;
    const key = `${t.workspace_id}:${groupKey(name)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (store.findBrandByName(t.workspace_id, name)) continue;
    store.insertBrand(t.workspace_id, { name, handle: "", website: "", brief: "", colors: [] });
    added.push(name);
  }
  return added;
}

export function createBrand(workspaceId: number, input: BrandInput): BrandView {
  assertNameFree(workspaceId, input.name, null);
  return brandView(workspaceId, store.insertBrand(workspaceId, input));
}

/** Saves the details. A new name is written into the schema.json of each style of the brand. */
export function editBrand(workspaceId: number, id: number, input: BrandInput): BrandView {
  const brand = requireBrand(workspaceId, id);
  assertNameFree(workspaceId, input.name, id);
  const slugs = stylesOf(workspaceId, brand).map((s) => s.slug);
  store.updateBrand(id, input);
  if (input.name !== brand.name && slugs.length) {
    try {
      rewriteGroups(slugs, input.name);
    } catch (err) {
      store.updateBrand(id, { name: brand.name });
      throw err;
    }
  }
  return brandView(workspaceId, id);
}

/**
 * Sets the writing style of a brand. The source says where it came from, such
 * as a Research report. An empty style has no source.
 */
export function setWritingStyle(
  workspaceId: number,
  id: number,
  text: string,
  source: string,
  toneKey?: unknown,
): BrandView {
  requireBrand(workspaceId, id);
  let normalizedTone: string | undefined;
  if (toneKey !== undefined) {
    try {
      normalizedTone = normalizeToneKey(workspaceId, toneKey);
    } catch (err) {
      throw new BrandError("invalid", err instanceof ToneError ? err.message : (err as Error).message);
    }
  }
  store.setBrandWritingStyle(id, text, text ? source : "", normalizedTone);
  return brandView(workspaceId, id);
}

/** Saves a reusable speaker / brand photo and returns the updated brand view. */
export function addBrandPhoto(
  workspaceId: number,
  id: number,
  input: { dataUrl: unknown; label?: unknown },
): BrandView {
  requireBrand(workspaceId, id);
  assets.saveBrandPhoto(workspaceId, id, input);
  return brandView(workspaceId, id);
}

/** Deletes one brand photo from the library and disk, returning the updated brand view. */
export function deleteBrandPhoto(workspaceId: number, id: number, assetId: number): BrandView {
  requireBrand(workspaceId, id);
  assets.removeBrandPhoto(workspaceId, id, assetId);
  return brandView(workspaceId, id);
}

/** Reads one stored brand photo as a data URI for offline template compilation. */
export function getBrandPhotoDataUri(workspaceId: number, brandId: number, assetId: number): string | null {
  requireBrand(workspaceId, brandId);
  return assets.readBrandPhotoDataUri(workspaceId, brandId, assetId);
}

/** Deletes the brand. Its styles stay, with no brand. */
export function removeBrand(workspaceId: number, id: number): void {
  const brand = requireBrand(workspaceId, id);
  const slugs = stylesOf(workspaceId, brand).map((s) => s.slug);
  if (slugs.length) rewriteGroups(slugs, null);
  store.deleteBrand(id);
  fs.rmSync(brandDir(id), { recursive: true, force: true });
}

/** Puts a style of the workspace in a brand, or takes it out of its brand when brandId is null. */
export function moveStyle(workspaceId: number, slug: string, brandId: number | null): void {
  if (!listTemplates(workspaceId).some((t) => t.slug === slug)) {
    throw new BrandError("not_found", `No style named "${slug}".`);
  }
  const brand = brandId === null ? null : requireBrand(workspaceId, brandId);
  rewriteGroups([slug], brand ? brand.name : null);
}

/**
 * The exact brand name for the styles of a direction compile. A compile for a
 * brand uses its name. A typed name that matches a brand uses the spelling of
 * that brand, so that the new styles join it.
 */
export function directionBrandName(workspaceId: number, typedName: string, brandId: number | null): string {
  if (brandId !== null) return requireBrand(workspaceId, brandId).name;
  return store.findBrandByName(workspaceId, typedName)?.name ?? typedName;
}

/**
 * Saves the brand details of a direction compile, and its mascot sheet. The
 * compiled styles already name the brand as their group.
 */
export function saveDirectionBrand(
  workspaceId: number,
  input: BrandDirectionInput,
  characterSheet: Buffer | null,
  options: { saveUploadedCoverPhoto?: boolean; coverPhotoLabel?: string; toneKey?: unknown } = {},
): BrandView {
  const existing = store.findBrandByName(workspaceId, input.brandName);
  let toneKey: string | undefined;
  if (options.toneKey !== undefined) {
    try {
      toneKey = normalizeToneKey(workspaceId, options.toneKey);
    } catch (err) {
      throw new BrandError("invalid", err instanceof ToneError ? err.message : (err as Error).message);
    }
  } else if (!existing) {
    toneKey = DEFAULT_TONE_ID;
  }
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
      surface_texture: input.surfaceTexture,
      visual_mode: input.visualMode,
      character_brief: input.characterBrief,
    },
    ...(toneKey !== undefined ? { tone_key: toneKey } : {}),
  };
  let id: number;
  if (existing) {
    store.updateBrand(existing.id, fields);
    id = existing.id;
  } else {
    id = store.insertBrand(workspaceId, fields);
  }
  if (characterSheet) {
    fs.mkdirSync(brandDir(id), { recursive: true });
    fs.writeFileSync(brandMascotPath(id), characterSheet);
  }
  if (options.saveUploadedCoverPhoto && input.coverPhotoDataUri) {
    try {
      assets.saveBrandPhoto(workspaceId, id, {
        dataUrl: input.coverPhotoDataUri,
        label: options.coverPhotoLabel || "Cover photo",
      });
    } catch {
      // Never fail a completed template compile if the brand already hit the photo limit.
    }
  }
  return brandView(workspaceId, id);
}
