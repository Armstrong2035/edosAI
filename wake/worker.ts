import { handle } from "./handle.js";

/** The landing page. The wake page links to it and uses its fonts. */
const SITE_URL = "https://edosapp.com";

export default {
  fetch(request: Request): Promise<Response> {
    // The route sends each request for app.edosapp.com here. A fetch of the same request from this
    // Worker goes to the origin (Render), not to this Worker again.
    return handle(request, { network: (toNetwork) => fetch(toNetwork), siteUrl: SITE_URL });
  },
};
