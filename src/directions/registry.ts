import fs from "node:fs";
import path from "node:path";
import { checkBrandName, cleanBrief, cleanHandle, cleanWebsite, readColors } from "../brands/input.js";
import { config } from "../config.js";
import { loadTemplateDir } from "../templates/registry.js";
import { CINEMATIC_META, compileCinematicDirection } from "./cinematic.js";
import { COMIC_STRIP_META, compileComicStripDirection } from "./comicStrip.js";
import { compileDarkEditorialDirection, DARK_EDITORIAL_META } from "./darkEditorial.js";
import { compileEditorialPaperDirection, EDITORIAL_PAPER_META } from "./editorialPaper.js";
import { compileQuoteCardsDirection, QUOTE_CARDS_META } from "./quoteCards.js";
import { compileRisoZineDirection, RISO_ZINE_META } from "./risoZine.js";
import { compileRevibeDirection, REVIBE_META } from "./revibe.js";
import { compileArchiveDirection, ARCHIVE_META } from "./archive.js";
import { compileScrapbookDirection, SCRAPBOOK_META } from "./scrapbook.js";
import { compileWhiteboardDirection, WHITEBOARD_META } from "./whiteboard.js";
import { compileSwissDirection, SWISS_META } from "./swiss.js";
import { normalizeSurfaceTexture, SURFACE_TEXTURES } from "./textures.js";
import {
  DirectionInputError,
  type BrandDirectionInput,
  type CompiledTemplateBundle,
  type DesignDirectionMeta,
  type DirectionEditionKey,
  type UpcomingDirectionMeta,
} from "./types.js";

/**
 * Registry and compiler entry point for Design Directions.
 *
 * `revibe` is the flagship direction. `cinematic`, `comic_strip`, `riso_zine`, `archive`, `scrapbook`, `whiteboard` and `swiss` are the new ones in
 * docs/design-directions/README.md. Each direction plugs into `DIRECTIONS` with its own
 * metadata and compiler, and targets the exact same TEMPLATE-CONTRACT.md output.
 */

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,48}$/;

const DIRECTIONS: Record<
  string,
  {
    meta: DesignDirectionMeta;
    compile: (
      input: BrandDirectionInput,
      slugForEdition: (edition: DirectionEditionKey, suffix: string) => string,
    ) => CompiledTemplateBundle[];
  }
> = {
  editorial_paper: {
    meta: EDITORIAL_PAPER_META,
    compile: compileEditorialPaperDirection,
  },
  dark_editorial: {
    meta: DARK_EDITORIAL_META,
    compile: compileDarkEditorialDirection,
  },
  quote_cards: {
    meta: QUOTE_CARDS_META,
    compile: compileQuoteCardsDirection,
  },
  revibe: {
    meta: REVIBE_META,
    compile: compileRevibeDirection,
  },
  cinematic: {
    meta: CINEMATIC_META,
    compile: compileCinematicDirection,
  },
  comic_strip: {
    meta: COMIC_STRIP_META,
    compile: compileComicStripDirection,
  },
  riso_zine: {
    meta: RISO_ZINE_META,
    compile: compileRisoZineDirection,
  },
  archive: {
    meta: ARCHIVE_META,
    compile: compileArchiveDirection,
  },
  scrapbook: {
    meta: SCRAPBOOK_META,
    compile: compileScrapbookDirection,
  },
  whiteboard: {
    meta: WHITEBOARD_META,
    compile: compileWhiteboardDirection,
  },
  swiss: {
    meta: SWISS_META,
    compile: compileSwissDirection,
  },
};

/** Themes shown as coming-soon cards in the theme picker while they are being built. */
export const UPCOMING_DIRECTIONS: readonly UpcomingDirectionMeta[] = [];

export { SURFACE_TEXTURES };

export function listDirections(): DesignDirectionMeta[] {
  return Object.values(DIRECTIONS).map((d) => d.meta);
}

