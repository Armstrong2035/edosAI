import express from "express";
import { boardCards, canMarkPosted, carouselCard } from "../board/board.js";
import { getRun, setRunPosted } from "../db/repo.js";
import { ownedRun, workspaceOf } from "./workspace.js";

/**
 * The board of My Carousels (`/api/board`). The server sets the column of
 * each card, so that the browser and the server use the same rule.
 */
export const boardApi = express.Router();

boardApi.get("/", (_req, res) => {
  res.json({ cards: boardCards(workspaceOf(res)) });
});

/** Marks a carousel as posted, or moves it back to "Ready to post": { posted: boolean }. */
boardApi.post("/runs/:id/posted", (req, res) => {
  const run = ownedRun(res, Number(req.params.id));
  if (!run) return;
  const posted = (req.body as { posted?: unknown }).posted;
  if (typeof posted !== "boolean") {
    res.status(400).json({ error: "posted must be true or false" });
    return;
  }
  if (posted && !canMarkPosted(run)) {
    res.status(409).json({ error: "only a carousel with a ready version can be marked as posted" });
    return;
  }
  setRunPosted(run.id, posted);
  res.json(carouselCard(getRun(run.id)!));
});
