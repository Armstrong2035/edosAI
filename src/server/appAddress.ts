import type express from "express";

/**
 * Render serves the app at two addresses: the address that Render gives the service
 * (RENDER_EXTERNAL_URL) and the domain of the app (BETTER_AUTH_URL). Better Auth accepts a sign-in
 * only from BETTER_AUTH_URL, so a page at the Render address cannot sign in. This middleware sends a
 * GET or a HEAD at the Render address to the same path on the domain. Other methods pass, so a
 * webhook that still names the Render address keeps working.
 */

export type AppAddressOptions = {
  /** The address of the app (BETTER_AUTH_URL), or "" on a local run. */
  appUrl: string;
  /** The address that Render gives the service (RENDER_EXTERNAL_URL), or "" off Render. */
  renderUrl: string;
};

function urlOf(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

export function redirectToAppAddress(options: AppAddressOptions): express.RequestHandler {
  const app = urlOf(options.appUrl);
  const render = urlOf(options.renderUrl);
  // With no domain, BETTER_AUTH_URL is the Render address (scripts/render/env.sh), so no visitor moves.
  if (app === null || render === null || app.host === render.host) {
    return (_req, _res, next) => next();
  }
  return (req, res, next) => {
    const readsPage = req.method === "GET" || req.method === "HEAD";
    const atRenderAddress = (req.get("host") ?? "").toLowerCase() === render.host;
    if (!readsPage || !atRenderAddress) {
      next();
      return;
    }
    // Join the two strings. new URL("//other.example/", app) would send the visitor to another host.
    res.redirect(301, `${app.origin}${req.originalUrl}`);
  };
}
