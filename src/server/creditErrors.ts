import type express from "express";
import { InsufficientCreditsError, PlanRequiredError, StandardLimitError } from "../credits/store.js";

/** Sends the 402 answer of a credit error. Returns false when the error is not a credit error. */
export function sendCreditError(res: express.Response, err: unknown): boolean {
  if (err instanceof InsufficientCreditsError) {
    res.status(402).json({ error: err.message, code: err.code, needed: err.needed, balance: err.balance });
    return true;
  }
  if (err instanceof StandardLimitError) {
    res.status(402).json({ error: err.message, code: err.code, used: err.used, limit: err.limit, plan: err.plan });
    return true;
  }
  if (err instanceof PlanRequiredError) {
    res.status(402).json({ error: err.message, code: err.code });
    return true;
  }
  return false;
}
