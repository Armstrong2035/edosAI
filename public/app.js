/* ======================================================================
   Edos dashboard, v2.
   The screens and the behaviour follow the v2 design export. The data comes
   from the server API: transcripts, ideas, runs, styles and archetypes.
   ====================================================================== */
import { detectText, nameBlocks, removeText, slotFromBlock } from "./recreate.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ic = (n, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad2 = (n) => String(n).padStart(2, "0");
const plural = (n, a, b) => `${n} ${n === 1 ? a : b || a + "s"}`;

async function api(path, options = {}) {
  const opts = { ...options };
  if (opts.json !== undefined) {
    opts.body = JSON.stringify(opts.json);
    opts.headers = { "content-type": "application/json", ...(opts.headers || {}) };
    delete opts.json;
  }
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `${res.status} ${res.statusText}`);
  return body;
}

/** "myth_truth" → "Myth truth". A role slide in an older style has no type. */
function typeLabel(type, index, count) {
  if (type) {
    const words = String(type).replace(/_/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  if (index === 1) return "First slide";
  if (index === count) return "Last slide";
  return "Middle slide";
}

/** SQLite stores UTC as "YYYY-MM-DD HH:MM:SS". Show it in local time. */
function when(sqlite) {
  if (!sqlite) return "";
  const d = new Date(sqlite.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return sqlite;
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return d.toDateString() === new Date().toDateString() ? `Today, ${time}` : `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}, ${time}`;
}

function fmtTime(s) {
  if (s === null || s === undefined) return "";
  const t = Math.floor(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return h ? `${h}:${pad2(m)}:${pad2(t % 60)}` : `${m}:${pad2(t % 60)}`;
}

/* ---------- State ---------- */
const SPLIT_AT = 1500; // a text of this length or more goes to the idea finder
const state = {
  health: null,
  templates: [],
  archetypes: [],
  transcripts: [],
  create: { text: "", styleId: null, variants: 2, most: 5, archetype: "", route: null, ytUrl: "", ytTitle: "" },
  focus: {}, // transcript id → index of the idea in view
  done: {}, // transcript id → true after the last decision
  editing: false,
  runView: {},
  cmp: {},
  openText: {},
  lib: { q: "", f: "all" },
  t: null, // the open transcript
  run: null, // the open run
  results: null, // the runs on the results page
  proposal: null, // a refine preview that waits for "Use this"
  arch: { key: null, draft: null, dirty: false },
  poll: null,
  pending: {}, // idea id → the promise of its last save
  rc: null, // a template from images, while the person works on it
};

/* ---------- Shared bits ---------- */
const VSTATE = {
  pending: ["Pending", "", "clock"],
  content_ready: ["Content ready", "info", "spin"],
  rendered: ["Rendered", "info", "spin"],
  passed: ["Passed", "ok", "check"],
  failed_validation: ["Failed validation", "err", "x"],
};
const RSTATE = {
  pending: ["Pending", "", "clock"],
  running: ["Running", "info", "spin"],
  complete: ["Complete", "ok", "check"],
  failed: ["Failed", "err", "x"],
};
const badge = (m, k) => {
  const [l, t, i] = m[k] || [k, "", "clock"];
  return `<span class="badge" data-tone="${t}">${ic(i, i === "spin" ? "ic-spin" : "")}${esc(l)}</span>`;
};
const isDone = (v) => v.status === "passed" || v.status === "failed_validation";
const isLive = (status) => status === "pending" || status === "running";

const styleById = (id) => state.templates.find((t) => t.id === Number(id)) || null;
const isTyped = (t) => !!(t && t.slide_types && t.slide_types.length);
const archByKey = (key) => state.archetypes.find((a) => a.key === key) || null;
const fitFor = (a, style) => (a && style ? a.fits.find((f) => f.template_id === style.id) : null) || null;
const ratioOf = (w, h) => (w && h ? `${w} / ${h}` : "4 / 5");
const canvasOf = (t) => (t ? `${t.width} × ${t.height}` : "");
const countText = (c) => (!c ? "" : c.min === c.max ? String(c.min) : `${c.min}–${c.max}`);

function orderChips(steps) {
  return `<ol class="order" aria-label="Slide-type order">${steps
    .map((s, i) => `${i ? '<li class="sep" aria-hidden="true">→</li>' : ""}<li>${esc(typeLabel(s.type))}${s.min === 1 && s.max === 1 ? "" : ` <span class="rep">×${s.min === s.max ? s.min : s.min + "–" + s.max}</span>`}</li>`)
    .join("")}</ol>`;
}

function toast(msg) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 180);
  }, 3000);
}

function confirmDlg(title, body, okLabel, onOk, onCancel) {
  const d = $("#confirm");
  const opener = document.activeElement;
  let ok = false;
  d.innerHTML = `<div class="cfm-in"><h2 id="cfm-title">${esc(title)}</h2><p class="muted">${esc(body)}</p><div class="cfm-act"><button class="btn" data-a="no">Cancel</button><button class="btn btn-primary" data-a="ok">${esc(okLabel)}</button></div></div>`;
  d.showModal();
  $('[data-a="no"]', d).focus();
  d.onclick = (e) => {
    const a = e.target.closest("[data-a]");
    if (e.target === d || (a && a.dataset.a === "no")) d.close();
    else if (a) {
      ok = true;
      d.close();
    }
  };
  d.onclose = () => {
    if (ok) onOk();
    else {
      if (onCancel) onCancel();
      if (opener && document.contains(opener)) opener.focus();
    }
  };
}

