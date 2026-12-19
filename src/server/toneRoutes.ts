import express from "express";
import {
  DEFAULT_TONE_ID,
  PRESET_TONES,
  TONE_READING_LEVELS,
  TONE_RHYTHMS,
  TONE_TRAITS,
} from "../behaviour/tones.js";
import {
  createCustomTone,
  deleteCustomTone,
  listCustomTones,
  parseCustomToneInput,
  updateCustomTone,
} from "../tones/store.js";
import { ToneError, type ToneErrorCode } from "../tones/types.js";
import { workspaceOf } from "./workspace.js";

export const toneApi = express.Router();

const TONE_STATUS: Record<ToneErrorCode, number> = { invalid: 400, not_found: 404, conflict: 409 };

function sendToneError(res: express.Response, err: unknown): void {
  if (err instanceof ToneError) {
    res.status(TONE_STATUS[err.code]).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: `The tone was not saved. ${(err as Error).message}` });
}

function idFrom(raw: unknown): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw new ToneError("invalid", "A tone id must be a whole number.");
  return id;
}

/** Returns built-in preset tones, custom tones of this workspace, and builder options. */
toneApi.get("/", (_req, res) => {
  res.json({
    defaultToneId: DEFAULT_TONE_ID,
    presets: PRESET_TONES.map((p) => ({
      id: p.id,
      key: p.id,
      name: p.name,
      tagline: p.tagline,
      bestFor: p.bestFor,
      sampleLine: p.sampleLine,
      reading_level: p.readingLevel,
      rhythm: p.rhythm,
      traits: p.traits,
      rules: p.rules,
      beforeAfter: p.beforeAfter,
    })),
    custom: listCustomTones(workspaceOf(res)),
    options: {
      readingLevels: TONE_READING_LEVELS.map(({ id, label, hint }) => ({ id, label, hint })),
      rhythms: TONE_RHYTHMS.map(({ id, label, hint }) => ({ id, label, hint })),
      traits: TONE_TRAITS.map(({ id, label, hint }) => ({ id, label, hint })),
    },
  });
});

toneApi.post("/", (req, res) => {
  try {
    const created = createCustomTone(workspaceOf(res), parseCustomToneInput(req.body));
    res.status(201).json(created);
  } catch (err) {
    sendToneError(res, err);
  }
});

toneApi.put("/:id", (req, res) => {
  try {
    const updated = updateCustomTone(workspaceOf(res), idFrom(req.params.id), parseCustomToneInput(req.body));
    res.json(updated);
  } catch (err) {
    sendToneError(res, err);
  }
});

toneApi.delete("/:id", (req, res) => {
  try {
    deleteCustomTone(workspaceOf(res), idFrom(req.params.id));
    res.status(204).end();
  } catch (err) {
    sendToneError(res, err);
  }
});
