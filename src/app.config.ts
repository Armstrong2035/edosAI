/**
 * Application settings. This file is committed on purpose.
 *
 * These values change how the product behaves, so they belong in version
 * control. Git records each change, a reviewer sees it in a pull request, and
 * TypeScript checks it at build time.
 *
 * Secrets are NOT here. The two API keys come from the environment only, and
 * `.env` stays out of git.
 *
 * What shapes how the AI behaves (the models, the limits, the switches and the
 * prompts) is not here either. It is in `src/behaviour/`.
 *
 * Every value below is also the single source of the default. An environment
 * variable can override some of them for one run or for one deployment. See
 * `src/config.ts` for the merge, and `.env.example` for the common overrides.
 */

export interface AppConfig {
  /** DeepSeek. Produces slide content. Never produces layout. */
  content: {
    baseUrl: string;
  };

  render: {
    /** 1 renders at the template's own pixel size. 2 renders for retina. */
    deviceScaleFactor: number;
  };

  /** npm run match: compares an imported template with its original design. */
  match: {
    /**
     * The lowest SSIM score that passes, from 0 to 1. It applies to the whole
     * slide and to each slot box. 1 means identical.
     */
    threshold: number;
    /**
     * The lowest SSIM score that passes for one slot box. A small box of thin
     * text is sensitive to how the text is rasterized. The original design,
     * rendered here from its own HTML, scores 0.967 against its reference in
     * the 22px footer box of the God Protocol cover. A moved box scores far
     * lower, so this value still catches one.
     */
    slotThreshold: number;
  };

  pipeline: {
    port: number;
    /** Concurrent variant jobs. One job covers content, render, and zip. */
    jobConcurrency: number;
    /** Playwright pages held open. Raise this with the available memory. */
    renderConcurrency: number;
  };
}

export const appConfig: AppConfig = {
  content: {
    baseUrl: "https://api.deepseek.com",
  },
  render: {
    deviceScaleFactor: 1,
  },
  match: {
    threshold: 0.97,
    slotThreshold: 0.95,
  },
  pipeline: {
    port: 3000,
    jobConcurrency: 3,
    renderConcurrency: 3,
  },
};