function styleOptions(sel) {
  const groups = new Map();
  for (const t of state.templates) {
    const g = t.group || "General";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(t);
  }
  return [...groups.entries()]
    .map(([g, list]) => `<optgroup label="${esc(g)}">${list.map((t) => `<option value="${t.id}" ${t.id === Number(sel) ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</optgroup>`)
    .join("");
}

/** The archetype options for a style. One that the style cannot use is disabled, or left out. */
function archOptions(style, sel, opts = {}) {
  return (
    `<option value="" ${sel ? "" : "selected"}>Let the model choose</option>` +
    state.archetypes
      .map((a) => {
        const fit = fitFor(a, style);
        const mark = opts.suggested === a.key ? " (suggested)" : "";
        if (!fit || !fit.ok) return opts.hideUnfit ? "" : `<option value="${esc(a.key)}" disabled>${esc(a.name)} · not for this style</option>`;
        return `<option value="${esc(a.key)}" ${a.key === sel ? "selected" : ""}>${esc(a.name)} · ${countText(fit.count)} slides${mark}</option>`;
      })
      .join("")
  );
}

function updateNavCount() {
  const n = state.transcripts.reduce((a, t) => a + t.counts.draft, 0);
  $("#nav-count").innerHTML = n ? ` <span class="count" aria-label="${n} ideas to review">${n}</span>` : "";
}

async function loadTranscripts() {
  try {
    state.transcripts = await api("/api/transcripts");
  } catch {
    state.transcripts = [];
  }
  updateNavCount();
}
async function loadArchetypes() {
  try {
    state.archetypes = await api("/api/archetypes");
  } catch {
    state.archetypes = [];
  }
}

/* ---------- Slide strips ---------- */
function thumbs(run, g, v, label) {
  const ar = ratioOf(g.width, g.height);
  const count = v.slide_count || v.slides.length;
  const withImages = v.slides.filter((s) => s.image_url);
  if (!withImages.length) {
    const n = v.slides.length || 5;
    return `<div class="od-rail strip" role="list" aria-label="${esc(label)}, waiting">${Array.from({ length: n }, (_, k) => {
      const s = v.slides[k];
      return `<div class="skel" role="listitem" aria-label="Slide ${k + 1} not rendered yet" style="--ar:${ar}"><div class="skel-box"></div><span class="cap">${pad2(k + 1)} ${s ? esc(typeLabel(s.type, s.slide_index, count)) : ""}</span></div>`;
    }).join("")}</div>`;
  }
  const failedAt = failedSlides(v);
  const flags = new Map((v.vision_checks || []).filter((c) => c.verdict !== "pass").map((c) => [c.slide_index, c]));
  return `<div class="od-rail strip" role="list" aria-label="${esc(label)}">${withImages
    .map((s) => {
      const k = s.slide_index;
      const failed = failedAt.has(k);
      const flag = flags.get(k);
      const tl = typeLabel(s.type, k, count);
      return `<div role="listitem"><button type="button" class="thumb ${failed ? "is-failed" : ""} ${flag ? "is-flag" : ""}" data-open="${run.id}:${g.template_id}:${v.id}:${k}" aria-label="Open slide ${k}, ${esc(tl)}${failed ? ", overflow" : ""}${flag ? ", vision check" : ""}"><img class="slimg" src="${esc(s.image_url)}" alt="" loading="lazy" style="--ar:${ar}"><span class="cap"><span class="mono">${pad2(k)}</span><span class="t">${esc(tl)}</span>${failed ? '<span class="flag">· Overflow</span>' : ""}${flag ? '<span class="flag">· Check</span>' : ""}</span></button></div>`;
    })
    .join("")}</div>`;
}

/** The slides that a failed variant names in its error, such as "slide 3". */
function failedSlides(v) {
  if (v.status !== "failed_validation" || !v.error) return new Set();
  return new Set([...v.error.matchAll(/slide (\d+)/gi)].map((m) => Number(m[1])));
}

/* ======================================================================
   Create
   ====================================================================== */
const EXAMPLE_TRANSCRIPT = [
  "[00:00] Welcome back, everyone. Tonight we look at three habits that change how a week feels.",
  "[00:45] The first habit is a fixed start. Most people try to build a habit with motivation, and motivation fades within a week. A fixed start time removes the daily decision.",
  "[01:40] Make the habit small enough that it needs almost no willpower: two minutes of reading, one push-up, one sentence in a journal.",
  "[02:35] Attach it to something you already do every day, such as making coffee. The coffee becomes the reminder.",
  "[03:30] The second habit is a weekly review. Once a week, sit down for twenty minutes and look at what you planned and what you did.",
  "[04:25] Do not judge the gap. Just name it. A gap that you can see is a gap that you can close.",
  "[05:20] Many people think a review is for people who are behind. It is the other way round. People who review are rarely behind for long.",
  "[06:15] The third habit is an end to the day. Write down the one task that matters most tomorrow, then close the laptop.",
  "[07:10] This puts a clear edge on the work day. Your mind stops running the list at night, because the list is on paper.",
  "[08:05] When you miss a day, do not try to make up for it. Simply start again the next day. Missing once is an accident. Missing twice is the start of a new habit.",
  "[09:00] So this week, pick one of the three. Only one. Try it for seven days and see what changes.",
  "[09:40] Next week we look at focus, and why the first hour of the day matters more than the rest. Bring a note of how your seven days went.",
].join("\n");
const EXAMPLE_SINGLE =
  "Most people try to build a habit with motivation, and motivation fades within a week. Make the habit small enough that it needs almost no willpower: two minutes of reading, one push-up, one sentence in a journal. Attach it to something you already do every day, such as making coffee.";

const routeOf = (c) => c.route || (c.text.trim().length >= SPLIT_AT ? "split" : "single");
const minFor = (route) => (route === "split" ? 200 : 40);

function viewCreate() {
  const c = state.create;
  return `<div class="wrap narrow create">
    <div class="head"><h1 tabindex="-1" class="pfocus">Paste a transcript or a short text.</h1><p>Edos splits a long text into ideas for you to review. A short text goes straight to one run.</p></div>
    <form id="cf" class="compose" novalidate>
      <label class="sr-only" for="cf-text">Input text</label>
      <textarea class="textarea" id="cf-text" placeholder="Paste here" aria-describedby="cf-count cf-route cf-err">${esc(c.text)}</textarea>
      <div class="compose-meta"><span id="cf-count" aria-live="polite"></span><span id="cf-route" class="route" aria-live="polite"></span></div>
      <div class="ytrow">
        <input class="input" id="cf-yt" type="text" placeholder="Or paste a YouTube link — Edos fetches the transcript" aria-label="YouTube link" value="${esc(c.ytUrl)}">
        <button type="button" class="btn" id="cf-yt-go">${ic("play")} Fetch transcript</button>
      </div>
      <p class="err" id="cf-err" hidden></p>
      <div id="cf-setline"></div>
      <div class="create-act"><button class="btn btn-primary btn-lg" type="submit" id="cf-go">Split into ideas</button><button type="button" class="link" id="cf-ex-t">Use an example transcript</button><button type="button" class="link" id="cf-ex-s">Use an example short text</button></div>
    </form>
    <section class="recent" aria-labelledby="rc-h"><h2 id="rc-h">Recent</h2>${libRows(libItems().slice(0, 4), false)}<p style="margin-top:12px"><a class="link" href="#/library">Open the library</a></p></section>
  </div>`;
}

function setlineHTML(c) {
  const st = styleById(c.styleId);
  if (!st) return `<p class="err">No styles found. Add a style to the templates folder.</p>`;
  const r = routeOf(c);
  const a = archByKey(c.archetype);
  const summary =
    r === "split"
      ? `<strong>${esc(st.name)}</strong> · <strong>${plural(c.variants, "variant")}</strong> for each idea · up to <strong>${plural(c.most, "idea")}</strong>`
      : `<strong>${esc(st.name)}</strong> · <strong>${plural(c.variants, "variant")}</strong> · <strong>${a ? esc(a.name) : "the model chooses the archetype"}</strong>`;
  return `<details class="setline-d" id="cf-set"><summary class="setline"><span>${summary}</span><span class="link accent" aria-hidden="true">Change</span><span class="sr-only">Change settings</span></summary>
    <div class="setpanel">
      <div class="field"><label class="label" for="cf-style">Style</label><select class="select" id="cf-style">${styleOptions(c.styleId)}</select><span class="hint">${canvasOf(st)} · ${st.min_slides}–${st.max_slides} slides</span></div>
      <div class="field"><label class="label" for="cf-var">${r === "split" ? "Variants for each idea" : "Variants"}</label><div class="stepper"><button type="button" class="btn" data-step="-1" aria-label="Fewer variants">${ic("minus")}</button><input class="input" id="cf-var" type="number" min="1" max="10" value="${c.variants}"><button type="button" class="btn" data-step="1" aria-label="More variants">${ic("plus")}</button></div></div>
      ${
        r === "split"
          ? `<div class="field"><label class="label" for="cf-most">Most ideas</label><input class="input" id="cf-most" type="number" min="1" max="10" value="${c.most}" style="max-width:96px"><span class="hint">Edos can find fewer.</span></div>`
          : `<div class="field"><label class="label" for="cf-arch">Narrative archetype</label><select class="select" id="cf-arch">${archOptions(st, c.archetype)}</select></div>`
      }
      <fieldset class="field" style="border:0;padding:0;margin:0"><legend class="label" style="margin-bottom:6px">What to do with the text</legend>
        <label class="small" style="display:flex;gap:8px;align-items:center;min-height:32px"><input type="radio" name="cf-route" value="auto" ${!c.route ? "checked" : ""}>Decide from the length</label>
        <label class="small" style="display:flex;gap:8px;align-items:center;min-height:32px"><input type="radio" name="cf-route" value="split" ${c.route === "split" ? "checked" : ""}>Always split into ideas</label>
        <label class="small" style="display:flex;gap:8px;align-items:center;min-height:32px"><input type="radio" name="cf-route" value="single" ${c.route === "single" ? "checked" : ""}>Always make one run</label></fieldset>
    </div></details>`;
}

function bindCreate() {
  const c = state.create;
  const ta = $("#cf-text");
  // A redraw removes the focused field. Its blur can send a second change
  // event while the first redraw runs, so a redraw does not start inside one.
  let painting = false;
  const paint = (keepOpen) => {
    if (painting) return;
    painting = true;
    try {
      paintNow(keepOpen);
    } finally {
      painting = false;
    }
  };
  const paintNow = (keepOpen) => {
    const n = ta.value.trim().length;
    const r = routeOf(c);
    const min = minFor(r);
    $("#cf-count").textContent = n < min ? `${n} characters · at least ${min}` : `${n.toLocaleString()} characters`;
    $("#cf-route").textContent = n < 40 ? "" : r === "split" ? "Edos will split this into ideas." : "Edos will make one run from this.";
    $("#cf-go").textContent = r === "split" ? "Split into ideas" : "Generate";
    const open = keepOpen && $("#cf-set") && $("#cf-set").open;
    const fid = document.activeElement && document.activeElement.id;
    $("#cf-setline").innerHTML = setlineHTML(c);
    if (open) {
      $("#cf-set").open = true;
      if (fid && $("#" + fid)) $("#" + fid).focus();
    }
  };
  const err = (m) => {
    const e = $("#cf-err");
    e.hidden = !m;
    e.textContent = m || "";
    ta.setAttribute("aria-invalid", m ? "true" : "false");
  };
  paint(false);
  ta.addEventListener("input", () => {
    c.text = ta.value;
    paint(true);
    if (ta.value.trim().length >= minFor(routeOf(c))) err("");
  });
  ta.addEventListener("blur", () => {
    const n = ta.value.trim().length;
    const min = minFor(routeOf(c));
    if (n > 0 && n < min) err(`Add ${min - n} more characters. Edos needs at least ${min}.`);
  });
  $("#cf-ex-t").addEventListener("click", () => {
    ta.value = c.text = EXAMPLE_TRANSCRIPT;
    paint(false);
    err("");
    ta.focus();
  });
  $("#cf-ex-s").addEventListener("click", () => {
    ta.value = c.text = EXAMPLE_SINGLE;
    paint(false);
    err("");
    ta.focus();
  });
  const yt = $("#cf-yt");
  const ytGo = $("#cf-yt-go");
  const ytLabel = ytGo.innerHTML;
  yt.addEventListener("input", () => {
    c.ytUrl = yt.value;
  });
  ytGo.addEventListener("click", async () => {
    const url = yt.value.trim();
    if (!url) {
      yt.focus();
      return;
    }
    ytGo.disabled = true;
    ytGo.innerHTML = `${ic("spin", "ic-spin")} Fetching`;
    try {
      const out = await api("/api/youtube/transcript", { method: "POST", json: { url } });
      c.ytTitle = out.title || "";
      ta.value = c.text = out.text;
      paint(false);
      err("");
      toast("Transcript fetched. Split it into ideas when you are ready.");
    } catch (e) {
      err(`The transcript did not load. ${e.message}`);
    } finally {
      ytGo.disabled = false;
      ytGo.innerHTML = ytLabel;
    }
  });
  $("#cf-setline").addEventListener("change", (e) => {
    const id = e.target.id;
    if (id === "cf-style") {
      c.styleId = Number(e.target.value);
      if (c.archetype && !fitFor(archByKey(c.archetype), styleById(c.styleId))?.ok) c.archetype = "";
    } else if (id === "cf-var") c.variants = clamp(Math.round(+e.target.value || 1), 1, 10);
    else if (id === "cf-most") c.most = clamp(Math.round(+e.target.value || 1), 1, 10);
    else if (id === "cf-arch") c.archetype = e.target.value;
    else if (e.target.name === "cf-route") c.route = e.target.value === "auto" ? null : e.target.value;
    paint(true);
  });
  $("#cf-setline").addEventListener("click", (e) => {
    const b = e.target.closest("[data-step]");
    if (!b) return;
    c.variants = clamp(c.variants + Number(b.dataset.step), 1, 10);
    paint(true);
    const nb = $(`[data-step="${b.dataset.step}"]`);
    if (nb) nb.focus();
  });
  $("#cf").addEventListener("submit", (e) => {
    e.preventDefault();
    const n = ta.value.trim().length;
    const r = routeOf(c);
    const min = minFor(r);
    if (n < min) {
      err(n ? `Add ${min - n} more characters. Edos needs at least ${min}${r === "split" ? " to split a text into ideas" : ""}.` : `Paste the text first. Edos needs at least ${min} characters.`);
      ta.focus();
      return;
    }
    if (!styleById(c.styleId)) {
      err("Pick a style first.");
      return;
    }
    if (r === "split") startSplit();
    else startSingle(err);
  });
}

async function startSplit() {
  const c = state.create;
  const main = $("#main");
  const steps = ["Read the transcript", "Find the ideas", "Suggest an archetype for each idea"];
  let k = 0;
  const paintW = () => {
    main.innerHTML = `<div class="wrap narrow"><div class="waiting" role="status" aria-live="polite"><h1 tabindex="-1" class="pfocus">Splitting the transcript</h1><p class="muted">A long transcript can take a minute. Stay on this page until the ideas open.</p><ol>${steps
      .map((s, i) => `<li class="${i < k ? "done" : i === k ? "now" : ""}">${i < k ? ic("check") : i === k ? ic("spin", "ic-spin") : ic("clock")}${s}</li>`)
      .join("")}</ol></div></div>`;
  };
  paintW();
  $(".pfocus").focus();
  // The server does all three steps in one call. The list moves on a timer to show that it works.
  const timer = setInterval(() => {
    if (k < steps.length - 1 && $(".waiting")) {
      k++;
      paintW();
    }
  }, 2500);
  try {
    const { id } = await api("/api/transcripts", { method: "POST", json: { input_text: c.text, max_ideas: c.most, template_id: c.styleId, variants: c.variants, title: c.ytTitle || undefined } });
    clearInterval(timer);
    c.text = "";
    c.ytTitle = "";
    c.ytUrl = "";
    const t = await api(`/api/transcripts/${id}`);
    await loadTranscripts();
    toast(`Edos found ${plural(t.ideas.length, "idea")}. Review them one at a time.`);
    location.hash = `#/t/${id}`;
  } catch (e) {
    clearInterval(timer);
    await render();
    const el = $("#cf-err");
    if (el) {
      el.hidden = false;
      el.textContent = `Edos did not split the text. ${e.message}`;
    }
  }
}

async function startSingle(err) {
  const c = state.create;
  const btn = $("#cf-go");
  btn.disabled = true;
  try {
    const { id } = await api("/api/runs", { method: "POST", json: { input_text: c.text, template_ids: [c.styleId], variants_per_template: c.variants, archetype: c.archetype || null } });
    c.text = "";
    toast(`Run ${id} started.`);
    location.hash = `#/runs/${id}`;
  } catch (e) {
    btn.disabled = false;
    err(`The run did not start. ${e.message}`);
  }
}

/* ======================================================================
   Review (one transcript)
   ====================================================================== */
const drafts = (t) => t.ideas.filter((i) => i.status === "draft").length;
const approvedCount = (t) => t.ideas.filter((i) => i.status === "approved").length;

function curIdx(t) {
  if (state.focus[t.id] == null) {
    const d = t.ideas.findIndex((i) => i.status === "draft");
    state.focus[t.id] = d < 0 ? 0 : d;
  }
  return clamp(state.focus[t.id], 0, Math.max(0, t.ideas.length - 1));
}

function ideaStateText(i) {
  if (i.status === "draft") return "To review";
  if (i.status === "rejected") return "Skipped";
  return "Approved · " + (i.run ? RSTATE[i.run.status][0] : "");
}

function ideaPlace(t, i) {
  if (t.timed && i.time_text) return i.time_text;
  return i.ranges.map(([a, b]) => (a === b ? `Part ${a + 1}` : `Parts ${a + 1}–${b + 1}`)).join(", ");
}

const partCount = (i) => i.ranges.reduce((n, [a, b]) => n + b - a + 1, 0);

function viewReview(t) {
  const st = styleById(t.template_id);
  const ap = approvedCount(t);
  const left = drafts(t);
  return `<div class="wrap">
    <a class="crumb" href="#/library">${ic("left")}Library</a>
    <div class="thead">
      <div class="thead-top"><h1 tabindex="-1" class="pfocus" id="t-title">${esc(t.title)}</h1>
        <div class="morepop"><button class="link" id="t-more" aria-expanded="false" aria-controls="t-more-pop">${ic("more")}More</button>
          <div class="pop" id="t-more-pop" hidden><button class="link" id="t-rename">Rename</button><button class="link danger" id="t-del">Delete transcript</button></div></div>
        ${ap ? `<a class="btn" href="#/t/${t.id}/results">See the results</a>` : ""}</div>
      <p class="small muted">${t.characters.toLocaleString()} characters · ${plural(t.segments.length, "part")}${t.timed ? ` · ${t.duration_text} long` : " · no timestamps"} · ${esc(when(t.created_at))}</p>
      <details class="disc" id="t-set"><summary id="t-set-sum">${setSummary(t)}</summary>
        <div class="setpanel" style="max-width:560px"><div class="field"><label class="label" for="t-style">Style for the runs</label><select class="select" id="t-style">${st ? "" : '<option value="" selected>Pick a style</option>'}${styleOptions(t.template_id)}</select></div>
        <div class="field"><label class="label" for="t-var">Variants for each idea</label><input class="input" id="t-var" type="number" min="1" max="10" value="${t.variants}" style="max-width:96px"><span class="hint">Applies to ideas that you approve from now on.</span></div></div></details>
    </div>
    <p class="progress">${progressHTML(t)}</p>
    <div class="tl" role="group" aria-label="Ideas on the transcript timeline">${timelineButtons(t)}</div>
    <div class="tl-ticks" aria-hidden="true">${t.timed ? `<span>0:00</span><span>${esc(t.duration_text)}</span>` : "<span>Start</span><span>End</span>"}</div>
    <div class="review">
      <nav aria-label="Ideas"><ol class="ilist" id="ilist">${ideaList(t)}</ol><div class="ilist-foot" id="ilist-foot">${left > 1 ? `<button class="link" id="t-all">Approve the ${left} remaining ideas</button>` : ""}</div></nav>
      <section id="focus" aria-live="polite">${focusHTML(t)}</section>
    </div></div>`;
}

const setSummary = (t) => {
  const st = styleById(t.template_id);
  return st ? `Runs use ${esc(st.name)} with ${plural(t.variants, "variant")} for each idea` : "Pick a style for the runs";
};
const progressHTML = (t) => {
  const left = drafts(t);
  return `<strong>${approvedCount(t)} of ${t.ideas.length} approved</strong><span class="muted">${left ? plural(left, "idea") + " to review" : "All ideas reviewed"}</span>`;
};
function timelineButtons(t) {
  const c = curIdx(t);
  return t.ideas
    .map((i, k) => `<button type="button" data-go="${k}" data-s="${i.status === "rejected" ? "skipped" : i.status}" style="--w:${partCount(i)}" aria-current="${k === c}" aria-label="Idea ${i.position}, ${esc(i.title)}, ${ideaStateText(i)}, ${esc(ideaPlace(t, i))}">${i.position}</button>`)
    .join("");
}
function ideaList(t) {
  const c = curIdx(t);
  return t.ideas
    .map((i, k) => `<li><button type="button" data-go="${k}" data-s="${i.status === "rejected" ? "skipped" : i.status}" aria-current="${k === c}"><span class="n">${i.position}</span><span class="t od-truncate">${esc(i.title)}</span><span class="s">${ideaStateText(i)}</span></button></li>`)
    .join("");
}

function runLine(r) {
  return `${badge(RSTATE, r.status)} <span class="small muted">${r.passed} / ${r.total} passed</span>`;
}

function excerptHTML(t, i) {
  if (i.text_edited) return `<p><span class="ts">edited</span><span>${esc(i.text)}</span></p>`;
  return i.ranges
    .map(
      ([a, b], n) =>
        `${n ? '<p class="gap"><span class="ts">…</span><span></span></p>' : ""}${t.segments
          .slice(a, b + 1)
          .map((s, k) => `<p><span class="ts">${t.timed ? fmtTime(s.start) : `#${a + k + 1}`}</span><span>${esc(s.text)}</span></p>`)
          .join("")}`,
    )
    .join("");
}

function planHTML(i, st) {
  const a = archByKey(i.archetype);
  const sug = archByKey(i.suggested);
  let why;
  if (i.archetype && i.archetype === i.suggested) why = `The model suggests this.${i.suggested_reason ? " " + esc(i.suggested_reason) : ""}`;
  else if (sug && i.archetype !== i.suggested) why = `You changed this from ${esc(sug.name)}.`;
  else why = a ? "" : "The model chooses the narrative and the slide types when the run starts.";
  if (!a) return `<div class="plan"><span class="sect-label">Planned slides</span><p><strong>Let the model choose</strong></p>${why ? `<p class="why">${why}</p>` : ""}</div>`;
  const fit = fitFor(a, st);
  return `<div class="plan"><span class="sect-label">Planned slides</span><p><strong>${esc(a.name)}</strong> <span class="muted small">· ${fit && fit.ok ? countText(fit.count) : esc(a.range_text)} slides</span></p>${a.steps ? orderChips(a.steps) : a.description ? `<p class="desc">${esc(a.description)}</p>` : ""}${fit && !fit.ok ? `<p class="err">${esc(fit.problem)}</p>` : ""}${why ? `<p class="why">${why}</p>` : ""}</div>`;
}

function nextDraftBtn(t) {
  const d = t.ideas.findIndex((x) => x.status === "draft");
  return d < 0 ? "" : `<button class="link" data-go="${d}">Next idea to review</button>`;
}

function focusHTML(t) {
  if (!t.ideas.length) return `<div class="done-state"><h2>No ideas</h2><p class="muted">Edos found no ideas in this transcript.</p></div>`;
  if (!t.ideas.some((x) => x.status === "draft") && state.done[t.id]) {
    return `<div class="done-state"><h2>All ideas reviewed</h2><p class="muted">${plural(approvedCount(t), "idea")} approved. The runs work in the background.</p><a class="btn btn-primary btn-lg" href="#/t/${t.id}/results">See the results</a></div>`;
  }
  const i = t.ideas[curIdx(t)];
  const st = styleById(t.template_id);
  const meta = `<div class="idea-meta"><span class="mono">Idea ${i.position} of ${t.ideas.length}</span><span class="mono">${esc(ideaPlace(t, i))}</span><span id="saved"></span></div>`;
  const head = `${meta}<h2 id="i-h">${esc(i.title)}</h2><p class="sum" id="i-sum">${esc(i.summary)}</p>`;
  if (i.status === "approved") {
    return `<div class="idea">${head}${i.run ? `<div class="od-row" data-live-run="${i.run.id}">${runLine(i.run)}</div>` : ""}<div class="acts">${i.run ? `<a class="btn btn-primary" href="#/runs/${i.run.id}">Open the run</a>` : ""}${nextDraftBtn(t)}</div></div>`;
  }
  if (i.status === "rejected") {
    return `<div class="idea">${head}<p class="muted">You skipped this idea. Edos does not make a run for it.</p><div class="acts"><button class="btn" id="i-restore">Restore</button>${nextDraftBtn(t)}</div></div>`;
  }
  return `<div class="idea">${head}
    <div><span class="sect-label">From the transcript</span><div class="excerpt">${excerptHTML(t, i)}</div></div>
    ${planHTML(i, st)}
    <p class="err idea-err" id="i-err"></p>
    <div class="acts"><button class="btn btn-primary btn-lg" id="i-approve">Approve and generate</button><button class="btn btn-lg" id="i-skip">Skip</button><button class="link" id="i-edit" aria-expanded="${state.editing}" aria-controls="i-editp">${state.editing ? "Close the editor" : "Edit"}</button></div>
    <p class="keys"><span><kbd>A</kbd> approve</span><span><kbd>S</kbd> skip</span><span><kbd>E</kbd> edit</span><span><kbd>↑</kbd> <kbd>↓</kbd> other ideas</span></p>
    ${state.editing ? editHTML(t, i, st) : ""}
  </div>`;
}

function editHTML(t, i, st) {
  const span = [i.ranges[0][0], i.ranges[i.ranges.length - 1][1]];
  const partOpt = (sel) =>
    t.segments
      .map((s, k) => `<option value="${k}" ${k === sel ? "selected" : ""}>${t.timed ? fmtTime(s.start) : `Part ${k + 1}`} · ${esc(s.text.split(/\s+/).slice(0, 6).join(" "))}…</option>`)
      .join("");
  return `<div class="edit" id="i-editp">
    <div class="edit-grid">
      <div class="field full"><label class="label" for="e-title">Title</label><input class="input" id="e-title" maxlength="120" value="${esc(i.title)}"></div>
      <div class="field full"><label class="label" for="e-sum">Summary</label><textarea class="textarea" id="e-sum" rows="2" maxlength="300">${esc(i.summary)}</textarea></div>
      <div class="field"><label class="label" for="e-from">From</label><select class="select" id="e-from">${partOpt(span[0])}</select></div>
      <div class="field"><label class="label" for="e-to">To</label><select class="select" id="e-to">${partOpt(span[1])}</select></div>
      ${i.ranges.length > 1 ? `<p class="hint full">This idea has ${i.ranges.length} parts that are apart. A new From or To makes it one part.</p>` : ""}
      <div class="field full"><label class="label" for="e-arch">Narrative archetype</label><select class="select" id="e-arch" ${st ? "" : "disabled"}>${st ? archOptions(st, i.archetype || "", { suggested: i.suggested, hideUnfit: true }) : "<option>Pick a style first</option>"}</select></div>
    </div>
    <details class="disc" ${i.text_edited ? "open" : ""}><summary>Text for the run</summary>
      <div class="field" style="margin-top:8px"><label class="sr-only" for="e-text">Text for the run</label><textarea class="textarea" id="e-text" rows="6">${esc(i.text)}</textarea>
      <div><button class="link" id="e-reset" ${i.text_edited ? "" : "disabled"}>Use the transcript text again</button></div></div></details>
    <div class="field"><label class="label" for="e-note">Refine with the model</label><div class="od-row"><input class="input od-fill" id="e-note" maxlength="1000" placeholder="For example: a shorter title"><button class="btn" id="e-refine">Refine</button></div></div>
    <div id="e-sug"></div>
  </div>`;
}

let savedTimer;
function markSaved() {
  const s = $("#saved");
  if (!s) return;
  s.innerHTML = `<span class="saved">Saved</span>`;
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => {
    if ($("#saved")) $("#saved").innerHTML = "";
  }, 1600);
}

