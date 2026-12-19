import type express from "express";
import { getRun, getVariant } from "../db/repo.js";
import type { CarouselVariant, GenerationRun } from "../types.js";

/**
 * The workspace of a request. The sign-in check (src/server/auth.ts) puts it
 * on res.locals before each API route runs.
 */
export function workspaceOf(res: express.Response): number {
  const id: unknown = res.locals.workspaceId;
  if (typeof id !== "number") throw new Error("The request has no workspace, so the sign-in check did not run before this route.");
  return id;
}

/** Attaches a fixed workspace id to `res.locals` when mounting a route router directly in tests. */
export function withWorkspace(workspaceId: number): express.RequestHandler {
  return (_req, res, next) => {
    res.locals.workspaceId = workspaceId;
    next();
  };
}

/**
 * The row when it belongs to the workspace of the request. Otherwise it sends
 * a 404 and returns null. A row of another workspace gets the same answer as a
 * row that does not exist, so a request cannot learn which ids are in use.
 */
export function owned<T extends { workspace_id: number | null }>(
  res: express.Response,
  row: T | null | undefined,
  what: string,
): T | null {
  if (row && row.workspace_id === workspaceOf(res)) return row;
  res.status(404).json({ error: `${what} not found` });
  return null;
}

/** A run of the workspace, or a 404. */
export function ownedRun(res: express.Response, id: number): GenerationRun | null {
  return owned(res, getRun(id), "carousels");
}

/** A version whose run is in the workspace, or a 404. */
export function ownedVariant(res: express.Response, id: number): CarouselVariant | null {
  const variant = getVariant(id);
  const run = variant ? getRun(variant.run_id) : null;
  if (variant && run && run.workspace_id === workspaceOf(res)) return variant;
  res.status(404).json({ error: "version not found" });
  return null;
}
