/**
 * The page that a visitor sees while the app wakes up (handle.ts sends it). It uses the parts of the
 * landing page (site/index.html): its colors, its fonts, the header with the wordmark, and the lines
 * of a transcript with a time and a yellow mark. Here the lines say what happens to the server.
 *
 * The app is asleep, so the page uses nothing from the app. The styles and the script are in the
 * page, and the fonts come from the Worker (fonts.ts). The script asks /api/wake every few seconds.
 * Render answers 503 until the app runs. Any other answer comes from the app, so the page loads the
 * same address again and the app opens.
 */
import { WAKE_FONTS, WAKE_FONTS_PATH } from "./fonts.js";

/** The page. siteUrl is the address of the landing page, a fixed value from worker.ts. */
export function wakePage(siteUrl: string): string {
  const displayFont = `${WAKE_FONTS_PATH}${WAKE_FONTS.display}`;
  const bodyFont = `${WAKE_FONTS_PATH}${WAKE_FONTS.body}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#FFFFFF">
<title>Edos is waking up</title>
<noscript><meta http-equiv="refresh" content="10"></noscript>
<link rel="preload" href="${displayFont}" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${bodyFont}" as="font" type="font/woff2" crossorigin>
<style>
@font-face { font-family: "Space Grotesk"; src: url("${displayFont}") format("woff2"); font-weight: 300 700; font-display: swap; }
@font-face { font-family: "Inter"; src: url("${bodyFont}") format("woff2"); font-weight: 100 900; font-display: swap; }

:root {
  color-scheme: light;
  --ink: #0E1116; --ink-2: #3E4450; --muted: #5A6170;
  --page: #FFFFFF; --panel: #F2F3F6; --rule: #DADDE4;
  --blue: #3345FF; --blue-hover: #1F2DB8; --on-blue: #FFFFFF;
  --marker: #FFE14D; --on-marker: #0E1116;
  --display: "Space Grotesk", "Segoe UI", system-ui, sans-serif;
  --body: "Inter", system-ui, -apple-system, "Segoe UI", sans-serif;
  --wrap: 1200px; --gutter: 24px; --r-ctl: 10px; --r-panel: 16px;
  --ease-out: cubic-bezier(.2, .8, .2, 1);
}
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --ink: #E8EAEE; --ink-2: #C3C8D1; --muted: #A3ABB8;
    --page: #0F1217; --panel: #171B22; --rule: #2A2F38;
    --blue: #8A97FF; --blue-hover: #A6B0FF; --on-blue: #0B0D11;
  }
}

*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0; background: var(--page); color: var(--ink);
  font-family: var(--body); font-size: 17px; line-height: 1.6;
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
}
p { margin: 0; }
a { color: inherit; }
:focus-visible { outline: 3px solid var(--blue); outline-offset: 3px; border-radius: 4px; }
.wrap { max-width: var(--wrap); margin: 0 auto; padding: 0 var(--gutter); }

.bar { border-bottom: 1px solid var(--rule); }
.bar-in { display: flex; align-items: center; height: 68px; }
.wordmark { font-family: var(--display); font-weight: 700; font-size: 26px; letter-spacing: -0.05em; text-decoration: none; }

.wake { padding-top: 64px; padding-bottom: 96px; }
.eyebrow { font-size: 16px; font-weight: 500; color: var(--muted); margin-bottom: 20px; }
h1 {
  margin: 0; font-family: var(--display); font-weight: 600; text-wrap: balance;
  font-size: clamp(44px, 7vw, 88px); line-height: .98; letter-spacing: -0.048em;
}
.sub { margin-top: 28px; max-width: 52ch; font-size: 20px; line-height: 1.5; color: var(--ink-2); }

.log { margin: 48px 0 0; max-width: 640px; border: 1px solid var(--rule); border-radius: var(--r-panel); overflow: hidden; }
.log-top {
  display: flex; justify-content: space-between; gap: 12px; padding: 14px 24px;
  border-bottom: 1px solid var(--rule); background: var(--panel); font-size: 14px;
}
.log-top b { font-weight: 600; }
.log-top span { color: var(--muted); font-variant-numeric: tabular-nums; }
.lines { list-style: none; margin: 0; padding: 24px; display: grid; gap: 14px; }
.lines li { display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: 12px; font-size: 16px; line-height: 1.55; }
.lines li[hidden] { display: none; }
.lines time { font-size: 14px; color: var(--muted); font-variant-numeric: tabular-nums; padding-top: 1px; }
.lines mark {
  color: var(--on-marker); padding: 1px 3px; border-radius: 2px;
  background: linear-gradient(var(--marker), var(--marker)) no-repeat 0 0 / 100% 100%;
  -webkit-box-decoration-break: clone; box-decoration-break: clone;
}

.slow { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; margin-top: 24px; }
.slow[hidden] { display: none; }
.btn {
  display: inline-flex; align-items: center; justify-content: center;
  min-height: 48px; padding: 0 22px; border: 0; border-radius: var(--r-ctl); cursor: pointer;
  background: var(--blue); color: var(--on-blue); font: 600 16px var(--body);
  transition: background-color 160ms var(--ease-out);
}
.btn:hover { background: var(--blue-hover); }
.slow p { font-size: 15px; color: var(--ink-2); }
.hidden-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

/* As on the landing page, the marker sweeps over the line that is new. */
@media (prefers-reduced-motion: no-preference) {
  .lines mark { background-size: 0% 100%; animation: sweep 650ms var(--ease-out) 250ms forwards; }
}
@keyframes sweep { to { background-size: 100% 100%; } }

@media (max-width: 760px) {
  :root { --gutter: 16px; }
  .wake { padding-top: 48px; padding-bottom: 64px; }
  .sub { font-size: 18px; }
  .log-top, .lines { padding-left: 18px; padding-right: 18px; }
}
</style>
</head>
<body>
<header class="bar">
  <div class="wrap bar-in">
    <a class="wordmark" href="${siteUrl}/" aria-label="Edos, the home page">edos</a>
  </div>
</header>
<main class="wrap wake">
  <p class="eyebrow">Edos is new, so it runs on a free server</p>
  <h1>Edos is<br>waking up.</h1>
  <p class="sub">The server sleeps after 15 minutes without visitors, and it needs about a minute to start again. This page opens Edos by itself when it is ready.</p>

  <figure class="log">
    <div class="log-top"><b>What happens now</b><span>Waiting <time id="clock">0:00</time></span></div>
    <ol class="lines">
      <li><time>0:00</time><p>Your visit woke the server.</p></li>
      <li id="starting"><time>0:00</time><p><mark>The server starts. This takes about a minute.</mark></p></li>
      <li id="ready" hidden><time></time><p><mark>Edos is ready. It opens now.</mark></p></li>
      <li id="late" hidden><time></time><p><mark>This takes longer than usual.</mark></p></li>
    </ol>
  </figure>

  <div class="slow" id="slow" hidden>
    <button class="btn" type="button" id="retry">Try again</button>
    <p>The page also keeps checking by itself.</p>
  </div>
  <p class="hidden-text" role="status" id="status"></p>
</main>
<script>
(function () {
  var SLOW_AFTER_SECONDS = 120;
  var ASK_EVERY_MS = 3000;
  var ANSWER_TIMEOUT_MS = 15000;
  // The visitor sees the line "Edos is ready" for a moment before the app opens.
  var OPEN_AFTER_MS = 700;
  var started = Date.now();
  var clock = document.getElementById("clock");
  var status = document.getElementById("status");
  var opened = false;

  function since() {
    var seconds = Math.floor((Date.now() - started) / 1000);
    return { seconds: seconds, text: Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") };
  }

  // A line in the log: it gets its time, and the line before it loses its mark.
  function showLine(id, previousId) {
    var line = document.getElementById(id);
    line.querySelector("time").textContent = since().text;
    var previous = document.getElementById(previousId).querySelector("mark");
    if (previous) previous.replaceWith(previous.textContent);
    line.hidden = false;
    status.textContent = line.querySelector("p").textContent;
  }

  var late = false;
  var ticker = setInterval(function () {
    var now = since();
    clock.textContent = now.text;
    if (!late && now.seconds >= SLOW_AFTER_SECONDS) {
      late = true;
      showLine("late", "starting");
      document.getElementById("slow").hidden = false;
    }
  }, 1000);
  document.getElementById("retry").addEventListener("click", function () { location.reload(); });

  function open() {
    if (opened) return;
    opened = true;
    clearInterval(ticker);
    showLine("ready", late ? "late" : "starting");
    document.getElementById("slow").hidden = true;
    setTimeout(function () { location.reload(); }, OPEN_AFTER_MS);
  }

  function ask() {
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, ANSWER_TIMEOUT_MS);
    fetch("/api/wake", { cache: "no-store", signal: controller.signal })
      .then(function (res) {
        if (res.status !== 503) return open();
        setTimeout(ask, ASK_EVERY_MS);
      })
      .catch(function () {
        // No answer yet, or the network failed. Ask again.
        setTimeout(ask, ASK_EVERY_MS);
      })
      .finally(function () { clearTimeout(timeout); });
  }
  ask();
})();
</script>
</body>
</html>
`;
}