/** Puts a changed idea into the open transcript and updates the counts. */
function putIdea(t, idea) {
  const k = t.ideas.findIndex((x) => x.id === idea.id);
  if (k >= 0) t.ideas[k] = idea;
  t.counts = { draft: drafts(t), approved: approvedCount(t), rejected: t.ideas.filter((x) => x.status === "rejected").length, total: t.ideas.length };
  const row = state.transcripts.find((x) => x.id === t.id);
  if (row) row.counts = t.counts;
  updateNavCount();
}

/** Saves one change. A later save of the same idea waits for this one. */
function saveIdea(t, id, body) {
  const prev = state.pending[id] || Promise.resolve();
  const p = prev.then(async () => {
    const idea = await api(`/api/ideas/${id}`, { method: "PUT", json: body });
    putIdea(t, idea);
    return idea;
  });
  state.pending[id] = p.catch(() => {});
  return p;
}

function bindReview(t) {
  const main = $("#main");
  const refresh = (focusSel) => {
    $("#ilist").innerHTML = ideaList(t);
    $("#focus").innerHTML = focusHTML(t);
    $(".tl").innerHTML = timelineButtons(t);
    $(".progress").innerHTML = progressHTML(t);
    const left = drafts(t);
    $("#ilist-foot").innerHTML = left > 1 ? `<button class="link" id="t-all">Approve the ${left} remaining ideas</button>` : "";
    if (focusSel) $(focusSel)?.focus();
  };
  const go = (k) => {
    state.focus[t.id] = clamp(k, 0, t.ideas.length - 1);
    state.editing = false;
    state.proposal = null;
    refresh();
  };
  const afterDecision = () => {
    const cur = curIdx(t);
    const d = t.ideas.findIndex((x, k) => x.status === "draft" && k > cur);
    const any = t.ideas.findIndex((x) => x.status === "draft");
    if (d >= 0) state.focus[t.id] = d;
    else if (any >= 0) state.focus[t.id] = any;
    else state.done[t.id] = true;
    state.editing = false;
    refresh("#i-approve");
    if (!$("#i-approve")) $("#focus .btn")?.focus();
    schedulePoll();
  };
  const showErr = (m) => {
    const e = $("#i-err");
    if (e) e.textContent = m || "";
  };
  let busy = false;
  const act = {
    approve: async () => {
      const i = t.ideas[curIdx(t)];
      if (!i || i.status !== "draft" || busy) return;
      if (!t.template_id) {
        showErr("Pick a style for the runs first. Open the settings above the timeline.");
        $("#t-set").open = true;
        $("#t-style").focus();
        return;
      }
      busy = true;
      try {
        await (state.pending[i.id] || Promise.resolve());
        const idea = await api(`/api/ideas/${i.id}/approve`, { method: "POST", json: {} });
        putIdea(t, idea);
        toast(`Approved idea ${i.position}. Run ${idea.run ? idea.run.id : ""} started.`);
        afterDecision();
      } catch (e) {
        showErr(e.message);
      } finally {
        busy = false;
      }
    },
    skip: async () => {
      const i = t.ideas[curIdx(t)];
      if (!i || i.status !== "draft" || busy) return;
      busy = true;
      try {
        putIdea(t, await api(`/api/ideas/${i.id}/status`, { method: "POST", json: { status: "rejected" } }));
        toast(`Skipped idea ${i.position}.`);
        afterDecision();
      } catch (e) {
        showErr(e.message);
      } finally {
        busy = false;
      }
    },
    edit: () => {
      const i = t.ideas[curIdx(t)];
      if (!i || i.status !== "draft") return;
      state.editing = !state.editing;
      refresh(state.editing ? "#e-title" : "#i-edit");
    },
  };

  // Typing saves after a short pause.
  const timers = {};
  const later = (key, fn) => {
    clearTimeout(timers[key]);
    timers[key] = setTimeout(fn, 600);
  };
  const save = async (body, redraw, focusSel) => {
    const i = t.ideas[curIdx(t)];
    try {
      await saveIdea(t, i.id, body);
      if (redraw) refresh(focusSel);
      markSaved();
      showErr("");
    } catch (e) {
      showErr(`The change is not saved. ${e.message}`);
    }
  };

  main.onclick = async (e) => {
    const g = e.target.closest("[data-go]");
    if (g) {
      go(Number(g.dataset.go));
      if (g.closest("#ilist")) $(`#ilist [data-go="${g.dataset.go}"]`)?.focus();
      return;
    }
    const b = e.target.closest("button");
    if (!b) return;
    const id = b.id;
    const i = t.ideas[curIdx(t)];
    if (id === "i-approve") act.approve();
    else if (id === "i-skip") act.skip();
    else if (id === "i-edit") act.edit();
    else if (id === "i-restore") {
      try {
        putIdea(t, await api(`/api/ideas/${i.id}/status`, { method: "POST", json: { status: "draft" } }));
        delete state.done[t.id];
        refresh("#i-approve");
        toast(`Idea ${i.position} is back in review.`);
      } catch (err) {
        toast(err.message);
      }
    } else if (id === "e-reset") save({ ranges: i.ranges }, true, "#e-text");
    else if (id === "e-refine") refine(t, i);
    else if (id === "t-more") {
      const p = $("#t-more-pop");
      const o = p.hidden;
      p.hidden = !o;
      b.setAttribute("aria-expanded", o);
    } else if (id === "t-rename") renameT(t);
    else if (id === "t-del") {
      $("#t-more-pop").hidden = true;
      confirmDlg(`Delete “${t.title}”?`, "Edos deletes the transcript and its ideas. Runs that already exist stay in the library.", "Delete transcript", async () => {
        try {
          await api(`/api/transcripts/${t.id}`, { method: "DELETE" });
          await loadTranscripts();
          toast("Deleted the transcript.");
          location.hash = "#/library";
        } catch (err) {
          toast(err.message);
        }
      });
    } else if (id === "t-all") {
      const n = drafts(t);
      confirmDlg(`Approve ${plural(n, "idea")}?`, "Edos starts one run for each idea, with the settings that each idea has now.", "Approve all", async () => {
        if (!t.template_id) {
          toast("Pick a style for the runs first.");
          return;
        }
        let ok = 0;
        for (const idea of t.ideas.filter((x) => x.status === "draft")) {
          try {
            await (state.pending[idea.id] || Promise.resolve());
            putIdea(t, await api(`/api/ideas/${idea.id}/approve`, { method: "POST", json: {} }));
            ok++;
          } catch (err) {
            toast(`Idea ${idea.position}: ${err.message}`);
          }
        }
        state.done[t.id] = !t.ideas.some((x) => x.status === "draft");
        refresh();
        toast(`Approved ${plural(ok, "idea")}. ${plural(ok, "run")} started.`);
        $("#focus .btn")?.focus();
        schedulePoll();
      });
    } else if (b.hasAttribute("data-usesug")) {
      const p = state.proposal;
      if (!p) return;
      const body = { title: p.title, summary: p.summary, ranges: p.ranges };
      if (p.archetype) Object.assign(body, { archetype: p.archetype, suggestion: { archetype: p.archetype, reason: p.archetype_reason } });
      state.proposal = null;
      await save(body, true, "#e-title");
      toast("Used the refined idea.");
    } else if (b.hasAttribute("data-keepmine")) {
      state.proposal = null;
      $("#e-sug").innerHTML = "";
      $("#e-note").focus();
    }
  };
  main.oninput = (e) => {
    const id = e.target.id;
    if (id === "e-title") {
      $("#i-h").textContent = e.target.value || "Untitled idea";
      later("title", () => e.target.value.trim() && save({ title: e.target.value }, false));
    } else if (id === "e-sum") {
      $("#i-sum").textContent = e.target.value;
      later("sum", () => save({ summary: e.target.value }, false));
    } else if (id === "e-text") {
      const r = $("#e-reset");
      if (r) r.disabled = false;
      later("text", () => {
        if (e.target.value.trim().length < 40) return showErr("The text for the run needs at least 40 characters.");
        save({ text: e.target.value }, false);
      });
    }
  };
  main.onchange = async (e) => {
    const id = e.target.id;
    if (id === "e-from" || id === "e-to") {
      let a = Number($("#e-from").value);
      let b = Number($("#e-to").value);
      if (b < a) [a, b] = id === "e-from" ? [a, a] : [b, b];
      await save({ ranges: [[a, b]] }, true, "#" + id);
    } else if (id === "e-arch") {
      await save({ archetype: e.target.value || null }, true, "#e-arch");
    } else if (id === "t-style" || id === "t-var") {
      const body = id === "t-style" ? { template_id: Number(e.target.value) } : { variants: clamp(Math.round(+e.target.value || 1), 1, 10) };
      try {
        const fresh = await api(`/api/transcripts/${t.id}`, { method: "PUT", json: body });
        t.template_id = fresh.template_id;
        t.variants = fresh.variants;
        if (id === "t-var") e.target.value = t.variants;
        if (id === "t-style") {
          // Clear the archetypes that the new style cannot use.
          const st = styleById(t.template_id);
          for (const x of t.ideas.filter((x) => x.status === "draft" && x.archetype && !fitFor(archByKey(x.archetype), st)?.ok)) {
            await saveIdea(t, x.id, { archetype: null }).catch(() => {});
          }
          toast(`New runs from this transcript use ${st ? st.name : "the new style"}.`);
          refresh();
        }
        $("#t-set-sum").innerHTML = setSummary(t);
      } catch (err) {
        toast(`The change is not saved. ${err.message}`);
      }
    }
  };
  reviewKeys = (e) => {
    const tg = e.target;
    if (!tg || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) || tg.isContentEditable || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
    const k = e.key.toLowerCase();
    if (k === "a") {
      e.preventDefault();
      act.approve();
    } else if (k === "s") {
      e.preventDefault();
      act.skip();
    } else if (k === "e") {
      e.preventDefault();
      act.edit();
    } else if (e.key === "ArrowDown" || k === "j") {
      e.preventDefault();
      go(curIdx(t) + 1);
    } else if (e.key === "ArrowUp" || k === "k") {
      e.preventDefault();
      go(curIdx(t) - 1);
    }
  };
  schedulePoll();
}
let reviewKeys = null;
document.addEventListener("keydown", (e) => {
  if (reviewKeys && /^#\/t\/\d+$/.test(location.hash)) reviewKeys(e);
});

async function refine(t, i) {
  const b = $("#e-refine");
  const note = $("#e-note").value.trim();
  const box = $("#e-sug");
  if (note.length < 3) {
    box.innerHTML = `<p class="err">Write a short note first, for example “a shorter title”.</p>`;
    $("#e-note").focus();
    return;
  }
  b.disabled = true;
  b.innerHTML = `${ic("spin", "ic-spin")}Refining`;
  try {
    const p = await api(`/api/ideas/${i.id}/refine`, { method: "POST", json: { note, preview: true } });
    state.proposal = p;
    if (!$("#e-sug")) return;
    const sameRange = JSON.stringify(p.ranges) === JSON.stringify(i.ranges);
    const a = archByKey(p.archetype);
    const range = t.timed && p.time_text ? p.time_text : p.ranges.map(([x, y]) => `parts ${x + 1}–${y + 1}`).join(", ");
    $("#e-sug").innerHTML = `<div class="suggest" role="status"><span class="sect-label" style="margin:0">The model suggests</span><strong>${esc(p.title)}</strong><span class="small muted">${esc(p.summary)}</span>${
      sameRange ? "" : `<span class="range">New range: ${esc(range)}</span>`
    }${a && p.archetype !== i.archetype ? `<span class="range">Archetype: ${esc(a.name)}${p.archetype_reason ? `. ${esc(p.archetype_reason)}` : ""}</span>` : ""}<div class="od-row"><button class="btn btn-sm btn-primary" data-usesug>Use this</button><button class="link" data-keepmine>Keep mine</button></div></div>`;
    $("[data-usesug]").focus();
  } catch (e) {
    if ($("#e-sug")) $("#e-sug").innerHTML = `<p class="err">The model did not refine the idea. ${esc(e.message)}</p>`;
  } finally {
    const nb = $("#e-refine");
    if (nb) {
      nb.disabled = false;
      nb.textContent = "Refine";
    }
  }
}

function renameT(t) {
  $("#t-more-pop").hidden = true;
  $("#t-title").outerHTML = `<form id="t-rf" class="od-row" style="flex:1;min-width:240px"><label class="sr-only" for="t-rn">Transcript title</label><input class="input" id="t-rn" maxlength="120" value="${esc(t.title)}" style="font-size:20px"><button class="btn btn-primary">Save</button><button type="button" class="link" id="t-rc">Cancel</button></form>`;
  const inp = $("#t-rn");
  inp.select();
  $("#t-rf").onsubmit = async (e) => {
    e.preventDefault();
    const v = inp.value.trim();
    if (!v) {
      inp.setAttribute("aria-invalid", "true");
      return;
    }
    try {
      await api(`/api/transcripts/${t.id}`, { method: "PUT", json: { title: v } });
      await loadTranscripts();
      toast("Renamed the transcript.");
      render();
    } catch (err) {
      toast(err.message);
    }
  };
  $("#t-rc").onclick = () => render();
}

/* ======================================================================
   Results for one transcript
   ====================================================================== */
const bestVariant = (g) => g.variants.find((v) => v.status === "passed");
function runCounts(run) {
  const all = run.groups.flatMap((g) => g.variants);
  return {
    passed: all.filter((v) => v.status === "passed").length,
    failed: all.filter((v) => v.status === "failed_validation").length,
    prog: all.filter((v) => !isDone(v)).length,
    total: all.length,
  };
}

function resultBody(run, n) {
  const g = run.groups[0];
  const c = runCounts(run);
  const name = run.title || `Run ${run.id}`;
  if (!g) return `<div class="res-head"><h2>${esc(name)}</h2></div>`;
  const b = bestVariant(g);
  const v = b || g.variants.find((x) => !isDone(x)) || g.variants[0];
  return `<div class="res-head"><span class="n">Idea ${n}</span><h2>${esc(name)}</h2>${badge(RSTATE, run.status)}<span class="small muted">${c.passed} / ${c.total} passed</span></div>
    ${run.status === "failed" ? `<p class="note" data-tone="err">${ic("x")}No variant passed. Open the run to see why, then rerun a variant.</p>` : thumbs(run, g, v, `${name}, ${b ? "best variant" : "in progress"}`)}
    <div class="res-act">${
      b
        ? `<a class="btn btn-primary btn-sm" href="${esc(b.zip_url)}" download>${ic("download")}Download .zip</a><span class="small muted">Variant ${b.variant_index + 1} · ${plural(b.slides.length, "slide")} · ${esc(g.template_name)}</span>`
        : isLive(run.status)
          ? `<span class="live"><i></i>Working</span>`
          : ""
    }<a class="link" href="#/runs/${run.id}">${c.total > 1 ? "Compare all variants" : "Open the run"}</a></div>`;
}

function viewResults(t, runs) {
  const left = drafts(t);
  return `<div class="wrap">
    <a class="crumb" href="#/t/${t.id}">${ic("left")}Back to the review</a>
    <div class="head"><h1 tabindex="-1" class="pfocus">${esc(t.title)}</h1><p>The best variant of each idea is first. Download it, or open the run to compare the others.</p></div>
    ${left ? `<p class="note">${ic("clock")}<span>${plural(left, "idea")} still to review. <a href="#/t/${t.id}">Continue the review</a></span></p>` : ""}
    ${
      runs.length
        ? `<ol class="res">${runs.map(({ run, n }) => `<li data-res="${run.id}">${resultBody(run, n)}</li>`).join("")}</ol>`
        : `<div class="empty"><h2>No approved ideas yet</h2><p>Approve an idea in the review, and its run appears here.</p><a class="btn btn-primary" href="#/t/${t.id}">Go to the review</a></div>`
    }
  </div>`;
}

function loadResults(t) {
  const approved = t.ideas.filter((i) => i.status === "approved" && i.run);
  return Promise.all(approved.map(async (i) => ({ run: await api(`/api/runs/${i.run.id}`), n: i.position })));
}

/* ======================================================================
   Run page
   ====================================================================== */
function runHeadHTML(run) {
  const c = runCounts(run);
  const g = run.groups[0];
  const a = g && g.archetype ? (g.archetype.deleted ? `${g.archetype.name} (deleted)` : g.archetype.name) : "Chosen by the model";
  return `<p class="runline">${badge(RSTATE, run.status)}<span>${c.passed} passed · ${c.failed} failed${c.prog ? ` · ${c.prog} in progress` : ""}</span><span class="muted small">${g ? esc(g.template_name) : ""} · ${esc(a)}</span></p>
    ${isLive(run.status) ? `<p class="live"><i></i>Live. Updates every 1.5 seconds.</p>` : ""}
    ${run.status === "failed" ? `<p class="note" data-tone="err">${ic("x")}No variant passed. Rerun a variant, or shorten the input text and start a new run.</p>` : ""}`;
}

function variantItem(run, g, v) {
  const key = `${run.id}-${v.id}`;
  const done = isDone(v);
  const count = v.slide_count || v.slides.length;
  const open = !!state.openText[key] && v.slides.length > 0;
  const cur = v.status === "pending" ? 0 : v.status === "content_ready" ? 1 : v.status === "rendered" ? 2 : 3;
  const vision = (v.vision_checks || []).filter((x) => x.verdict !== "pass");
  return `<li id="vc-${key}">
    <div class="vhead"><h3 tabindex="-1">Variant ${v.variant_index + 1}</h3>${badge(VSTATE, v.status)}<span class="small muted">${v.status === "pending" ? "Writing the content" : plural(count, "slide")}</span></div>
    ${!done ? `<ol class="vsteps" aria-label="Progress">${["Content ready", "Rendered", "Checked"].map((l, k) => `<li class="${k < cur ? "done" : k === cur ? "now" : ""}">${k < cur ? ic("check") : ""}${l}</li>`).join("")}</ol>` : ""}
    ${v.status === "failed_validation" && v.error ? `<p class="note" data-tone="err">${ic("x")}<span>${esc(v.error)}. Rerun the variant to get new wording.</span></p>` : ""}
    ${done && vision.length ? `<p class="note" data-tone="warn">${ic("alert")}<span>Vision check: ${vision.map((x) => `slide ${x.slide_index}: ${esc((x.issues || []).join(", ") || x.note || x.verdict)}`).join("; ")}.</span></p>` : ""}
    ${thumbs(run, g, v, `Variant ${v.variant_index + 1} slides`)}
    ${
      open
        ? `<div class="vtext">${v.slides
            .map((s) => `<div class="row"><span><span class="mono muted">${pad2(s.slide_index)}</span> <strong>${esc(typeLabel(s.type, s.slide_index, count))}</strong></span><div>${s.slots.map((sl) => `<div class="slot"><span class="k">${esc(sl.name)}</span><span>${esc(sl.text)}</span><span class="c">${sl.text.length}${sl.limit ? "/" + sl.limit : ""}</span></div>`).join("")}</div></div>`)
            .join("")}</div>`
        : ""
    }
    <div class="vacts">${v.status === "passed" && v.zip_url ? `<a class="btn btn-primary btn-sm" href="${esc(v.zip_url)}" download>${ic("download")}Download .zip</a>` : ""}<button class="link" data-text="${key}" aria-expanded="${open}" ${v.slides.length ? "" : "disabled"}>${open ? "Hide the text" : "Show the text"}</button><button class="link" data-rerun="${v.id}" ${done ? "" : "disabled"}>Rerun this variant</button></div>
  </li>`;
}

function compareHTML(run, g) {
  const avail = g.variants.filter((v) => v.slides.some((s) => s.image_url));
  if (avail.length < 2) return `<div class="empty"><p>Compare opens when two variants have slides.</p></div>`;
  let c = state.cmp[g.template_id];
  if (!c || !avail.find((v) => v.id === c.a) || !avail.find((v) => v.id === c.b)) c = state.cmp[g.template_id] = { a: avail[0].id, b: avail[1].id };
  const A = g.variants.find((v) => v.id === c.a);
  const B = g.variants.find((v) => v.id === c.b);
  const ar = ratioOf(g.width, g.height);
  const opt = (s) => avail.map((v) => `<option value="${v.id}" ${v.id === s ? "selected" : ""}>Variant ${v.variant_index + 1} · ${VSTATE[v.status][0]}</option>`).join("");
  const cell = (v, k) => {
    const s = v.slides.find((x) => x.slide_index === k);
    return s && s.image_url
      ? `<button class="thumb" data-open="${run.id}:${g.template_id}:${v.id}:${k}" aria-label="Open variant ${v.variant_index + 1}, slide ${k}"><img class="slimg" src="${esc(s.image_url)}" alt="" loading="lazy" style="--ar:${ar}"></button>`
      : `<span class="small muted">No slide ${k}</span>`;
  };
  const n = Math.max(A.slides.length, B.slides.length);
  return `<div class="cmp-sel"><div class="field"><label class="label" for="cmp-a">Left</label><select class="select" id="cmp-a" data-g="${g.template_id}">${opt(c.a)}</select></div><div class="field"><label class="label" for="cmp-b">Right</label><select class="select" id="cmp-b" data-g="${g.template_id}">${opt(c.b)}</select></div></div>
    ${Array.from({ length: n }, (_, j) => {
      const k = j + 1;
      const s = A.slides.find((x) => x.slide_index === k) || B.slides.find((x) => x.slide_index === k);
      return `<div class="cmp-row"><div class="idx"><span class="mono muted">${pad2(k)}</span><strong>${esc(typeLabel(s && s.type, k, n))}</strong></div>${cell(A, k)}${cell(B, k)}</div>`;
    }).join("")}`;
}

function runBody(run) {
  const view = state.runView[run.id] || "list";
  return run.groups
    .map((g) => `${run.groups.length > 1 ? `<h2 style="margin-top:24px">${esc(g.template_name)}</h2>` : ""}${view === "compare" ? compareHTML(run, g) : `<ol class="vlist">${g.variants.map((v) => variantItem(run, g, v)).join("")}</ol>`}`)
    .join("");
}

function viewRun(run) {
  const g = run.groups[0];
  const view = state.runView[run.id] || "list";
  const total = run.groups.reduce((n, x) => n + x.variants.length, 0);
  const fromT = run.source && run.source.transcript;
  const a = g && g.archetype;
  return `<div class="wrap">
    ${fromT ? `<a class="crumb" href="#/t/${run.source.id}/results">${ic("left")}Back to the results</a>` : `<a class="crumb" href="#/library">${ic("left")}Library</a>`}
    <div class="head" style="margin-bottom:var(--s4)"><h1 tabindex="-1" class="pfocus">${esc(run.title || `Run ${run.id}`)}</h1><div id="run-head">${runHeadHTML(run)}</div></div>
    <details class="disc"><summary>Details</summary><div class="details"><dl><dt>Run</dt><dd class="mono">${run.id}</dd><dt>Source</dt><dd>${fromT && run.idea ? `Idea ${run.idea.position} of <a href="#/t/${run.source.id}">the transcript</a>${run.idea.time_text ? ` · <span class="mono">${esc(run.idea.time_text)}</span>` : ""}` : "Single text"}</dd><dt>Style</dt><dd>${g ? `${esc(g.template_name)} · ${g.width} × ${g.height}` : ""}</dd><dt>Archetype</dt><dd>${a ? esc(a.name) + (a.deleted ? " (deleted)" : "") : "Chosen by the model"}</dd><dt>Started</dt><dd>${esc(when(run.created_at))}</dd></dl>${a && a.steps ? orderChips(a.steps) : ""}<p class="input-text">${esc(run.input_text)}</p></div></details>
    <div class="bar"><h2>${plural(total, "variant")}</h2>${total > 1 ? `<div class="seg" role="group" aria-label="View"><button type="button" data-view="list" aria-pressed="${view === "list"}">List</button><button type="button" data-view="compare" aria-pressed="${view === "compare"}">Compare</button></div>` : ""}</div>
    <div id="run-body">${runBody(run)}</div>
  </div>`;
}

function findVariant(run, vid) {
  for (const g of run.groups) {
    const v = g.variants.find((x) => x.id === vid);
    if (v) return { g, v };
  }
  return null;
}

function bindRun() {
  const main = $("#main");
  main.onclick = async (e) => {
    if (openFromClick(e)) return;
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.view) {
      state.runView[state.run.id] = b.dataset.view;
      $$("[data-view]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.view === b.dataset.view));
      $("#run-body").innerHTML = runBody(state.run);
    } else if (b.dataset.text) {
      state.openText[b.dataset.text] = !state.openText[b.dataset.text];
      const f = findVariant(state.run, Number(b.dataset.text.split("-")[1]));
      $(`#vc-${b.dataset.text}`).outerHTML = variantItem(state.run, f.g, f.v);
      $(`[data-text="${b.dataset.text}"]`).focus();
    } else if (b.dataset.rerun) {
      b.disabled = true;
      try {
        await api(`/api/variants/${b.dataset.rerun}/rerun`, { method: "POST", json: {} });
        toast("The variant runs again.");
        await refreshRun(true);
        schedulePoll();
      } catch (err) {
        b.disabled = false;
        toast(err.message);
      }
    }
  };
  main.onchange = (e) => {
    if (e.target.id === "cmp-a" || e.target.id === "cmp-b") {
      state.cmp[Number(e.target.dataset.g)][e.target.id === "cmp-a" ? "a" : "b"] = Number(e.target.value);
      const id = e.target.id;
      $("#run-body").innerHTML = runBody(state.run);
      $("#" + id).focus();
    }
  };
  schedulePoll();
}

/** Loads the open run again and redraws the parts that changed. */
async function refreshRun(force) {
  const old = state.run;
  if (!old) return;
  const fresh = await api(`/api/runs/${old.id}`);
  if (!state.run || state.run.id !== fresh.id) return;
  state.run = fresh;
  const head = $("#run-head");
  if (head && !head.contains(document.activeElement)) head.innerHTML = runHeadHTML(fresh);
  if ((state.runView[fresh.id] || "list") === "compare") {
    const body = $("#run-body");
    if (body && !body.contains(document.activeElement)) body.innerHTML = runBody(fresh);
  } else {
    const sig = (x) => JSON.stringify([x.status, x.error, x.zip_url, x.slides.map((s) => s.image_url), (x.vision_checks || []).length]);
    for (const g of fresh.groups) {
      for (const v of g.variants) {
        const prev = findVariant(old, v.id);
        if (!force && prev && sig(prev.v) === sig(v)) continue;
        const el = $(`#vc-${fresh.id}-${v.id}`);
        if (el && (force || !el.contains(document.activeElement))) el.outerHTML = variantItem(fresh, g, v);
      }
    }
  }
  if (old.status !== fresh.status && !isLive(fresh.status)) {
    const c = runCounts(fresh);
    toast(`${fresh.title || "Run " + fresh.id}: ${c.passed} of ${c.total} variants passed.`);
  }
}

/* ---------- Large view ---------- */
let lb = null;
function openFromClick(e) {
  const b = e.target.closest("[data-open]");
  if (!b) return false;
  const [rid, gid, vid, k] = b.dataset.open.split(":").map(Number);
  const run = state.run && state.run.id === rid ? state.run : (state.results || []).find((x) => x.run.id === rid)?.run;
  if (run) {
    lb = { run, gid, vid, k, opener: b };
    paintLb();
    $("#lightbox").showModal();
    $('[data-lb="close"]').focus();
  }
  return true;
}
function lbData() {
  const g = lb.run.groups.find((x) => x.template_id === lb.gid);
  const v = g.variants.find((x) => x.id === lb.vid);
  return { g, v, slides: v.slides.filter((s) => s.image_url) };
}
function paintLb() {
  const { g, v, slides } = lbData();
  const pos = Math.max(0, slides.findIndex((s) => s.slide_index === lb.k));
  const s = slides[pos];
  const count = v.slide_count || v.slides.length;
  const tl = typeLabel(s.type, s.slide_index, count);
  const failed = failedSlides(v).has(s.slide_index);
  const flag = (v.vision_checks || []).find((c) => c.slide_index === s.slide_index && c.verdict !== "pass");
  $("#lightbox").innerHTML = `<div class="lb-in"><div class="lb-head"><h2 id="lb-title">Variant ${v.variant_index + 1} · Slide ${s.slide_index} of ${count}</h2><button class="iconbtn od-touch" data-lb="close" aria-label="Close the large view">${ic("x")}</button></div>
    <div class="lb-body"><div class="lb-stage"><div class="frame" style="aspect-ratio:${ratioOf(g.width, g.height)}"><img src="${esc(s.image_url)}" alt="Slide ${s.slide_index}, ${esc(tl)}"></div></div>
    <aside class="lb-side" aria-label="Slide details"><div><span class="sect-label">Slide type</span><strong style="font-size:20px;font-family:var(--font-display)">${esc(tl)}</strong></div>
      ${failed ? `<p class="note" data-tone="err">${ic("x")}${esc(v.error)}</p>` : ""}${flag ? `<p class="note" data-tone="warn">${ic("alert")}Vision check: ${esc((flag.issues || []).join(", ") || flag.note || flag.verdict)}</p>` : ""}
      <div style="display:grid;gap:12px"><span class="sect-label">Text the model wrote</span>${s.slots.map((sl) => `<div class="lb-slot"><span class="k"><span>${esc(sl.name)}</span><span>${sl.text.length}${sl.limit ? " / " + sl.limit : ""}</span></span><span>${esc(sl.text)}</span></div>`).join("")}</div></aside></div>
    <div class="lb-foot"><button class="btn" data-lb="prev" ${pos === 0 ? "disabled" : ""}>${ic("left")}Previous</button><span class="xs muted">Arrow keys move. Escape closes.</span><button class="btn" data-lb="next" ${pos === slides.length - 1 ? "disabled" : ""}>Next${ic("right")}</button></div></div>`;
}
(function () {
  const d = $("#lightbox");
  const move = (dir) => {
    const { slides } = lbData();
    const pos = slides.findIndex((s) => s.slide_index === lb.k);
    const np = clamp(pos + dir, 0, slides.length - 1);
    if (np === pos) return;
    lb.k = slides[np].slide_index;
    paintLb();
    const b = $(`[data-lb="${dir < 0 ? "prev" : "next"}"]`);
    (b && !b.disabled ? b : $('[data-lb="close"]')).focus();
  };
  d.addEventListener("click", (e) => {
    if (e.target === d) return d.close();
    const b = e.target.closest("[data-lb]");
    if (!b) return;
    if (b.dataset.lb === "close") d.close();
    else move(b.dataset.lb === "prev" ? -1 : 1);
  });
  d.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      move(1);
    }
  });
  d.addEventListener("close", () => {
    if (lb && lb.opener && document.contains(lb.opener)) lb.opener.focus();
  });
})();

