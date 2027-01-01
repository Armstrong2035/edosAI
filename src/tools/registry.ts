import * as analyzeCarousel from "./analyze_carousel/tool.js";
import * as checkSlide from "./check_slide/tool.js";
import * as fetchYoutubeTranscript from "./fetch_youtube_transcript/tool.js";
import * as findArcs from "./find_arcs/tool.js";
import * as findIdeas from "./find_ideas/tool.js";
import * as findWritingStyle from "./find_writing_style/tool.js";
import * as generateSlideArt from "./generate_slide_art/tool.js";
import * as matchPost from "./match_post/tool.js";
import * as readPictureStyle from "./read_picture_style/tool.js";
import * as refineIdea from "./refine_idea/tool.js";
import * as rewriteSlot from "./rewrite_slot/tool.js";
import * as scanSocialCarousels from "./scan_social_carousels/tool.js";
import * as writeCoverOptions from "./write_cover_options/tool.js";
import * as writeCarouselStudy from "./write_carousel_study/tool.js";
import * as writeSlides from "./write_slides/tool.js";

/**
 * The tools, by name. The routes and the pipeline call a tool through this
 * list only. Each tool folder keeps the contract in src/tools/contract.ts.
 *
 * A tool never imports another tool. When two tools need the same code, it
 * goes into src/llm/ (the model layer) or another shared module.
 * tests/tool-boundaries.test.ts checks that every tool folder is in this list.
 */
export const TOOLS = {
  // From a link to a transcript.
  fetch_youtube_transcript: fetchYoutubeTranscript.run,
  // From a transcript to arcs. The app uses find_arcs for each new transcript.
  find_arcs: findArcs.run,
  // From a transcript to ideas. Only npm run eval uses it, as the baseline for find_arcs.
  find_ideas: findIdeas.run,
  // Refines one arc or one idea.
  refine_idea: refineIdea.run,
  // From an idea to the slides of one variant.
  write_slides: writeSlides.run,
  rewrite_slot: rewriteSlot.run,
  // Other covers for slide 1 of a finished variant.
  write_cover_options: writeCoverOptions.run,
  generate_slide_art: generateSlideArt.run,
  check_slide: checkSlide.run,
  // The look of a picture, for the style form.
  read_picture_style: readPictureStyle.run,
  // Cross-platform carousel intelligence and study synthesis.
  scan_social_carousels: scanSocialCarousels.run,
  analyze_carousel: analyzeCarousel.run,
  find_writing_style: findWritingStyle.run,
  write_carousel_study: writeCarouselStudy.run,
  // The research finder (npm run research): is one post what the research looks for?
  match_post: matchPost.run,
} as const;

export type ToolName = keyof typeof TOOLS;
