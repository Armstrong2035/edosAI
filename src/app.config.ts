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

  /** YouTube transcript connector. Both backends return the same segments. */
  youtube: {
    /**
     * "library" fetches captions with the youtube-transcript package.
     * "apify" fetches them with the karamelo Apify actor, which uses proxy
     * IPs. Use apify when YouTube blocks this machine or a cloud server.
     */
    captionsBackend: "library" | "apify";
    /**
     * When YouTube answers 429, the library backend waits this many seconds
     * and tries again, once for each wait. These are the waits of the poysis
     * connector.
     */
    retryWaitSeconds: number[];
    /** The apify backend waits this many seconds for the actor run. */
    apifyTimeoutSeconds: number;
  };

  /** Cross-platform carousel intelligence scanner (Apify actors + image cache). */
  intel: {
    tiktokActor: string;
    instagramActor: string;
    youtubeCommunityActor: string;
    youtubeActor: string;
    apifyTimeoutSeconds: number;
    imageTimeoutSeconds: number;
    maxImageBytes: number;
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
  youtube: {
    captionsBackend: "library",
    retryWaitSeconds: [30, 60, 120],
    apifyTimeoutSeconds: 300,
  },
  intel: {
    tiktokActor: "clockworks~tiktok-scraper",
    instagramActor: "apify~instagram-scraper",
    youtubeCommunityActor: "parsebird~youtube-community-posts-scraper",
    youtubeActor: "streamers~youtube-scraper",
    apifyTimeoutSeconds: 300,
    imageTimeoutSeconds: 20,
    maxImageBytes: 12 * 1024 * 1024,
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