/* ======================================================================
   Library
   ====================================================================== */
let libRuns = [];
async function loadLibraryRuns() {
  try {
    libRuns = (await api("/api/runs?limit=1000")).filter((r) => !r.source_id);
  } catch {
    libRuns = [];
  }
}

function libItems() {
  const ts = state.transcripts.map((t) => ({ kind: "t", o: t, title: t.title, at: t.created_at }));
  const rs = libRuns.map((r) => ({ kind: "r", o: r, title: r.title || r.excerpt.split(/\s+/).slice(0, 8).join(" "), at: r.created_at }));
  return ts.concat(rs).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

function libStatus(it) {
  if (it.kind === "t") {
    const n = it.o.counts.draft;
    if (n) return { key: "review", html: `<span class="badge" data-tone="info">${plural(n, "idea")} to review</span>` };
    if (it.o.running) return { key: "running", html: badge(RSTATE, "running") };
    return { key: "done", html: `<span class="badge" data-tone="ok">${ic("check")}Reviewed</span>` };
  }
  const rs = it.o.status;
  return { key: rs === "complete" ? "done" : rs === "failed" ? "failed" : "running", html: badge(RSTATE, rs) };
}

function libRows(items, withClear = true) {
  if (!items.length) {
    return withClear
      ? `<div class="empty"><h2>Nothing matches</h2><p>Change the search text or the filter.</p><button class="btn" id="lib-clear">Clear the filters</button></div>`
      : `<p class="small muted">Nothing yet. Paste a text above to start.</p>`;
  }
  return `<ul class="rows">${items
    .map((it) => {
      const s = libStatus(it);
      const o = it.o;
      const href = it.kind === "t" ? (o.counts.draft || !o.counts.approved ? `#/t/${o.id}` : `#/t/${o.id}/results`) : `#/runs/${o.id}`;
      const st = it.kind === "t" ? styleById(o.template_id) : styleById(o.styles[0] && o.styles[0].id);
      const meta = it.kind === "t" ? `Transcript · ${plural(o.counts.total, "idea")}${st ? ` · ${esc(st.name)}` : ""}` : `Single text${st ? ` · ${esc(st.name)}` : ""} · ${o.counts.passed} / ${o.counts.total} passed`;
      return `<li><a class="rowlink" href="${href}"><span class="t od-truncate">${esc(it.title)}</span><span class="m od-truncate">${meta}</span><span class="s">${s.html}<span class="d">${esc(when(it.at))}</span></span></a></li>`;
    })
    .join("")}</ul>`;
}

function viewLibrary() {
  const l = state.lib;
  return `<div class="wrap"><div class="head"><h1 tabindex="-1" class="pfocus">Library</h1><p>Transcripts and single-text runs, newest first. Runs from a transcript are inside the transcript.</p></div>
    <div class="libbar" role="search"><label class="sr-only" for="lib-q">Search titles and text</label><input class="input" id="lib-q" type="search" placeholder="Search" value="${esc(l.q)}">
      <div class="seg" role="group" aria-label="Filter">${[["all", "All"], ["review", "To review"], ["running", "Running"], ["done", "Done"], ["failed", "Failed"]].map(([k, n]) => `<button type="button" data-f="${k}" aria-pressed="${l.f === k}">${n}</button>`).join("")}</div></div>
    <div id="lib-body"></div></div>`;
}

function libFiltered() {
  const l = state.lib;
  const q = l.q.trim().toLowerCase();
  return libItems().filter((it) => {
    const text = it.kind === "t" ? it.o.title : `${it.o.title || ""} ${it.o.excerpt}`;
    return (!q || text.toLowerCase().includes(q)) && (l.f === "all" || libStatus(it).key === l.f);
  });
}

function bindLibrary() {
  const l = state.lib;
  const paint = () => {
    $("#lib-body").innerHTML = libRows(libFiltered());
  };
  paint();
  $("#lib-q").addEventListener("input", (e) => {
    l.q = e.target.value;
    paint();
  });
  $("#main").onclick = (e) => {
    const f = e.target.closest("[data-f]");
    if (f) {
      l.f = f.dataset.f;
      $$("[data-f]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.f === l.f));
      paint();
      return;
    }
    if (e.target.closest("#lib-clear")) {
      l.q = "";
      l.f = "all";
      $("#lib-q").value = "";
      $$("[data-f]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.f === "all"));
      paint();
    }
  };
}

/* ======================================================================
   Design: styles, archetypes, template editor, import
   ====================================================================== */
function designTabs(cur) {
  return `<nav class="tabs" aria-label="Design">${[["styles", "Styles"], ["archetypes", "Archetypes"], ["editor", "Template editor"], ["import", "Import and match"]]
    .map(([k, n]) => `<a href="#/design/${k}" ${k === cur ? 'aria-current="page"' : ""}>${n}${k === "import" ? ' <span class="soon">Soon</span>' : ""}</a>`)
    .join("")}</nav>`;
}

function viewStyles() {
  if (!state.templates.length) return `<div class="empty"><h2>No styles yet</h2><p>Add a style to the templates folder, or import a design with <code>npm run import-html</code>.</p></div>`;
  const groups = new Map();
  for (const t of state.templates) {
    const g = t.group || "General";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(t);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "General") - (b === "General"))
    .map(
      ([g, list], gi) =>
        `<section class="brandgrp" aria-labelledby="bg-${gi}"><h2 id="bg-${gi}">${esc(g)}</h2>${list
          .map((s) => {
            const ar = ratioOf(s.width, s.height);
            const typed = isTyped(s);
            return `<article class="style-row" aria-labelledby="sr-${s.id}">
          <div class="top-line"><h3 id="sr-${s.id}">${esc(s.name)}</h3><span class="small muted">${canvasOf(s)} · ${s.min_slides}–${s.max_slides} slides · ${s.kind === "image" ? "Image" : "HTML"} · ${typed ? plural(s.slide_types.length, "slide type") : "fixed roles"}</span></div>
          ${s.description ? `<p class="small muted">${esc(s.description)}</p>` : ""}
          <div class="od-rail strip" role="list" aria-label="${esc(s.name)} ${typed ? "slide types" : "roles"}">${(s.previews || [])
            .map((p) => `<div class="typecard" role="listitem">${p.image_url ? `<img class="slimg" src="${esc(p.image_url)}" alt="${esc(p.label)} preview" loading="lazy" style="--ar:${ar}">` : `<div class="noimg" style="--ar:${ar}">No preview</div>`}<span>${esc(p.label)}</span></div>`)
            .join("")}</div>
          <div class="od-cluster" style="--od-gap:16px"><button class="link accent" data-use="${s.id}">Use in a new run</button>${s.kind === "image" ? `<a class="link" href="/editor.html">Edit the layout</a>` : ""}</div></article>`;
          })
          .join("")}</section>`,
    )
    .join("");
}

/* ---------- Archetypes ---------- */
const allTypeNames = () => [...new Set(state.templates.filter(isTyped).flatMap((t) => t.slide_types.map((x) => x.name)))];
const numOrNull = (v) => (v === "" || v === null || v === undefined ? null : clamp(Math.round(Number(v)) || 1, 1, 30));

function draftRange(d) {
  let lo = d.min ?? 1;
  let hi = d.max ?? Infinity;
  if (d.locked) {
    lo = Math.max(lo, d.steps.reduce((n, s) => n + s.min, 0));
    hi = Math.min(hi, d.steps.reduce((n, s) => n + s.max, 0));
  }
  return [lo, hi];
}
const rangeText = ([lo, hi]) => (hi === Infinity ? (lo <= 1 ? "Each style's range" : `${lo} or more`) : lo === hi ? String(lo) : `${lo}–${hi}`);

/** The same rule as the server's fitProblem. Returns a reason, or null when the style can use the draft. */
function draftFit(t, d) {
  if (d.locked) {
    if (!isTyped(t)) return "it has fixed roles, not slide types";
    const names = new Set(t.slide_types.map((x) => x.name));
    const missing = [...new Set(d.steps.map((s) => s.type))].filter((x) => !names.has(x));
    if (missing.length) return `it has no ${missing.map((m) => typeLabel(m)).join(", ")} slide ${missing.length === 1 ? "type" : "types"}`;
  }
  const [lo, hi] = draftRange(d);
  if (Math.max(lo, t.min_slides) > Math.min(hi, t.max_slides)) return `it allows ${t.min_slides}–${t.max_slides} slides`;
  return null;
}

function archToDraft(a) {
  return { key: a.key, name: a.name, desc: a.description || "", instruction: a.instruction || "", min: a.min_slides, max: a.max_slides, locked: !!a.steps, steps: a.steps ? a.steps.map((s) => ({ ...s })) : defaultSteps(), isNew: false };
}
function defaultSteps() {
  const types = allTypeNames();
  if (!types.length) return [];
  const steps = [{ type: types[0], min: 1, max: 1 }];
  if (types.length > 2) steps.push({ type: types[1], min: 1, max: 3 });
  steps.push({ type: types[types.length - 1], min: 1, max: 1 });
  return steps;
}
function archDraft() {
  const a = state.arch;
  if (!a.draft) {
    const src = archByKey(a.key) || state.archetypes[0];
    if (src) {
      a.key = src.key;
      a.draft = archToDraft(src);
    }
  }
  return a.draft;
}

function archProblems(d) {
  const out = [];
  if (d.min !== null && d.max !== null && d.min > d.max) out.push("The slide range starts above its end.");
  if (d.locked) {
    if (!d.steps.length) out.push("A locked order needs one step or more.");
    const bad = d.steps.findIndex((x) => x.min > x.max);
    if (bad >= 0) out.push(`Step ${bad + 1}: the minimum is larger than the maximum.`);
  }
  if (!out.length && state.templates.length && state.templates.every((t) => draftFit(t, d))) out.push("No style can use this archetype. Change the slide range or the locked steps.");
  return out;
}

function archSummary(d) {
  const problems = archProblems(d);
  const range = draftRange(d);
  return `<p><strong>${problems.length ? "—" : rangeText(range)}</strong>${range[1] === Infinity && range[0] <= 1 ? "" : " slides for each variant"}</p>
    ${problems.map((p) => `<p class="err">${esc(p)}</p>`).join("")}
    <ul class="fit">${state.templates
      .map((t) => {
        const why = draftFit(t, d);
        return `<li><span class="${why ? "no" : "ok"}">${ic(why ? "x" : "check")}</span>${why ? `Does not fit ${esc(t.name)}: ${esc(why)}` : `Fits ${esc(t.name)} (${t.min_slides}–${t.max_slides})`}</li>`;
      })
      .join("")}</ul>`;
}

function lockBody(d) {
  if (!d.locked) {
    return `<div class="od-row" style="--od-gap:12px;flex-wrap:wrap"><span class="label">Slide range</span><label class="sr-only" for="a-rmin">From</label><input class="input" id="a-rmin" type="number" min="1" max="30" placeholder="From" value="${d.min ?? ""}" style="width:88px"><span class="muted">to</span><label class="sr-only" for="a-rmax">To</label><input class="input" id="a-rmax" type="number" min="1" max="30" placeholder="To" value="${d.max ?? ""}" style="width:88px"><span class="hint">Both are optional. The model picks the slide types.</span></div>`;
  }
  const types = allTypeNames();
  return `<ol class="steps" aria-label="Steps">${d.steps
    .map(
      (s, i) => `<li class="step" data-i="${i}"><span class="n">${i + 1}</span>
    <div><label class="sr-only" for="st-${i}">Slide type for step ${i + 1}</label><select class="select" id="st-${i}" data-f="type">${(types.includes(s.type) ? types : [s.type, ...types]).map((x) => `<option value="${esc(x)}" ${x === s.type ? "selected" : ""}>${esc(typeLabel(x))}</option>`).join("")}</select></div>
    <div class="rep"><label for="mn-${i}">Repeat</label><input class="input" type="number" min="0" max="10" id="mn-${i}" data-f="min" value="${s.min}"><span aria-hidden="true">to</span><label class="sr-only" for="mx-${i}">Maximum for step ${i + 1}</label><input class="input" type="number" min="1" max="10" id="mx-${i}" data-f="max" value="${s.max}"></div>
    <div class="sa"><button type="button" class="iconbtn" data-mv="-1" aria-label="Move step ${i + 1} up" ${i === 0 ? "disabled" : ""}>${ic("up")}</button><button type="button" class="iconbtn" data-mv="1" aria-label="Move step ${i + 1} down" ${i === d.steps.length - 1 ? "disabled" : ""}>${ic("down")}</button><button type="button" class="iconbtn" data-rm aria-label="Remove step ${i + 1}" ${d.steps.length === 1 ? "disabled" : ""}>${ic("trash")}</button></div></li>`,
    )
    .join("")}</ol>
    <p style="margin-top:8px"><button type="button" class="link accent" id="a-add">${ic("plus")}Add a step</button></p>`;
}

function viewArch() {
  const d = archDraft();
  const items = state.archetypes.map(
    (x) => `<li><button data-pick="${esc(x.key)}" aria-current="${!!(d && !d.isNew && d.key === x.key)}"><span class="t">${esc(x.name)}</span><span class="s">${esc(x.range_text)} slides · ${x.fits.filter((f) => f.ok).length} of ${x.fits.length} styles</span></button></li>`,
  );
  if (d && d.isNew) items.push(`<li><button aria-current="true"><span class="t">${esc(d.name || "Untitled archetype")}</span><span class="s">New · not saved</span></button></li>`);
  return `<div class="two">
    <div><p class="small muted" style="margin-bottom:12px;padding:0 12px">Every style can use every archetype that fits it.</p><ul class="alist">${items.join("")}</ul>
      <p style="margin-top:12px;padding:0 12px"><button class="link accent" id="a-new">${ic("plus")}New archetype</button></p></div>
    ${
      d
        ? `<form class="aform" id="af" novalidate>
      <div class="od-row" style="flex-wrap:wrap"><h2 class="od-fill" id="a-h">${esc(d.name || "Untitled archetype")}</h2><span id="a-dirty"></span></div>
      <div class="field"><label class="label" for="a-name">Name</label><input class="input" id="a-name" maxlength="60" value="${esc(d.name)}"><p class="err" id="a-name-err" hidden></p></div>
      <div class="field"><label class="label" for="a-desc">Description</label><input class="input" id="a-desc" maxlength="200" value="${esc(d.desc)}"><span class="hint">The forms and the review show this. The model also reads it when it suggests an archetype.</span></div>
      <div class="field"><div class="od-row" style="justify-content:space-between"><label class="label" for="a-ins">Instruction for the model</label><span class="xs muted" id="a-ins-c">${d.instruction.length} / 2000</span></div><textarea class="textarea" id="a-ins" rows="5" maxlength="2000">${esc(d.instruction)}</textarea><p class="err" id="a-ins-err" hidden></p></div>
      <label class="small" style="display:flex;gap:8px;align-items:center;min-height:32px"><input type="checkbox" id="a-lock" ${d.locked ? "checked" : ""}>Lock the order of slide types</label>
      <div id="a-lockbody">${lockBody(d)}</div>
      <div class="summary" id="a-sum">${archSummary(d)}</div>
      <div class="formbar"><button class="btn btn-primary" type="submit" id="a-save">Save</button><button class="link" type="button" id="a-discard">Discard changes</button><span class="od-fill"></span>${d.isNew ? "" : '<button class="link danger" type="button" id="a-del">Delete</button>'}</div>
    </form>`
        : `<div class="empty"><p>No archetypes yet. Make the first one. Until then, the model chooses the narrative of each run.</p></div>`
    }</div>`;
}

function bindArch() {
  const a = state.arch;
  const d = a.draft;
  const dirty = (v) => {
    a.dirty = v;
    const el = $("#a-dirty");
    if (el) el.innerHTML = v ? '<span class="dirty">Unsaved changes</span>' : "";
  };
  dirty(a.dirty);
  const guard = (fn) =>
    a.dirty
      ? confirmDlg("Discard the unsaved changes?", "This archetype has changes that are not saved.", "Discard", () => {
          a.dirty = false;
          fn();
        })
      : fn();
  const main = $("#main");
  const sum = () => ($("#a-sum").innerHTML = archSummary(d));
  main.onchange = (e) => {
    if (!d) return;
    const id = e.target.id;
    if (id === "a-lock") {
      d.locked = e.target.checked;
      if (d.locked && !d.steps.length) d.steps = defaultSteps();
      $("#a-lockbody").innerHTML = lockBody(d);
    } else if (id === "a-rmin" || id === "a-rmax") {
      const v = numOrNull(e.target.value);
      d[id === "a-rmin" ? "min" : "max"] = v;
      if (v != null) e.target.value = v;
    } else if (e.target.dataset.f) {
      const i = Number(e.target.closest(".step").dataset.i);
      const f = e.target.dataset.f;
      d.steps[i][f] = f === "type" ? e.target.value : clamp(Math.round(+e.target.value || 0), f === "max" ? 1 : 0, 10);
      if (f !== "type") e.target.value = d.steps[i][f];
    } else return;
    sum();
    dirty(true);
  };
  main.oninput = (e) => {
    if (!d) return;
    const id = e.target.id;
    if (id === "a-name") {
      d.name = e.target.value;
      $("#a-h").textContent = d.name || "Untitled archetype";
    } else if (id === "a-desc") d.desc = e.target.value;
    else if (id === "a-ins") {
      d.instruction = e.target.value;
      $("#a-ins-c").textContent = `${d.instruction.length} / 2000`;
    } else return;
    dirty(true);
  };
  main.onclick = (e) => {
    const p = e.target.closest("[data-pick]");
    if (p) {
      guard(() => {
        a.key = p.dataset.pick;
        a.draft = null;
        render();
      });
      return;
    }
    const b = e.target.closest("button");
    if (!b) return;
    if (b.id === "a-new") {
      guard(() => {
        a.draft = { key: null, name: "", desc: "", instruction: "", min: null, max: null, locked: false, steps: defaultSteps(), isNew: true };
        render().then(() => {
          dirty(true);
          $("#a-name").focus();
        });
      });
    } else if (b.id === "a-discard") {
      a.draft = null;
      a.dirty = false;
      render();
    } else if (b.id === "a-del") {
      confirmDlg(`Delete “${d.name}”?`, "Past runs keep their slides and show the archetype as deleted. New runs cannot use it.", "Delete", async () => {
        try {
          await api(`/api/archetypes/${encodeURIComponent(d.key)}`, { method: "DELETE" });
          await loadArchetypes();
          a.draft = null;
          a.key = null;
          a.dirty = false;
          render();
          toast(`Deleted “${d.name}”.`);
        } catch (err) {
          toast(err.message);
        }
      });
    } else if (b.id === "a-add") {
      const t = allTypeNames();
      d.steps.splice(Math.max(0, d.steps.length - 1), 0, { type: t[1] || t[0], min: 1, max: 1 });
      $("#a-lockbody").innerHTML = lockBody(d);
      sum();
      dirty(true);
      $(`#st-${Math.max(0, d.steps.length - 2)}`)?.focus();
    } else if (b.dataset.mv || b.hasAttribute("data-rm")) {
      const i = Number(b.closest(".step").dataset.i);
      let f = i;
      if (b.dataset.mv) {
        const j = i + Number(b.dataset.mv);
        [d.steps[i], d.steps[j]] = [d.steps[j], d.steps[i]];
        f = j;
      } else {
        d.steps.splice(i, 1);
        f = Math.max(0, i - 1);
      }
      $("#a-lockbody").innerHTML = lockBody(d);
      sum();
      dirty(true);
      $(`#st-${f}`)?.focus();
    }
  };
  const form = $("#af");
  if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const ne = $("#a-name-err");
    const ie = $("#a-ins-err");
    ne.hidden = !!d.name.trim();
    ne.textContent = d.name.trim() ? "" : "Give the archetype a name.";
    ie.hidden = !!d.instruction.trim();
    ie.textContent = d.instruction.trim() ? "" : "Write the instruction for the model.";
    if (!d.name.trim()) return $("#a-name").focus();
    if (!d.instruction.trim()) return $("#a-ins").focus();
    if (archProblems(d).length) {
      toast("Not saved. Fix the errors in the summary first.");
      return;
    }
    const btn = $("#a-save");
    btn.disabled = true;
    try {
      const saved = await api(d.isNew ? "/api/archetypes" : `/api/archetypes/${encodeURIComponent(d.key)}`, {
        method: d.isNew ? "POST" : "PUT",
        json: { name: d.name.trim(), description: d.desc.trim(), instruction: d.instruction.trim(), min_slides: d.min, max_slides: d.max, steps: d.locked ? d.steps : null },
      });
      await loadArchetypes();
      a.key = saved.key;
      a.draft = null;
      a.dirty = false;
      await render();
      toast(`Saved “${saved.name}”.`);
    } catch (err) {
      btn.disabled = false;
      toast(`Not saved. ${err.message}`);
    }
  };
}

