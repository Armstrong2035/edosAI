import express from "express";

/**
 * The landing page is a separate site, so it calls this server from another address: GET
 * /api/wake when it opens, and POST /api/try for the try. The browser lets the page read an
 * answer only if this server allows that address (CORS). Before the POST, the browser also
 * asks this server first. This middleware allows only the address of the landing page.
 *
 * The two calls need no cookie, so the answer does not allow credentials.
 */

export type SiteOriginOptions = {
  /** The address of the landing page (SITE_URL), or "" when there is none. */
  siteUrl: string;
  /** True on a local run: a preview of the landing page on any localhost port may call the try. */
  local: boolean;
};

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** The browser keeps the answer to its question for this many seconds. */
const PREFLIGHT_MAX_AGE_SECONDS = 600;

function originOf(address: string): string {
  try {
    return new URL(address).origin;
  } catch {
    return "";
  }
}

/** True when a page at this origin may call the try. */
export function isSiteOrigin(origin: string, options: SiteOriginOptions): boolean {
  if (origin === "") return false;
  if (options.siteUrl !== "" && origin === originOf(options.siteUrl)) return true;
  if (!options.local) return false;
  try {
    const url = new URL(origin);
    return url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export function allowSiteOrigin(options: SiteOriginOptions): express.RequestHandler {
  return (req, res, next) => {
    const origin = req.get("origin") ?? "";
    // The answer depends on the Origin header, so a cache must keep one answer for each origin.
    if (origin !== "") res.vary("Origin");
    const allowed = isSiteOrigin(origin, options);
    if (allowed) res.set("access-control-allow-origin", origin);
    if (req.method !== "OPTIONS") {
      next();
      return;
    }
    // The question of the browser before the POST. With no allow headers, the browser stops the POST.
    if (allowed) {
      res.set({
        "access-control-allow-methods": "GET, POST",
        "access-control-allow-headers": "content-type",
        "access-control-max-age": String(PREFLIGHT_MAX_AGE_SECONDS),
      });
    }
    res.status(204).end();
  };
}