export function listUpcomingDirections(): UpcomingDirectionMeta[] {
  return [...UPCOMING_DIRECTIONS];
}

export function getDirection(id: string): DesignDirectionMeta | null {
  return DIRECTIONS[id]?.meta ?? null;
}

export function slugifyBrand(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28)
    .replace(/-+$/g, "");
  return clean || "brand";
}

function uniqueTemplateSlug(
  rootDir: string,
  basePrefix: string,
  suffix: string,
  overwrite: boolean,
  slugTaken?: (slug: string) => boolean,
): string {
  const isFree = (candidate: string) => !fs.existsSync(path.join(rootDir, candidate)) && !slugTaken?.(candidate);
  const joined = suffix.startsWith(`${basePrefix}-`) ? suffix : `${basePrefix}-${suffix}`;
  const stem = joined.slice(0, 46).replace(/-+$/g, "");
  const first = SLUG_PATTERN.test(stem) ? stem : `brand-${suffix}`;
  if (overwrite || isFree(first)) {
    return first;
  }
  for (let n = 2; n <= 99; n++) {
    const candidate = `${first.slice(0, 45)}-${n}`;
    if (isFree(candidate)) {
      return candidate;
    }
  }
  throw new DirectionInputError(`Too many templates already exist for "${basePrefix}".`);
}

/**
 * A theme names each style "<brand> — <theme>". The app hides the brand part,
 * so a second style of the same theme needs a number, such as "Revibe 3D (2)".
 * Without it, the lists show two styles with the same name.
 */
function uniqueStyleName(wanted: string, nameTaken: (name: string) => boolean): string {
  if (!nameTaken(wanted)) return wanted;
  for (let n = 2; n <= 99; n++) {
    const candidate = `${wanted} (${n})`;
    if (!nameTaken(candidate)) return candidate;
  }
  throw new DirectionInputError(`Too many styles already have the name "${wanted}".`);
}

/**
 * The id of the option that the compile uses: the sent id when the direction
 * has it, or else its first option. The brand records this id, so that its
 * next style starts from the same choice.
 */
function optionId(options: ReadonlyArray<{ id: string }>, raw: unknown): string | undefined {
  return options.find((o) => o.id === raw)?.id ?? options[0]?.id;
}

export function parseBrandDirectionInput(raw: unknown): BrandDirectionInput {
  if (!raw || typeof raw !== "object") {
    throw new DirectionInputError("Send a JSON body with brand details.");
  }
  const b = raw as Record<string, unknown>;
  const directionId = typeof b.direction_id === "string" && b.direction_id.trim() ? b.direction_id.trim() : "revibe";
  const entry = DIRECTIONS[directionId];
  if (!entry) {
    throw new DirectionInputError(`Unknown theme "${directionId}".`);
  }

  const checkedName = checkBrandName(b.brand_name);
  if ("problem" in checkedName) {
    throw new DirectionInputError(checkedName.problem);
  }
  const brandName = checkedName.name;

  const brandBrief = cleanBrief(b.brand_brief);
  const handle = cleanHandle(b.handle) || `@${slugifyBrand(brandName).replace(/-/g, "")}`;
  const website = cleanWebsite(b.website);

  const { colors, bad } = readColors(b.colors);
  if (bad !== null) {
    throw new DirectionInputError(`"${bad}" is not a valid hex colour (use #RRGGBB).`);
  }

  const visualMode: BrandDirectionInput["visualMode"] = b.visual_mode === "3d_mascot" ? "3d_mascot" : "3d_object";

  let editions: DirectionEditionKey[] = [];
  if (Array.isArray(b.editions)) {
    editions = b.editions.filter((e): e is DirectionEditionKey => entry.meta.editions.some((ed) => ed.key === e));
  }
  if (editions.length === 0) {
    editions = [entry.meta.editions[0]!.key];
  }

  const logoDataUri =
    typeof b.logo_data_uri === "string" && b.logo_data_uri.startsWith("data:image/")
      ? b.logo_data_uri
      : null;

  const coverPhotoDataUri =
    typeof b.cover_photo_data_uri === "string" && b.cover_photo_data_uri.startsWith("data:image/")
      ? b.cover_photo_data_uri
      : null;

  const surfaceTexture = normalizeSurfaceTexture(b.surface_texture, entry.meta.defaultTexture ?? "none");

  const characterBrief = typeof b.character_brief === "string" ? b.character_brief.trim().slice(0, 240) : "";
  const characterSheetBase64 =
    typeof b.character_sheet_base64 === "string" && b.character_sheet_base64.trim()
      ? b.character_sheet_base64.trim()
      : null;

  const slugPrefix =
    typeof b.slug_prefix === "string" && b.slug_prefix.trim()
      ? slugifyBrand(b.slug_prefix)
      : slugifyBrand(brandName);

  return {
    directionId,
    brandName,
    brandBrief,
    handle,
    website,
    colors,
    palettePresetId: optionId(entry.meta.palettePresets, b.palette_preset_id),
    fontPairingId: optionId(entry.meta.fontPairings, b.font_pairing_id),
    roundedCorners: Boolean(b.rounded_corners),
    surfaceTexture,
    logoDataUri,
    coverPhotoDataUri,
    visualMode,
    characterBrief,
    characterSheetBase64,
    editions: [...new Set(editions)],
    slugPrefix,
  };
}

