/* ======================================================================
   What a visitor brings from the landing page into the app: the token of
   a try (the ideas that the visitor found with no account), or only the
   YouTube link when the try is closed.

   The landing page puts it in the address of the app. The app moves it to
   the session storage of the tab, and takes it after "Create account" or
   "Sign in". A Google sign-in leaves the page and comes back in the same
   tab, and the session storage of the tab stays.
   ====================================================================== */
import { isYouTubeLink } from "./youtubeLink.js";

// Each item has its query parameter in the address of the app, its key in the session storage,
// and its rule. A value that breaks the rule stays out of the app.
const ITEMS = {
  link: { param: "youtube", key: "edos2:landingLink", valid: isYouTubeLink },
  try: { param: "try", key: "edos2:landingTry", valid: (token) => /^[\w-]{20,64}$/.test(token) },
};

// "#/signup" opens "Create account". With no hash, the app opens "Sign in".
const appAddress = (param, value, signIn = false) => `/app?${new URLSearchParams({ [param]: value.trim() })}${signIn ? "" : "#/signup"}`;

/** The app address that opens "Create account" with the link. */
export const appLinkFor = (link) => appAddress(ITEMS.link.param, link);

/** The app address that opens "Create account", or "Sign in", with the ideas of a try. */
export const appLinkForTry = (token, signIn = false) => appAddress(ITEMS.try.param, token, signIn);

/** Moves the items from the address of the app to the session storage, and removes them from the address. */
export function keepFromLanding() {
  const params = new URLSearchParams(location.search);
  const found = Object.values(ITEMS).filter((item) => params.has(item.param));
  if (!found.length) return;
  for (const item of found) {
    const value = (params.get(item.param) || "").trim();
    params.delete(item.param);
    if (!item.valid(value)) continue;
    try {
      sessionStorage.setItem(item.key, value);
    } catch (err) {
      // The app works without the item. The visitor pastes the link again in the app.
      console.warn(`The app could not keep the ${item.param} value from the landing page. ${err.message}`);
    }
  }
  const rest = params.toString();
  history.replaceState(null, "", `${location.pathname}${rest ? `?${rest}` : ""}${location.hash}`);
}

function waiting(item) {
  try {
    return sessionStorage.getItem(item.key) || "";
  } catch {
    // With no session storage, keepFromLanding kept nothing, and it gave the warning.
    return "";
  }
}

function take(item) {
  const value = waiting(item);
  if (value) sessionStorage.removeItem(item.key);
  return value;
}

/** The link from the landing page that waits for the create form, or "". */
export const waitingLink = () => waiting(ITEMS.link);
/** Gives the waiting link to the create form once, and removes it. */
export const takeWaitingLink = () => take(ITEMS.link);

/** The token of the try that waits for a claim, or "". */
export const waitingTry = () => waiting(ITEMS.try);
/** Gives the token of the try to the claim once, and removes it. */
export const takeWaitingTry = () => take(ITEMS.try);
