import express from "express";
import { cleanWritingStyle, parseBrandInput } from "../brands/input.js";
import {
  addBrandPhoto,
  brandView,
  createBrand,
  deleteBrandPhoto,
  editBrand,
  listBrands,
  moveStyle,
  removeBrand,
  setWritingStyle,
} from "../brands/service.js";
import { BrandError, type BrandErrorCode } from "../brands/types.js";
import { workspaceOf } from "./workspace.js";

export const brandApi = express.Router();

const BRAND_STATUS: Record<BrandErrorCode, number> = { invalid: 400, not_found: 404, conflict: 409 };

/** Sends a brand error with its status. Any other error is a server failure. */
export function sendBrandError(res: express.Response, err: unknown): void {
  if (err instanceof BrandError) {
    res.status(BRAND_STATUS[err.code]).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: `The brand was not saved. ${(err as Error).message}` });
}

function brandIdFrom(raw: unknown): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw new BrandError("invalid", "A brand id must be a whole number.");
  return id;
}

/** The brand_id of a body: a brand id, or null for no brand. */
export function readBrandId(raw: unknown): number | null {
  return raw === null ? null : brandIdFrom(raw);
}

brandApi.get("/", (_req, res) => {
  res.json({ brands: listBrands(workspaceOf(res)) });
});

brandApi.post("/", (req, res) => {
  try {
    res.status(201).json(createBrand(workspaceOf(res), parseBrandInput(req.body)));
  } catch (err) {
    sendBrandError(res, err);
  }
});

brandApi.put("/:id", (req, res) => {
  try {
    res.json(editBrand(workspaceOf(res), brandIdFrom(req.params.id), parseBrandInput(req.body)));
  } catch (err) {
    sendBrandError(res, err);
  }
});

/**
 * Changes the writing style of a brand by hand. The text keeps its source, so
 * that the Brands screen still shows which report it started from.
 */
brandApi.put("/:id/writing-style", (req, res) => {
  try {
    const ws = workspaceOf(res);
    const id = brandIdFrom(req.params.id);
    const body = (req.body ?? {}) as { writing_style?: unknown; tone_key?: unknown };
    const existing = brandView(ws, id);
    const text = body.writing_style === undefined ? existing.writing_style : cleanWritingStyle(body.writing_style);
    res.json(setWritingStyle(ws, id, text, existing.writing_style_source, body.tone_key));
  } catch (err) {
    sendBrandError(res, err);
  }
});

/** Uploads one reusable speaker / brand photo (PNG, JPG or WEBP). */
brandApi.post("/:id/photos", (req, res) => {
  try {
    const ws = workspaceOf(res);
    const id = brandIdFrom(req.params.id);
    const body = (req.body ?? {}) as { image_data_url?: unknown; label?: unknown };
    res.status(201).json(addBrandPhoto(ws, id, { dataUrl: body.image_data_url, label: body.label }));
  } catch (err) {
    sendBrandError(res, err);
  }
});

/** Removes one photo from a brand's library. */
brandApi.delete("/:id/photos/:assetId", (req, res) => {
  try {
    const ws = workspaceOf(res);
    const id = brandIdFrom(req.params.id);
    const assetId = brandIdFrom(req.params.assetId);
    res.json(deleteBrandPhoto(ws, id, assetId));
  } catch (err) {
    sendBrandError(res, err);
  }
});

/** Deletes a brand. Its styles stay, with no brand. */
brandApi.delete("/:id", (req, res) => {
  try {
    removeBrand(workspaceOf(res), brandIdFrom(req.params.id));
    res.status(204).end();
  } catch (err) {
    sendBrandError(res, err);
  }
});

/** Puts a style in a brand. A brand_id of null takes the style out of its brand. */
brandApi.put("/styles/:slug", (req, res) => {
  try {
    const body = (req.body ?? {}) as { brand_id?: unknown };
    if (body.brand_id === undefined) throw new BrandError("invalid", "Send brand_id: a brand id, or null for no brand.");
    const ws = workspaceOf(res);
    moveStyle(ws, req.params.slug, readBrandId(body.brand_id));
    res.json({ brands: listBrands(ws) });
  } catch (err) {
    sendBrandError(res, err);
  }
});
