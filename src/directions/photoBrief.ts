import type { ArtKind } from "../types.js";

/**
 * The writer's rules for the art briefs of a theme. Revibe Photo, Riso Zine, Scrapbook and
 * Archive use the photo rules, so this file holds them for the four themes.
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

/**
 * The writer's rules for an old photo. The art tool gives an old photo the clothes, the places
 * and the print of the year in its brief, so each brief names a year. The image model draws
 * each brief on its own, so a person looks the same in two photos only with the same words.
 */
const DATED_PHOTO_RULE =
  "Give each photo the year of its moment. When two or more photos show one person at different times, describe the person in the same words in each brief (skin tone, face and hair colour), and give their age in that year.";

/**
 * The writer's rules for the brief of an AI photo. generate_slide_art reads the kind. A dated
 * brief starts with the year of the photo, for the old photos of Archive.
 */
export function photoArtGuidance(options: { dated?: boolean } = {}): string {
  const kinds = Object.entries(PHOTO_KIND_NOTES).map(([kind, note]) => `${kind} (${note})`);
  const opening = options.dated
    ? `Start with one kind, a colon, then a 1-sentence photo brief that starts with the year of the photo, for example "scene: 1974, a grandmother teaches a boy to knead dough at a kitchen table". `
    : `Start with one kind, a colon, then a 1-sentence photo brief, for example "scene: a grandmother teaches a boy to knead dough in a sunlit kitchen". `;
  return (
    opening +
    `Kinds: ${kinds.join("; ")}. ` +
    "Use portrait or scene on slide 1, because a face or a moment stops the scroll. Never the same kind on two slides in a row. " +
    `${ART_VARIETY_RULE} ` +
    (options.dated ? `${DATED_PHOTO_RULE} ` : "") +
    "Name real places, light and materials. Never ask for text, signs, logos or a collage in the photo."
  );
}
