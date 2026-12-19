import express from "express";
import { directionBrandName, getBrandPhotoDataUri, saveDirectionBrand } from "../brands/service.js";
import { findBrandByName } from "../brands/store.js";
import { BrandError } from "../brands/types.js";
import { config, imagesEnabled } from "../config.js";
import { CREDIT_RATES } from "../credits/rates.js";
import { chargeCredits, InsufficientCreditsError, refundCharge } from "../credits/store.js";
import { getTemplateBySlug, setTemplateWorkspace } from "../db/repo.js";
import {
  listDirections,
  listUpcomingDirections,
  parseBrandDirectionInput,
  SURFACE_TEXTURES,
  writeDirectionTemplates,
} from "../directions/registry.js";
import { themePreviewUrls } from "../directions/previews.js";
import { DirectionInputError } from "../directions/types.js";
import { syncTemplates } from "../templates/registry.js";
import { TOOLS } from "../tools/registry.js";
import { refreshThumbnail } from "./bootstrap.js";
import { readBrandId, sendBrandError } from "./brandRoutes.js";
import { workspaceOf } from "./workspace.js";

export const directionApi = express.Router();

/** Lists available themes and any coming-soon themes, each with its sample slides. */
directionApi.get("/", (_req, res) => {
  res.json({
    directions: listDirections().map((direction) => ({ ...direction, previews: themePreviewUrls(direction) })),
    upcoming: listUpcomingDirections(),
    textures: SURFACE_TEXTURES,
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

  const ws = workspaceOf(res);
  let chargeId = 0;
  try {
    chargeId = chargeCredits(ws, {
      amount: CREDIT_RATES.slide_image,
      action: "slide_image",
      note: `3D mascot preview (${brandName || "Brand"})`,
    }).ledgerId;
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      res.status(402).json({ error: err.message, code: err.code, needed: err.needed, balance: err.balance });
      return;
    }
    throw err;
  }

  const out = await TOOLS.generate_slide_art({
    kind: "character_sheet",
    mode: "3d_mascot",
    brandName: brandName || "Brand",
    characterBrief,
    visualBrief: characterBrief,
  });

  if (!out.ok) {
    refundCharge(ws, chargeId, "Auto-refund: 3D mascot preview failed");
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
    const ws = workspaceOf(res);
    const typed = parseBrandDirectionInput(req.body);
    const body = (req.body ?? {}) as {
      brand_id?: unknown;
      cover_photo_id?: unknown;
      cover_photo_label?: unknown;
      tone_key?: unknown;
    };
    const brandIdRaw = body.brand_id;
    const brandId = brandIdRaw === undefined ? null : readBrandId(brandIdRaw);
    const brandName = directionBrandName(ws, typed.brandName, brandId);
    // Parse again with the name of the brand, so that the slugs and the default handle come from it.
    const input =
      brandName === typed.brandName ? typed : parseBrandDirectionInput({ ...(req.body as object), brand_name: brandName });

    // Resolve an existing brand photo by id when chosen from the brand's photo library.
    let usedStoredPhoto = false;
    const coverPhotoId = body.cover_photo_id !== undefined && body.cover_photo_id !== null ? Number(body.cover_photo_id) : null;
    if (coverPhotoId && Number.isInteger(coverPhotoId) && coverPhotoId > 0) {
      const targetBrandId = brandId ?? findBrandByName(ws, brandName)?.id ?? null;
      if (targetBrandId !== null) {
        const photoUri = getBrandPhotoDataUri(ws, targetBrandId, coverPhotoId);
        if (photoUri) {
          input.coverPhotoDataUri = photoUri;
          usedStoredPhoto = true;
        }
      }
    }

    // If the user picked 3D mascot mode with a character brief and hasn't generated
    // a character sheet yet, generate one automatically so the template ships complete.
    if (
      input.editions.includes("3d_flyer") &&
      input.visualMode === "3d_mascot" &&
      input.characterBrief &&
      !input.characterSheetBase64
    ) {
      const sheetCharge = chargeCredits(ws, {
        amount: CREDIT_RATES.slide_image,
        action: "slide_image",
        note: `3D mascot sheet (${input.brandName})`,
      });
      const sheet = await TOOLS.generate_slide_art({
        kind: "character_sheet",
        mode: "3d_mascot",
        brandName: input.brandName,
        characterBrief: input.characterBrief,
        visualBrief: input.characterBrief,
      });
      if (sheet.ok) {
        input.characterSheetBase64 = sheet.pngBuffer.toString("base64");
      } else {
        refundCharge(ws, sheetCharge.ledgerId, "Auto-refund: 3D mascot sheet failed");
      }
    }

    const bundles = writeDirectionTemplates(input, {
      slugTaken: (slug) => getTemplateBySlug(slug) !== null,
    });
    syncTemplates();
    // A new folder syncs with no workspace. The styles go to the workspace that compiled them.
    for (const bundle of bundles) setTemplateWorkspace(bundle.slug, ws);
    const sheet = bundles.find((b) => b.characterSheetBuffer)?.characterSheetBuffer ?? null;
    const brand = saveDirectionBrand(ws, input, sheet, {
      saveUploadedCoverPhoto: Boolean(input.coverPhotoDataUri) && !usedStoredPhoto,
      coverPhotoLabel: typeof body.cover_photo_label === "string" ? body.cover_photo_label : undefined,
      toneKey: body.tone_key,
    });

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
    if (err instanceof InsufficientCreditsError) {
      res.status(402).json({ error: err.message, code: err.code, needed: err.needed, balance: err.balance });
      return;
    }
    if (err instanceof BrandError) {
      sendBrandError(res, err);
      return;
    }
    const status = err instanceof DirectionInputError ? 400 : 500;
    res.status(status).json({ error: (err as Error).message });
  }
});
