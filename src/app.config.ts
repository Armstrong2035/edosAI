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
     * and tries again, once for each wait. It skips a wait that ends after
     * fetchLimitSeconds, and it gives the 429 at once.
     */
    retryWaitSeconds: number[];
    /**
     * The library backend asks for the captions in this language first. A video with
     * no captions in it gives its first captions. The first captions of a talk with
     * many translations can be in any language: for a TED talk, they are Afrikaans.
     */
    captionLanguage: string;
    /**
     * One transcript fetch stops after this many seconds, with all its retries, on
     * both backends. Cloudflare ends a request to the app after 100 seconds (error
     * 524), and then the person sees no reason for the failure. The try on the
     * landing page calls a model in the same request, so the limit keeps time free.
     */
    fetchLimitSeconds: number;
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

  /**
   * The try on the landing page. A visitor with no account finds the ideas of a YouTube
   * talk. Each new video costs one call of the arc finder, so the try has daily limits.
   * The switch ENABLE_TRY in src/behaviour/switches.ts closes it.
   */
  tryIt: {
    /** The tries of one visitor in 24 hours. One visitor is one IP address. */
    perVisitorPerDay: number;
    /**
     * The calls of the arc finder for all visitors in 24 hours. A video that a visitor
     * tried before uses the ideas of that try, with no new call, so it does not count.
     * At the limit, the landing page sends the visitor to "Create account" with the link.
     */
    modelCallsPerDay: number;
    /** A try that is older than this many days is deleted, claimed or not. */
    keepDays: number;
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
    retryWaitSeconds: [10, 20],
    captionLanguage: "en",
    fetchLimitSeconds: 60,
  },
  intel: {
    tiktokActor: "clockworks~tiktok-scraper",
    instagramActor: "apify~instagram-scraper",
    youtubeCommunityActor: "parsebird~youtube-community-posts-scraper",
    youtubeActor: "streamers~youtube-scraper",
    // The longest wait for one actor run. A run that is not done by then stops, and the scan keeps
    // the posts that it read. The research finder reads up to a year of posts from an account.
    apifyTimeoutSeconds: 1200,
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
  tryIt: {
    perVisitorPerDay: 3,
    modelCallsPerDay: 100,
    keepDays: 7,
  },
  pipeline: {
    port: 3000,
    jobConcurrency: 3,
    renderConcurrency: 3,
  },
};
