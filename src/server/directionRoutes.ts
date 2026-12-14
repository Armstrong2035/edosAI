import express from "express";
import { directionBrandName, saveDirectionBrand } from "../brands/service.js";
import { BrandError } from "../brands/types.js";
import { config, imagesEnabled } from "../config.js";
import { getTemplateBySlug } from "../db/repo.js";
import {
  listDirections,
  parseBrandDirectionInput,
  writeDirectionTemplates,
} from "../directions/registry.js";
import { DirectionInputError } from "../directions/types.js";
import { syncTemplates } from "../templates/registry.js";
import { TOOLS } from "../tools/registry.js";
import { refreshThumbnail } from "./bootstrap.js";
import { readBrandId, sendBrandError } from "./brandRoutes.js";

export const directionApi = express.Router();

/** Lists available Design Directions (Revibe and future commissioned kits). */
directionApi.get("/", (_req, res) => {
  res.json({
    directions: listDirections(),
    imagesMode: imagesEnabled ? config.images.model : "mock",
  });
});

/** Generates or re-rolls a 3D Brand Mascot character sheet preview before template compilation. */
directionApi.post("/character-sheet", async (req, res) => {
  const body = (req.body ?? {}) as { brand_name?: unknown; character_brief?: unknown };
  const brandName = typeof body.brand_name === "string" ? body.brand_name.trim() : "";
  const characterBrief = typeof body.character_brief === "string" ? body.character_brief.trim() : "";

  if (!characterBrief) {
    res.status(400).json({ error: "Describe the 3D brand character in one short line first." });
    return;
  }

  const out = await TOOLS.generate_slide_art({
    kind: "character_sheet",
    mode: "3d_mascot",
    brandName: brandName || "Brand",
    characterBrief,
    visualBrief: characterBrief,
  });

  if (!out.ok) {
    res.status(502).json({ error: `3D character sheet generation failed: ${out.error.message}` });
    return;
  }

  res.json({
    image_data_url: `data:image/png;base64,${out.pngBuffer.toString("base64")}`,
    mocked: out.mocked,
  });
});

/**
 * Compiles 1 or more brand templates from a Design Direction and renders their
 * slide-type previews. The brand of the request, or the brand with the typed
 * name, gets the new styles. With neither, the compile makes a new brand.
 */
directionApi.post("/compile", async (req, res) => {
  try {
    const typed = parseBrandDirectionInput(req.body);
    const brandIdRaw = (req.body as { brand_id?: unknown }).brand_id;
    const brandId = brandIdRaw === undefined ? null : readBrandId(brandIdRaw);
    const brandName = directionBrandName(typed.brandName, brandId);
    // Parse again with the name of the brand, so that the slugs and the default handle come from it.
    const input =
      brandName === typed.brandName ? typed : parseBrandDirectionInput({ ...(req.body as object), brand_name: brandName });

    // If the user picked 3D mascot mode with a character brief and hasn't generated
    // a character sheet yet, generate one automatically so the template ships complete.
    if (
      input.editions.includes("3d_flyer") &&
      input.visualMode === "3d_mascot" &&
      input.characterBrief &&
      !input.characterSheetBase64
    ) {
      const sheet = await TOOLS.generate_slide_art({
        kind: "character_sheet",
        mode: "3d_mascot",
        brandName: input.brandName,
        characterBrief: input.characterBrief,
        visualBrief: input.characterBrief,
      });
      if (sheet.ok) {
        input.characterSheetBase64 = sheet.pngBuffer.toString("base64");
      }
    }

    const bundles = writeDirectionTemplates(input);
    syncTemplates();
    const sheet = bundles.find((b) => b.characterSheetBuffer)?.characterSheetBuffer ?? null;
    const brand = saveDirectionBrand(input, sheet);

    const created: Array<{ id: number; slug: string; name: string; group: string | null; edition: string }> = [];
    for (const bundle of bundles) {
      const record = getTemplateBySlug(bundle.slug);
      if (!record) continue;
      await refreshThumbnail(record);
      created.push({
        id: record.id,
        slug: record.slug,
        name: record.name,
        group: record.slot_schema.group ?? null,
        edition: bundle.edition,
      });
    }

    res.status(201).json({
      ok: true,
      brand_id: brand.id,
      brand_name: brand.name,
      templates: created,
    });
  } catch (err) {
    if (err instanceof BrandError) {
      sendBrandError(res, err);
      return;
    }
    const status = err instanceof DirectionInputError ? 400 : 500;
    res.status(status).json({ error: (err as Error).message });
  }
});
