import * as checkSlide from "./check_slide/tool.js";
import * as fetchYoutubeTranscript from "./fetch_youtube_transcript/tool.js";
import * as findIdeas from "./find_ideas/tool.js";
import * as refineIdea from "./refine_idea/tool.js";
import * as rewriteSlot from "./rewrite_slot/tool.js";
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
  // From a transcript to ideas.
  find_ideas: findIdeas.run,
  refine_idea: refineIdea.run,
  // From an idea to the slides of one variant.
  write_slides: writeSlides.run,
  rewrite_slot: rewriteSlot.run,
  check_slide: checkSlide.run,
} as const;

export type ToolName = keyof typeof TOOLS;
