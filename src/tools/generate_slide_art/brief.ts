import { ART_KINDS, isPhotoArtMode, type ArtKind, type ArtMode } from "../../types.js";

/** The art brief of one slide, split into its kind and the subject that the image shows. */
export interface ArtBrief {
  kind: ArtKind;
  subject: string;
}

const KIND_LABEL = new RegExp(`^\\s*(${ART_KINDS.join("|")})\\s*:\\s*`, "i");

/**
 * Reads the kind label at the start of an art brief ("portrait: a tired farmer at dawn").
 *
 * A brief with no label gets the kind that the style used before the mix of kinds: the mascot
 * in a style with a mascot, else a symbol. A person can edit a brief by hand, so a missing or
 * unknown label is normal. "mascot" in a style with no mascot becomes a symbol, because there
 * is no character to draw.
 */
export function readArtBrief(brief: string, mode: ArtMode, characterBrief: string | undefined): ArtBrief {
  const hasMascot = mode === "3d_mascot" && !!characterBrief?.trim();
  const fallback: ArtKind = hasMascot ? "mascot" : "symbol";
  const match = KIND_LABEL.exec(brief);
  const label = ART_KINDS.find((kind) => kind === match?.[1]?.toLowerCase());
  if (!match || !label) return { kind: fallback, subject: brief.trim() };

  // A photo or a film still has no drawn diagram, so a diagram brief becomes a still life.
  const drawable = (label === "mascot" && !hasMascot) || (label === "diagram" && isPhotoArtMode(mode));
  const kind: ArtKind = drawable ? "symbol" : label;
  return { kind, subject: brief.slice(match[0].length).trim() };
}
