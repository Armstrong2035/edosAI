/**
 * The fonts of the wake page. The app is asleep when the page shows, so the Worker gets the fonts from
 * the landing page, which never sleeps (site/buildSite.ts copies public/fonts/ to it). The page asks
 * for them at its own address, under WAKE_FONTS_PATH, so the browser needs no CORS answer.
 */
export const WAKE_FONTS_PATH = "/_wake/fonts/";

export const WAKE_FONTS = {
  display: "space-grotesk-latin-wght-normal.woff2",
  body: "inter-latin-wght-normal.woff2",
} as const;

const FONT_FILES: ReadonlySet<string> = new Set(Object.values(WAKE_FONTS));

/** The file name of a wake font in this path, or null. The Worker fetches no other file. */
export function wakeFontIn(pathname: string): string | null {
  if (!pathname.startsWith(WAKE_FONTS_PATH)) return null;
  const name = pathname.slice(WAKE_FONTS_PATH.length);
  return FONT_FILES.has(name) ? name : null;
}