/**
 * Compiles and writes 1 or more brand templates to `templates/<slug>/`,
 * validating each compiled directory with `loadTemplateDir` before finishing.
 * `nameTaken` tells if a style of the workspace already has a name.
 */
export function writeDirectionTemplates(
  input: BrandDirectionInput,
  options: {
    overwrite?: boolean;
    targetRootDir?: string;
    slugTaken?: (slug: string) => boolean;
    nameTaken?: (name: string) => boolean;
  } = {},
): CompiledTemplateBundle[] {
  const entry = DIRECTIONS[input.directionId];
  if (!entry) throw new DirectionInputError(`Unknown theme "${input.directionId}".`);

  const rootDir = options.targetRootDir ?? config.templatesDir;
  const prefix = input.slugPrefix ?? slugifyBrand(input.brandName);
  const bundles = entry.compile(input, (_edition, suffix) =>
    uniqueTemplateSlug(rootDir, prefix, suffix, Boolean(options.overwrite), options.slugTaken),
  );
  const { nameTaken } = options;
  for (const bundle of bundles) {
    if (nameTaken && bundle.schema.name) bundle.schema.name = uniqueStyleName(bundle.schema.name, nameTaken);
  }

  const writtenDirs: string[] = [];
  try {
    for (const bundle of bundles) {
      const dir = path.resolve(rootDir, bundle.slug);
      if (path.dirname(dir) !== path.resolve(rootDir)) {
        throw new DirectionInputError(`Invalid template slug "${bundle.slug}".`);
      }

      fs.mkdirSync(path.join(dir, "fixtures"), { recursive: true });
      fs.writeFileSync(path.join(dir, "template.html"), bundle.html, "utf8");
      fs.writeFileSync(path.join(dir, "schema.json"), JSON.stringify(bundle.schema, null, 2) + "\n", "utf8");
      fs.writeFileSync(
        path.join(dir, "fixtures", "original-copy.json"),
        JSON.stringify(bundle.originalCopy, null, 2) + "\n",
        "utf8",
      );

      if (bundle.characterSheetBuffer) {
        fs.writeFileSync(path.join(dir, "character-sheet.png"), bundle.characterSheetBuffer);
      }
      writtenDirs.push(dir);

      // Verify against the registry contract right away so a broken template never persists.
      const loaded = loadTemplateDir(dir);
      if (!loaded) {
        throw new Error(`Compiled template "${bundle.slug}" failed registry validation.`);
      }
    }
    return bundles;
  } catch (err) {
    for (const dir of writtenDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    throw err;
  }
}
