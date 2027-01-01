/**
 * The Worker in front of the app (app.edosapp.com). Render puts the free app to sleep after 15 minutes
 * without visitors. While the app wakes up, Render answers a page request with its own loading page:
 * status 503 and the header x-render-routing: hibernate-pending-wake. This Worker passes every request
 * to the app, and it replaces only that loading page with the page of Edos (wakePage.ts). The page
 * says why the visitor waits, and it opens the app when the app is ready.
 *
 * The page uses the fonts of the landing page. The Worker gets them from the landing page (fonts.ts).
 */
import { WAKE_FONTS_PATH, wakeFontIn } from "./fonts.js";
import { wakePage } from "./wakePage.js";

/** Render sets this header while a free service sleeps or wakes up. */
const RENDER_ROUTING_HEADER = "x-render-routing";

/** The browser keeps a font for a week. The file name changes when the font changes. */
const FONT_CACHE = "public, max-age=604800";

/** Sends a request over the network: to the app on Render, or to the landing page. */
export type Network = (request: Request) => Promise<Response>;

export type WakeOptions = {
  network: Network;
  /** The address of the landing page, for example https://edosapp.com. */
  siteUrl: string;
};

/** True when Render answered, not the app, because the app is not awake yet. */
export function isRenderWaking(response: Response): boolean {
  const routing = response.headers.get(RENDER_ROUTING_HEADER) ?? "";
  return response.status === 503 && routing.startsWith("hibernate");
}

/** True when a person opens a page. A fetch from a script gets the answer of Render unchanged. */
export function isPageRequest(request: Request): boolean {
  if (request.method !== "GET") return false;
  const mode = request.headers.get("sec-fetch-mode");
  if (mode !== null) return mode === "navigate";
  return (request.headers.get("accept") ?? "").includes("text/html");
}

async function wakeFont(name: string, options: WakeOptions): Promise<Response> {
  const font = await options.network(new Request(`${options.siteUrl}/fonts/${name}`));
  if (!font.ok) return new Response(null, { status: font.status });
  return new Response(font.body, {
    headers: { "content-type": "font/woff2", "cache-control": FONT_CACHE },
  });
}

export async function handle(request: Request, options: WakeOptions): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith(WAKE_FONTS_PATH)) {
    const name = request.method === "GET" ? wakeFontIn(pathname) : null;
    return name === null ? new Response(null, { status: 404 }) : wakeFont(name, options);
  }

  const response = await options.network(request);
  if (!isRenderWaking(response) || !isPageRequest(request)) return response;
  // The page of Render is not used, so free its connection.
  await response.body?.cancel();
  return new Response(wakePage(options.siteUrl), {
    status: 503,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "retry-after": "5",
    },
  });
}
