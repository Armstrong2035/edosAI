/**
 * Which model does which job, and how it reads or writes.
 *
 * Each setting has the name of its environment variable. src/config.ts lets
 * that variable override the value here for one run or one deployment.
 */

// The slide writer and the idea finder. DeepSeek handles long transcript splits
// (find_arcs / find_ideas / refine_idea). When OPENAI_API_KEY is set, slide
// copy (write_slides / rewrite_slot / write_cover_options) defaults to OpenAI for
// sharper, more natural writing, and falls back to DeepSeek when only
// DEEPSEEK_API_KEY is set.
export const DEEPSEEK_MODEL = "deepseek-chat";
export const SLIDE_WRITER_PROVIDER: "auto" | "openai" | "deepseek" = "auto";
// 2026-12-21: gpt-6.1-terra replaces gpt-5.4-mini. OpenAI describes Terra as the model
// for "clear, natural writing", and it costs a little more ($1 in, $5 out per 1M tokens,
// against $0.75 and $4.50).
export const SLIDE_WRITER_MODEL = "gpt-6.1-terra";

// Sampling temperature for each DeepSeek tool. Higher values spread the
// variants of one template further apart; lower values keep transcript splits
// and slot rewrites steady across runs, while staying above 0 so a retry after
// an unusable reply does not repeat the same fault.
export const FIND_IDEAS_TEMPERATURE = 0.2;
// Tested at 0 (npm run eval, 5 runs): the runs agreed no more (0.75 against
// 0.72) and F1 fell from 0.55 to 0.50. DeepSeek does not give the same reply
// at 0, so 0 has no gain here.
export const FIND_ARCS_TEMPERATURE = 0.2;
export const REFINE_IDEA_TEMPERATURE = 0.3;
export const WRITE_SLIDES_TEMPERATURE = 0.8;
export const REWRITE_SLOT_TEMPERATURE = 0.3;
// The cover options must differ from the cover and from each other, so a wide spread.
export const WRITE_COVER_OPTIONS_TEMPERATURE = 0.9;

// The carousel intelligence module: steady text-fallback deconstruction and
// analytical synthesis across outlier posts.
export const ANALYZE_CAROUSEL_TEXT_TEMPERATURE = 0.2;
export const WRITE_STUDY_TEMPERATURE = 0.4;
// The writing style of a report: rules with evidence, so a steady reply.
export const FIND_WRITING_STYLE_TEMPERATURE = 0.2;
// The research finder asks a yes-or-no question of each post. The same post must
// get the same answer, so the DeepSeek reply (slides or caption) stays near 0.
export const MATCH_POST_DEEPSEEK_TEMPERATURE = 0.1;

// The DeepSeek model that reads images. On 2026-12-31, deepseek-flash was the only
// DeepSeek model with image input. DEEPSEEK_MODEL stays on its own model.
export const DEEPSEEK_VISION_MODEL = "deepseek-flash";
// The model that reads the slides of a post for the research finder.
// 2026-12-31: the OpenAI account had no credits, so DeepSeek reads the slides.
// deepseek-flash judged 4 test posts (2 text recaps, 2 photo carousels) the same
// as gpt-5.4-mini.
export const MATCH_POST_VISION: "openai" | "deepseek" = "deepseek";
// False turns the reasoning of deepseek-flash off for match_post. On the 4 test
// posts, the reasoning used 200 to 1,300 extra tokens and gave the same answers.
// With it off, a reply used about 60 tokens.
export const MATCH_POST_THINKING = false;

// The layout checker, the carousel reader and the picture-style reader run on OpenAI.
export const VISION_MODEL = "gpt-5.4-mini";

// OpenAI's gpt-5 reasoning models reject a temperature parameter, so the
// default is null (do not send one). Set a number when VISION_MODEL is a
// non-reasoning model such as gpt-4o.
export const CHECK_SLIDE_TEMPERATURE: number | null = null;
export const ANALYZE_CAROUSEL_TEMPERATURE: number | null = null;
export const READ_PICTURE_STYLE_TEMPERATURE: number | null = null;
export const MATCH_POST_TEMPERATURE: number | null = null;

// How closely the layout checker looks at the image. "low" downsamples the
// image and hides a clipped character, which is one of the faults this pass
// exists to find. Use "high" unless cost forces it. No environment variable.
export const VISION_DETAIL: "auto" | "low" | "high" = "high";

// 3D cutout visuals and brand mascot sheets for image slots (OpenAI GPT Image).
export const IMAGE_MODEL = "gpt-image-2";
export const IMAGE_QUALITY: "low" | "medium" | "high" = "low";
// The full photos of Revibe Photo. A real-looking photo needs more detail than a cutout:
// at "low", faces and hands look wrong. Each photo costs about 4x a "low" cutout, so a
// Photo carousel has its own credit price (src/credits/rates.ts).
export const PHOTO_IMAGE_QUALITY: "low" | "medium" | "high" = "medium";
// Portrait, so that the photo fills a 4:5 slide with a small crop. No environment variable.
export const PHOTO_IMAGE_SIZE = "1024x1536" as const;
// The film stills of Cinematic (2026-12-22). One still fills a wide frame between two black bars,
// a full 4:5 slide or half of a split screen. A square frame loses the least in each of these
// crops, and it costs less than a portrait at the same quality. No environment variable.
export const FILM_STILL_IMAGE_SIZE = "1024x1024" as const;
