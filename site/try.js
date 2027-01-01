/* ======================================================================
   The try on the landing page. A visitor pastes a YouTube link, and Edos
   finds the ideas of the talk with no account (POST /api/try). The page
   shows the ideas, and its button takes them into the app: the app claims
   the try after "Create account" and opens the ideas.

   When the try is closed (ENABLE_TRY off, or the daily limit), the page
   sends the visitor to "Create account" with the link, as before the try.

   The landing page and the app have different addresses. The build puts
   the address of the app in <meta name="edos-app">, and the server of the
   app accepts the wake request and the try from the address of the landing
   page (src/server/siteOrigin.ts).
   ====================================================================== */
// npm run site:build copies these two files from public/, because the app uses them too.
import { appLinkFor, appLinkForTry } from "./landingHandoff.js";
import { isYouTubeLink } from "./youtubeLink.js";

const APP_URL = document.querySelector('meta[name="edos-app"]').content;

/** The full address of a path in the app, for example "/app#/signup". */
const inApp = (address) => new URL(address, APP_URL).href;

// The free server of the app sleeps when nobody uses it, and it needs about a minute to start.
// The page asks it to start now, so that it is ready when the visitor sends a link.
fetch(inApp("/api/wake"), { cache: "no-store" }).catch((err) => {
  // The try shows its own error if the server does not answer. This request only saves time.
  console.warn(`Edos could not start the server of the app. ${err.message}`);
});

// The landing page shows this many ideas. The app shows all of them.
const IDEAS_SHOWN = 5;

// The status line while the visitor waits. The server does the steps in one call,
// so the line moves on a timer: each step starts after its number of seconds.
const WAIT_STEPS = [
  [0, "Getting the transcript from YouTube…"],
  [5, "Reading the talk…"],
  [12, "Finding the ideas. A long talk takes a minute or two. Keep this page open."],
];

// Many server errors start in lower case. The page shows each one as a sentence.
const sentence = (text) => String(text).charAt(0).toUpperCase() + String(text).slice(1);

/** Makes an element with a class and a text. The text of the model goes in as text, never as HTML. */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The words of an error code of the try, with a link when the visitor can go on in the app. */
function errorFor(code, message, link) {
  switch (code) {
    case "bad_link":
      return { text: "This is not a link to one YouTube video. Copy the link of the video, for example https://www.youtube.com/watch?v=…" };
    case "no_captions":
    case "captions_off":
      return {
        text: "This video has no captions, so Edos cannot read it. Try another video, or paste a transcript in the app.",
        action: { href: inApp("/app#/signup"), label: "Create an account and paste a transcript" },
      };
    case "unavailable":
      return { text: "YouTube says that this video is not available. Check that the video is public." };
    case "blocked":
      return { text: "YouTube is busy right now. Try again in a few minutes." };
    case "try_limit":
      return { text: "You used the free tries for today.", action: { href: inApp(appLinkFor(link)), label: "Create an account to go on with this video" } };
    default:
      return { text: message ? `${sentence(message)}.`.replace(/\.\.$/, ".") : "Edos could not finish. Try again in a minute." };
  }
}

/** The list of ideas, the number of ideas that it leaves out, and the buttons into the app. */
function resultView(answer) {
  const ideas = answer.ideas;
  const box = document.createDocumentFragment();
  box.append(el("p", "eyebrow", `From YouTube: ${answer.title}`));
  const title = el(
    "h2",
    "try-result-title",
    ideas.length === 1 ? "Edos found 1 idea in your talk." : `Edos found ${ideas.length} ideas in your talk.`,
  );
  title.tabIndex = -1;
  box.append(title);

  const list = el("ol", "try-ideas");
  ideas.slice(0, IDEAS_SHOWN).forEach((idea, k) => {
    const item = el("li");
    const head = el("div", "idea-head");
    const meta = el("div", "idea-meta");
    meta.append(el("span", "", `Idea ${k + 1}`));
    if (idea.time_text) meta.append(el("span", "", idea.time_text.replace("–", " to ")));
    head.append(meta, el("p", "idea-title", idea.title), el("p", "idea-point", idea.central_idea));
    item.append(head);
    list.append(item);
  });
  box.append(list);

  const more = ideas.length - IDEAS_SHOWN;
  if (more > 0) box.append(el("p", "try-more", `And ${more} more ${more === 1 ? "idea" : "ideas"}. You see all of them in your account.`));

  const next = el("div", "cta try-next");
  const go = el("a", "btn", "Make carousels from these ideas");
  go.href = inApp(appLinkForTry(answer.token));
  const signIn = el("a", "micro", "I have an account. Sign in to keep these ideas.");
  signIn.href = inApp(appLinkForTry(answer.token, true));
  next.append(
    go,
    el("span", "micro", "Next, you create an account to keep these ideas, and you pick a theme for your brand. Making carousels needs a plan, from $9 a month."),
    signIn,
  );
  box.append(next);
  return { box, title };
}

function bindTry(form) {
  const input = form.querySelector("input");
  const button = form.querySelector("button");
  const status = form.querySelector(".try-status");
  const error = form.querySelector(".try-err");
  const result = document.getElementById(form.dataset.try);
  let timers = [];

  const showError = (message, action) => {
    error.replaceChildren();
    error.hidden = !message;
    input.setAttribute("aria-invalid", message ? "true" : "false");
    if (!message) return;
    error.append(message);
    if (action) {
      const link = el("a", "", action.label);
      link.href = action.href;
      error.append(" ", link, ".");
    }
  };

  const setWaiting = (waiting) => {
    timers.forEach(clearTimeout);
    timers = [];
    button.disabled = waiting;
    input.readOnly = waiting;
    button.textContent = waiting ? "Finding the ideas…" : "Find the ideas";
    status.hidden = !waiting;
    if (!waiting) return;
    for (const [seconds, text] of WAIT_STEPS) timers.push(setTimeout(() => (status.textContent = text), seconds * 1000));
  };

  input.addEventListener("input", () => showError(""));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    const link = input.value.trim();
    if (!isYouTubeLink(link)) {
      showError(link ? errorFor("bad_link").text : "Paste the link of a YouTube video first.");
      input.focus();
      return;
    }
    showError("");
    setWaiting(true);
    let answer;
    let failed;
    try {
      const res = await fetch(inApp("/api/try"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: link }),
      });
      answer = await res.json().catch(() => ({}));
      if (!res.ok) failed = answer;
    } catch {
      failed = { error: "Edos could not reach the server. Check your connection, and try again" };
    }
    setWaiting(false);

    if (failed) {
      // A closed try still lets the visitor start: the app gets the transcript after "Create account".
      if (failed.code === "try_closed") {
        location.assign(inApp(appLinkFor(link)));
        return;
      }
      const shown = errorFor(failed.code, failed.error, link);
      showError(shown.text, shown.action);
      input.focus();
      return;
    }

    const { box, title } = resultView(answer);
    result.replaceChildren(box);
    result.hidden = false;
    result.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    title.focus({ preventScroll: true });
  });
}

document.querySelectorAll("[data-try]").forEach(bindTry);
