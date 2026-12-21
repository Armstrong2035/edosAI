import { isTyped } from "./inject.js";
import type { SlideContent, SlotSchema } from "../types.js";

/**
 * The cards of a list cover. A list cover shows the art of the slides that
 * follow it on small cards, so it needs no art of its own (an idea from the
 * Revibe creator's "10 cities" cover).
 *
 * The cards are image slots with `collage: true`. This module fills them from
 * the later slides each time the cover or one of those slides changes. The art
 * fills the cards from the middle out, so that the cards that show always sit
 * in a symmetric arc, and the template hides each empty card.
 */

/** The collage slots of a slide type, in the order of the template. */
export function collageSlots(schema: SlotSchema, slideType: string | undefined): string[] {
  if (!isTyped(schema) || !slideType) return [];
  const slots = schema.slide_types![slideType]?.slots ?? [];
  return slots.filter((name) => schema.slots[name]?.collage === true);
}

/**
 * The positions (from 0) of the cards that show, when `filled` of `slotCount`
 * cards have art. An odd count takes the middle card. An even count leaves the
 * middle card out, so that each card has a partner on the other side.
 */
export function centredPositions(slotCount: number, filled: number): number[] {
  const centre = (slotCount - 1) / 2;
  const byDistance = [...Array(slotCount).keys()].sort(
    (a, b) => Math.abs(a - centre) - Math.abs(b - centre) || a - b,
  );
  const pool = filled % 2 === 0 && Number.isInteger(centre) ? byDistance.filter((p) => p !== centre) : byDistance;
  return pool.slice(0, filled).sort((a, b) => a - b);
}

/** The art of one later slide: the brief (or shape id) and the stored file, when there is one. */
interface SlideArt {
  brief: string;
  media: string | null;
}

/** The first image slot of a slide that has art, or null for a slide with no art. */
function artOf(schema: SlotSchema, slide: SlideContent): SlideArt | null {
  const type = typeof slide.type === "string" ? slide.type : undefined;
  const names = isTyped(schema) ? (type ? schema.slide_types![type]?.slots ?? [] : []) : Object.keys(schema.slots);
  for (const name of names) {
    const def = schema.slots[name];
    if (def?.type !== "image" || def.collage) continue;
    const brief = typeof slide[name] === "string" ? (slide[name] as string).trim() : "";
    if (!brief) continue;
    const media = slide[`_media_${name}`];
    return { brief, media: typeof media === "string" && media ? media : null };
  }
  return null;
}

/**
 * The content of a cover with its cards filled from the slides after it, or
 * null when the cover has no collage slots. `cover` can be slide 1 or a cover
 * option. The other slides are read in their order, and only those with art count.
 */
export function withCollage(schema: SlotSchema, cover: SlideContent, slides: SlideContent[]): SlideContent | null {
  const cards = collageSlots(schema, typeof cover.type === "string" ? cover.type : undefined);
  if (cards.length === 0) return null;

  const sources = slides
    .filter((slide) => slide.slide_index > 1)
    .sort((a, b) => a.slide_index - b.slide_index)
    .map((slide) => artOf(schema, slide))
    .filter((art): art is SlideArt => art !== null)
    .slice(0, cards.length);

  const next: SlideContent = { ...cover };
  for (const name of cards) {
    delete next[name];
    delete next[`_media_${name}`];
  }
  centredPositions(cards.length, sources.length).forEach((position, i) => {
    const name = cards[position]!;
    const art = sources[i]!;
    next[name] = art.brief;
    if (art.media) next[`_media_${name}`] = art.media;
  });
  return next;
}

/** True when two versions of a cover show the same cards. */
export function sameCards(schema: SlotSchema, a: SlideContent, b: SlideContent): boolean {
  const cards = collageSlots(schema, typeof a.type === "string" ? a.type : undefined);
  return cards.every((name) => a[name] === b[name] && a[`_media_${name}`] === b[`_media_${name}`]);
}