/* ---------- Template editor: a template from images of a design ---------- */
const RC_ROLES = [
  ["every", "Every slide"],
  ["cover", "The cover"],
  ["rest", "Every slide after the cover"],
  ["middle", "The middle slides"],
  ["last", "The last slide"],
];
const RC_PREFIX = { every: "", cover: "cover_", rest: "slide_", middle: "slide_", last: "end_" };
const RC_FONTS = [
  ["Segoe UI", "Sans serif (system)"],
  ["Georgia", "Serif (system)"],
  ["Geist", "Geist"],
  ["EB Garamond", "EB Garamond"],
  ["Cinzel", "Cinzel"],
];
const RENDER_OF = { every: ["first", "middle", "last"], cover: ["first"], rest: ["middle", "last"], middle: ["middle"], last: ["last"] };
const ROLE_WORD = { first: "Cover", middle: "Middle slide", last: "Last slide" };

function rcState() {
  if (!state.rc) state.rc = { images: [], name: "", slug: "", heading: "Segoe UI", body: "Segoe UI", busy: false, result: null };
  return state.rc;
}

/** The same rule as the server: the images cover the cover, the middle and the last slide once each. */
function rcRoleProblem(images) {
  const covered = images.flatMap((im) => RENDER_OF[im.role]);
  for (const r of ["first", "middle", "last"]) {
    const n = covered.filter((c) => c === r).length;
    if (n > 1) return `Two images are for the ${ROLE_WORD[r].toLowerCase()}. Change the role of one image.`;
    if (n === 0) return `No image is for the ${ROLE_WORD[r].toLowerCase()}. Add an image or change a role.`;
  }
  return null;
}

