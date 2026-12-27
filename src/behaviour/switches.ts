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

// The try on the landing page: a visitor with no account pastes a YouTube link, and the
// arc finder finds the ideas of the talk. false closes the try, and the landing page
// sends the visitor to "Create account" with the link. The daily limits are in src/app.config.ts.
export const ENABLE_TRY = true;
