import express from "express";
import { cleanWritingStyle, parseBrandInput } from "../brands/input.js";
import { brandView, createBrand, editBrand, listBrands, moveStyle, removeBrand, setWritingStyle } from "../brands/service.js";
import { BrandError, type BrandErrorCode } from "../brands/types.js";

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
  res.json({ brands: listBrands() });
});

brandApi.post("/", (req, res) => {
  try {
    res.status(201).json(createBrand(parseBrandInput(req.body)));
  } catch (err) {
    sendBrandError(res, err);
  }
});

brandApi.put("/:id", (req, res) => {
  try {
    res.json(editBrand(brandIdFrom(req.params.id), parseBrandInput(req.body)));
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
    const id = brandIdFrom(req.params.id);
    const text = cleanWritingStyle((req.body ?? {}).writing_style);
    res.json(setWritingStyle(id, text, brandView(id).writing_style_source));
  } catch (err) {
    sendBrandError(res, err);
  }
});

/** Deletes a brand. Its styles stay, with no brand. */
brandApi.delete("/:id", (req, res) => {
  try {
    removeBrand(brandIdFrom(req.params.id));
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
    moveStyle(req.params.slug, readBrandId(body.brand_id));
    res.json({ brands: listBrands() });
  } catch (err) {
    sendBrandError(res, err);
  }
});
