/**
 * Which model does which job, and how it reads or writes.
 *
 * Each setting has the name of its environment variable. src/config.ts lets
 * that variable override the value here for one run or one deployment.
 */

// The slide writer and the idea finder. DeepSeek produces slide content. It
// never produces layout.
export const DEEPSEEK_MODEL = "deepseek-chat";

// Higher values spread the variants of one template further apart.
export const DEEPSEEK_TEMPERATURE = 1.1;

// The layout checker. DeepSeek has no vision model, so this pass runs on OpenAI.
export const VISION_MODEL = "gpt-5.4-mini";

// How closely the layout checker looks at the image. "low" downsamples the
// image and hides a clipped character, which is one of the faults this pass
// exists to find. Use "high" unless cost forces it. No environment variable.
export const VISION_DETAIL: "auto" | "low" | "high" = "high";
