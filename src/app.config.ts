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
 * Every value below is also the single source of the default. An environment
 * variable can override any of them for one run or for one deployment. See
 * `src/config.ts` for the merge, and `.env.example` for the common overrides.
 */

export interface AppConfig {
  /** DeepSeek. Produces slide content. Never produces layout. */
  content: {
    baseUrl: string;
    model: string;
    /** Higher values spread the variants of one template further apart. */
    temperature: number;
  };

  /** OpenAI. Sampled layout judgment. DeepSeek has no vision model. */
  vision: {
    model: string;
    /** The fraction of rendered slides to check. 0 turns the pass off. */
    sampleRate: number;
    /**
     * "low" downsamples the image and hides a clipped character, which is one
     * of the faults this pass exists to find. Use "high" unless cost forces it.
     */
    detail: "auto" | "low" | "high";
    /** A cap on the reply. The schema keeps the reply short. */
    maxOutputTokens: number;
  };

  render: {
    /** 1 renders at the template's own pixel size. 2 renders for retina. */
    deviceScaleFactor: number;
    /** Rewrite a slot that overflows, once, before the variant fails. */
    enableRetry: boolean;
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
    model: "deepseek-chat",
    temperature: 1.1,
  },
  vision: {
    model: "gpt-5.4-mini",
    sampleRate: 0,
    detail: "high",
    maxOutputTokens: 600,
  },
  render: {
    deviceScaleFactor: 1,
    enableRetry: true,
  },
  pipeline: {
    port: 3000,
    jobConcurrency: 3,
    renderConcurrency: 3,
  },
};