function viewRecreate() {
  const rc = rcState();
  if (rc.result) return viewRecreateResult(rc);
  const problem = rc.images.length ? rcRoleProblem(rc.images) : null;
  return `<div class="rc">
    <div class="head" style="margin-bottom:var(--s5)"><h2>New template from images</h2><p>Add one to three images of a finished design. Edos finds the text, removes it from the image, and puts a text box where each block of text was. For a set, add the cover, a middle slide and the last slide.</p></div>
    <div class="field" style="max-width:520px"><label class="label" for="rc-files">Images of the design</label><input id="rc-files" type="file" accept="image/png,image/jpeg,image/webp" multiple><span class="hint">PNG, JPG or WEBP, all the same size. Edos does the work in this browser. Nothing leaves it until you create the template.</span><p class="err" id="rc-file-err" hidden></p></div>
    ${rc.images.map((im, k) => rcImageCard(im, k)).join("")}
    ${
      rc.images.length
        ? `<section class="rc-make" aria-labelledby="rc-make-h"><h2 id="rc-make-h">Make the template</h2>
      <div class="setpanel">
        <div class="field"><label class="label" for="rc-name">Name</label><input class="input" id="rc-name" maxlength="80" value="${esc(rc.name)}" placeholder="Spring series"></div>
        <div class="field"><label class="label" for="rc-slug">Slug</label><input class="input" id="rc-slug" maxlength="49" value="${esc(rc.slug)}" placeholder="spring-series"><span class="hint">Lower-case letters, digits and dashes.</span></div>
        <div class="field"><label class="label" for="rc-heading">Heading font</label><select class="select" id="rc-heading">${RC_FONTS.map(([v, l]) => `<option value="${esc(v)}" ${v === rc.heading ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
        <div class="field"><label class="label" for="rc-body">Body font</label><select class="select" id="rc-body">${RC_FONTS.map(([v, l]) => `<option value="${esc(v)}" ${v === rc.body ? "selected" : ""}>${esc(l)}</option>`).join("")}</select><span class="hint">Edos cannot read the font from the image. Pick the nearest one.</span></div>
      </div>
      ${problem ? `<p class="note" data-tone="err">${ic("alert")}<span>${esc(problem)}</span></p>` : ""}
      <p class="err" id="rc-err" role="alert"></p>
      <div class="formbar"><button class="btn btn-primary btn-lg" id="rc-create" ${problem || rc.busy ? "disabled" : ""}>${rc.busy ? `${ic("spin", "ic-spin")}Creating` : "Create the template"}</button><button class="link" id="rc-reset">Start again</button></div>
    </section>`
        : ""
    }
    <p class="small muted" style="margin-top:var(--s6)">To move the boxes of an image template by hand, open the <a href="/editor.html">box editor</a>.</p>
  </div>`;
}

function rcImageCard(im, k) {
  const slots = im.blocks.filter((b) => !b.keep).length;
  return `<section class="rc-card" data-img="${k}" aria-labelledby="rc-h-${k}">
    <div class="rc-top"><h3 id="rc-h-${k}">Image ${k + 1}</h3><span class="small muted">${esc(im.file)} · ${im.w} × ${im.h} · ${plural(im.blocks.length, "text block")} found · ${plural(slots, "slot")}</span><span class="od-fill"></span><button class="link danger" data-rc-remove="${k}">Remove</button></div>
    <div class="rc-body">
      <div class="rc-stage">
        <div class="seg" role="group" aria-label="Image view"><button type="button" data-rc-view="found" aria-pressed="${im.view !== "clean"}">Found text</button><button type="button" data-rc-view="clean" aria-pressed="${im.view === "clean"}">Text removed</button></div>
        <canvas class="rc-canvas" id="rc-canvas-${k}" width="${im.w}" height="${im.h}" style="aspect-ratio:${im.w} / ${im.h}" aria-label="Image ${k + 1} with the text boxes that Edos found"></canvas>
      </div>
      <div class="rc-side">
        <div class="field"><label class="label" for="rc-role-${k}">This image is for</label><select class="select" id="rc-role-${k}" data-rc-role="${k}">${RC_ROLES.map(([v, l]) => `<option value="${v}" ${v === im.role ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        ${
          im.blocks.length
            ? `<ol class="rc-blocks">${im.blocks
                .map(
                  (b, j) => `<li class="${b.keep ? "is-keep" : ""}"><span class="n">${j + 1}</span>
              <div class="rc-b-main"><label class="sr-only" for="rc-n-${k}-${j}">Slot name for block ${j + 1}</label><input class="input" id="rc-n-${k}-${j}" data-rc-name="${k}:${j}" value="${esc(b.name)}" ${b.keep ? "disabled" : ""}>
                <span class="xs muted">${b.size} px · ${plural(b.lines, "line")} · ${b.align} <span class="sw" style="background:${esc(b.color)}" aria-hidden="true"></span>${esc(b.color)}</span></div>
              <label class="small rc-check"><input type="checkbox" data-rc-slot="${k}:${j}" ${b.keep ? "" : "checked"}>Text slot</label>
              <label class="sr-only" for="rc-f-${k}-${j}">Font for block ${j + 1}</label><select class="select rc-font" id="rc-f-${k}-${j}" data-rc-font="${k}:${j}" ${b.keep ? "disabled" : ""}><option value="heading" ${b.font === "heading" ? "selected" : ""}>Heading font</option><option value="body" ${b.font === "body" ? "selected" : ""}>Body font</option></select></li>`,
                )
                .join("")}</ol><p class="hint">Clear "Text slot" for text that stays the same on every slide, such as a brand name. It stays in the image.</p>`
            : `<p class="note" data-tone="warn">${ic("alert")}<span>Edos found no text in this image. Text over a busy photo is hard to find. Add boxes in the box editor after you create the template.</span></p>`
        }
      </div>
    </div>
  </section>`;
}

/** Draws one image card: the original with numbered boxes, or the image with the text removed. */
function rcPaint(k) {
  const im = rcState().images[k];
  const c = document.getElementById(`rc-canvas-${k}`);
  if (!im || !c) return;
  const ctx = c.getContext("2d");
  if (im.view === "clean") {
    ctx.putImageData(rcClean(im), 0, 0);
    return;
  }
  ctx.putImageData(im.data, 0, 0);
  const lw = Math.max(2, Math.round(im.w / 360));
  ctx.font = `600 ${Math.round(im.w / 30)}px "Geist", system-ui, sans-serif`;
  im.blocks.forEach((b, j) => {
    ctx.lineWidth = lw;
    ctx.setLineDash(b.keep ? [lw * 4, lw * 3] : []);
    ctx.strokeStyle = b.keep ? "rgba(150,150,150,.95)" : "rgba(36,80,214,.95)";
    ctx.strokeRect(b.x - lw * 2, b.y - lw * 2, b.w + lw * 4, b.h + lw * 4);
    const label = String(j + 1);
    const pad = lw * 3;
    const tw = ctx.measureText(label).width + pad * 2;
    const th = Math.round(im.w / 30) + pad;
    ctx.fillStyle = b.keep ? "rgba(150,150,150,.95)" : "rgba(36,80,214,.95)";
    ctx.fillRect(b.x - lw * 2, Math.max(0, b.y - lw * 2 - th), tw, th);
    ctx.fillStyle = "#fff";
    ctx.fillText(label, b.x - lw * 2 + pad, Math.max(th - pad, b.y - lw * 2 - pad));
  });
  ctx.setLineDash([]);
}

/** The image with the text of every slot block removed. Kept text stays. */
function rcClean(im) {
  const copy = new ImageData(new Uint8ClampedArray(im.data.data), im.w, im.h);
  removeText(copy.data, im.w, im.h, im.blocks.filter((b) => !b.keep));
  return copy;
}

function rcDataUrl(imageData) {
  const c = document.createElement("canvas");
  c.width = imageData.width;
  c.height = imageData.height;
  c.getContext("2d").putImageData(imageData, 0, 0);
  return c.toDataURL("image/png");
}

function rcDefaultRoles(n) {
  return n === 1 ? ["every"] : n === 2 ? ["cover", "rest"] : ["cover", "middle", "last"];
}

/** Renames the slots of an image after its role changes, unless the person typed a name. */
function rcApplyPrefix(im) {
  for (const b of im.blocks) if (!b.edited) b.name = RC_PREFIX[im.role] + b.base;
}

async function rcLoad(files) {
  const rc = rcState();
  const err = $("#rc-file-err");
  const list = [...files].slice(0, 3 - rc.images.length);
  if (files.length + rc.images.length > 3) {
    err.hidden = false;
    err.textContent = "Add three images at most: the cover, a middle slide and the last slide.";
  }
  for (const file of list) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      err.hidden = false;
      err.textContent = `${file.name} is not a PNG, JPG or WEBP image.`;
      continue;
    }
    const bmp = await createImageBitmap(file);
    // Every image takes the size of the first one, so the template has one canvas size.
    const w = rc.images[0] ? rc.images[0].w : bmp.width;
    const h = rc.images[0] ? rc.images[0].h : bmp.height;
    if (rc.images[0] && Math.abs(bmp.width / bmp.height - w / h) > 0.01) {
      err.hidden = false;
      err.textContent = `${file.name} has another shape (${bmp.width} × ${bmp.height}). Use images with the same width and height as the first one.`;
      continue;
    }
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.drawImage(bmp, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const found = nameBlocks(detectText(data.data, w, h), w, h);
    const biggest = Math.max(1, ...found.map((b) => b.size));
    rc.images.push({
      file: file.name,
      w,
      h,
      data,
      view: "found",
      role: "every",
      blocks: found.map((b) => ({ ...b, base: b.name, edited: false, font: b.size >= biggest * 0.6 ? "heading" : "body" })),
    });
  }
  const roles = rcDefaultRoles(rc.images.length);
  rc.images.forEach((im, k) => {
    im.role = roles[k] || "every";
    rcApplyPrefix(im);
  });
  if (!rc.name && rc.images[0]) rc.name = rc.images[0].file.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim().slice(0, 60);
  if (!rc.slug && rc.name) rc.slug = rcSlug(rc.name);
}

const rcSlug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "my-template";

function rcRedraw(focusSel) {
  $("#rc-root").innerHTML = viewRecreate();
  rcState().images.forEach((_, k) => rcPaint(k));
  if (focusSel) $(focusSel)?.focus();
}

async function rcCreate() {
  const rc = rcState();
  const err = $("#rc-err");
  err.textContent = "";
  if (!/^[a-z0-9][a-z0-9-]{0,48}$/.test(rc.slug)) {
    err.textContent = "Give the template a slug: lower-case letters, digits and dashes.";
    $("#rc-slug").focus();
    return;
  }
  const slots = [];
  for (const im of rc.images) {
    for (const b of im.blocks.filter((x) => !x.keep)) {
      const s = slotFromBlock(b, im.w, im.h, im.blocks);
      s.style.family = b.font === "heading" ? rc.heading : rc.body;
      slots.push({ name: b.name.trim(), role: im.role, ...s });
    }
  }
  rc.busy = true;
  rcRedraw();
  try {
    const payload = {
      slug: rc.slug,
      name: rc.name || rc.slug,
      width: rc.images[0].w,
      height: rc.images[0].h,
      images: rc.images.map((im) => ({ role: im.role, clean: rcDataUrl(rcClean(im)), original: rcDataUrl(im.data) })),
      slots,
    };
    const out = await api("/api/templates/recreate", { method: "POST", json: payload });
    state.templates = await api("/api/templates");
    await loadArchetypes();
    const preview = await api(`/api/templates/${out.slug}/preview`, { method: "POST", json: { boxes: false } });
    rc.result = { slug: out.slug, id: out.id, preview: preview.images };
    rc.busy = false;
    toast(`Created ${rc.name || out.slug}.`);
    rcRedraw("#rc-result-h");
  } catch (e) {
    rc.busy = false;
    rcRedraw();
    $("#rc-err").textContent = `The template was not created. ${e.message}`;
  }
}

function viewRecreateResult(rc) {
  const r = rc.result;
  const t = styleById(r.id);
  const over = r.preview.flatMap((p) => p.overflow.map((s) => `${ROLE_WORD[p.role]}: ${s}`));
  return `<div class="rc">
    <div class="head" style="margin-bottom:var(--s5)"><h2 tabindex="-1" id="rc-result-h">${esc(t ? t.name : r.slug)} is ready</h2><p>On the left is your image. On the right is Edos with sample text in the new boxes. Check that the boxes sit where the text was, at about the same size.</p></div>
    ${over.length ? `<p class="note" data-tone="warn">${ic("alert")}<span>The sample text did not fit in: ${esc(over.join(", "))}. Make the box larger in the box editor.</span></p>` : ""}
    <div class="rc-compare">${r.preview
      .map(
        (p) => `<div class="rc-pair"><span class="sect-label">${ROLE_WORD[p.role]}</span><div class="rc-two"><figure><img src="/api/templates/${esc(r.slug)}/reference/${p.role}" alt="Your image for the ${ROLE_WORD[p.role].toLowerCase()}"><figcaption>Your design</figcaption></figure><figure><img src="${esc(p.url)}" alt="Edos render of the ${ROLE_WORD[p.role].toLowerCase()} with sample text"><figcaption>Edos</figcaption></figure></div></div>`,
      )
      .join("")}</div>
    <div class="formbar" style="margin-top:var(--s5)"><button class="btn btn-primary" id="rc-use">Use in a new run</button><a class="btn" href="/editor.html">Move the boxes in the box editor</a><button class="link" id="rc-new">Make another template</button></div>
  </div>`;
}

function bindRecreate() {
  const root = $("#rc-root");
  rcState().images.forEach((_, k) => rcPaint(k));
  root.addEventListener("change", async (e) => {
    const rc = rcState();
    const t = e.target;
    if (t.id === "rc-files") {
      $("#rc-file-err").hidden = true;
      t.disabled = true;
      await rcLoad(t.files);
      rcRedraw();
      return;
    }
    if (t.dataset.rcRole) {
      const im = rc.images[Number(t.dataset.rcRole)];
      im.role = t.value;
      rcApplyPrefix(im);
      rcRedraw(`#${t.id}`);
    } else if (t.dataset.rcSlot) {
      const [k, j] = t.dataset.rcSlot.split(":").map(Number);
      rc.images[k].blocks[j].keep = !t.checked;
      rcRedraw(`#${t.id}`);
    } else if (t.dataset.rcFont) {
      const [k, j] = t.dataset.rcFont.split(":").map(Number);
      rc.images[k].blocks[j].font = t.value;
    } else if (t.id === "rc-heading") rc.heading = t.value;
    else if (t.id === "rc-body") rc.body = t.value;
  });
  root.addEventListener("input", (e) => {
    const rc = rcState();
    const t = e.target;
    if (t.dataset.rcName) {
      const [k, j] = t.dataset.rcName.split(":").map(Number);
      const b = rc.images[k].blocks[j];
      b.name = t.value.toLowerCase().replace(/[^a-z0-9_]/g, "_");
      b.edited = true;
      if (t.value !== b.name) t.value = b.name;
    } else if (t.id === "rc-name") {
      const auto = rc.slug === rcSlug(rc.name) || !rc.slug;
      rc.name = t.value;
      if (auto) {
        rc.slug = rcSlug(t.value);
        $("#rc-slug").value = rc.slug;
      }
    } else if (t.id === "rc-slug") rc.slug = t.value.trim();
  });
  root.addEventListener("click", (e) => {
    const rc = rcState();
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.rcView) {
      const k = Number(b.closest("[data-img]").dataset.img);
      rc.images[k].view = b.dataset.rcView;
      b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
      rcPaint(k);
    } else if (b.dataset.rcRemove) {
      rc.images.splice(Number(b.dataset.rcRemove), 1);
      const roles = rcDefaultRoles(rc.images.length);
      rc.images.forEach((im, k) => {
        im.role = roles[k] || "every";
        rcApplyPrefix(im);
      });
      rcRedraw();
    } else if (b.id === "rc-create") rcCreate();
    else if (b.id === "rc-reset" || b.id === "rc-new") {
      state.rc = null;
      rcRedraw("#rc-files");
    } else if (b.id === "rc-use") {
      state.create.styleId = rc.result.id;
      state.create.archetype = "";
      state.rc = null;
      location.hash = "#/create";
      toast("The new template is selected for the next run.");
    }
  });
}

function viewEditorTab() {
  return `<div id="rc-root">${viewRecreate()}</div>`;
}
function viewImport() {
  return `<div class="empty" style="padding-top:0"><h2>Import and match is coming</h2><p>This screen will turn an HTML slide design into a style, map its text to slots, and show the match scores next to the original design.</p><p>Until then, use <code>npm run import-html</code>, <code>npm run match</code> and <code>npm run check</code> in the terminal.</p></div>`;
}
function viewDesign(tab) {
  const body = tab === "archetypes" ? viewArch() : tab === "editor" ? viewEditorTab() : tab === "import" ? viewImport() : viewStyles();
  return `<div class="wrap"><div class="head" style="margin-bottom:var(--s4)"><h1 tabindex="-1" class="pfocus">Design</h1></div>${designTabs(tab)}${body}</div>`;
}

/* ======================================================================
   Polling, router, settings, theme
   ====================================================================== */
function stopPoll() {
  clearTimeout(state.poll);
  state.poll = null;
}

/** Updates the screen in view while a run on it is at work. */
function schedulePoll() {
  stopPoll();
  const hash = location.hash;
  state.poll = setTimeout(async () => {
    if (location.hash !== hash) return;
    try {
      if (/^#\/runs\/\d+$/.test(hash) && state.run) {
        await refreshRun(false);
        if (isLive(state.run.status)) schedulePoll();
        else await loadTranscripts();
      } else if (/^#\/t\/\d+$/.test(hash) && state.t) {
        if (!state.t.ideas.some((i) => i.run && isLive(i.run.status))) return;
        const fresh = await api(`/api/transcripts/${state.t.id}`);
        if (location.hash !== hash) return;
        for (const idea of fresh.ideas) {
          const old = state.t.ideas.find((x) => x.id === idea.id);
          if (old && idea.run && JSON.stringify(old.run) !== JSON.stringify(idea.run)) {
            old.run = idea.run;
            $$(`[data-live-run="${idea.run.id}"]`).forEach((el) => (el.innerHTML = runLine(idea.run)));
          }
        }
        const list = $("#ilist");
        if (list && !list.contains(document.activeElement)) list.innerHTML = ideaList(state.t);
        schedulePoll();
      } else if (/^#\/t\/\d+\/results$/.test(hash) && state.results) {
        let live = false;
        for (const item of state.results) {
          if (!isLive(item.run.status)) continue;
          item.run = await api(`/api/runs/${item.run.id}`);
          const li = $(`[data-res="${item.run.id}"]`);
          if (li && !li.contains(document.activeElement)) li.innerHTML = resultBody(item.run, item.n);
          if (isLive(item.run.status)) live = true;
        }
        if (live) schedulePoll();
      }
    } catch {
      schedulePoll();
    }
  }, 1500);
}

/** Old links from the first dashboard still open the right screen. */
function legacy(hash) {
  const m = hash.match(/^#\/transcripts\/(\d+)/);
  if (m) return `#/t/${m[1]}`;
  if (/^#\/(transcripts|history)\/?$/.test(hash)) return "#/library";
  if (/^#\/runs\/?$/.test(hash)) return "#/create";
  if (/^#\/styles/.test(hash)) return "#/design/styles";
  if (/^#\/archetypes/.test(hash)) return "#/design/archetypes";
  return null;
}

let lastHash = "";
let firstRender = true;
async function render() {
  const hash = location.hash || "#/create";
  const moved = legacy(hash);
  if (moved) {
    history.replaceState(null, "", moved);
    return render();
  }
  // An archetype with unsaved changes asks before the route changes.
  if (state.arch.dirty && lastHash.startsWith("#/design/archetypes") && !hash.startsWith("#/design/archetypes")) {
    history.replaceState(null, "", lastHash);
    confirmDlg("Discard the unsaved changes?", "This archetype has changes that are not saved.", "Discard", () => {
      state.arch.dirty = false;
      state.arch.draft = null;
      location.hash = hash;
    });
    return;
  }
  stopPoll();
  const p = hash.replace(/^#\/?/, "").split("/");
  const sec = p[0] || "create";
  const main = $("#main");
  main.onclick = null;
  main.oninput = null;
  main.onchange = null;
  reviewKeys = null;
  state.proposal = null;
  let navSec = sec;
  let title = "Create";
  const stale = () => (location.hash || "#/create") !== hash;

  if (sec === "create") {
    await Promise.all([loadTranscripts(), loadLibraryRuns()]);
    if (stale()) return;
    main.innerHTML = viewCreate();
    bindCreate();
  } else if (sec === "t") {
    const id = Number(p[1]);
    let t;
    try {
      t = await api(`/api/transcripts/${id}`);
    } catch {
      toast(`Transcript ${id} was not found.`);
      location.hash = "#/library";
      return;
    }
    if (stale()) return;
    if (!state.t || state.t.id !== t.id) state.editing = false;
    state.t = t;
    navSec = "library";
    if (p[2] === "results") {
      state.results = await loadResults(t);
      if (stale()) return;
      main.innerHTML = viewResults(t, state.results);
      // A handler property that returns false cancels the click, so return nothing.
      main.onclick = (e) => {
        openFromClick(e);
      };
      title = "Results";
      schedulePoll();
    } else {
      main.innerHTML = viewReview(t);
      bindReview(t);
      title = "Review";
    }
  } else if (sec === "runs") {
    const id = Number(p[1]);
    try {
      state.run = await api(`/api/runs/${id}`);
    } catch {
      toast(`Run ${id} was not found.`);
      location.hash = "#/library";
      return;
    }
    if (stale()) return;
    main.innerHTML = viewRun(state.run);
    bindRun();
    navSec = "library";
    title = state.run.title || `Run ${id}`;
  } else if (sec === "library") {
    await Promise.all([loadTranscripts(), loadLibraryRuns()]);
    if (stale()) return;
    main.innerHTML = viewLibrary();
    bindLibrary();
    title = "Library";
  } else if (sec === "design") {
    const tab = p[1] || "styles";
    main.innerHTML = viewDesign(tab);
    title = "Design";
    if (tab === "archetypes") bindArch();
    else if (tab === "editor") bindRecreate();
    else if (tab === "styles") {
      main.onclick = (e) => {
        const b = e.target.closest("[data-use]");
        if (!b) return;
        const s = styleById(b.dataset.use);
        state.create.styleId = s.id;
        if (state.create.archetype && !fitFor(archByKey(state.create.archetype), s)?.ok) state.create.archetype = "";
        location.hash = "#/create";
        toast(`${s.name} is selected for the next run.`);
      };
    }
  } else {
    location.hash = "#/create";
    return;
  }

  $$(".nav a").forEach((x) => (x.dataset.nav === navSec ? x.setAttribute("aria-current", "page") : x.removeAttribute("aria-current")));
  document.title = `${title} · Edos`;
  const changed = hash.split("/").slice(0, 3).join("/") !== lastHash.split("/").slice(0, 3).join("/");
  lastHash = hash;
  if (!firstRender && changed) {
    $(".pfocus")?.focus();
    window.scrollTo(0, 0);
  }
  firstRender = false;
}
window.addEventListener("hashchange", render);
window.addEventListener("beforeunload", (e) => {
  if (state.arch.dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});

// Settings popover
const setBtn = $("#set-btn");
const setPop = $("#set-pop");
const closeSet = (focus) => {
  setPop.hidden = true;
  setBtn.setAttribute("aria-expanded", "false");
  if (focus) setBtn.focus();
};
setBtn.addEventListener("click", () => {
  const open = setPop.hidden;
  setPop.hidden = !open;
  setBtn.setAttribute("aria-expanded", open);
  if (open) setPop.querySelector("button").focus();
});
document.addEventListener("click", (e) => {
  if (!setPop.hidden && !e.target.closest(".settings")) closeSet(false);
  const mp = $("#t-more-pop");
  if (mp && !mp.hidden && !e.target.closest(".morepop")) {
    mp.hidden = true;
    $("#t-more")?.setAttribute("aria-expanded", "false");
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !setPop.hidden) closeSet(true);
});
function syncTheme() {
  let pref = "system";
  try {
    pref = localStorage.getItem("edos2:theme") || "system";
  } catch {}
  $$("[data-theme-set]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.themeSet === pref));
}
$$("[data-theme-set]").forEach((b) =>
  b.addEventListener("click", () => {
    const v = b.dataset.themeSet;
    try {
      localStorage.setItem("edos2:theme", v);
    } catch {}
    const t = v === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : v;
    document.documentElement.setAttribute("data-theme", t);
    syncTheme();
  }),
);
syncTheme();

function showHealth(h) {
  $("#set-src").textContent = !h ? "Unknown" : h.contentSource === "mock" ? "Mock (free test). Set DEEPSEEK_API_KEY on the server to use DeepSeek." : "DeepSeek";
  $("#set-vision").textContent = !h ? "Unknown" : h.visionCheck === "off" ? "Off. Set OPENAI_API_KEY on the server to turn it on." : `On (${h.visionCheck})`;
  $("#set-workers").textContent = h ? `${plural(h.jobConcurrency, "worker")}. An operator sets this on the server.` : "Unknown";
}

(async function start() {
  const [templates, health] = await Promise.all([api("/api/templates").catch(() => []), api("/api/health").catch(() => null), loadArchetypes()]);
  state.templates = templates;
  state.health = health;
  showHealth(health);
  const first = templates.find(isTyped) || templates[0];
  state.create.styleId = first ? first.id : null;
  await render();
})();
