import type { ArtKind } from "../types.js";

/**
 * The writer's rules for the art of a story theme: a theme where the pictures of one carousel
 * tell one story with one lead character, such as Cinematic and Comic Strip.
 *
 * A story has no mascot and no diagram, so a brief starts with one of three shot kinds. The
 * image model draws each brief on its own, so the lead looks the same in each picture only when
 * the writer describes the lead in the same words each time.
 */

/** The shot kinds of a story theme. generate_slide_art reads the kind at the start of a brief. */
export type StoryShotKind = Extract<ArtKind, "scene" | "portrait" | "symbol">;

export function storyArtGuidance(params: {
  /** How a brief starts, with one example brief. */
  opening: string;
  /** What each shot kind shows, in the words of the medium. */
  shotNotes: Record<StoryShotKind, string>;
  /** One rule of the medium for the change from picture to picture. */
  pacing: string;
  /** What the picture must not hold, because the template draws it. */
  noText: string;
}): string {
  const kinds = Object.entries(params.shotNotes).map(([kind, note]) => `${kind} (${note})`);
  return (
    `${params.opening} ` +
    `Kinds: ${kinds.join("; ")}. ` +
    "Tell one story with one lead character. Describe the lead in the same words in every brief that shows them: age, hair and one piece of clothing. " +
    `Use scene or portrait on slide 1, because a face or a moment stops the scroll. Never the same kind on two slides in a row. ${params.pacing} ` +
    "When the input text does not say who the lead is, choose any age, gender and skin tone. " +
    params.noText
  );
}
