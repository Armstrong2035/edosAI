import type { ArtKind } from "../types.js";

/**
 * The writer's rules for the art briefs of a theme. Revibe Photo and Riso Zine both use the
 * photo rules, so this file holds them for both themes.
 */

/**
 * The writer's rule for variety across the art of one carousel. Without it, the art of a
 * carousel repeats one setting and one look of person (the Revibe creator had to ask for it by hand).
 */
export const ART_VARIETY_RULE =
  "Change the setting, the light and the main colour of the art from slide to slide (indoors and outdoors, city and country, day and night). " +
  "When the art shows people, show a range of skin tones, ages and genders across the carousel, unless the input text names who they are.";

/** What each kind of photo shows, for the writer. A photo has no diagram and no mascot. */
const PHOTO_KIND_NOTES: Record<Exclude<ArtKind, "mascot" | "diagram">, string> = {
  portrait: "the head and shoulders of a type of person or of a historical or biblical figure, never a living, real person",
  scene: "a real moment with one or two people, or a wide view of a place",
  symbol: "a still life of one real object that stands for the point",
};

/** The writer's rules for the brief of an AI photo. generate_slide_art reads the kind. */
export function photoArtGuidance(): string {
  const kinds = Object.entries(PHOTO_KIND_NOTES).map(([kind, note]) => `${kind} (${note})`);
  return (
    `Start with one kind, a colon, then a 1-sentence photo brief, for example "scene: a grandmother teaches a boy to knead dough in a sunlit kitchen". ` +
    `Kinds: ${kinds.join("; ")}. ` +
    "Use portrait or scene on slide 1, because a face or a moment stops the scroll. Never the same kind on two slides in a row. " +
    `${ART_VARIETY_RULE} ` +
    "Name real places, light and materials. Never ask for text, signs, logos or a collage in the photo."
  );
}
