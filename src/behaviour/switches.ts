/**
 * The settings that turn a model step on or off.
 *
 * Each setting has the name of its environment variable. src/config.ts lets
 * that variable override the value here for one run or one deployment.
 */

// The fraction of rendered slides that the layout checker reads, from 0 to 1.
// 0 turns the pass off. The pass also needs OPENAI_API_KEY.
export const VISION_SAMPLE_RATE = 0;

// Rewrite a slot that overflows, once, before the variant fails.
export const ENABLE_RETRY = true;

// Research: the scans of social posts and the model steps that study them.
// false locks the Research screen, and /api/intel refuses each request.
// The scans use Apify credits, so Research stays locked until it is ready for users.
export const ENABLE_RESEARCH = false;
