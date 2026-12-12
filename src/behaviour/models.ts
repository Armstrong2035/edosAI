/**
 * Which model does which job, and how it reads or writes.
 *
 * Each setting has the name of its environment variable. src/config.ts lets
 * that variable override the value here for one run or one deployment.
 */

// The slide writer and the idea finder. DeepSeek produces slide content. It
// never produces layout.
export const DEEPSEEK_MODEL = "deepseek-chat";

// Sampling temperature for each DeepSeek tool. Higher values spread the
// variants of one template further apart; lower values keep transcript splits
// and slot rewrites steady across runs, while staying above 0 so a retry after
// an unusable reply does not repeat the same fault.
export const FIND_IDEAS_TEMPERATURE = 0.2;
export const REFINE_IDEA_TEMPERATURE = 0.3;
export const WRITE_SLIDES_TEMPERATURE = 1.1;
export const REWRITE_SLOT_TEMPERATURE = 0.3;

// The layout checker. DeepSeek has no vision model, so this pass runs on OpenAI.
export const VISION_MODEL = "gpt-5.4-mini";

// OpenAI's gpt-5 reasoning models reject a temperature parameter, so the
// default is null (do not send one). Set a number when VISION_MODEL is a
// non-reasoning model such as gpt-4o.
export const CHECK_SLIDE_TEMPERATURE: number | null = null;

// How closely the layout checker looks at the image. "low" downsamples the
// image and hides a clipped character, which is one of the faults this pass
// exists to find. Use "high" unless cost forces it. No environment variable.
export const VISION_DETAIL: "auto" | "low" | "high" = "high";
