/** The numbers that bound a model step or a reply. */

// A DeepSeek call waits this many seconds for the reply. A call that raises the
// output cap expects a long reply, so it waits LONG_MODEL_CALL_SECONDS.
export const MODEL_CALL_SECONDS = 120;
export const LONG_MODEL_CALL_SECONDS = 300;

// Spec section 9: a reply that breaks the schema gets one more try. So a model
// step makes at most this many calls.
export const MODEL_ATTEMPTS = 2;

// The idea finder finds at most MAX_IDEAS ideas. The app uses the arc finder
// now, so only npm run eval calls the idea finder, as the baseline.
export const MAX_IDEAS = 10;

// The shortest and the longest transcript that the idea finder accepts, in characters.
export const MIN_SOURCE_CHARS = 200;
export const MAX_SOURCE_CHARS = 200_000;

// The output cap of the idea finder. A list of ideas is longer than the default.
export const IDEAS_MAX_OUTPUT_TOKENS = 4000;

// The longest title, summary and archetype reason of an idea, in characters.
// The idea prompt tells the model these numbers, and the code cuts a longer reply.
export const IDEA_TITLE_CHARS = 80;
export const IDEA_SUMMARY_CHARS = 200;
export const IDEA_REASON_CHARS = 160;

// An idea with no title gets the first words of its text, up to this many characters.
export const IDEA_FALLBACK_TITLE_CHARS = 60;

// The arc finder. The prompt gives no number of arcs, because the model takes a
// number as a target. MAX_ARCS only stops a reply that runs away.
export const MAX_ARCS = 40;

// The output cap of the arc finder. The reply holds a map of the whole
// transcript and every arc, so it is longer than a list of ideas.
export const ARCS_MAX_OUTPUT_TOKENS = 8000;

// The longest title, central idea and section label of the arc finder, in characters.
// The arc prompt tells the model these numbers, and the code cuts a longer reply.
export const ARC_TITLE_CHARS = 80;
export const ARC_IDEA_CHARS = 200;
export const SECTION_LABEL_CHARS = 60;

// The usual size of one arc, which the arc prompt tells the model. One arc
// carries one carousel. The reference arcs in evals/ are 250 to 1,300 words
// long, and the median is about 600 words (about 4 minutes of speech).
export const ARC_MIN_MINUTES = 2;
export const ARC_MAX_MINUTES = 6;
export const ARC_MIN_WORDS = 300;
export const ARC_MAX_WORDS = 900;

// A reply whose median arc is longer than this did not follow the size rule:
// the model cut the talk into big parts, not into arcs. The arc finder asks
// again, and it keeps the reply of the last attempt. In the first evals, the
// coarse replies had median arcs of 1,190 to 1,890 words, and the good
// replies 340 to 830.
export const MAX_MEDIAN_ARC_WORDS = 1100;

// An archetype with no description shows the model the start of its instruction,
// up to this many characters.
export const ARCHETYPE_EXCERPT_CHARS = 160;

// The output cap of the layout checker. The schema keeps the reply short.
export const VISION_MAX_OUTPUT_TOKENS = 600;

// The carousel intelligence module: bounds on scraped posts, visual slide
// inspection, and study synthesis replies.
export const INTEL_SLIDES_PER_POST = 6;
export const INTEL_TOP_OUTLIERS_DEFAULT = 6;
export const INTEL_TOP_OUTLIERS_MAX = 15;
export const INTEL_POSTS_PER_TARGET_DEFAULT = 15;
export const INTEL_POSTS_PER_TARGET_MAX = 50;
export const ANALYZE_CAROUSEL_MAX_OUTPUT_TOKENS = 1600;
export const STUDY_MAX_OUTPUT_TOKENS = 5000;
// The ceiling of one scan for one account or keyword. A study asks for at most
// INTEL_POSTS_PER_TARGET_MAX, but the research finder reads every post in a time
// range, and a busy account posts several times a day. Apify charges for each post.
export const SCAN_POSTS_PER_TARGET_MAX = 2000;

// The research finder (npm run research): it reads the posts of some accounts in
// a time range, and match_post decides which posts are what the researcher looks for.
export const FIND_MONTHS_DEFAULT = 12;
export const FIND_POSTS_PER_ACCOUNT_DEFAULT = 1000;
// match_post reads the first slides only. Slide 1 is often a title in a display face that
// the model misreads (a test on 2026-12-31 read "SERMON EXCERPT" as "S14? NO?"), so slides
// 2 and 3 show if the message is written on the slides.
export const MATCH_SLIDES_PER_POST = 3;
export const MATCH_CAPTION_CHARS = 1500;
// The vision model is a reasoning model, so this cap includes its reasoning.
export const MATCH_POST_MAX_OUTPUT_TOKENS = 1200;
// The match_post calls that run at the same time.
export const MATCH_POST_CONCURRENCY = 4;

// The marks of slide text that goes beyond the input text
// (src/llm/additions.ts). A note of the writer is cut to this
// many characters.
export const ADDITION_NOTE_CHARS = 160;
// A quotation counts as found in the input text when this share of its
// four-word runs is in the input text. A paraphrase shares fewer of them.
export const MIN_QUOTE_MATCH = 0.6;

// The writing style of a Research report (find_writing_style). A rule must
// come from the top posts of at least MIN_STYLE_CREATORS creators, so that the
// habit of one creator does not become a rule.
export const MIN_STYLE_CREATORS = 2;
export const MIN_STYLE_POSTS = 3;
export const MAX_STYLE_RULES = 8;
export const STYLE_RULE_CHARS = 200;
// A rule that repeats this many words in a row from a post copies that post,
// so it is dropped. The writer gets patterns, not the sentences of others.
export const STYLE_COPY_WORDS = 6;
export const WRITING_STYLE_MAX_OUTPUT_TOKENS = 2000;
// The longest writing style that a brand keeps. The slide writer reads all of it.
export const MAX_WRITING_STYLE_CHARS = 2000;

// The longest "feel" line of a run: one sentence that says how the carousel must feel.
// The slide writer and the slide art read it.
export const MAX_FEEL_CHARS = 160;

// The number of other covers that write_cover_options writes for slide 1 of a finished carousel.
// Each one takes its own angle (see src/behaviour/prompts/covers.ts).
export const COVER_OPTION_COUNT = 3;

// The picture of read_picture_style. The browser makes it a PNG with its long side at most
// PICTURE_MAX_SIDE pixels, so the request stays small, and the server refuses a larger file.
export const PICTURE_MAX_SIDE = 256;
export const MAX_PICTURE_BYTES = 1024 * 1024;
// The colours that the picture reader takes from a picture, for the five grounds of a style.
export const PICTURE_COLOR_COUNT = 5;
// The longest note of the picture reader. The style form shows it.
export const PICTURE_NOTE_CHARS = 200;

// The answers of the MCP server (src/mcp/). An outside assistant reads them, so a long
// list or many images would fill its context.
// list_talks gives at most this many talks, and each column of get_board at most this many items.
export const MCP_LIST_ITEMS = 20;
// show_slides gives at most this many images, and at most this many bytes of images in total.
// A slide over the rest of the budget is left out, and the answer says so.
export const MCP_SLIDE_IMAGES = 12;
export const MCP_IMAGE_BYTES = 6 * 1024 * 1024;
