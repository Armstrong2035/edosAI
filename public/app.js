/* ======================================================================
   Edos dashboard, v2.
   The screens and the behaviour follow the v2 design export. The data comes
   from the server API: transcripts with their arcs (ideas in older transcripts), runs, styles and archetypes.
   ====================================================================== */
import { detectText, nameBlocks, removeText, slotFromBlock } from "./recreate.js";
import { createIntelModule } from "./intel.js";
import { createDirectionsModule } from "./directions.js";
import { createBrandsModule } from "./brands.js";
import { STYLE_SLUG, createNewStyleModule, slugFrom } from "./newStyle.js";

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
const SPLIT_AT = 1500; // a text of this length or more goes to the arc finder
const state = {
  health: null,
  templates: [],
  archetypes: [],
  transcripts: [],
  // brandId is a brand id, "none" for the styles with no brand, or null until the form picks one.
  create: { text: "", brandId: null, styleIds: null, variants: 2, archetype: "", route: null, ytUrl: "", ytTitle: "" },
  focus: {}, // transcript id → index of the arc or idea in view
  done: {}, // transcript id → true after the last decision
  editing: false,
  runView: {},
  cmp: {},
  openText: {},
  lib: { q: "", f: "all", brand: "all" },
  t: null, // the open transcript
  run: null, // the open run
  results: null, // the runs on the results page
  proposal: null, // a refine preview that waits for "Use this"
  arch: { key: null, draft: null, dirty: false },
  poll: null,
  pending: {}, // arc or idea id → the promise of its last save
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
/** The styles of a list of ids that still exist. */
const stylesIn = (ids) => (ids || []).map(styleById).filter(Boolean);
/** The names of a list of styles, such as "Bold Quote + Dark Gradient". */
const styleNames = (list) => (list.length <= 2 ? list.map((s) => s.name).join(" + ") : `${list[0].name} + ${list.length - 1} more`);

/** The fit of an archetype to a list of styles. It fits when it fits each style. Its count spans the counts of the styles. */
function fitAll(a, styles) {
  const fits = styles.map((s) => fitFor(a, s));
  const bad = fits.find((f) => f && !f.ok);
  if (!a || !styles.length || bad || fits.some((f) => !f)) return { ok: false, problem: bad ? bad.problem : "", count: null };
  return { ok: true, problem: "", count: { min: Math.min(...fits.map((f) => f.count.min)), max: Math.max(...fits.map((f) => f.count.max)) } };
}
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

/** Every style, under the name of its brand, as [brand name, styles] pairs. The styles with no brand come last. */
function stylesByBrand() {
  const groups = new Map();
  for (const t of state.templates) {
    const g = brands.brandOfStyle(t.id)?.name || "No brand";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(t);
  }
  return [...groups.entries()].sort(([a], [b]) => (a === "No brand") - (b === "No brand"));
}

/** The archetype options for a list of styles. One that a style of the list cannot use is disabled, or left out. */
function archOptions(styles, sel, opts = {}) {
  const unfit = styles.length > 1 ? "not for each of these styles" : "not for this style";
  return (
    `<option value="" ${sel ? "" : "selected"}>Let the model choose</option>` +
    state.archetypes
      .map((a) => {
        const fit = fitAll(a, styles);
        const mark = opts.suggested === a.key ? " (suggested)" : "";
        if (!fit.ok) return opts.hideUnfit ? "" : `<option value="${esc(a.key)}" disabled>${esc(a.name)} · ${unfit}</option>`;
        return `<option value="${esc(a.key)}" ${a.key === sel ? "selected" : ""}>${esc(a.name)} · ${countText(fit.count)} slides${mark}</option>`;
      })
      .join("")
  );
}

function updateNavCount() {
  const n = state.transcripts.reduce((a, t) => a + t.counts.draft, 0);
  $("#nav-count").innerHTML = n ? ` <span class="count" aria-label="${plural(n, "draft")} to review">${n}</span>` : "";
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
      const edited = s.edited && s.edited.length;
      return `<div role="listitem"><button type="button" class="thumb ${failed ? "is-failed" : ""} ${flag ? "is-flag" : ""}" data-open="${run.id}:${g.template_id}:${v.id}:${k}" aria-label="Open slide ${k}, ${esc(tl)}${failed ? ", overflow" : ""}${flag ? ", vision check" : ""}${edited ? ", edited by hand" : ""}"><img class="slimg" src="${esc(s.image_url)}" alt="" loading="lazy" style="--ar:${ar}"><span class="cap"><span class="mono">${pad2(k)}</span><span class="t">${esc(tl)}</span>${failed ? '<span class="flag">· Overflow</span>' : ""}${flag ? '<span class="flag">· Check</span>' : ""}${edited ? '<span class="ed">· Edited</span>' : ""}</span></button></div>`;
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
  return `<div class="wrap create">
    <div class="pagehead"><div><p class="eyebrow">Create</p><h1 tabindex="-1" class="pfocus">Turn one talk into a week of carousels</h1></div>
      <p class="lede">Edos finds the arcs in a long text for you to review. An arc is one claim of the speaker that can carry one carousel. A short text goes straight to one run.</p></div>
    <form id="cf" class="create-grid" novalidate>
      <section class="card compose" aria-label="Input">
        <div class="ytrow">
          <label class="ytfield">${ic("play")}<span class="sr-only">YouTube link</span><input id="cf-yt" type="text" placeholder="Paste a YouTube link to fetch its transcript" value="${esc(c.ytUrl)}"></label>
          <button type="button" class="btn" id="cf-yt-go">Fetch transcript</button>
        </div>
        <label class="sr-only" for="cf-text">Input text</label>
        <textarea class="textarea" id="cf-text" placeholder="Or paste a transcript or a short text here" aria-describedby="cf-count cf-route cf-err">${esc(c.text)}</textarea>
        <p class="err" id="cf-err" hidden></p>
        <div class="compose-meta">
          <div class="od-cluster"><span id="cf-count" class="count-text" aria-live="polite"></span><span id="cf-route" class="route-chip" aria-live="polite"></span></div>
          <div class="od-cluster"><button type="button" class="btn btn-sm" id="cf-ex-t">Example transcript</button><button type="button" class="btn btn-sm" id="cf-ex-s">Example short text</button></div>
        </div>
      </section>
      <aside class="card output" aria-labelledby="out-h">
        <div class="output-head"><h2 class="eyebrow" id="out-h">Output</h2><a href="#/design/brands">Manage brands</a></div>
        <div id="cf-setline" class="od-stack" style="--od-gap:18px"></div>
        <div class="output-foot"><p id="cf-sum"></p><button class="btn btn-primary btn-lg" type="submit" id="cf-go">Find the arcs</button></div>
      </aside>
    </form>
    <section class="recent" aria-labelledby="rc-h"><h2 id="rc-h" class="eyebrow">Recent</h2>${recentCards(libItems().slice(0, 4))}</section>
  </div>`;
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
/** The aspect ratio of a style, such as 4:5. */
const aspectOf = (t) => {
  const g = gcd(t.width, t.height) || 1;
  return `${t.width / g}:${t.height / g}`;
};
const styleFacts = (t) => `${aspectOf(t)} · ${t.min_slides}–${t.max_slides} slides`;
const ROUTES = [
  ["auto", "By length"],
  ["split", "Find arcs"],
  ["single", "One run"],
];

/** The brand of the Create form: the brand it picked, or the brand of its first style. */
function createBrandKey(c) {
  const options = brands.choices();
  if (c.brandId !== null && options.some((o) => brands.sameKey(o.key, c.brandId))) return c.brandId;
  const styles = stylesIn(c.styleIds);
  if (styles.length) return brands.keyOfStyle(styles[0].id);
  return options.length ? options[0].key : "none";
}

/**
 * Keeps the styles of the Create form inside its brand. A list of null means
 * that the person did not choose yet, so the form takes the first style of
 * the brand. It returns the styles of the brand.
 */
function fitCreateToBrand(c) {
  c.brandId = createBrandKey(c);
  const list = brands.stylesFor(c.brandId);
  if (c.styleIds === null) {
    const first = list.find(isTyped) || list[0];
    c.styleIds = first ? [first.id] : [];
  }
  c.styleIds = c.styleIds.filter((id) => list.some((t) => t.id === id));
  const chosen = stylesIn(c.styleIds);
  if (c.archetype && chosen.length && !fitAll(archByKey(c.archetype), chosen).ok) c.archetype = "";
  return list;
}

/** The brand picker of the output card: the avatar, the brand and its facts. */
function brandPickHTML(key) {
  const brand = brands.sameKey(key, "none") ? null : brands.byId(key);
  const options = brands
    .choices()
    .map((o) => `<option value="${o.key}" ${brands.sameKey(o.key, key) ? "selected" : ""}>${esc(o.label)}</option>`)
    .join("");
  return `<div class="brandpick">${brands.avatar(brand, 40)}<div class="brandpick-text"><label class="sr-only" for="cf-brand">Brand</label><select class="brandpick-select" id="cf-brand">${options}</select><span class="hint">${esc(brands.meta(brand, key))}</span></div></div>`;
}

/** The settings of the output card. The panel is always open, so each control keeps an id for focus. */
function setlineHTML(c, list) {
  if (!brands.choices().length) return `<p class="err">No styles found. Make a brand and its styles on the Brands screen.</p>`;
  const pick = brandPickHTML(c.brandId);
  if (!list.length) {
    const brand = brands.byId(c.brandId);
    return `${pick}<p class="hint">${esc(brand ? brand.name : "This brand")} has no styles yet. <a href="#/design/new-style${brand ? `/${brand.id}` : ""}">Add a style to it</a>.</p>`;
  }
  const r = routeOf(c);
  const chosen = stylesIn(c.styleIds);
  const styleList = `<fieldset class="stylelist"><legend class="label">${r === "split" ? "Styles for the arcs" : "Styles"} · ${chosen.length} of ${list.length}</legend><div class="od-scroll" style="max-height:260px">${list
    .map((t) => `<label><input type="checkbox" id="cf-style-${t.id}" data-style="${t.id}" ${c.styleIds.includes(t.id) ? "checked" : ""}>${esc(t.name)}<span class="meta">${styleFacts(t)}</span></label>`)
    .join("")}</div>${r === "split" ? `<span class="hint">Each arc starts with these styles. You can change the styles of one arc when you review it.</span>` : ""}</fieldset>`;
  const archField =
    r === "split" ? "" : `<div class="field"><label class="label" for="cf-arch">Archetype</label><select class="select" id="cf-arch" ${chosen.length ? "" : "disabled"}>${archOptions(chosen, c.archetype)}</select></div>`;
  return `${pick}${styleList}
    <div class="two-up">
      <div class="field"><label class="label" for="cf-var">${r === "split" ? "Variants for each arc" : "Variants"}</label><div class="stepper"><button type="button" class="btn" data-step="-1" aria-label="Fewer variants">${ic("minus")}</button><input class="input" id="cf-var" type="number" min="1" max="10" value="${c.variants}"><button type="button" class="btn" data-step="1" aria-label="More variants">${ic("plus")}</button></div></div>
      ${archField}
    </div>
    <div class="field"><span class="label" id="cf-route-l">Route</span><div class="seg" role="group" aria-labelledby="cf-route-l">${ROUTES.map(
      ([v, n]) => `<button type="button" id="cf-route-${v}" data-route="${v}" aria-pressed="${(c.route || "auto") === v}">${n}</button>`,
    ).join("")}</div></div>`;
}

/** What one approval or one run makes: styles × variants = carousels. */
function outputSummary(c) {
  const styles = stylesIn(c.styleIds).length;
  if (!styles) return brands.stylesFor(c.brandId).length ? "Check at least one style." : "";
  return `${routeOf(c) === "split" ? "Each approved arc" : "This run"} → <b>${plural(styles, "style")} × ${plural(c.variants, "variant")}</b> = ${plural(styles * c.variants, "carousel")}`;
}

function bindCreate() {
  const c = state.create;
  const ta = $("#cf-text");
  // A redraw removes the focused field. Its blur can send a second change
  // event while the first redraw runs, so a redraw does not start inside one.
  let painting = false;
  const paint = (keepFocus) => {
    if (painting) return;
    painting = true;
    try {
      paintNow(keepFocus);
    } finally {
      painting = false;
    }
  };
  const paintNow = (keepFocus) => {
    const n = ta.value.trim().length;
    const r = routeOf(c);
    const min = minFor(r);
    $("#cf-count").textContent = n < min ? `${n} characters · at least ${min}` : `${n.toLocaleString()} characters`;
    $("#cf-route").textContent = n < 40 ? "" : r === "split" ? "Edos will find the arcs in this" : "Edos will make one run from this";
    $("#cf-go").textContent = r === "split" ? "Find the arcs" : "Generate";
    // The redraw replaces the settings controls. Give focus back to the control that had it.
    const focused = document.activeElement;
    const fid = focused && $("#cf-setline").contains(focused) ? focused.id : "";
    const list = fitCreateToBrand(c);
    $("#cf-setline").innerHTML = setlineHTML(c, list);
    $("#cf-sum").innerHTML = outputSummary(c);
    if (keepFocus && fid && $("#" + fid)) $("#" + fid).focus();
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
      toast("Transcript fetched. Find the arcs when you are ready.");
    } catch (e) {
      err(`The transcript did not load. ${e.message}`);
    } finally {
      ytGo.disabled = false;
      ytGo.innerHTML = ytLabel;
    }
  });
  $("#cf-setline").addEventListener("change", (e) => {
    const id = e.target.id;
    if (id === "cf-brand") {
      // The new brand starts from its first style. fitCreateToBrand picks it.
      c.brandId = e.target.value === "none" ? "none" : Number(e.target.value);
      c.styleIds = null;
    } else if (e.target.dataset && e.target.dataset.style) {
      const sid = Number(e.target.dataset.style);
      const rest = c.styleIds.filter((x) => x !== sid);
      c.styleIds = e.target.checked ? [...rest, sid] : rest;
    } else if (id === "cf-var") c.variants = clamp(Math.round(+e.target.value || 1), 1, 10);
    else if (id === "cf-arch") c.archetype = e.target.value;
    paint(true);
  });
  $("#cf-setline").addEventListener("click", (e) => {
    const rb = e.target.closest("[data-route]");
    if (rb) {
      c.route = rb.dataset.route === "auto" ? null : rb.dataset.route;
      paint(true);
      return;
    }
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
      err(n ? `Add ${min - n} more characters. Edos needs at least ${min}${r === "split" ? " to find the arcs in a text" : ""}.` : `Paste the text first. Edos needs at least ${min} characters.`);
      ta.focus();
      return;
    }
    if (!stylesIn(c.styleIds).length) {
      err(brands.stylesFor(c.brandId).length ? "Check at least one style first." : "This brand has no styles yet. Add a style to it on the Brands screen.");
      return;
    }
    if (r === "split") startSplit();
    else startSingle(err);
  });
}

