import type { CarouselDeconstruction, SocialPlatform, SocialPostKind } from "../../types.js";

/** Offline mock deconstruction for `analyze_carousel`. */
export function analyzeCarouselMock(input: {
  platform: SocialPlatform;
  kind: SocialPostKind;
  authorHandle: string;
  caption: string;
  totalSlides: number;
}): CarouselDeconstruction {
  const firstLine = input.caption.split("\n")[0]?.trim() || `Hook from @${input.authorHandle}`;
  const count = Math.max(1, Math.min(8, input.totalSlides));
  const slides = Array.from({ length: count }, (_, idx) => ({
    slide_index: idx + 1,
    role: idx === 0 ? "hook" : idx === count - 1 ? "cta" : "point",
    extracted_text: idx === 0 ? firstLine.slice(0, 100) : `Slide ${idx + 1} point supporting ${firstLine.slice(0, 48)}`,
    word_count: idx === 0 ? 8 : 22,
  }));

  return {
    visual_inspected: false,
    hook_text: firstLine.slice(0, 110),
    hook_mechanism: "Contrarian reframe that challenges a common assumption in under ten words.",
    narrative_arc: "Opens with a sharp distinction, unpacks one proof per middle slide, and closes with a save-worthy summary.",
    visual_style: "High-contrast serif headline over clean dark canvas with generous margin.",
    cta_mechanism: "Bookmark prompt inviting readers to revisit the distinction later.",
    why_it_performed: `Clear tension on slide 1 and tight pacing across ${count} frame(s) drove saves and shares on ${input.platform}.`,
    slides,
  };
}