async function startSplit() {
  const c = state.create;
  const main = $("#main");
  const steps = ["Read the transcript", "Map its sections", "Find the arcs"];
  let k = 0;
  const paintW = () => {
    main.innerHTML = `<div class="wrap narrow"><div class="waiting" role="status" aria-live="polite"><h1 tabindex="-1" class="pfocus">Finding the arcs</h1><p class="muted">A long transcript can take a minute. Stay on this page until the arcs open.</p><ol>${steps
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
    const { id } = await api("/api/transcripts", { method: "POST", json: { input_text: c.text, template_ids: c.styleIds, variants: c.variants, title: c.ytTitle || undefined } });
    clearInterval(timer);
    c.text = "";
    c.ytTitle = "";
    c.ytUrl = "";
    const t = await api(`/api/transcripts/${id}`);
    await loadTranscripts();
    toast(`Edos found ${plural(t.ideas.length, noun(t))}. Review them one at a time.`);
    location.hash = `#/t/${id}`;
  } catch (e) {
    clearInterval(timer);
    await render();
    const el = $("#cf-err");
    if (el) {
      el.hidden = false;
      el.textContent = `Edos did not find the arcs. ${e.message}`;
    }
  }
}

async function startSingle(err) {
  const c = state.create;
  const btn = $("#cf-go");
  btn.disabled = true;
  const styles = stylesIn(c.styleIds);
  const templateIds = styles.map((s) => s.id);
  const arch = c.archetype && fitAll(archByKey(c.archetype), styles).ok ? c.archetype : null;
  try {
    const { id } = await api("/api/runs", { method: "POST", json: { input_text: c.text, template_ids: templateIds, variants_per_template: c.variants, archetype: arch } });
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
/** A transcript holds arcs, or ideas when it is from before arcs. The words follow its kind. */
const noun = (x) => (x.kind === "arc" ? "arc" : "idea");
const Noun = (x) => (x.kind === "arc" ? "Arc" : "Idea");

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
      <details class="disc setcard" id="t-set"><summary id="t-set-sum">${setSummary(t)}</summary>
        <div class="setpanel" style="max-width:560px">${transcriptStylesHTML(t)}
        <div class="field"><label class="label" for="t-var">Variants for each ${noun(t)}</label><input class="input" id="t-var" type="number" min="1" max="10" value="${t.variants}" style="max-width:96px"><span class="hint">Applies to ${noun(t)}s that you approve from now on.</span></div></div></details>
    </div>
    <p class="progress">${progressHTML(t)}</p>
    <div class="tl" role="group" aria-label="${Noun(t)}s on the transcript timeline">${timelineButtons(t)}</div>
    <div class="tl-ticks" aria-hidden="true">${t.timed ? `<span>0:00</span><span>${esc(t.duration_text)}</span>` : "<span>Start</span><span>End</span>"}</div>
    <div class="review">
      <nav class="card" aria-label="${Noun(t)}s"><ol class="ilist" id="ilist">${ideaList(t)}</ol><div class="ilist-foot" id="ilist-foot">${left > 1 ? `<button class="link" id="t-all">Approve the ${left} remaining ${noun(t)}s</button>` : ""}</div></nav>
      <section class="card" id="focus" aria-live="polite">${focusHTML(t)}</section>
    </div></div>`;
}

/** The styles that the run of an arc uses: its own list, or the list of its transcript. */
const ideaStyles = (t, i) => stylesIn(i.template_ids ?? t.template_ids);

const setSummary = (t) => {
  const list = stylesIn(t.template_ids);
  if (!list.length) return "Pick the styles for the runs";
  const own = t.ideas.filter((i) => i.status !== "approved" && i.template_ids).length;
  const ownText = own ? ` · ${plural(own, noun(t))} with ${own === 1 ? "its" : "their"} own styles` : "";
  return `Runs use ${esc(styleNames(list))} · ${plural(t.variants, "variant")} for each ${noun(t)}${ownText}`;
};

/** The style checklist of the transcript settings: every style, under the name of its brand. */
function transcriptStylesHTML(t) {
  const chosen = t.template_ids;
  return `<fieldset class="stylelist" id="t-styles"><legend class="label">Styles for the runs · ${stylesIn(chosen).length}</legend><div class="od-scroll" style="max-height:320px">${stylesByBrand()
    .map(
      ([g, list]) =>
        `<span class="sect-label stylelist-group">${esc(g)}</span>${list
          .map((s) => `<label><input type="checkbox" id="t-style-${s.id}" data-tstyle="${s.id}" ${chosen.includes(s.id) ? "checked" : ""}>${esc(s.name)}<span class="meta">${styleFacts(s)}</span></label>`)
          .join("")}`,
    )
    .join("")}</div><span class="hint">Each ${noun(t)} that has no styles of its own uses these.</span></fieldset>`;
}

/**
 * The style chips of a draft arc. A pressed chip is a style of the arc. The
 * chips offer the styles of the brands of the arc, in the order of the style
 * list, so that a chip stays in its place when it changes.
 */
function arcStylesHTML(t, i) {
  const chosen = ideaStyles(t, i);
  const ids = chosen.map((s) => s.id);
  const keys = [...new Set(ids.map((id) => String(brands.keyOfStyle(id))))];
  const offered = chosen.length
    ? state.templates.filter((s) => ids.includes(s.id) || keys.includes(String(brands.keyOfStyle(s.id))))
    : state.templates;
  const n = chosen.length;
  const count = n ? `${plural(n, "style")} × ${plural(t.variants, "variant")} = ${plural(n * t.variants, "carousel")}` : "No style yet";
  const source = i.template_ids
    ? `Its own styles · <button type="button" class="link" id="i-styles-reset">Use the transcript styles</button>`
    : "The styles of the transcript";
  return `<div class="arc-styles"><span class="sect-label" id="i-styles-l">Styles for this ${noun(t)}</span>
    <div class="stylechips" role="group" aria-labelledby="i-styles-l">${offered
      .map((s) => {
        const on = ids.includes(s.id);
        return `<button type="button" class="stylechip" id="i-style-${s.id}" data-arcstyle="${s.id}" aria-pressed="${on}">${ic(on ? "check" : "plus")}${esc(s.name)}</button>`;
      })
      .join("")}</div>
    <p class="small muted">${count} · ${source}</p></div>`;
}
const progressHTML = (t) => {
  const left = drafts(t);
  return `<strong>${approvedCount(t)} of ${t.ideas.length} approved</strong><span class="muted">${left ? plural(left, noun(t)) + " to review" : `All ${noun(t)}s reviewed`}</span>`;
};
function timelineButtons(t) {
  const c = curIdx(t);
  return t.ideas
    .map((i, k) => `<button type="button" data-go="${k}" data-s="${i.status === "rejected" ? "skipped" : i.status}" style="--w:${partCount(i)}" aria-current="${k === c}" aria-label="${Noun(t)} ${i.position}, ${esc(i.title)}, ${ideaStateText(i)}, ${esc(ideaPlace(t, i))}">${i.position}</button>`)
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

/** The setting of an arc: text that a reader needs, but that the run does not get. */
function contextHTML(i) {
  if (!i.context_text) return "";
  const when = i.context_time_text ? ` · <span class="mono">${esc(i.context_time_text)}</span>` : "";
  return `<details class="disc"><summary>Context${when}</summary><p class="small muted" style="margin-top:8px">${esc(i.context_text)}</p><p class="hint">The setting of the arc. The run does not use this text.</p></details>`;
}

function planHTML(i, styles) {
  const a = archByKey(i.archetype);
  const sug = archByKey(i.suggested);
  let why;
  if (i.archetype && i.archetype === i.suggested) why = `The model suggests this.${i.suggested_reason ? " " + esc(i.suggested_reason) : ""}`;
  else if (sug && i.archetype !== i.suggested) why = `You changed this from ${esc(sug.name)}.`;
  else why = a ? "" : "The model chooses the narrative and the slide types when the run starts.";
  if (!a) return `<div class="plan"><span class="sect-label">Planned slides</span><p><strong>Let the model choose</strong></p>${why ? `<p class="why">${why}</p>` : ""}</div>`;
  const fit = fitAll(a, styles);
  return `<div class="plan"><span class="sect-label">Planned slides</span><p><strong>${esc(a.name)}</strong> <span class="muted small">· ${fit.ok ? countText(fit.count) : esc(a.range_text)} slides</span></p>${a.steps ? orderChips(a.steps) : a.description ? `<p class="desc">${esc(a.description)}</p>` : ""}${fit.problem ? `<p class="err">${esc(fit.problem)}</p>` : ""}${why ? `<p class="why">${why}</p>` : ""}</div>`;
}

function nextDraftBtn(t) {
  const d = t.ideas.findIndex((x) => x.status === "draft");
  return d < 0 ? "" : `<button class="link" data-go="${d}">Next ${noun(t)} to review</button>`;
}

function focusHTML(t) {
  if (!t.ideas.length) return `<div class="done-state"><h2>No ${noun(t)}s</h2><p class="muted">Edos found no ${noun(t)}s in this transcript.</p></div>`;
  if (!t.ideas.some((x) => x.status === "draft") && state.done[t.id]) {
    return `<div class="done-state"><h2>All ${noun(t)}s reviewed</h2><p class="muted">${plural(approvedCount(t), noun(t))} approved. The runs work in the background.</p><a class="btn btn-primary btn-lg" href="#/t/${t.id}/results">See the results</a></div>`;
  }
  const i = t.ideas[curIdx(t)];
  const styles = ideaStyles(t, i);
  const meta = `<div class="idea-meta"><span class="mono">${Noun(t)} ${i.position} of ${t.ideas.length}</span><span class="mono">${esc(ideaPlace(t, i))}</span><span id="saved"></span></div>`;
  const head = `${meta}<h2 id="i-h">${esc(i.title)}</h2><p class="sum" id="i-sum">${esc(i.summary)}</p>`;
  if (i.status === "approved") {
    return `<div class="idea">${head}${i.run ? `<div class="od-row" data-live-run="${i.run.id}">${runLine(i.run)}</div>` : ""}<div class="acts">${i.run ? `<a class="btn btn-primary" href="#/runs/${i.run.id}">Open the run</a>` : ""}${nextDraftBtn(t)}</div></div>`;
  }
  if (i.status === "rejected") {
    return `<div class="idea">${head}<p class="muted">You skipped this ${noun(t)}. Edos does not make a run for it.</p><div class="acts"><button class="btn" id="i-restore">Restore</button>${nextDraftBtn(t)}</div></div>`;
  }
  return `<div class="idea">${head}
    <div><span class="sect-label">From the transcript</span><div class="excerpt">${excerptHTML(t, i)}</div></div>
    ${contextHTML(i)}
    ${planHTML(i, styles)}
    ${arcStylesHTML(t, i)}
    <p class="err idea-err" id="i-err"></p>
    <div class="acts"><button class="btn btn-primary btn-lg" id="i-approve">Approve and generate</button><button class="btn btn-lg" id="i-skip">Skip</button><button class="link" id="i-edit" aria-expanded="${state.editing}" aria-controls="i-editp">${state.editing ? "Close the editor" : "Edit"}</button></div>
    <p class="keys"><span><kbd>A</kbd> approve</span><span><kbd>S</kbd> skip</span><span><kbd>E</kbd> edit</span><span><kbd>↑</kbd> <kbd>↓</kbd> other ${noun(t)}s</span></p>
    ${state.editing ? editHTML(t, i, styles) : ""}
  </div>`;
}

function editHTML(t, i, styles) {
  const span = [i.ranges[0][0], i.ranges[i.ranges.length - 1][1]];
  const partOpt = (sel) =>
    t.segments
      .map((s, k) => `<option value="${k}" ${k === sel ? "selected" : ""}>${t.timed ? fmtTime(s.start) : `Part ${k + 1}`} · ${esc(s.text.split(/\s+/).slice(0, 6).join(" "))}…</option>`)
      .join("");
  return `<div class="edit" id="i-editp">
    <div class="edit-grid">
      <div class="field full"><label class="label" for="e-title">Title</label><input class="input" id="e-title" maxlength="120" value="${esc(i.title)}"></div>
      <div class="field full"><label class="label" for="e-sum">${t.kind === "arc" ? "Central idea" : "Summary"}</label><textarea class="textarea" id="e-sum" rows="2" maxlength="300">${esc(i.summary)}</textarea></div>
      <div class="field"><label class="label" for="e-from">From</label><select class="select" id="e-from">${partOpt(span[0])}</select></div>
      <div class="field"><label class="label" for="e-to">To</label><select class="select" id="e-to">${partOpt(span[1])}</select></div>
      ${i.ranges.length > 1 ? `<p class="hint full">This ${noun(t)} has ${i.ranges.length} parts that are apart. A new From or To makes it one part.</p>` : ""}
      <div class="field full"><label class="label" for="e-arch">Narrative archetype</label><select class="select" id="e-arch" ${styles.length ? "" : "disabled"}>${styles.length ? archOptions(styles, i.archetype || "", { suggested: i.suggested, hideUnfit: true }) : "<option>Pick a style first</option>"}</select></div>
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
    $("#ilist-foot").innerHTML = left > 1 ? `<button class="link" id="t-all">Approve the ${left} remaining ${noun(t)}s</button>` : "";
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
      if (!ideaStyles(t, i).length) {
        showErr(`Pick at least one style for this ${noun(t)} first.`);
        return;
      }
      busy = true;
      try {
        await (state.pending[i.id] || Promise.resolve());
        const idea = await api(`/api/ideas/${i.id}/approve`, { method: "POST", json: {} });
        putIdea(t, idea);
        toast(`Approved ${noun(t)} ${i.position}. Run ${idea.run ? idea.run.id : ""} started.`);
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
        toast(`Skipped ${noun(t)} ${i.position}.`);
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

  /** Gives the arc a new style list, or the list of its transcript again with null. */
  const saveArcStyles = async (i, ids, focusSel) => {
    const had = i.archetype;
    await save({ template_ids: ids }, true, focusSel);
    const fresh = t.ideas.find((x) => x.id === i.id);
    if (had && fresh && !fresh.archetype) toast(`${archByKey(had)?.name || "The archetype"} does not fit each style. The model chooses the archetype now.`);
    $("#t-set-sum").innerHTML = setSummary(t);
  };
  /** Saves the run settings of the transcript. A new style list can clear the archetype of an arc, so the arcs come back too. */
  const saveTranscript = async (body, focusSel) => {
    try {
      const fresh = await api(`/api/transcripts/${t.id}`, { method: "PUT", json: body });
      const cleared = t.ideas.filter((x) => x.archetype && fresh.ideas.some((f) => f.id === x.id && !f.archetype)).length;
      t.template_ids = fresh.template_ids;
      t.variants = fresh.variants;
      for (const idea of fresh.ideas) putIdea(t, idea);
      $("#t-var").value = t.variants;
      if (body.template_ids) {
        $("#t-styles").outerHTML = transcriptStylesHTML(t);
        const clearedText = cleared ? ` The model chooses the archetype of ${plural(cleared, noun(t))} now.` : "";
        toast(`New runs use ${styleNames(stylesIn(t.template_ids))}.${clearedText}`);
      }
      $("#t-set-sum").innerHTML = setSummary(t);
      refresh(focusSel);
    } catch (err) {
      toast(`The change is not saved. ${err.message}`);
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
        toast(`${Noun(t)} ${i.position} is back in review.`);
      } catch (err) {
        toast(err.message);
      }
    } else if (b.dataset.arcstyle) {
      const sid = Number(b.dataset.arcstyle);
      const ids = ideaStyles(t, i).map((s) => s.id);
      const next = ids.includes(sid) ? ids.filter((x) => x !== sid) : [...ids, sid];
      if (!next.length) showErr(`An ${noun(t)} needs at least one style.`);
      else saveArcStyles(i, next, `#i-style-${sid}`);
    } else if (id === "i-styles-reset") saveArcStyles(i, null, "#i-approve");
    else if (id === "e-reset") save({ ranges: i.ranges }, true, "#e-text");
    else if (id === "e-refine") refine(t, i);
    else if (id === "t-more") {
      const p = $("#t-more-pop");
      const o = p.hidden;
      p.hidden = !o;
      b.setAttribute("aria-expanded", o);
    } else if (id === "t-rename") renameT(t);
    else if (id === "t-del") {
      $("#t-more-pop").hidden = true;
      confirmDlg(`Delete “${t.title}”?`, `Edos deletes the transcript and its ${noun(t)}s. Runs that already exist stay in the library.`, "Delete transcript", async () => {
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
      confirmDlg(`Approve ${plural(n, noun(t))}?`, `Edos starts one run for each ${noun(t)}, with the settings that each ${noun(t)} has now.`, "Approve all", async () => {
        let ok = 0;
        for (const idea of t.ideas.filter((x) => x.status === "draft")) {
          try {
            await (state.pending[idea.id] || Promise.resolve());
            putIdea(t, await api(`/api/ideas/${idea.id}/approve`, { method: "POST", json: {} }));
            ok++;
          } catch (err) {
            toast(`${Noun(t)} ${idea.position}: ${err.message}`);
          }
        }
        state.done[t.id] = !t.ideas.some((x) => x.status === "draft");
        refresh();
        toast(`Approved ${plural(ok, noun(t))}. ${plural(ok, "run")} started.`);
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
      toast(`Used the refined ${noun(t)}.`);
    } else if (b.hasAttribute("data-keepmine")) {
      state.proposal = null;
      $("#e-sug").innerHTML = "";
      $("#e-note").focus();
    }
  };
  main.oninput = (e) => {
    const id = e.target.id;
    if (id === "e-title") {
      $("#i-h").textContent = e.target.value || `Untitled ${noun(t)}`;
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
    } else if (e.target.dataset.tstyle) {
      const sid = Number(e.target.dataset.tstyle);
      const rest = t.template_ids.filter((x) => x !== sid);
      if (!e.target.checked && !rest.length) {
        e.target.checked = true;
        toast("Keep at least one style for the runs.");
        return;
      }
      await saveTranscript({ template_ids: e.target.checked ? [...rest, sid] : rest }, `#t-style-${sid}`);
    } else if (id === "t-var") {
      await saveTranscript({ variants: clamp(Math.round(+e.target.value || 1), 1, 10) }, "#t-var");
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
    if ($("#e-sug")) $("#e-sug").innerHTML = `<p class="err">The model did not refine the ${noun(t)}. ${esc(e.message)}</p>`;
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
  return `<div class="res-head"><span class="n">${Noun(run.idea || {})} ${n}</span><h2>${esc(name)}</h2>${badge(RSTATE, run.status)}<span class="small muted">${c.passed} / ${c.total} passed</span></div>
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
    <div class="head"><h1 tabindex="-1" class="pfocus">${esc(t.title)}</h1><p>The best variant of each ${noun(t)} is first. Download it, or open the run to compare the others.</p></div>
    ${left ? `<p class="note">${ic("clock")}<span>${plural(left, noun(t))} still to review. <a href="#/t/${t.id}">Continue the review</a></span></p>` : ""}
    ${
      runs.length
        ? `<ol class="res">${runs.map(({ run, n }) => `<li data-res="${run.id}">${resultBody(run, n)}</li>`).join("")}</ol>`
        : `<div class="empty"><h2>No approved ${noun(t)}s yet</h2><p>Approve an ${noun(t)} in the review, and its run appears here.</p><a class="btn btn-primary" href="#/t/${t.id}">Go to the review</a></div>`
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
            .map((s) => `<div class="row"><span><span class="mono muted">${pad2(s.slide_index)}</span> <strong>${esc(typeLabel(s.type, s.slide_index, count))}</strong></span><div>${s.slots.map((sl) => `<div class="slot"><span class="k">${esc(sl.name)}</span><span>${esc(sl.text)}${sl.edited ? ' <span class="tag">Edited</span>' : ""}</span><span class="c">${sl.text.length}${sl.limit ? "/" + sl.limit : ""}</span></div>`).join("")}</div></div>`)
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
    <details class="disc"><summary>Details</summary><div class="details"><dl><dt>Run</dt><dd class="mono">${run.id}</dd><dt>Source</dt><dd>${fromT && run.idea ? `${Noun(run.idea)} ${run.idea.position} of <a href="#/t/${run.source.id}">the transcript</a>${run.idea.time_text ? ` · <span class="mono">${esc(run.idea.time_text)}</span>` : ""}` : "Single text"}</dd><dt>Style</dt><dd>${g ? `${esc(g.template_name)} · ${g.width} × ${g.height}` : ""}</dd><dt>Archetype</dt><dd>${a ? esc(a.name) + (a.deleted ? " (deleted)" : "") : "Chosen by the model"}</dd><dt>Started</dt><dd>${esc(when(run.created_at))}</dd></dl>${a && a.steps ? orderChips(a.steps) : ""}<p class="input-text">${esc(run.input_text)}</p></div></details>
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
      const f = findVariant(state.run, Number(b.dataset.rerun));
      const edited = f ? f.v.slides.filter((s) => s.edited && s.edited.length).length : 0;
      const rerun = async () => {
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
      };
      if (!edited) rerun();
      else confirmDlg(`Rerun variant ${f.v.variant_index + 1}?`, `The model writes new wording. Your hand edits on ${plural(edited, "slide")} go away.`, "Rerun", rerun);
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
    lb = { run, gid, vid, k, opener: b, drafts: {}, busy: null, error: "" };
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
/** The fit of a slide in words, from its last render. Null when the slide has no fit on record. */
function fitNote(s) {
  if (!s.fit) return null;
  const over = s.fit.filter((f) => !f.fits);
  if (over.length) return { tone: "err", text: over.map((f) => `${f.slot} overflows at the ${f.finalFontSize} px floor`).join(" · ") };
  const shrunk = s.fit.filter((f) => f.finalFontSize < f.startFontSize);
  if (!shrunk.length) return { tone: "ok", text: "Fits at the full size" };
  return { tone: "ok", text: `Fits · ${shrunk.map((f) => `${f.slot} auto-fit ${f.startFontSize} → ${f.finalFontSize} px`).join(" · ")}` };
}

/** The texts that a person typed in the large view and did not render yet, for each slide. */
const lbDraft = (vid, k) => (lb.drafts[`${vid}:${k}`] ||= {});
const charCount = (n, limit) => `${n}${limit ? ` / ${limit}` : ""}`;

/** The text fields of the touch-up. A field keeps what the person typed until the slide renders. */
function lbTextForm(v, s, slots) {
  if (!slots.length) return "";
  const draft = lbDraft(v.id, s.slide_index);
  const busy = lb.busy === "text";
  return `<form class="lb-edit" id="lb-edit" novalidate><span class="sect-label">Text</span>${slots
    .map((sl) => {
      const value = draft[sl.name] ?? sl.text;
      const id = `lb-slot-${sl.name}`;
      const attrs = `class="${sl.kind === "paragraph" ? "textarea" : "input"}" id="${esc(id)}" data-edit-slot="${esc(sl.name)}" maxlength="1000" aria-describedby="${esc(id)}-n"`;
      return `<div class="field"><div class="lb-slot-head"><label class="label" for="${esc(id)}">${esc(sl.name)}</label>${sl.edited ? '<span class="tag">Edited</span>' : ""}<span class="charcount ${sl.limit && value.length > sl.limit ? "over" : ""}" id="${esc(id)}-n">${charCount(value.length, sl.limit)}</span></div>${
        sl.kind === "paragraph" ? `<textarea ${attrs} rows="4">${esc(value)}</textarea>` : `<input ${attrs} value="${esc(value)}">`
      }</div>`;
    })
    .join("")}<p class="err" id="lb-err" role="alert">${esc(lb.error || "")}</p>
    <button class="btn btn-primary" id="lb-render" ${lb.busy || !isDone(v) ? "disabled" : ""}>${busy ? `${ic("spin", "ic-spin")}Rendering` : "Re-render this slide"}</button>
    <p class="hint">${isDone(v) ? "Auto-fit and the overflow check run again. The other slides stay the same." : "The variant is still at work. You can change its slides when it is done."}</p></form>`;
}

function paintLb() {
  const { g, v, slides } = lbData();
  const pos = Math.max(0, slides.findIndex((s) => s.slide_index === lb.k));
  const s = slides[pos];
  const count = v.slide_count || v.slides.length;
  const tl = typeLabel(s.type, s.slide_index, count);
  const failed = failedSlides(v).has(s.slide_index);
  const checks = (v.vision_checks || []).filter((c) => c.slide_index === s.slide_index);
  const flag = checks.find((c) => c.verdict !== "pass");
  const fit = fitNote(s);
  const textSlots = s.slots.filter((sl) => sl.kind !== "image");
  const imageSlots = s.slots.filter((sl) => sl.kind === "image");
  const busy = lb.busy || null;
  $("#lightbox").innerHTML = `<div class="lb-in"><div class="lb-head"><div class="lb-title"><span class="sect-label">Touch-up</span><h2 id="lb-title">Variant ${v.variant_index + 1} · Slide ${s.slide_index} of ${count}</h2></div><button class="iconbtn od-touch" data-lb="close" aria-label="Close the large view">${ic("x")}</button></div>
    <div class="lb-body"><div class="lb-stage"><div class="frame" style="aspect-ratio:${ratioOf(g.width, g.height)}"><img src="${esc(s.image_url)}" alt="Slide ${s.slide_index}, ${esc(tl)}"></div></div>
    <aside class="lb-side" aria-label="Slide touch-up"><div><span class="sect-label">Slide type</span><strong style="font-size:20px;font-family:var(--font-display)">${esc(tl)}</strong></div>
      ${fit ? `<p class="fitnote" data-tone="${fit.tone}">${esc(fit.text)}</p>` : failed ? `<p class="note" data-tone="err">${ic("x")}${esc(v.error)}</p>` : ""}
      ${flag ? `<p class="note" data-tone="warn">${ic("alert")}Vision check: ${esc((flag.issues || []).join(", ") || flag.note || flag.verdict)}</p>` : checks.length ? `<p class="small muted">Vision check: no issues</p>` : ""}
      ${
        imageSlots.length
          ? `<div style="display:grid;gap:12px"><span class="sect-label">3D visual cutout</span>${imageSlots
              .map(
                (sl) => `<div class="lb-art" data-art-slot="${esc(sl.name)}">
                  <div class="od-row" style="--od-gap:10px">
                    ${sl.media_url ? `<div class="checker"><img src="${esc(sl.media_url)}" alt="3D cutout"></div>` : ""}
                    <div class="xs muted">Edit the 3D scene prompt to re-roll, or upload a PNG (green/magenta screen backgrounds are cut out automatically).</div>
                  </div>
                  <textarea class="textarea" data-art-brief="${esc(sl.name)}" maxlength="240" aria-label="3D visual prompt">${esc(sl.text)}</textarea>
                  <div class="od-cluster" style="--od-gap:8px">
                    <button type="button" class="btn btn-sm btn-primary" data-art-reroll="${esc(sl.name)}" ${busy ? "disabled" : ""}>
                      ${busy === `art:${sl.name}` ? `${ic("spin", "ic-spin")} Rendering…` : "Re-roll 3D visual"}
                    </button>
                    <label class="btn btn-sm" style="cursor:pointer;${busy ? "opacity:.5;pointer-events:none" : ""}">
                      <input type="file" accept="image/png" data-art-upload="${esc(sl.name)}" hidden ${busy ? "disabled" : ""}>
                      Upload PNG
                    </label>
                  </div>
                </div>`,
              )
              .join("")}</div>`
          : ""
      }
      ${lbTextForm(v, s, textSlots)}</aside></div>
    <div class="lb-foot"><button class="btn" data-lb="prev" ${pos === 0 ? "disabled" : ""}>${ic("left")}Previous</button><span class="xs muted">Arrow keys move. Escape closes.</span><button class="btn" data-lb="next" ${pos === slides.length - 1 ? "disabled" : ""}>Next${ic("right")}</button></div></div>`;
}

/**
 * Puts a variant that a touch-up changed into the large view, and into the
 * page behind it. A touch-up can make a failed variant pass, so the run comes
 * back too.
 */
async function afterTouchup(fresh, message) {
  const { g, v: old } = lbData();
  const idx = g.variants.findIndex((x) => x.id === fresh.id);
  if (idx >= 0) g.variants[idx] = fresh;
  paintLb();
  if (state.run && state.run.id === lb.run.id && /^#\/runs\/\d+$/.test(location.hash)) {
    await refreshRun(true);
    lb.run = state.run;
  } else if (state.results && /^#\/t\/\d+\/results$/.test(location.hash)) {
    const entry = state.results.find((x) => x.run.id === lb.run.id);
    if (entry) {
      entry.run = await api(`/api/runs/${entry.run.id}`);
      lb.run = entry.run;
      const li = $(`[data-res="${entry.run.id}"]`);
      if (li) li.innerHTML = resultBody(entry.run, entry.n);
    }
  }
  const passedNow = old.status !== "passed" && fresh.status === "passed";
  toast(passedNow ? `${message} Variant ${fresh.variant_index + 1} passes now.` : message);
}

/** Renders the slide again with the texts of the touch-up form. */
async function submitSlideText() {
  if (!lb || lb.busy) return;
  const { v } = lbData();
  const fields = $$("[data-edit-slot]", $("#lightbox"));
  const empty = fields.find((f) => !f.value.trim());
  if (empty) {
    lb.error = `Write the text of ${empty.dataset.editSlot} first.`;
    $("#lb-err").textContent = lb.error;
    empty.focus();
    return;
  }
  const slots = Object.fromEntries(fields.map((f) => [f.dataset.editSlot, f.value]));
  const k = lb.k;
  lb.busy = "text";
  lb.error = "";
  paintLb();
  try {
    const fresh = await api(`/api/variants/${v.id}/slides/${k}/text`, { method: "POST", json: { slots } });
    delete lb.drafts[`${v.id}:${k}`];
    lb.busy = null;
    await afterTouchup(fresh, `Slide ${k} is rendered again.`);
    $("#lb-render")?.focus();
  } catch (err) {
    lb.busy = null;
    lb.error = `The slide did not change. ${err.message}`;
    paintLb();
    // An overflow message starts with the name of the slot. Its field gets the focus, so the person can shorten it.
    const fields = $$("[data-edit-slot]", $("#lightbox"));
    (fields.find((f) => err.message.startsWith(`${f.dataset.editSlot} `)) || fields[0])?.focus();
  }
}

async function updateSlideVisual(slotName, imageBase64) {
  if (!lb || lb.busy) return;
  const { v } = lbData();
  const ta = $(`[data-art-brief="${CSS.escape(slotName)}"]`, $("#lightbox"));
  const brief = ta ? ta.value.trim() : "";
  lb.busy = `art:${slotName}`;
  paintLb();
  try {
    const freshVariant = await api(`/api/variants/${v.id}/slides/${lb.k}/visual`, {
      method: "POST",
      json: {
        slot: slotName,
        visual_brief: brief,
        ...(imageBase64 ? { image_base64: imageBase64 } : {}),
      },
    });
    lb.busy = null;
    await afterTouchup(freshVariant, imageBase64 ? "Uploaded the cutout and rendered the slide again." : "Re-rolled the 3D visual and rendered the slide again.");
  } catch (err) {
    lb.busy = null;
    paintLb();
    toast(`The visual did not change. ${err.message}`);
  }
}
(function () {
  const d = $("#lightbox");
  const move = (dir) => {
    const { slides } = lbData();
    const pos = slides.findIndex((s) => s.slide_index === lb.k);
    const np = clamp(pos + dir, 0, slides.length - 1);
    if (np === pos) return;
    lb.k = slides[np].slide_index;
    lb.error = "";
    paintLb();
    const b = $(`[data-lb="${dir < 0 ? "prev" : "next"}"]`);
    (b && !b.disabled ? b : $('[data-lb="close"]')).focus();
  };
  d.addEventListener("click", (e) => {
    if (e.target === d) return d.close();
    const reroll = e.target.closest("[data-art-reroll]");
    if (reroll) {
      updateSlideVisual(reroll.dataset.artReroll, null);
      return;
    }
    const b = e.target.closest("[data-lb]");
    if (!b) return;
    if (b.dataset.lb === "close") d.close();
    else move(b.dataset.lb === "prev" ? -1 : 1);
  });
  d.addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.id === "lb-edit") submitSlideText();
  });
  d.addEventListener("input", (e) => {
    const field = e.target.closest("[data-edit-slot]");
    if (!field) return;
    const { v } = lbData();
    const slot = field.dataset.editSlot;
    lbDraft(v.id, lb.k)[slot] = field.value;
    const sl = v.slides.find((x) => x.slide_index === lb.k)?.slots.find((x) => x.name === slot);
    const n = $(`#${CSS.escape(field.id)}-n`, d);
    if (n) {
      n.textContent = charCount(field.value.length, sl && sl.limit);
      n.classList.toggle("over", !!(sl && sl.limit && field.value.length > sl.limit));
    }
  });
  d.addEventListener("change", (e) => {
    const up = e.target.closest("[data-art-upload]");
    if (!up || !up.files || !up.files[0]) return;
    const slotName = up.dataset.artUpload;
    const reader = new FileReader();
    reader.onload = () => updateSlideVisual(slotName, String(reader.result || ""));
    reader.readAsDataURL(up.files[0]);
  });
  d.addEventListener("keydown", (e) => {
    if (e.target && e.target.matches && e.target.matches("input, textarea")) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      move(1);
    }
  });
  d.addEventListener("close", () => {
    if (!lb || !lb.opener) return;
    // A touch-up redraws the slide strip, so the button that opened the view can be a new one.
    const opener = document.contains(lb.opener) ? lb.opener : $(`[data-open="${lb.opener.dataset.open}"]`);
    if (opener) opener.focus();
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
    if (n) return { key: "review", html: `<span class="badge" data-tone="info">${plural(n, noun(it.o))} to review</span>` };
    if (it.o.running) return { key: "running", html: badge(RSTATE, "running") };
    return { key: "done", html: `<span class="badge" data-tone="ok">${ic("check")}Reviewed</span>` };
  }
  const rs = it.o.status;
  return { key: rs === "complete" ? "done" : rs === "failed" ? "failed" : "running", html: badge(RSTATE, rs) };
}

/** The brand keys of a library item: of the styles of its transcript, or of the styles of its run. */
function libBrandKeys(it) {
  const ids = it.kind === "t" ? it.o.template_ids : it.o.styles.map((s) => s.id);
  return [...new Set(ids.filter((id) => id != null).map((id) => brands.keyOfStyle(id)))];
}

/** The link, the meta line and the status of one library item. The Library rows and the recent cards share it. */
function libEntry(it) {
  const o = it.o;
  const styles = stylesIn(it.kind === "t" ? o.template_ids : o.styles.map((s) => s.id));
  const styleText = styles.length ? ` · ${esc(styleNames(styles))}` : "";
  const brandNames = libBrandKeys(it).map((k) => brands.byId(k)?.name).filter(Boolean);
  const brandText = brandNames.length ? ` · ${esc(brandNames.join(", "))}` : "";
  return {
    href: it.kind === "t" ? (o.counts.draft || !o.counts.approved ? `#/t/${o.id}` : `#/t/${o.id}/results`) : `#/runs/${o.id}`,
    meta:
      it.kind === "t"
        ? `Transcript · ${plural(o.counts.total, noun(o))}${styleText}${brandText}`
        : `Single text${styleText}${brandText} · ${o.counts.passed} / ${o.counts.total} passed`,
    status: libStatus(it).html,
  };
}

function libRows(items) {
  if (!items.length) {
    return `<div class="empty"><h2>Nothing matches</h2><p>Change the search text or the filter.</p><button class="btn" id="lib-clear">Clear the filters</button></div>`;
  }
  return `<ul class="rows card">${items
    .map((it) => {
      const e = libEntry(it);
      return `<li><a class="rowlink" href="${e.href}"><span class="t od-truncate">${esc(it.title)}</span><span class="m od-truncate">${e.meta}</span><span class="s">${e.status}<span class="d">${esc(when(it.at))}</span></span></a></li>`;
    })
    .join("")}</ul>`;
}

function recentCards(items) {
  if (!items.length) return `<p class="small muted">Nothing yet. Paste a text above to start.</p>`;
  return `<ul class="recent-grid">${items
    .map((it) => {
      const e = libEntry(it);
      return `<li><a class="card" href="${e.href}"><span class="t od-truncate">${esc(it.title)}</span><span class="m od-truncate">${e.meta}</span><span class="od-cluster" style="--od-gap:8px">${e.status}<span class="xs muted">${esc(when(it.at))}</span></span></a></li>`;
    })
    .join("")}</ul><p style="margin-top:12px"><a class="crumb" href="#/library">Open the library</a></p>`;
}

function viewLibrary() {
  const l = state.lib;
  return `<div class="wrap"><div class="head"><h1 tabindex="-1" class="pfocus">Library</h1><p>Transcripts and single-text runs, newest first. Runs from a transcript are inside the transcript.</p></div>
    <div class="libbar" role="search"><label class="sr-only" for="lib-q">Search titles and text</label><input class="input" id="lib-q" type="search" placeholder="Search" value="${esc(l.q)}">
      <div class="seg" role="group" aria-label="Filter">${[["all", "All"], ["review", "To review"], ["running", "Running"], ["done", "Done"], ["failed", "Failed"]].map(([k, n]) => `<button type="button" data-f="${k}" aria-pressed="${l.f === k}">${n}</button>`).join("")}</div>
      ${libBrandSelect(l.brand)}</div>
    <div id="lib-body"></div></div>`;
}

/** The brand filter of the Library. It shows only when a brand exists. */
function libBrandSelect(sel) {
  const options = brands.choices();
  if (!options.length) return "";
  return `<label class="lib-brand"><span class="label">Brand</span><select class="select" id="lib-brand"><option value="all">All brands</option>${options
    .map((o) => `<option value="${o.key}" ${brands.sameKey(o.key, sel) ? "selected" : ""}>${esc(o.label)}</option>`)
    .join("")}</select></label>`;
}

function libFiltered() {
  const l = state.lib;
  const q = l.q.trim().toLowerCase();
  return libItems().filter((it) => {
    const text = it.kind === "t" ? it.o.title : `${it.o.title || ""} ${it.o.excerpt}`;
    const inBrand = l.brand === "all" || libBrandKeys(it).some((k) => brands.sameKey(k, l.brand));
    return (!q || text.toLowerCase().includes(q)) && (l.f === "all" || libStatus(it).key === l.f) && inBrand;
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
  $("#lib-brand")?.addEventListener("change", (e) => {
    l.brand = e.target.value;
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
      l.brand = "all";
      $("#lib-q").value = "";
      if ($("#lib-brand")) $("#lib-brand").value = "all";
      $$("[data-f]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.f === "all"));
      paint();
    }
  };
}

/* ======================================================================
   Design: brands, archetypes, and the screenshot flow of New style
   ====================================================================== */
function designTabs(cur) {
  return `<nav class="tabs" aria-label="Design">${[["brands", "Brands"], ["archetypes", "Archetypes"]]
    .map(([k, n]) => `<a href="#/design/${k}" ${k === cur ? 'aria-current="page"' : ""}>${n}</a>`)
    .join("")}</nav>`;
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
    <div class="card" style="padding:10px"><p class="small muted" style="margin:6px 0 12px;padding:0 12px">Every style can use every archetype that fits it.</p><ul class="alist">${items.join("")}</ul>
      <p style="margin-top:12px;padding:0 12px"><button class="link accent" id="a-new">${ic("plus")}New archetype</button></p></div>
    ${
      d
        ? `<form class="aform card card-pad" id="af" novalidate>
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
    <p class="muted" style="margin-bottom:var(--s5)">For a set, add the cover, a middle slide and the last slide. Edos finds the text, removes it from each image, and puts a text box where each block of text was.</p>
    <div class="field" style="max-width:520px"><label class="label" for="rc-files">Images of the slides</label><input id="rc-files" type="file" accept="image/png,image/jpeg,image/webp" multiple><span class="hint">PNG, JPG or WEBP, all the same size. Edos does the work in this browser. Nothing leaves it until you create the style.</span><p class="err" id="rc-file-err" hidden></p></div>
    ${rc.images.map((im, k) => rcImageCard(im, k)).join("")}
    ${
      rc.images.length
        ? `<section class="rc-make" aria-labelledby="rc-make-h"><h2 id="rc-make-h">Make the style</h2>
      <div class="setpanel">
        <div class="field"><label class="label" for="rc-name">Name</label><input class="input" id="rc-name" maxlength="80" value="${esc(rc.name)}" placeholder="Spring series"></div>
        <div class="field"><label class="label" for="rc-slug">Slug</label><input class="input" id="rc-slug" maxlength="49" value="${esc(rc.slug)}" placeholder="spring-series"><span class="hint">Lower-case letters, digits and dashes.</span></div>
        <div class="field"><label class="label" for="rc-heading">Heading font</label><select class="select" id="rc-heading">${RC_FONTS.map(([v, l]) => `<option value="${esc(v)}" ${v === rc.heading ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
        <div class="field"><label class="label" for="rc-body">Body font</label><select class="select" id="rc-body">${RC_FONTS.map(([v, l]) => `<option value="${esc(v)}" ${v === rc.body ? "selected" : ""}>${esc(l)}</option>`).join("")}</select><span class="hint">Edos cannot read the font from the image. Pick the nearest one.</span></div>
      </div>
      ${problem ? `<p class="note" data-tone="err">${ic("alert")}<span>${esc(problem)}</span></p>` : ""}
      <p class="err" id="rc-err" role="alert"></p>
      <div class="formbar"><button class="btn btn-primary btn-lg" id="rc-create" ${problem || rc.busy ? "disabled" : ""}>${rc.busy ? `${ic("spin", "ic-spin")}Creating` : "Create the style"}</button><button class="link" id="rc-reset">Start again</button></div>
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
  ctx.font = `600 ${Math.round(im.w / 30)}px "Inter", system-ui, sans-serif`;
  im.blocks.forEach((b, j) => {
    ctx.lineWidth = lw;
    ctx.setLineDash(b.keep ? [lw * 4, lw * 3] : []);
    ctx.strokeStyle = b.keep ? "rgba(150,150,150,.95)" : "rgba(51,69,255,.95)";
    ctx.strokeRect(b.x - lw * 2, b.y - lw * 2, b.w + lw * 4, b.h + lw * 4);
    const label = String(j + 1);
    const pad = lw * 3;
    const tw = ctx.measureText(label).width + pad * 2;
    const th = Math.round(im.w / 30) + pad;
    ctx.fillStyle = b.keep ? "rgba(150,150,150,.95)" : "rgba(51,69,255,.95)";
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
  if (err && files.length + rc.images.length > 3) {
    err.hidden = false;
    err.textContent = "Add three images at most: the cover, a middle slide and the last slide.";
  }
  for (const file of list) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      if (err) {
        err.hidden = false;
        err.textContent = `${file.name} is not a PNG, JPG or WEBP image.`;
      }
      continue;
    }
    const bmp = await createImageBitmap(file);
    // Every image takes the size of the first one, so the template has one canvas size.
    const w = rc.images[0] ? rc.images[0].w : bmp.width;
    const h = rc.images[0] ? rc.images[0].h : bmp.height;
    if (rc.images[0] && Math.abs(bmp.width / bmp.height - w / h) > 0.01) {
      if (err) {
        err.hidden = false;
        err.textContent = `${file.name} has another shape (${bmp.width} × ${bmp.height}). Use images with the same width and height as the first one.`;
      }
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
  if (!rc.slug && rc.name) rc.slug = slugFrom(rc.name);
}

function rcRedraw(focusSel) {
  $("#rc-root").innerHTML = viewRecreate();
  rcState().images.forEach((_, k) => rcPaint(k));
  if (focusSel) $(focusSel)?.focus();
}

async function rcCreate() {
  const rc = rcState();
  const err = $("#rc-err");
  err.textContent = "";
  if (!STYLE_SLUG.test(rc.slug)) {
    err.textContent = "Give the style a slug: lower-case letters, digits and dashes.";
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
  const brandId = newStyle.ui.brandId;
  try {
    const payload = {
      brand_id: brandId,
      slug: rc.slug,
      name: rc.name || rc.slug,
      width: rc.images[0].w,
      height: rc.images[0].h,
      images: rc.images.map((im) => ({ role: im.role, clean: rcDataUrl(rcClean(im)), original: rcDataUrl(im.data) })),
      slots,
    };
    const out = await api("/api/templates/recreate", { method: "POST", json: payload });
    state.templates = await api("/api/templates");
    await Promise.all([loadArchetypes(), brands.load()]);
    const preview = await api(`/api/templates/${out.slug}/preview`, { method: "POST", json: { boxes: false } });
    rc.result = { slug: out.slug, id: out.id, brandId, preview: preview.images };
    rc.busy = false;
    toast(`Created ${rc.name || out.slug}.`);
    rcRedraw("#rc-result-h");
  } catch (e) {
    rc.busy = false;
    rcRedraw();
    $("#rc-err").textContent = `The style was not created. ${e.message}`;
  }
}

function viewRecreateResult(rc) {
  const r = rc.result;
  const t = styleById(r.id);
  const brand = r.brandId === null ? null : brands.byId(r.brandId);
  const over = r.preview.flatMap((p) => p.overflow.map((s) => `${ROLE_WORD[p.role]}: ${s}`));
  return `<div class="rc">
    <div class="head" style="margin-bottom:var(--s5)"><h2 tabindex="-1" id="rc-result-h">${esc(t ? t.name : r.slug)} is ready</h2><p>On the left is your image. On the right is Edos with sample text in the new boxes. Check that the boxes sit where the text was, at about the same size.</p></div>
    ${over.length ? `<p class="note" data-tone="warn">${ic("alert")}<span>The sample text did not fit in: ${esc(over.join(", "))}. Make the box larger in the box editor.</span></p>` : ""}
    <div class="rc-compare">${r.preview
      .map(
        (p) => `<div class="rc-pair"><span class="sect-label">${ROLE_WORD[p.role]}</span><div class="rc-two"><figure><img src="/api/templates/${esc(r.slug)}/reference/${p.role}" alt="Your image for the ${ROLE_WORD[p.role].toLowerCase()}"><figcaption>Your design</figcaption></figure><figure><img src="${esc(p.url)}" alt="Edos render of the ${ROLE_WORD[p.role].toLowerCase()} with sample text"><figcaption>Edos</figcaption></figure></div></div>`,
      )
      .join("")}</div>
    <div class="formbar" style="margin-top:var(--s5)"><button class="btn btn-primary" id="rc-use">Use in a new run</button><a class="btn" href="/editor.html?slug=${encodeURIComponent(r.slug)}">Move the boxes in the box editor</a>${
      brand ? `<a class="btn" href="#/design/brands/${brand.id}">See ${esc(brand.name)}</a>` : ""
    }<button class="link" id="rc-new">Make another style</button></div>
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
      const auto = rc.slug === slugFrom(rc.name) || !rc.slug;
      rc.name = t.value;
      if (auto) {
        rc.slug = slugFrom(t.value);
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
      const id = rc.result.id;
      state.rc = null;
      useStyleInRun(id);
    }
  });
}

function viewDesign(tab) {
  const body = tab === "archetypes" ? viewArch() : brands.view();
  return `<div class="wrap"><div class="head" style="margin-bottom:var(--s4)"><h1 tabindex="-1" class="pfocus">Design</h1></div>${designTabs(tab)}${body}</div>`;
}

async function openRecreateFromUrls(urls, suggestedName) {
  const files = [];
  for (let i = 0; i < urls.length; i++) {
    const res = await fetch(urls[i]);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const ext = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
    files.push(new File([blob], `slide-0${i + 1}.${ext}`, { type: blob.type || "image/png" }));
  }
  state.rc = null;
  const rc = rcState();
  rc.name = suggestedName.slice(0, 60);
  rc.slug = slugFrom(rc.name);
  await rcLoad(files);
  location.hash = "#/design/new-style/screenshots";
  toast("Loaded the slides of the outlier carousel. Pick the brand for the new style.");
}

const intel = createIntelModule({
  api,
  esc,
  ic,
  badge,
  RSTATE,
  when,
  plural,
  toast,
  confirmDlg,
  loadArchetypes,
  openRecreateFromUrls,
});

/** Sends a style to Create, with its brand. */
function useStyleInRun(id) {
  const s = styleById(id);
  if (!s) return;
  Object.assign(state.create, { brandId: brands.keyOfStyle(id), styleIds: [id] });
  if (state.create.archetype && !fitAll(archByKey(state.create.archetype), [s]).ok) state.create.archetype = "";
  location.hash = "#/create";
  toast(`${s.name} is selected for the next run.`);
}

const brands = createBrandsModule({
  api,
  esc,
  ic,
  plural,
  toast,
  confirmDlg,
  templates: () => state.templates,
  isTyped,
  ratioOf,
  onUseStyle: useStyleInRun,
  onStylesChanged: async () => {
    state.templates = await api("/api/templates");
  },
});

const directions = createDirectionsModule({
  api,
  esc,
  ic,
  plural,
  toast,
  onTemplatesCreated: async (createdIds, jumpToCreate, brandId) => {
    state.templates = await api("/api/templates").catch(() => state.templates);
    await Promise.all([loadArchetypes(), brands.load()]);
    newStyle.followBrand(brandId);
    if (createdIds && createdIds.length) {
      state.create.brandId = brandId ?? null;
      state.create.styleIds = [...createdIds];
      state.create.archetype = "";
    }
    if (jumpToCreate) {
      location.hash = "#/create";
      toast("Selected your new brand templates for the next run.");
    }
  },
});

const newStyle = createNewStyleModule({
  api,
  esc,
  ic,
  brands,
  directions,
  viewScreenshots: viewRecreate,
  bindScreenshots: bindRecreate,
});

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
      } else if (/^#\/intel\/studies\/\d+$/.test(hash) && intel.ui.study) {
        const fresh = await intel.loadStudy(intel.ui.study.id);
        if (location.hash !== hash) return;
        const main = $("#main");
        if (main && !main.contains(document.activeElement)) {
          main.innerHTML = intel.viewStudyDetail(fresh);
          intel.bindStudyDetail(fresh, () => render());
        }
        if (isLive(fresh.status)) schedulePoll();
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
  if (/^#\/styles/.test(hash) || /^#\/design\/styles/.test(hash)) return "#/design/brands";
  if (/^#\/archetypes/.test(hash)) return "#/design/archetypes";
  const direction = hash.match(/^#\/design\/directions(\/\d+)?/);
  if (direction) return `#/design/new-style${direction[1] || ""}/direction`;
  if (/^#\/design\/editor/.test(hash)) return "#/design/new-style/screenshots";
  if (/^#\/design\/import/.test(hash)) return "#/design/brands";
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
    // A deleted brand leaves the filter.
    if (!brands.choices().some((o) => brands.sameKey(o.key, state.lib.brand))) state.lib.brand = "all";
    main.innerHTML = viewLibrary();
    bindLibrary();
    title = "Library";
  } else if (sec === "intel") {
    navSec = "intel";
    if (p[1] === "studies" && p[2]) {
      try {
        await intel.loadStudy(Number(p[2]));
      } catch {
        toast(`Study ${p[2]} was not found.`);
        location.hash = "#/intel";
        return;
      }
      if (stale()) return;
      const paintStudy = () => {
        main.innerHTML = intel.viewStudyDetail(intel.ui.study);
        intel.bindStudyDetail(intel.ui.study, paintStudy);
      };
      paintStudy();
      title = intel.ui.study.title || "Study";
      if (isLive(intel.ui.study.status)) schedulePoll();
    } else {
      await intel.loadOverview();
      if (stale()) return;
      const paintIntel = () => {
        main.innerHTML = intel.viewOverview(state.health);
        intel.bindOverview(paintIntel);
      };
      paintIntel();
      title = "Carousel Intelligence";
    }
  } else if (sec === "design" && p[1] === "new-style") {
    await newStyle.open(p.slice(2));
    if (stale()) return;
    const paintNewStyle = () => {
      main.innerHTML = newStyle.view();
      newStyle.bind(paintNewStyle);
    };
    paintNewStyle();
    title = "New style";
  } else if (sec === "design") {
    const tab = p[1] || "brands";
    if (tab === "brands" && p[2]) brands.ui.open = Number(p[2]);
    const paintDesign = () => {
      main.innerHTML = viewDesign(tab);
      if (tab === "brands") brands.bind(paintDesign);
    };
    paintDesign();
    title = "Design";
    if (tab === "archetypes") bindArch();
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

/**
 * The header chips: which service does each job. A job that runs on sample
 * data, or that is not set up, gets a warning tone, so that nobody takes its
 * output for the real thing.
 */
function serviceChips(h) {
  if (!h) return [{ label: "Services · unknown", tone: "warn" }];
  const chips = [h.contentSource === "mock" ? { label: "Copy · sample data", tone: "warn" } : { label: "Copy · DeepSeek" }];
  const art = h.visual3d !== "mock";
  const vision = h.visionCheck !== "off";
  if (art && vision) chips.push({ label: "3D + Vision · OpenAI" });
  else {
    chips.push(art ? { label: "3D · OpenAI" } : { label: "3D · sample art", tone: "warn" });
    chips.push(vision ? { label: "Vision · OpenAI" } : { label: "Vision check · off", tone: "off" });
  }
  if (h.intelScanner === "apify") chips.push({ label: "Intelligence · Apify" });
  else if (h.intelScanner === "mock") chips.push({ label: "Intelligence · sample data", tone: "warn" });
  else chips.push({ label: "Intelligence · not set up", tone: "off" });
  return chips;
}

function showHealth(h) {
  $("#chips").innerHTML = serviceChips(h)
    .map((c) => `<span class="chip"${c.tone ? ` data-tone="${c.tone}"` : ""}>${esc(c.label)}</span>`)
    .join("");
  $("#set-src").textContent = !h ? "Unknown" : h.contentSource === "mock" ? "Mock (free test). Set DEEPSEEK_API_KEY on the server to use DeepSeek." : "DeepSeek";
  const el3d = $("#set-3d");
  if (el3d) el3d.textContent = !h ? "Unknown" : h.visual3d === "mock" ? "Offline 3D mock. Set OPENAI_API_KEY for live OpenAI 3D cutouts." : `OpenAI (${h.visual3d})`;
  $("#set-vision").textContent = !h ? "Unknown" : h.visionCheck === "off" ? "Off. Set OPENAI_API_KEY on the server to turn it on." : `On (${h.visionCheck})`;
  $("#set-workers").textContent = h ? `${plural(h.jobConcurrency, "worker")}. An operator sets this on the server.` : "Unknown";
}

(async function start() {
  const [templates, health] = await Promise.all([api("/api/templates").catch(() => []), api("/api/health").catch(() => null), loadArchetypes(), brands.load()]);
  state.templates = templates;
  state.health = health;
  showHealth(health);
  const first = templates.find(isTyped) || templates[0];
  state.create.styleIds = first ? [first.id] : null;
  await render();
})();
