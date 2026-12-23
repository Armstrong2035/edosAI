/* ======================================================================
   Edos dashboard, v2.
   The screens and the behaviour follow the v2 design export. The data comes
   from the server API: transcripts with their arcs (ideas in older transcripts), runs, styles and archetypes.
   ====================================================================== */
import { detectText, nameBlocks, removeText, slotFromBlock } from "./recreate.js";
import { createIntelModule } from "./intel.js";
import { createDirectionsModule } from "./directions.js";
import { createTonesModule } from "./tones.js";
import { createBrandsModule } from "./brands.js";
import { STYLE_SLUG, createNewStyleModule, slugFrom } from "./newStyle.js";
import { createBoardModule } from "./board.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ic = (n, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad2 = (n) => String(n).padStart(2, "0");
const plural = (n, a, b) => `${n} ${n === 1 ? a : b || a + "s"}`;
// Many server errors start in lower case. The UI shows each one as a sentence.
const sentence = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

async function api(path, options = {}) {
  const opts = { credentials: "same-origin", ...options };
  if (opts.json !== undefined) {
    opts.body = JSON.stringify(opts.json);
    opts.headers = { "content-type": "application/json", ...(opts.headers || {}) };
    delete opts.json;
  }
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) {
    if (state.auth.signedIn) enterSignedOut("Your session ended. Sign in again to keep working.");
    throw new Error(body.error ? sentence(body.error) : "Sign in to continue.");
  }
  if (!res.ok) throw new Error(body.error ? sentence(body.error) : `${res.status} ${res.statusText}`);
  return body;
}

async function authCall(path, payload) {
  const res = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body.message || body.error || `${res.status} ${res.statusText}`;
    throw new Error(sentence(msg));
  }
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
// The longest feel of a run. The server refuses a longer one (MAX_FEEL_CHARS in src/behaviour/limits.ts).
const MAX_FEEL_CHARS = 160;
const state = {
  auth: {
    signedIn: false,
    user: null,
    workspace: null,
    providers: { emailPassword: true, google: false },
    // The landing page links to #/signup, so that a new visitor sees "Create account" first.
    mode: location.hash === "#/signup" ? "signup" : "signin",
    name: "",
    email: "",
    busy: false,
    error: "",
    notice: "",
  },
  health: null,
  credits: null,
  billing: null,
  templates: [],
  archetypes: [],
  transcripts: [],
  // brandId is a brand id, "none" for the styles with no brand, or null until the form picks one.
  create: { text: "", brandId: null, styleIds: null, variants: 1, archetype: "", toneKey: "", feel: "", route: null, ytTitle: "", moreOpen: false },
  focus: {}, // transcript id → index of the arc or idea in view
  done: {}, // transcript id → true after the last decision
  editing: false,
  runView: {},
  cmp: {},
  openText: {},
  lib: { q: "", f: "all", brand: "all", view: localStorage.getItem("edos2:libView") === "board" ? "board" : "list" },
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
  pending: ["Waiting", "", "clock"],
  content_ready: ["Designing", "info", "spin"],
  rendered: ["Checking", "info", "spin"],
  passed: ["Ready", "ok", "check"],
  failed_validation: ["Needs a fix", "err", "x"],
};
const RSTATE = {
  pending: ["Waiting", "", "clock"],
  running: ["Making", "info", "spin"],
  complete: ["Done", "ok", "check"],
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
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
/** The shape of a slide in plain words, such as "Portrait 4:5", in place of its size in pixels. */
function shapeOf(width, height) {
  if (!width || !height) return "";
  if (Math.abs(width - height) <= width * 0.02) return "Square";
  const g = gcd(width, height) || 1;
  const name = width > height ? "Landscape" : height / width > 1.6 ? "Story" : "Portrait";
  return `${name} ${width / g}:${height / g}`;
}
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
  const unfit = styles.length > 1 ? "doesn't fit all these styles" : "doesn't fit this style";
  return (
    `<option value="" ${sel ? "" : "selected"}>Let Edos pick</option>` +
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
  $("#nav-count").innerHTML = n ? ` <span class="count" aria-label="${plural(n, "idea")} to review">${n}</span>` : "";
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
      return `<div class="skel" role="listitem" aria-label="Slide ${k + 1}, not ready yet" style="--ar:${ar}"><div class="skel-box"></div><span class="cap">${pad2(k + 1)} ${s ? esc(typeLabel(s.type, s.slide_index, count)) : ""}</span></div>`;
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
      const added = additionsOf(s).length;
      return `<div role="listitem"><button type="button" class="thumb ${failed ? "is-failed" : ""} ${flag ? "is-flag" : ""}" data-open="${run.id}:${g.template_id}:${v.id}:${k}" aria-label="Open slide ${k}, ${esc(tl)}${failed ? ", text too long" : ""}${flag ? ", flagged" : ""}${edited ? ", edited" : ""}${added ? ", added by Edos" : ""}"><img class="slimg" src="${esc(s.image_url)}" alt="" loading="lazy" style="--ar:${ar}"><span class="cap"><span class="mono">${pad2(k)}</span><span class="t">${esc(tl)}</span>${failed ? '<span class="flag">· Too long</span>' : ""}${flag ? '<span class="flag">· Flagged</span>' : ""}${edited ? '<span class="ed">· Edited</span>' : ""}${added ? '<span class="add">· Added by Edos</span>' : ""}</span></button></div>`;
    })
    .join("")}</div>`;
}

/** The parts of a slide that Edos added and the speaker did not say. The server leaves out the text boxes that a person edited. */
const additionsOf = (s) => s.additions || [];
const additionOf = (s, slot) => additionsOf(s).find((a) => a.slot === slot);
const ADDED_TAG = '<span class="tag tag-add">Added by Edos</span>';

/** The mark and the note for one text box in the text list. Empty when Edos added nothing there. */
function addedNote(s, slot) {
  const added = additionOf(s, slot);
  return added ? ` ${ADDED_TAG}<span class="add-note">${esc(added.note)}</span>` : "";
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
/** A field that holds one YouTube link and nothing else. */
const YOUTUBE_LINK = /^(https?:\/\/)?((www|m|music)\.)?(youtube\.com\/(watch\?\S*v=|shorts\/|live\/|embed\/)|youtu\.be\/)[\w-]{6,}\S*$/i;
const isYouTubeLink = (text) => YOUTUBE_LINK.test(text.trim());

function viewCreate() {
  if (!state.templates.length) return viewStart();
  const c = state.create;
  return `<div class="wrap create">
    <div class="pagehead"><div><p class="eyebrow">My Carousels</p><h1 tabindex="-1" class="pfocus">Turn one talk into a week of carousels</h1></div>
      <div class="lede"><p>Paste a talk or a YouTube link. Edos pulls out the ideas worth posting, and you choose which ones become carousels.</p>${jumpToListHTML()}</div></div>
    <form id="cf" class="create-grid" novalidate>
      <section class="card compose" aria-label="Your text">
        <label class="sr-only" for="cf-text">A transcript, notes, a short post or a YouTube link</label>
        <textarea class="textarea" id="cf-text" placeholder="Paste a transcript, notes, a short post or a YouTube link…" aria-describedby="cf-route cf-err">${esc(c.text)}</textarea>
        <p class="err" id="cf-err" hidden></p>
        <p id="cf-route" class="route-line" aria-live="polite"></p>
        <div class="compose-meta">
          <span id="cf-count" class="count-text"></span>
          <div class="od-cluster"><button type="button" class="btn btn-sm" id="cf-ex-t">Try an example talk</button><button type="button" class="btn btn-sm" id="cf-ex-s">Try a short example</button></div>
        </div>
      </section>
      <aside class="card output" aria-labelledby="out-h">
        <div class="output-head"><h2 class="eyebrow" id="out-h">Brand and styles</h2><a href="#/design/brands">Manage brands</a></div>
        <div id="cf-setline" class="od-stack" style="--od-gap:18px"></div>
        <div class="output-foot"><p id="cf-sum"></p><button class="btn btn-primary btn-lg" type="submit" id="cf-go">Find ideas</button></div>
      </aside>
    </form>
    ${libSectionHTML()}
  </div>`;
}

/**
 * The first screen of a workspace with no styles. A carousel needs a style,
 * so the screen asks for the brand first, and the text second.
 */
function viewStart() {
  const brand = brands.ui.brands[0] || null;
  const base = brand ? `#/design/new-style/${brand.id}` : "#/design/new-style";
  return `<div class="wrap narrow start">
    <div class="pagehead"><div><p class="eyebrow">Welcome to Edos</p><h1 tabindex="-1" class="pfocus">Two steps to your first carousel</h1></div></div>
    <ol class="start-steps">
      <li class="card start-step" aria-current="step">
        <span class="start-num" aria-hidden="true">1</span>
        <div class="start-body">
          <h2>${brand ? `Add a style to ${esc(brand.name)}` : "Set up your brand"}</h2>
          <p class="muted">Pick a theme, then add your name, colours and logo. Edos makes the slide styles from them. It takes about two minutes, and you need no design files.</p>
          <div class="od-cluster"><a class="btn btn-primary" href="${base}/direction">${brand ? "Pick a theme" : "Set up my brand"}</a><a class="btn" href="${base}/screenshots">I already have a design</a></div>
        </div>
      </li>
      <li class="card start-step is-next">
        <span class="start-num" aria-hidden="true">2</span>
        <div class="start-body">
          <h2>Paste your first talk</h2>
          <p class="muted">Paste a transcript or a YouTube link. Edos finds the ideas worth posting, and you pick the ones that become carousels.</p>
        </div>
      </li>
    </ol>
    ${libItems().length ? libSectionHTML() : ""}
  </div>`;
}

const styleFacts = (t) => `${shapeOf(t.width, t.height)} · ${t.min_slides}–${t.max_slides} slides`;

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

/**
 * The settings of the output card. The brand and its styles stay in view. The
 * versions and the format wait under "More options", because most people keep
 * the defaults. The panel redraws often, so each control keeps an id for focus.
 */
function setlineHTML(c, list) {
  if (!brands.choices().length) {
    return `<p class="hint">No brands or styles yet. <a href="#/design/new-style/direction">Create your first brand from a theme</a> or <a href="#/design/brands">open Brands</a>.</p>`;
  }
  const pick = brandPickHTML(c.brandId);
  if (!list.length) {
    const brand = brands.byId(c.brandId);
    return `${pick}<p class="hint">${esc(brand ? brand.name : "This brand")} has no styles yet. <a href="#/design/new-style${brand ? `/${brand.id}` : ""}">Add a style to it</a>.</p>`;
  }
  const split = routeOf(c) === "split";
  const chosen = stylesIn(c.styleIds);
  const styleList = `<fieldset class="stylelist"><legend class="label">Styles · ${chosen.length} of ${list.length}</legend><div class="od-scroll" style="max-height:260px">${list
    .map((t) => {
      const cost = creditCostOfStyle(t);
      const costLabel = cost > 0 ? `${plural(cost, "AI credit")}` : "Included";
      return `<label><input type="checkbox" id="cf-style-${t.id}" data-style="${t.id}" ${c.styleIds.includes(t.id) ? "checked" : ""}>${esc(t.name)}<span class="meta">${styleFacts(t)} · ${esc(costLabel)}</span></label>`;
    })
    .join("")}</div>${split ? `<span class="hint">You can change these for each idea later.</span>` : ""}</fieldset>`;
  const arch = archByKey(c.archetype);
  const brand = brands.byId(c.brandId);
  const defaultToneLabel = brand?.tone_name || tones.labelFor(tones.ui.defaultToneId);
  const choices = [`${plural(c.variants, "version")}${split ? " per idea" : ""}`];
  if (!split) choices.push(arch ? arch.name : "Edos picks the format");
  if (c.toneKey) choices.push(tones.labelFor(c.toneKey));
  if (c.feel.trim()) choices.push(`Feel: ${c.feel.trim()}`);
  const archField = split
    ? ""
    : `<div class="field"><label class="label" for="cf-arch">Format</label><select class="select" id="cf-arch" ${chosen.length ? "" : "disabled"}>${archOptions(chosen, c.archetype)}</select></div>`;
  const toneField = `<div class="field"><label class="label" for="cf-tone">Writing tone</label><select class="select" id="cf-tone">${tones.selectOptionsHTML(c.toneKey, `Brand default (${defaultToneLabel})`)}</select></div>`;
  return `${pick}${styleList}
    <details class="disc more-opts" id="cf-more" ${c.moreOpen ? "open" : ""}><summary id="cf-more-sum">More options <span class="more-sum">· ${esc(choices.join(" · "))}</span></summary>
      <div class="two-up">
        <div class="field"><label class="label" for="cf-var">${split ? "Versions per idea" : "Versions"}</label><div class="stepper"><button type="button" class="btn" data-step="-1" aria-label="Fewer versions">${ic("minus")}</button><input class="input" id="cf-var" type="number" min="1" max="10" value="${c.variants}"><button type="button" class="btn" data-step="1" aria-label="More versions">${ic("plus")}</button></div></div>
        ${archField || toneField}
      </div>
      ${archField ? `<div style="margin-top:10px">${toneField}</div>` : ""}
      <div class="field" style="margin-top:10px"><label class="label" for="cf-feel">Feel (optional)</label><input class="input" id="cf-feel" type="text" maxlength="${MAX_FEEL_CHARS}" placeholder="e.g. calm and hopeful, like a quiet Sunday morning" value="${esc(c.feel)}"><span class="hint">Say how the carousel must feel. Edos uses it for the words and the art.</span></div>
    </details>`;
}

/**
 * The line under the text: what Edos will do with it, and a button for the
 * other way when the text allows one. It takes the place of a mode switch.
 */
function routeLineHTML(c, n, link, fetching) {
  if (fetching) return `${ic("spin", "ic-spin")}<span>Getting the transcript…</span>`;
  if (link) return `${ic("play")}<span>This is a YouTube link.</span><button type="button" class="link" data-act="yt">Get the transcript</button>`;
  if (n < 40) return "";
  const from = c.ytTitle ? `<span class="route-from">From YouTube: ${esc(c.ytTitle)}</span>` : "";
  if (routeOf(c) === "split") {
    return `${from}<span>Edos will find the ideas in this talk.</span><button type="button" class="link" data-route="single">Make one carousel from all of it instead</button>`;
  }
  const other = n >= minFor("split") ? `<button type="button" class="link" data-route="split">Find the ideas in it instead</button>` : "";
  return `${from}<span>Edos will make one carousel from this text.</span>${other}`;
}

/** What one approval or one run makes: styles × variants = carousels. */
function outputSummary(c) {
  const styles = stylesIn(c.styleIds).length;
  if (!styles) return brands.stylesFor(c.brandId).length ? "Pick at least one style." : "";
  return `${routeOf(c) === "split" ? "Per idea: " : ""}<b>${plural(styles, "style")} × ${plural(c.variants, "version")}</b> = ${plural(styles * c.variants, "carousel")}`;
}

function bindCreate() {
  // The first screen of a new workspace has no form.
  if (!$("#cf")) return;
  const c = state.create;
  const ta = $("#cf-text");
  let fetching = false;
  // A redraw removes the focused field. Its blur can send a second change
  // event while the first redraw runs, so a redraw does not start inside one.
  let painting = false;
  const paint = (keepFocus) => {
    // A YouTube fetch can end after the person left the screen.
    if (painting || !document.contains(ta)) return;
    painting = true;
    try {
      paintNow(keepFocus);
    } finally {
      painting = false;
    }
  };
  const paintNow = (keepFocus) => {
    const text = ta.value.trim();
    const n = text.length;
    const link = isYouTubeLink(text);
    const r = routeOf(c);
    const min = minFor(r);
    $("#cf-count").textContent = !n || link ? "" : n < min ? `${n} characters · at least ${min}` : `${n.toLocaleString()} characters`;
    $("#cf-route").innerHTML = routeLineHTML(c, n, link, fetching);
    const runCost = creditCostOfRun(c.styleIds, c.variants);
    const extractCost = state.credits?.rates?.extract_ideas ?? 0;
    const hasStyles = stylesIn(c.styleIds).length > 0;
    $("#cf-go").textContent = link
      ? "Get the transcript"
      : r === "split"
        ? `Find ideas · ${creditTag(extractCost)}`
        : !hasStyles
          ? "Make carousels"
          : runCost > 0
            ? `Make carousels · ${creditTag(runCost)}`
            : "Make carousels · Free (Included)";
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
    if (!e) return;
    e.hidden = !m;
    e.textContent = m || "";
    ta.setAttribute("aria-invalid", m ? "true" : "false");
  };
  /** Puts the transcript of the YouTube link in the field in place of the link. */
  const fetchYouTube = async () => {
    const url = ta.value.trim();
    if (fetching || !isYouTubeLink(url)) return;
    fetching = true;
    ta.readOnly = true;
    $("#cf-go").disabled = true;
    err("");
    paint(false);
    try {
      const out = await api("/api/youtube/transcript", { method: "POST", json: { url } });
      c.ytTitle = out.title || "";
      c.text = out.text;
      c.route = null;
      ta.value = out.text;
      toast("Got the transcript.");
    } catch (e) {
      err(`Couldn't get the transcript. ${e.message}`);
    } finally {
      fetching = false;
      ta.readOnly = false;
      const go = $("#cf-go");
      if (go) go.disabled = false;
      paint(false);
    }
  };
  const useExample = (text) => {
    ta.value = c.text = text;
    c.ytTitle = "";
    c.route = null;
    paint(false);
    err("");
    ta.focus();
  };
  paint(false);
  ta.addEventListener("input", (e) => {
    c.text = ta.value;
    if (!ta.value.trim()) {
      c.route = null;
      c.ytTitle = "";
    }
    paint(true);
    const link = isYouTubeLink(ta.value);
    if (link || ta.value.trim().length >= minFor(routeOf(c))) err("");
    // A pasted link needs no second click.
    if (link && e.inputType === "insertFromPaste") fetchYouTube();
  });
  ta.addEventListener("blur", () => {
    const text = ta.value.trim();
    if (fetching || isYouTubeLink(text)) return;
    const min = minFor(routeOf(c));
    if (text.length > 0 && text.length < min) err(`Add ${min - text.length} more characters. Edos needs at least ${min}.`);
  });
  $("#cf-ex-t").addEventListener("click", () => useExample(EXAMPLE_TRANSCRIPT));
  $("#cf-ex-s").addEventListener("click", () => useExample(EXAMPLE_SINGLE));
  $("#cf-route").addEventListener("click", (e) => {
    if (e.target.closest('[data-act="yt"]')) {
      fetchYouTube();
      return;
    }
    const rb = e.target.closest("[data-route]");
    if (!rb) return;
    const auto = ta.value.trim().length >= SPLIT_AT ? "split" : "single";
    c.route = rb.dataset.route === auto ? null : rb.dataset.route;
    paint(false);
    // The redraw removed the button. Focus goes to the button of the new line, so a keyboard user keeps the place.
    const next = $("#cf-route button");
    if (next) next.focus();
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
    else if (id === "cf-tone") c.toneKey = e.target.value;
    else if (id === "cf-feel") c.feel = e.target.value;
    paint(true);
  });
  // The toggle event does not bubble, so the listener catches it on the way down.
  $("#cf-setline").addEventListener("toggle", (e) => {
    if (e.target.id === "cf-more") c.moreOpen = e.target.open;
  }, true);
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
    if (fetching) return;
    if (isYouTubeLink(ta.value)) {
      fetchYouTube();
      return;
    }
    const n = ta.value.trim().length;
    const r = routeOf(c);
    const min = minFor(r);
    if (n < min) {
      err(n ? `Add ${min - n} more characters. Edos needs at least ${min}${r === "split" ? " to find ideas" : ""}.` : "Paste some text or a YouTube link first.");
      ta.focus();
      return;
    }
    if (!stylesIn(c.styleIds).length) {
      err(brands.stylesFor(c.brandId).length ? "Pick at least one style." : "This brand has no styles yet. Add one on the Brands page.");
      return;
    }
    if (r === "split") startSplit();
    else startSingle(err);
  });
}

async function startSplit() {
  const c = state.create;
  const main = $("#main");
  const steps = ["Reading the transcript", "Finding the main parts", "Picking the ideas"];
  let k = 0;
  const paintW = () => {
    main.innerHTML = `<div class="wrap narrow"><div class="waiting" role="status" aria-live="polite"><h1 tabindex="-1" class="pfocus">Finding ideas</h1><p class="muted">This can take a minute. Keep this page open.</p><ol>${steps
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
    const { id } = await api("/api/transcripts", {
      method: "POST",
      json: {
        input_text: c.text,
        template_ids: c.styleIds,
        variants: c.variants,
        title: c.ytTitle || undefined,
        tone_key: c.toneKey || undefined,
        feel: c.feel.trim() || undefined,
      },
    });
    clearInterval(timer);
    c.text = "";
    c.ytTitle = "";
    void loadCredits();
    const t = await api(`/api/transcripts/${id}`);
    await loadTranscripts();
    toast(`Edos found ${plural(t.ideas.length, "idea")}.`);
    location.hash = `#/t/${id}`;
  } catch (e) {
    clearInterval(timer);
    void loadCredits();
    await render();
    const el = $("#cf-err");
    if (el) {
      el.hidden = false;
      el.textContent = `Couldn't find ideas. ${e.message}`;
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
    const { id } = await api("/api/runs", {
      method: "POST",
      json: {
        input_text: c.text,
        template_ids: templateIds,
        variants_per_template: c.variants,
        archetype: arch,
        title: c.ytTitle || undefined,
        tone_key: c.toneKey || undefined,
        feel: c.feel.trim() || undefined,
      },
    });
    c.text = "";
    c.ytTitle = "";
    void loadCredits();
    toast("Making your carousels.");
    location.hash = `#/runs/${id}`;
  } catch (e) {
    void loadCredits();
    btn.disabled = false;
    err(`Couldn't start. ${e.message}`);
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
  const ap = approvedCount(t);
  const left = drafts(t);
  return `<div class="wrap">
    <a class="crumb" href="${libHash()}">${ic("left")}My Carousels</a>
    <div class="thead">
      <div class="thead-top"><h1 tabindex="-1" class="pfocus" id="t-title">${esc(t.title)}</h1>
        <div class="morepop"><button class="link" id="t-more" aria-expanded="false" aria-controls="t-more-pop">${ic("more")}More</button>
          <div class="pop" id="t-more-pop" hidden><button class="link" id="t-rename">Rename</button><button class="link danger" id="t-del">Delete transcript</button></div></div>
        ${ap ? `<a class="btn" href="#/t/${t.id}/results">See the carousels</a>` : ""}</div>
      <p class="small muted">${t.characters.toLocaleString()} characters · ${plural(t.segments.length, "part")}${t.timed ? ` · ${t.duration_text} long` : " · no timestamps"} · ${esc(when(t.created_at))}</p>
      <details class="disc setcard" id="t-set"><summary id="t-set-sum">${setSummary(t)}</summary>
        <div class="setpanel" style="max-width:560px">${transcriptStylesHTML(t)}
        <div class="field"><label class="label" for="t-var">Versions per idea</label><input class="input" id="t-var" type="number" min="1" max="10" value="${t.variants}" style="max-width:96px"><span class="hint">For ideas you approve from now on.</span></div></div></details>
    </div>
    <p class="progress">${progressHTML(t)}</p>
    <div class="tl" role="group" aria-label="Ideas on the timeline">${timelineButtons(t)}</div>
    <div class="tl-ticks" aria-hidden="true">${t.timed ? `<span>0:00</span><span>${esc(t.duration_text)}</span>` : "<span>Start</span><span>End</span>"}</div>
    <div class="review">
      <nav class="card" aria-label="Ideas"><ol class="ilist" id="ilist">${ideaList(t)}</ol><div class="ilist-foot" id="ilist-foot">${left > 1 ? `<button class="link" id="t-all">Approve all ${left}</button>` : ""}</div></nav>
      <section class="card" id="focus" aria-live="polite">${focusHTML(t)}</section>
    </div></div>`;
}

/** The styles that the run of an arc uses: its own list, or the list of its transcript. */
const ideaStyles = (t, i) => stylesIn(i.template_ids ?? t.template_ids);

const setSummary = (t) => {
  const list = stylesIn(t.template_ids);
  if (!list.length) return "Pick styles";
  const own = t.ideas.filter((i) => i.status !== "approved" && i.template_ids).length;
  const ownText = own ? ` · ${plural(own, "idea")} with ${own === 1 ? "its" : "their"} own styles` : "";
  return `${esc(styleNames(list))} · ${plural(t.variants, "version")} per idea${ownText}`;
};

/** The style checklist of the transcript settings: every style, under the name of its brand. */
function transcriptStylesHTML(t) {
  const chosen = t.template_ids;
  return `<fieldset class="stylelist" id="t-styles"><legend class="label">Styles · ${stylesIn(chosen).length}</legend><div class="od-scroll" style="max-height:320px">${stylesByBrand()
    .map(
      ([g, list]) =>
        `<span class="sect-label stylelist-group">${esc(g)}</span>${list
          .map((s) => `<label><input type="checkbox" id="t-style-${s.id}" data-tstyle="${s.id}" ${chosen.includes(s.id) ? "checked" : ""}>${esc(s.name)}<span class="meta">${styleFacts(s)}</span></label>`)
          .join("")}`,
    )
    .join("")}</div><span class="hint">Every idea uses these, unless you pick others for it.</span></fieldset>`;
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
  const count = n ? `${plural(n, "style")} × ${plural(t.variants, "version")} = ${plural(n * t.variants, "carousel")}` : "No style yet";
  const source = i.template_ids
    ? `Custom styles · <button type="button" class="link" id="i-styles-reset">Use the defaults</button>`
    : "Default styles";
  return `<div class="arc-styles"><span class="sect-label" id="i-styles-l">Styles for this idea</span>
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
  return `<strong>${approvedCount(t)} of ${t.ideas.length} approved</strong><span class="muted">${left ? plural(left, "idea") + " to review" : `All ideas reviewed`}</span>`;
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
  return `${badge(RSTATE, r.status)} <span class="small muted">${r.passed} of ${r.total} ready</span>`;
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
  return `<details class="disc"><summary>Context${when}</summary><p class="small muted" style="margin-top:8px">${esc(i.context_text)}</p><p class="hint">Background for you. It doesn't go on the slides.</p></details>`;
}

function planHTML(i, styles) {
  const a = archByKey(i.archetype);
  const sug = archByKey(i.suggested);
  let why;
  if (i.archetype && i.archetype === i.suggested) why = `Edos suggests this.${i.suggested_reason ? " " + esc(i.suggested_reason) : ""}`;
  else if (sug && i.archetype !== i.suggested) why = `You changed this from ${esc(sug.name)}.`;
  else why = a ? "" : "Edos picks the format when it makes the carousels.";
  if (!a) return `<div class="plan"><span class="sect-label">Format</span><p><strong>Edos picks</strong></p>${why ? `<p class="why">${why}</p>` : ""}</div>`;
  const fit = fitAll(a, styles);
  return `<div class="plan"><span class="sect-label">Format</span><p><strong>${esc(a.name)}</strong> <span class="muted small">· ${fit.ok ? countText(fit.count) : esc(a.range_text)} slides</span></p>${a.steps ? orderChips(a.steps) : a.description ? `<p class="desc">${esc(a.description)}</p>` : ""}${fit.problem ? `<p class="err">${esc(fit.problem)}</p>` : ""}${why ? `<p class="why">${why}</p>` : ""}</div>`;
}

function nextDraftBtn(t) {
  const d = t.ideas.findIndex((x) => x.status === "draft");
  return d < 0 ? "" : `<button class="link" data-go="${d}">Next idea</button>`;
}

function focusHTML(t) {
  if (!t.ideas.length) return `<div class="done-state"><h2>No ideas found</h2><p class="muted">Edos couldn't find any ideas in this transcript.</p></div>`;
  if (!t.ideas.some((x) => x.status === "draft") && state.done[t.id]) {
    return `<div class="done-state"><h2>All done</h2><p class="muted">You approved ${plural(approvedCount(t), "idea")}. Edos is making the carousels.</p><a class="btn btn-primary btn-lg" href="#/t/${t.id}/results">See the carousels</a></div>`;
  }
  const i = t.ideas[curIdx(t)];
  const styles = ideaStyles(t, i);
  const meta = `<div class="idea-meta"><span class="mono">Idea ${i.position} of ${t.ideas.length}</span><span class="mono">${esc(ideaPlace(t, i))}</span><span id="saved"></span></div>`;
  const head = `${meta}<h2 id="i-h">${esc(i.title)}</h2><p class="sum" id="i-sum">${esc(i.summary)}</p>`;
  if (i.status === "approved") {
    return `<div class="idea">${head}${i.run ? `<div class="od-row" data-live-run="${i.run.id}">${runLine(i.run)}</div>` : ""}<div class="acts">${i.run ? `<a class="btn btn-primary" href="#/runs/${i.run.id}">See the carousels</a>` : ""}${nextDraftBtn(t)}</div></div>`;
  }
  if (i.status === "rejected") {
    return `<div class="idea">${head}<p class="muted">You skipped this idea.</p><div class="acts"><button class="btn" id="i-restore">Restore</button>${nextDraftBtn(t)}</div></div>`;
  }
  const approveCost = creditCostOfRun(styles.map((s) => s.id), t.variants);
  return `<div class="idea">${head}
    <div><span class="sect-label">From the transcript</span><div class="excerpt">${excerptHTML(t, i)}</div></div>
    ${contextHTML(i)}
    ${planHTML(i, styles)}
    ${arcStylesHTML(t, i)}
    <p class="err idea-err" id="i-err"></p>
    <div class="acts"><button class="btn btn-primary btn-lg" id="i-approve">${approveCost > 0 ? `Approve · ${creditTag(approveCost)}` : "Approve · Free (Included)"}</button><button class="btn btn-lg" id="i-skip">Skip</button><button class="link" id="i-edit" aria-expanded="${state.editing}" aria-controls="i-editp">${state.editing ? "Close" : "Edit"}</button></div>
    <p class="keys"><span><kbd>A</kbd> approve</span><span><kbd>S</kbd> skip</span><span><kbd>E</kbd> edit</span><span><kbd>↑</kbd> <kbd>↓</kbd> other ideas</span></p>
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
      <div class="field full"><label class="label" for="e-sum">${t.kind === "arc" ? "Main point" : "Summary"}</label><textarea class="textarea" id="e-sum" rows="2" maxlength="300">${esc(i.summary)}</textarea></div>
      <div class="field"><label class="label" for="e-from">From</label><select class="select" id="e-from">${partOpt(span[0])}</select></div>
      <div class="field"><label class="label" for="e-to">To</label><select class="select" id="e-to">${partOpt(span[1])}</select></div>
      ${i.ranges.length > 1 ? `<p class="hint full">This idea comes from ${i.ranges.length} separate parts. Changing From or To joins them.</p>` : ""}
      <div class="field full"><label class="label" for="e-arch">Format</label><select class="select" id="e-arch" ${styles.length ? "" : "disabled"}>${styles.length ? archOptions(styles, i.archetype || "", { suggested: i.suggested, hideUnfit: true }) : "<option>Pick a style first</option>"}</select></div>
    </div>
    <details class="disc" ${i.text_edited ? "open" : ""}><summary>Text Edos uses</summary>
      <div class="field" style="margin-top:8px"><label class="sr-only" for="e-text">Text Edos uses</label><textarea class="textarea" id="e-text" rows="6">${esc(i.text)}</textarea>
      <div><button class="link" id="e-reset" ${i.text_edited ? "" : "disabled"}>Reset to the transcript</button></div></div></details>
    <div class="field"><label class="label" for="e-note">Ask Edos to rewrite</label><div class="od-row"><input class="input od-fill" id="e-note" maxlength="1000" placeholder="e.g. make the title shorter"><button class="btn" id="e-refine">Rewrite · ${creditTag(state.credits?.rates?.refine_idea ?? 0)}</button></div></div>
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
    $("#ilist-foot").innerHTML = left > 1 ? `<button class="link" id="t-all">Approve all ${left}</button>` : "";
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
        showErr(`Pick at least one style for this idea first.`);
        return;
      }
      busy = true;
      try {
        await (state.pending[i.id] || Promise.resolve());
        const idea = await api(`/api/ideas/${i.id}/approve`, { method: "POST", json: {} });
        putIdea(t, idea);
        void loadCredits();
        toast(`Approved idea ${i.position}. Making its carousels.`);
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
      showErr(`Couldn't save. ${e.message}`);
    }
  };

  /** Gives the arc a new style list, or the list of its transcript again with null. */
  const saveArcStyles = async (i, ids, focusSel) => {
    const had = i.archetype;
    await save({ template_ids: ids }, true, focusSel);
    const fresh = t.ideas.find((x) => x.id === i.id);
    if (had && fresh && !fresh.archetype) toast(`${archByKey(had)?.name || "That format"} doesn't fit these styles, so Edos will pick the format.`);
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
        const clearedText = cleared ? ` Edos will pick the format for ${plural(cleared, "idea")}.` : "";
        toast(`Now using ${styleNames(stylesIn(t.template_ids))}.${clearedText}`);
      }
      $("#t-set-sum").innerHTML = setSummary(t);
      refresh(focusSel);
    } catch (err) {
      toast(`Couldn't save. ${err.message}`);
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
    } else if (b.dataset.arcstyle) {
      const sid = Number(b.dataset.arcstyle);
      const ids = ideaStyles(t, i).map((s) => s.id);
      const next = ids.includes(sid) ? ids.filter((x) => x !== sid) : [...ids, sid];
      if (!next.length) showErr(`An idea needs at least one style.`);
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
      confirmDlg(`Delete “${t.title}”?`, "This deletes the transcript and its ideas. The carousels that you already made stay in My Carousels.", "Delete transcript", async () => {
        try {
          await api(`/api/transcripts/${t.id}`, { method: "DELETE" });
          await loadTranscripts();
          toast("Deleted the transcript.");
          location.hash = libHash();
        } catch (err) {
          toast(err.message);
        }
      });
    } else if (id === "t-all") {
      const n = drafts(t);
      confirmDlg(`Approve ${plural(n, "idea")}?`, "Edos makes the carousels for each one, with its current settings.", "Approve all", async () => {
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
        toast(`Approved ${plural(ok, "idea")}. Making the carousels.`);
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
      toast("Used the rewrite.");
    } else if (b.hasAttribute("data-keepmine")) {
      state.proposal = null;
      $("#e-sug").innerHTML = "";
      $("#e-note").focus();
    }
  };
  main.oninput = (e) => {
    const id = e.target.id;
    if (id === "e-title") {
      $("#i-h").textContent = e.target.value || `Untitled idea`;
      later("title", () => e.target.value.trim() && save({ title: e.target.value }, false));
    } else if (id === "e-sum") {
      $("#i-sum").textContent = e.target.value;
      later("sum", () => save({ summary: e.target.value }, false));
    } else if (id === "e-text") {
      const r = $("#e-reset");
      if (r) r.disabled = false;
      later("text", () => {
        if (e.target.value.trim().length < 40) return showErr("The text needs at least 40 characters.");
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
        toast("Keep at least one style.");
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
    box.innerHTML = `<p class="err">Say what to change first, e.g. “make the title shorter”.</p>`;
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
    $("#e-sug").innerHTML = `<div class="suggest" role="status"><span class="sect-label" style="margin:0">Edos suggests</span><strong>${esc(p.title)}</strong><span class="small muted">${esc(p.summary)}</span>${
      sameRange ? "" : `<span class="range">New range: ${esc(range)}</span>`
    }${a && p.archetype !== i.archetype ? `<span class="range">Format: ${esc(a.name)}${p.archetype_reason ? `. ${esc(p.archetype_reason)}` : ""}</span>` : ""}<div class="od-row"><button class="btn btn-sm btn-primary" data-usesug>Use this</button><button class="link" data-keepmine>Keep mine</button></div></div>`;
    $("[data-usesug]").focus();
  } catch (e) {
    if ($("#e-sug")) $("#e-sug").innerHTML = `<p class="err">Couldn't rewrite it. ${esc(e.message)}</p>`;
  } finally {
    const nb = $("#e-refine");
    if (nb) {
      nb.disabled = false;
      nb.textContent = "Rewrite";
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
  const name = run.title || `Carousels #${run.id}`;
  if (!g) return `<div class="res-head"><h2>${esc(name)}</h2></div>`;
  const b = bestVariant(g);
  const v = b || g.variants.find((x) => !isDone(x)) || g.variants[0];
  return `<div class="res-head"><span class="n">Idea ${n}</span><h2>${esc(name)}</h2>${badge(RSTATE, run.status)}<span class="small muted">${c.passed} of ${c.total} ready</span></div>
    ${run.status === "failed" ? `<p class="note" data-tone="err">${ic("x")}None of the versions worked. Open it to see why, then try again.</p>` : thumbs(run, g, v, `${name}, ${b ? "best version" : "in progress"}`)}
    <div class="res-act">${
      b
        ? `<a class="btn btn-primary btn-sm" href="${esc(b.zip_url)}" download>${ic("download")}Download .zip</a><span class="small muted">Version ${b.variant_index + 1} · ${plural(b.slides.length, "slide")} · ${esc(g.template_name)}</span>`
        : isLive(run.status)
          ? `<span class="live"><i></i>Working</span>`
          : ""
    }<a class="link" href="#/runs/${run.id}">${c.total > 1 ? "Compare versions" : "Open"}</a></div>`;
}

function viewResults(t, runs) {
  const left = drafts(t);
  return `<div class="wrap">
    <a class="crumb" href="#/t/${t.id}">${ic("left")}Back to the review</a>
    <div class="head"><h1 tabindex="-1" class="pfocus">${esc(t.title)}</h1><p>The best version of each idea comes first. Download it, or open it to compare the others.</p></div>
    ${left ? `<p class="note">${ic("clock")}<span>${plural(left, "idea")} left to review. <a href="#/t/${t.id}">Keep reviewing</a></span></p>` : ""}
    ${
      runs.length
        ? `<ol class="res">${runs.map(({ run, n }) => `<li data-res="${run.id}">${resultBody(run, n)}</li>`).join("")}</ol>`
        : `<div class="empty"><h2>No carousels yet</h2><p>Approve an idea, and its carousels show up here.</p><a class="btn btn-primary" href="#/t/${t.id}">Review the ideas</a></div>`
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
  const a = g && g.archetype ? (g.archetype.deleted ? `${g.archetype.name} (deleted)` : g.archetype.name) : "Picked by Edos";
  return `<p class="runline">${badge(RSTATE, run.status)}<span>${c.passed} ready · ${c.failed} failed${c.prog ? ` · ${c.prog} in progress` : ""}</span><span class="muted small">${g ? esc(g.template_name) : ""} · ${esc(a)}</span></p>
    ${isLive(run.status) ? `<p class="live"><i></i>Updating live</p>` : ""}
    ${run.status === "failed" ? `<p class="note" data-tone="err">${ic("x")}None of the versions worked. Try one again, or shorten the text and start over.</p>` : ""}`;
}

function variantItem(run, g, v) {
  const key = `${run.id}-${v.id}`;
  const done = isDone(v);
  const count = v.slide_count || v.slides.length;
  const open = !!state.openText[key] && v.slides.length > 0;
  const cur = v.status === "pending" ? 0 : v.status === "content_ready" ? 1 : v.status === "rendered" ? 2 : 3;
  const vision = (v.vision_checks || []).filter((x) => x.verdict !== "pass");
  const added = v.slides.reduce((n, s) => n + additionsOf(s).length, 0);
  return `<li id="vc-${key}">
    <div class="vhead"><h3 tabindex="-1">Version ${v.variant_index + 1}</h3>${badge(VSTATE, v.status)}<span class="small muted">${v.status === "pending" ? "Writing" : plural(count, "slide")}</span></div>
    ${!done ? `<ol class="vsteps" aria-label="Progress">${["Written", "Designed", "Checked"].map((l, k) => `<li class="${k < cur ? "done" : k === cur ? "now" : ""}">${k < cur ? ic("check") : ""}${l}</li>`).join("")}</ol>` : ""}
    ${v.status === "failed_validation" && v.error ? `<p class="note" data-tone="err">${ic("x")}<span>${esc(v.error)}. Try again for new wording.</span></p>` : ""}
    ${done && vision.length ? `<p class="note" data-tone="warn">${ic("alert")}<span>Design check: ${vision.map((x) => `slide ${x.slide_index}: ${esc((x.issues || []).join(", ") || x.note || x.verdict)}`).join("; ")}.</span></p>` : ""}
    ${done && added ? `<p class="note" data-tone="warn">${ic("alert")}<span>${plural(added, "addition")} to check. Edos added these words, and the speaker did not say them. Look for "Added by Edos" on the slides.</span></p>` : ""}
    ${thumbs(run, g, v, `Version ${v.variant_index + 1} slides`)}
    ${
      open
        ? `<div class="vtext">${v.slides
            .map((s) => `<div class="row"><span><span class="mono muted">${pad2(s.slide_index)}</span> <strong>${esc(typeLabel(s.type, s.slide_index, count))}</strong></span><div>${s.slots.map((sl) => `<div class="slot"><span class="k">${esc(sl.name)}</span><span>${esc(sl.text)}${sl.edited ? ' <span class="tag">Edited</span>' : ""}${addedNote(s, sl.name)}</span><span class="c">${sl.text.length}${sl.limit ? "/" + sl.limit : ""}</span></div>`).join("")}</div></div>`)
            .join("")}</div>`
        : ""
    }
    <div class="vacts">${v.status === "passed" && v.zip_url ? `<a class="btn btn-primary btn-sm" href="${esc(v.zip_url)}" download>${ic("download")}Download .zip</a>` : ""}<button class="link" data-text="${key}" aria-expanded="${open}" ${v.slides.length ? "" : "disabled"}>${open ? "Hide the text" : "Show the text"}</button><button class="link" data-rerun="${v.id}" ${done ? "" : "disabled"}>Try again · ${(() => { const tpl = state.templates.find((x) => x.id === g.template_id); const cost = tpl ? creditCostOfStyle(tpl) : 0; return cost > 0 ? creditTag(cost) : "Free"; })()}</button></div>
  </li>`;
}

function compareHTML(run, g) {
  const avail = g.variants.filter((v) => v.slides.some((s) => s.image_url));
  if (avail.length < 2) return `<div class="empty"><p>You can compare once two versions are ready.</p></div>`;
  let c = state.cmp[g.template_id];
  if (!c || !avail.find((v) => v.id === c.a) || !avail.find((v) => v.id === c.b)) c = state.cmp[g.template_id] = { a: avail[0].id, b: avail[1].id };
  const A = g.variants.find((v) => v.id === c.a);
  const B = g.variants.find((v) => v.id === c.b);
  const ar = ratioOf(g.width, g.height);
  const opt = (s) => avail.map((v) => `<option value="${v.id}" ${v.id === s ? "selected" : ""}>Version ${v.variant_index + 1} · ${VSTATE[v.status][0]}</option>`).join("");
  const cell = (v, k) => {
    const s = v.slides.find((x) => x.slide_index === k);
    return s && s.image_url
      ? `<button class="thumb" data-open="${run.id}:${g.template_id}:${v.id}:${k}" aria-label="Open version ${v.variant_index + 1}, slide ${k}"><img class="slimg" src="${esc(s.image_url)}" alt="" loading="lazy" style="--ar:${ar}"></button>`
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
    ${fromT ? `<a class="crumb" href="#/t/${run.source.id}/results">${ic("left")}Back to the carousels</a>` : `<a class="crumb" href="${libHash()}">${ic("left")}My Carousels</a>`}
    <div class="head" style="margin-bottom:var(--s4)"><h1 tabindex="-1" class="pfocus">${esc(run.title || `Carousels #${run.id}`)}</h1><div id="run-head">${runHeadHTML(run)}</div></div>
    <details class="disc"><summary>Details</summary><div class="details"><dl><dt>ID</dt><dd class="mono">${run.id}</dd><dt>Source</dt><dd>${fromT && run.idea ? `Idea ${run.idea.position} of <a href="#/t/${run.source.id}">the transcript</a>${run.idea.time_text ? ` · <span class="mono">${esc(run.idea.time_text)}</span>` : ""}` : "Pasted text"}</dd><dt>Style</dt><dd>${g ? `${esc(g.template_name)} · ${shapeOf(g.width, g.height)}` : ""}</dd><dt>Format</dt><dd>${a ? esc(a.name) + (a.deleted ? " (deleted)" : "") : "Picked by Edos"}</dd><dt>Started</dt><dd>${esc(when(run.created_at))}</dd></dl>${a && a.steps ? orderChips(a.steps) : ""}<p class="input-text">${esc(run.input_text)}</p></div></details>
    <div class="bar"><h2>${plural(total, "version")}</h2>${total > 1 ? `<div class="seg" role="group" aria-label="View"><button type="button" data-view="list" aria-pressed="${view === "list"}">List</button><button type="button" data-view="compare" aria-pressed="${view === "compare"}">Compare</button></div>` : ""}</div>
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
          toast("Trying again.");
          await refreshRun(true);
          schedulePoll();
        } catch (err) {
          b.disabled = false;
          toast(err.message);
        }
      };
      if (!edited) rerun();
      else confirmDlg(`Try version ${f.v.variant_index + 1}?`, `Edos writes new wording. Your edits on ${plural(edited, "slide")} will be lost.`, "Try again", rerun);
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
    toast(`${fresh.title || "Carousels #" + fresh.id}: ${c.passed} of ${c.total} versions ready.`);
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
  if (over.length) return { tone: "err", text: over.map((f) => `${typeLabel(f.slot)} is too long, even at the smallest size`).join(" · ") };
  const shrunk = s.fit.filter((f) => f.finalFontSize < f.startFontSize);
  if (!shrunk.length) return { tone: "ok", text: "Text fits" };
  return { tone: "ok", text: `Fits · ${shrunk.map((f) => `${typeLabel(f.slot)} shrunk to ${f.finalFontSize} px`).join(" · ")}` };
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
      const added = additionOf(s, sl.name);
      const describedBy = `${esc(id)}-n${added ? ` ${esc(id)}-add` : ""}`;
      const attrs = `class="${sl.kind === "paragraph" ? "textarea" : "input"}" id="${esc(id)}" data-edit-slot="${esc(sl.name)}" maxlength="1000" aria-describedby="${describedBy}"`;
      return `<div class="field"><div class="lb-slot-head"><label class="label" for="${esc(id)}">${esc(typeLabel(sl.name))}</label>${sl.edited ? '<span class="tag">Edited</span>' : ""}${added ? ADDED_TAG : ""}<span class="charcount ${sl.limit && value.length > sl.limit ? "over" : ""}" id="${esc(id)}-n">${charCount(value.length, sl.limit)}</span></div>${
        sl.kind === "paragraph" ? `<textarea ${attrs} rows="4">${esc(value)}</textarea>` : `<input ${attrs} value="${esc(value)}">`
      }${added ? `<p class="hint add-note" id="${esc(id)}-add">${esc(added.note)}</p>` : ""}</div>`;
    })
    .join("")}<p class="err" id="lb-err" role="alert">${esc(lb.error || "")}</p>
    <button class="btn btn-primary" id="lb-render" ${lb.busy || !isDone(v) ? "disabled" : ""}>${busy ? `${ic("spin", "ic-spin")}Updating` : "Update slide"}</button>
    <p class="hint">${isDone(v) ? "Long text shrinks to fit. The other slides stay the same." : "This version is still being made. You can edit it when it is done."}</p></form>`;
}

/**
 * The other covers of slide 1. Edos writes them, and each preview shows the
 * option with the image that the cover has now. A person uses the text of one,
 * or its text and a new image from its brief.
 */
function lbCovers(v, imageSlots, artCost) {
  if (!isDone(v)) return "";
  const covers = lbCoverState(v.id);
  const busy = lb.busy;
  const making = busy === "covers";
  const hasArt = (o) => imageSlots.some((sl) => typeof o.slots[sl.name] === "string");
  const cards = covers.options
    .map((o, i) => {
      const headline = Object.values(o.slots)[0] || "";
      const using = busy === `cover:${o.id}`;
      const usingArt = busy === `cover-art:${o.id}`;
      return `<figure class="lb-cover">
        <img src="${esc(o.image_url)}" alt="Cover option ${i + 1}: ${esc(headline)}" loading="lazy">
        <figcaption>
          ${o.additions.length ? `<span class="xs muted">${ADDED_TAG} ${esc(o.additions.map((a) => a.note).join(" · "))}</span>` : ""}
          <button type="button" class="btn btn-sm btn-primary" data-cover-use="${o.id}" ${busy ? "disabled" : ""}>${using ? `${ic("spin", "ic-spin")} Updating` : "Use this text"}</button>
          ${hasArt(o) ? `<button type="button" class="btn btn-sm" data-cover-art="${o.id}" ${busy ? "disabled" : ""}>${usingArt ? `${ic("spin", "ic-spin")} Making…` : `Use with its image · ${artCost}`}</button>` : ""}
        </figcaption>
      </figure>`;
    })
    .join("");
  return `<section class="lb-covers" aria-labelledby="lb-covers-h">
    <span class="sect-label" id="lb-covers-h">Other covers</span>
    <p class="xs muted">Edos writes 3 other covers for this carousel, each from its own angle. The previews show the image that the cover has now.</p>
    ${covers.error ? `<p class="err" role="alert">${esc(covers.error)}</p>` : ""}
    <button type="button" class="btn btn-sm" data-covers="make" ${busy ? "disabled" : ""}>${making ? `${ic("spin", "ic-spin")} Writing covers…` : covers.options.length ? "Write 3 new covers · Included" : "Write 3 other covers · Included"}</button>
    ${cards ? `<div class="lb-cover-grid">${cards}</div>` : ""}
  </section>`;
}

/** The cover options of a variant in the large view. The first paint of slide 1 loads them. */
function lbCoverState(vid) {
  lb.covers ||= {};
  if (!lb.covers[vid]) {
    lb.covers[vid] = { options: [], error: "" };
    api(`/api/variants/${vid}/covers`)
      .then((res) => {
        if (!lb || !lb.covers?.[vid]) return;
        lb.covers[vid].options = res.options || [];
        if (lb.vid === vid && lb.k === 1) paintLb();
      })
      .catch(() => {});
  }
  return lb.covers[vid];
}

/** Asks Edos for a new set of cover options. */
async function makeCovers() {
  if (!lb || lb.busy) return;
  const { v } = lbData();
  const covers = lbCoverState(v.id);
  lb.busy = "covers";
  covers.error = "";
  paintLb();
  try {
    const res = await api(`/api/variants/${v.id}/covers`, { method: "POST" });
    covers.options = res.options || [];
    lb.busy = null;
    void loadCredits();
    paintLb();
    $("[data-cover-use]", $("#lightbox"))?.focus();
  } catch (err) {
    lb.busy = null;
    covers.error = `Couldn't write the covers. ${err.message}`;
    paintLb();
  }
}

/** Puts one cover option on slide 1: its text, or its text and a new image. */
async function useCover(optionId, withArt) {
  if (!lb || lb.busy) return;
  const { v } = lbData();
  lb.busy = withArt ? `cover-art:${optionId}` : `cover:${optionId}`;
  paintLb();
  try {
    const fresh = await api(`/api/variants/${v.id}/covers/${optionId}/use`, { method: "POST", json: { with_art: withArt } });
    delete lb.drafts[`${v.id}:1`];
    lb.busy = null;
    await afterTouchup(fresh, fresh.art_error ? `The text is on the cover. The new image was not made: ${fresh.art_error}` : "The cover is updated.");
  } catch (err) {
    lb.busy = null;
    paintLb();
    toast(`Couldn't use this cover. ${err.message}`);
  }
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
  const tpl = state.templates.find((x) => x.id === g.template_id);
  // The server reads the art mode: a photo or a film still is a full picture at the photo price.
  // Code draws the shapes and the charts, so a new one is free. A chart draws the numbers in the box.
  const artIsPhoto = tpl?.art_is_photo === true;
  const artIsCode = tpl?.art_is_code === true;
  const artIsChart = tpl?.visuals?.mode === "chart";
  const imgCost = tpl?.slide_image_cost ?? state.credits?.rates?.slide_image ?? 2;
  const artBtnLabel = artIsChart
    ? "Draw the chart again · Free"
    : artIsCode
      ? "Make a new image · Free"
      : `Make a new image · ${creditTag(imgCost)}`;
  const artHint = artIsChart
    ? 'Change the numbers, then draw the chart again. Write each bar as a label, "=" and a number, with "|" between the bars.'
    : artIsPhoto
      ? "Describe the picture and make a new one, or upload a PNG or JPEG."
      : "Describe the image and make a new one, or upload a PNG. Edos removes green or magenta backgrounds.";
  const busy = lb.busy || null;
  $("#lightbox").innerHTML = `<div class="lb-in"><div class="lb-head"><div class="lb-title"><span class="sect-label">Edit slide</span><h2 id="lb-title">Version ${v.variant_index + 1} · Slide ${s.slide_index} of ${count}</h2></div><button class="iconbtn od-touch" data-lb="close" aria-label="Close the large view">${ic("x")}</button></div>
    <div class="lb-body"><div class="lb-stage"><div class="frame" style="aspect-ratio:${ratioOf(g.width, g.height)}"><img src="${esc(s.image_url)}" alt="Slide ${s.slide_index}, ${esc(tl)}"></div></div>
    <aside class="lb-side" aria-label="Edit slide"><div><span class="sect-label">Slide type</span><strong style="font-size:20px;font-family:var(--font-display)">${esc(tl)}</strong></div>
      ${fit ? `<p class="fitnote" data-tone="${fit.tone}">${esc(fit.text)}</p>` : failed ? `<p class="note" data-tone="err">${ic("x")}${esc(v.error)}</p>` : ""}
      ${flag ? `<p class="note" data-tone="warn">${ic("alert")}Design check: ${esc((flag.issues || []).join(", ") || flag.note || flag.verdict)}</p>` : checks.length ? `<p class="small muted">Design check: looks good</p>` : ""}
      ${
        imageSlots.length
          ? `<div style="display:grid;gap:12px"><span class="sect-label">Image</span>${imageSlots
              .map(
                (sl) => `<div class="lb-art" data-art-slot="${esc(sl.name)}">
                  <div class="od-row" style="--od-gap:10px">
                    ${sl.media_url ? `<div class="checker"><img src="${esc(sl.media_url)}" alt="The image of the slide"></div>` : ""}
                    <div class="xs muted">${artHint}</div>
                  </div>
                  <textarea class="textarea" data-art-brief="${esc(sl.name)}" maxlength="240" aria-label="${artIsChart ? "The numbers of the chart" : "Describe the image"}">${esc(sl.text)}</textarea>
                  <div class="od-cluster" style="--od-gap:8px">
                    <button type="button" class="btn btn-sm btn-primary" data-art-reroll="${esc(sl.name)}" ${busy ? "disabled" : ""}>
                      ${busy === `art:${sl.name}` ? `${ic("spin", "ic-spin")} Making…` : artBtnLabel}
                    </button>
                    <label class="btn btn-sm" style="cursor:pointer;${busy ? "opacity:.5;pointer-events:none" : ""}">
                      <input type="file" accept="${artIsPhoto ? "image/png,image/jpeg" : "image/png"}" data-art-upload="${esc(sl.name)}" hidden ${busy ? "disabled" : ""}>
                      ${artIsPhoto ? "Upload a photo" : "Upload PNG"}
                    </label>
                  </div>
                </div>`,
              )
              .join("")}</div>`
          : ""
      }
      ${lbTextForm(v, s, textSlots)}
      ${s.slide_index === 1 ? lbCovers(v, imageSlots, artIsCode ? "Free" : creditTag(imgCost)) : ""}</aside></div>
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
  void loadCredits();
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
  toast(passedNow ? `${message} Version ${fresh.variant_index + 1} is ready now.` : message);
}

/** Renders the slide again with the texts of the touch-up form. */
async function submitSlideText() {
  if (!lb || lb.busy) return;
  const { v } = lbData();
  const fields = $$("[data-edit-slot]", $("#lightbox"));
  const empty = fields.find((f) => !f.value.trim());
  if (empty) {
    lb.error = `Fill in ${typeLabel(empty.dataset.editSlot)} first.`;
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
    await afterTouchup(fresh, `Slide ${k} updated.`);
    $("#lb-render")?.focus();
  } catch (err) {
    lb.busy = null;
    lb.error = `Couldn't update the slide. ${err.message}`;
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
    await afterTouchup(freshVariant, imageBase64 ? "Image uploaded. Slide updated." : "New image made. Slide updated.");
  } catch (err) {
    lb.busy = null;
    paintLb();
    toast(`Couldn't change the image. ${err.message}`);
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
    if (e.target.closest('[data-covers="make"]')) {
      makeCovers();
      return;
    }
    const coverUse = e.target.closest("[data-cover-use]");
    if (coverUse) {
      useCover(Number(coverUse.dataset.coverUse), false);
      return;
    }
    const coverArt = e.target.closest("[data-cover-art]");
    if (coverArt) {
      useCover(Number(coverArt.dataset.coverArt), true);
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
   The list of My Carousels
   ====================================================================== */
/** Scrolls to the list and puts focus on its heading, so that a keyboard user starts there. */
function showList(smooth) {
  const h = $("#lib-h");
  if (!h) return;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  h.scrollIntoView({ behavior: smooth && !still ? "smooth" : "auto", block: "start" });
  h.focus({ preventScroll: true });
}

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

/** The brand keys of a list of styles. A style with no brand gives the key "none". */
const brandKeysOfStyles = (ids) => [...new Set(ids.filter((id) => id != null).map((id) => brands.keyOfStyle(id)))];
/** The names of the brands of a list of styles. */
const brandNamesOfStyles = (ids) => brandKeysOfStyles(ids).map((k) => brands.byId(k)?.name).filter(Boolean);
/** The styles of a library item: of its transcript, or of its run. */
const libStyleIds = (it) => (it.kind === "t" ? it.o.template_ids : it.o.styles.map((s) => s.id));

/** True when the text and the styles match the search and the brand filter. The list and the board share it. */
function libMatch(text, styleIds) {
  const l = state.lib;
  const q = l.q.trim().toLowerCase();
  const inBrand = l.brand === "all" || brandKeysOfStyles(styleIds).some((k) => brands.sameKey(k, l.brand));
  return (!q || text.toLowerCase().includes(q)) && inBrand;
}

/** The link, the meta line and the status of one item of the list. */
function libEntry(it) {
  const o = it.o;
  const styles = stylesIn(libStyleIds(it));
  const styleText = styles.length ? ` · ${esc(styleNames(styles))}` : "";
  const brandNames = brandNamesOfStyles(libStyleIds(it));
  const brandText = brandNames.length ? ` · ${esc(brandNames.join(", "))}` : "";
  return {
    href: it.kind === "t" ? (o.counts.draft || !o.counts.approved ? `#/t/${o.id}` : `#/t/${o.id}/results`) : `#/runs/${o.id}`,
    meta:
      it.kind === "t"
        ? `Transcript · ${plural(o.counts.total, "idea")}${styleText}${brandText}`
        : `Pasted text${styleText}${brandText} · ${o.counts.passed} of ${o.counts.total} ready`,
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

/** The button at the top of My Carousels that scrolls to the list. On a phone, the list starts far below. */
function jumpToListHTML() {
  if (!libItems().length) return "";
  const n = state.transcripts.reduce((sum, t) => sum + t.counts.draft, 0);
  return `<button type="button" class="link jump" id="go-list">${ic("down")}Go to your carousels${n ? ` · ${plural(n, "idea")} to review` : ""}</button>`;
}

const LIB_NOTE = {
  list: "Everything you made, newest first.",
  board: "The board shows each carousel in its stage. After you post a carousel, mark it as posted.",
};

/** The link to My Carousels in the view that the person chose last. */
const libHash = () => `#/carousels/${state.lib.view}`;

/** The list or the board of My Carousels: every transcript and every carousel. */
function libSectionHTML() {
  const l = state.lib;
  if (!libItems().length) {
    return `<section class="lib" aria-labelledby="lib-h"><h2 id="lib-h" tabindex="-1">Your carousels</h2><p class="muted small">Nothing yet. Your carousels show here after you paste your first talk.</p></section>`;
  }
  return `<section class="lib" aria-labelledby="lib-h">
    <div class="lib-head"><h2 id="lib-h" tabindex="-1">Your carousels</h2><p class="muted small" id="lib-note">${LIB_NOTE[l.view]}</p></div>
    <div class="libbar" role="search">
      <div class="seg" role="group" aria-label="View">${[["list", "List"], ["board", "Board"]].map(([k, n]) => `<button type="button" data-view="${k}" aria-pressed="${l.view === k}">${n}</button>`).join("")}</div>
      <label class="sr-only" for="lib-q">Search titles and text</label><input class="input" id="lib-q" type="search" placeholder="Search" value="${esc(l.q)}">
      <div class="seg" role="group" aria-label="Filter" id="lib-f" ${l.view === "board" ? "hidden" : ""}>${[["all", "All"], ["review", "To review"], ["running", "In progress"], ["done", "Done"], ["failed", "Failed"]].map(([k, n]) => `<button type="button" data-f="${k}" aria-pressed="${l.f === k}">${n}</button>`).join("")}</div>
      ${libBrandSelect(l.brand)}</div>
    <div id="lib-body"></div></section>`;
}

/** The brand filter of the list. It shows only when a brand exists. */
function libBrandSelect(sel) {
  const options = brands.choices();
  if (!options.length) return "";
  return `<label class="lib-brand"><span class="label">Brand</span><select class="select" id="lib-brand"><option value="all">All brands</option>${options
    .map((o) => `<option value="${o.key}" ${brands.sameKey(o.key, sel) ? "selected" : ""}>${esc(o.label)}</option>`)
    .join("")}</select></label>`;
}

function libFiltered() {
  const l = state.lib;
  return libItems().filter((it) => {
    const text = it.kind === "t" ? it.o.title : `${it.o.title || ""} ${it.o.excerpt}`;
    return libMatch(text, libStyleIds(it)) && (l.f === "all" || libStatus(it).key === l.f);
  });
}

const boardMatch = (card) => libMatch(`${card.title} ${card.talk ? card.talk.title : ""}`, card.style_ids);

/** Paints the cards of the list or of the board, with the filters of state.lib. */
function paintLibBody() {
  const host = $("#lib-body");
  if (!host) return;
  const l = state.lib;
  const filtered = Boolean(l.q.trim()) || l.brand !== "all";
  // A filter that hides every card of the board gets the same message as the list.
  if (l.view === "board" && !(filtered && !board.count(boardMatch))) board.paint(host, boardMatch);
  else host.innerHTML = libRows(l.view === "board" ? [] : libFiltered());
}

/** Shows the list or the board. The URL keeps the choice, and so does the next visit. */
async function setLibView(view) {
  const l = state.lib;
  if (view === l.view) return;
  l.view = view;
  localStorage.setItem("edos2:libView", view);
  history.replaceState(null, "", libHash());
  lastHash = location.hash;
  $$("[data-view]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.view === view));
  $("#lib-f").hidden = view === "board";
  $("#lib-note").textContent = LIB_NOTE[view];
  if (view === "board") {
    try {
      await board.load();
    } catch (err) {
      toast(`Couldn't load the board. ${err.message}`);
    }
    schedulePoll();
  }
  paintLibBody();
}

function bindLibrary() {
  const go = $("#go-list");
  if (go) go.addEventListener("click", () => showList(true));
  // A page with no carousels has no list to bind.
  if (!$("#lib-body")) return;
  const l = state.lib;
  paintLibBody();
  $("#lib-q").addEventListener("input", (e) => {
    l.q = e.target.value;
    paintLibBody();
  });
  $("#lib-brand")?.addEventListener("change", (e) => {
    l.brand = e.target.value;
    paintLibBody();
  });
  $("#main").onclick = (e) => {
    const v = e.target.closest("[data-view]");
    if (v) {
      setLibView(v.dataset.view);
      return;
    }
    const f = e.target.closest("[data-f]");
    if (f) {
      l.f = f.dataset.f;
      $$("[data-f]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.f === l.f));
      paintLibBody();
      return;
    }
    if (e.target.closest("#lib-clear")) {
      l.q = "";
      l.f = "all";
      l.brand = "all";
      $("#lib-q").value = "";
      if ($("#lib-brand")) $("#lib-brand").value = "all";
      $$("[data-f]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.f === "all"));
      paintLibBody();
    }
  };
}

/* ======================================================================
   Design: brands, archetypes, and the screenshot flow of New style
   ====================================================================== */
function designTabs(cur) {
  return `<nav class="tabs" aria-label="Design">${[["brands", "Brands"], ["archetypes", "Formats"]]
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
  if (!out.length && state.templates.length && state.templates.every((t) => draftFit(t, d))) out.push("No style can use this format. Change the slide range or the steps.");
  return out;
}

function archSummary(d) {
  const problems = archProblems(d);
  const range = draftRange(d);
  return `<p><strong>${problems.length ? "—" : rangeText(range)}</strong>${range[1] === Infinity && range[0] <= 1 ? "" : " slides per carousel"}</p>
    ${problems.map((p) => `<p class="err">${esc(p)}</p>`).join("")}
    <ul class="fit">${state.templates
      .map((t) => {
        const why = draftFit(t, d);
        return `<li><span class="${why ? "no" : "ok"}">${ic(why ? "x" : "check")}</span>${why ? `Doesn't fit ${esc(t.name)}: ${esc(why)}` : `Fits ${esc(t.name)} (${t.min_slides}–${t.max_slides})`}</li>`;
      })
      .join("")}</ul>`;
}

function lockBody(d) {
  if (!d.locked) {
    return `<div class="od-row" style="--od-gap:12px;flex-wrap:wrap"><span class="label">Slide range</span><label class="sr-only" for="a-rmin">From</label><input class="input" id="a-rmin" type="number" min="1" max="30" placeholder="From" value="${d.min ?? ""}" style="width:88px"><span class="muted">to</span><label class="sr-only" for="a-rmax">To</label><input class="input" id="a-rmax" type="number" min="1" max="30" placeholder="To" value="${d.max ?? ""}" style="width:88px"><span class="hint">Both optional. Edos picks the slide types.</span></div>`;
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
  if (d && d.isNew) items.push(`<li><button aria-current="true"><span class="t">${esc(d.name || "Untitled format")}</span><span class="s">New · not saved</span></button></li>`);
  return `<div class="two">
    <div class="card" style="padding:10px"><p class="small muted" style="margin:6px 0 12px;padding:0 12px">A style can use any format that fits it.</p><ul class="alist">${items.join("")}</ul>
      <p style="margin-top:12px;padding:0 12px"><button class="link accent" id="a-new">${ic("plus")}New format</button></p></div>
    ${
      d
        ? `<form class="aform card card-pad" id="af" novalidate>
      <div class="od-row" style="flex-wrap:wrap"><h2 class="od-fill" id="a-h">${esc(d.name || "Untitled format")}</h2><span id="a-dirty"></span></div>
      <div class="field"><label class="label" for="a-name">Name</label><input class="input" id="a-name" maxlength="60" value="${esc(d.name)}"><p class="err" id="a-name-err" hidden></p></div>
      <div class="field"><label class="label" for="a-desc">Description</label><input class="input" id="a-desc" maxlength="200" value="${esc(d.desc)}"><span class="hint">Shown in the format menus. Edos also reads it when it picks a format.</span></div>
      <div class="field"><div class="od-row" style="justify-content:space-between"><label class="label" for="a-ins">Instructions for Edos</label><span class="xs muted" id="a-ins-c">${d.instruction.length} / 2000</span></div><textarea class="textarea" id="a-ins" rows="5" maxlength="2000">${esc(d.instruction)}</textarea><p class="err" id="a-ins-err" hidden></p></div>
      <label class="small" style="display:flex;gap:8px;align-items:center;min-height:32px"><input type="checkbox" id="a-lock" ${d.locked ? "checked" : ""}>Lock the order of slide types</label>
      <div id="a-lockbody">${lockBody(d)}</div>
      <div class="summary" id="a-sum">${archSummary(d)}</div>
      <div class="formbar"><button class="btn btn-primary" type="submit" id="a-save">Save</button><button class="link" type="button" id="a-discard">Discard changes</button><span class="od-fill"></span>${d.isNew ? "" : '<button class="link danger" type="button" id="a-del">Delete</button>'}</div>
    </form>`
        : `<div class="empty"><p>No formats yet. Until you add one, Edos decides how each carousel flows.</p></div>`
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
      ? confirmDlg("Discard the unsaved changes?", "This format has unsaved changes.", "Discard", () => {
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
      $("#a-h").textContent = d.name || "Untitled format";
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
      confirmDlg(`Delete “${d.name}”?`, "Carousels you already made keep their slides. New carousels can't use it.", "Delete", async () => {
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
    ne.textContent = d.name.trim() ? "" : "Give the format a name.";
    ie.hidden = !!d.instruction.trim();
    ie.textContent = d.instruction.trim() ? "" : "Write the instructions for Edos.";
    if (!d.name.trim()) return $("#a-name").focus();
    if (!d.instruction.trim()) return $("#a-ins").focus();
    if (archProblems(d).length) {
      toast("Not saved. Fix the errors first.");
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

/** The same rule as the server: each image needs at least one text box. */
function rcSlotProblem(images) {
  const k = images.findIndex((im) => im.blocks.every((b) => b.keep));
  return k === -1 ? null : `Image ${k + 1} has no text box. Each image needs at least one.`;
}

/** One image with no text is a blank design. The person then places the text boxes by hand. */
function rcBlankDesign() {
  const images = rcState().images;
  return images.length === 1 && images[0].blocks.length === 0 ? images[0] : null;
}

function viewRecreate() {
  const rc = rcState();
  if (rc.result) return viewRecreateResult(rc);
  const problem = rc.images.length ? rcRoleProblem(rc.images) || rcSlotProblem(rc.images) : null;
  return `<div class="rc">
    <p class="muted" style="margin-bottom:var(--s5)">Add the cover, a middle slide and the last slide. Edos finds the text and turns it into text boxes you can fill. If your design has no text on it, add one image. You then place the text boxes yourself.</p>
    <div class="field" style="max-width:520px"><label class="label" for="rc-files">Images of your design</label><input id="rc-files" type="file" accept="image/png,image/jpeg,image/webp" multiple><span class="hint">PNG, JPG or WEBP, all the same size. Nothing is uploaded until you create the style.</span><p class="err" id="rc-file-err" hidden></p></div>
    ${rc.images.map((im, k) => rcImageCard(im, k)).join("")}
    ${
      rc.images.length
        ? `<section class="rc-make" aria-labelledby="rc-make-h"><h2 id="rc-make-h">Make the style</h2>
      <div class="setpanel">
        <div class="field"><label class="label" for="rc-name">Name</label><input class="input" id="rc-name" maxlength="80" value="${esc(rc.name)}" placeholder="Spring series"></div>
        <div class="field"><label class="label" for="rc-slug">Short name</label><input class="input" id="rc-slug" maxlength="49" value="${esc(rc.slug)}" placeholder="spring-series"><span class="hint">Used in links. Lowercase letters, numbers and dashes.</span></div>
        <div class="field"><label class="label" for="rc-heading">Heading font</label><select class="select" id="rc-heading">${RC_FONTS.map(([v, l]) => `<option value="${esc(v)}" ${v === rc.heading ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
        <div class="field"><label class="label" for="rc-body">Body font</label><select class="select" id="rc-body">${RC_FONTS.map(([v, l]) => `<option value="${esc(v)}" ${v === rc.body ? "selected" : ""}>${esc(l)}</option>`).join("")}</select><span class="hint">Edos can't tell the font from an image. Pick the closest one.</span></div>
      </div>
      ${problem ? `<p class="note" data-tone="err">${ic("alert")}<span>${esc(problem)}</span></p>` : ""}
      <p class="err" id="rc-err" role="alert"></p>
      <div class="formbar"><button class="btn btn-primary btn-lg" id="rc-create" ${problem || rc.busy ? "disabled" : ""}>${rc.busy ? `${ic("spin", "ic-spin")}Creating` : "Create the style"}</button><button class="link" id="rc-reset">Start again</button></div>
    </section>`
        : ""
    }
    <p class="small muted" style="margin-top:var(--s6)">To move text boxes by hand, use the <a href="/editor.html">box editor</a>.</p>
  </div>`;
}

function rcImageCard(im, k) {
  const slots = im.blocks.filter((b) => !b.keep).length;
  return `<section class="rc-card" data-img="${k}" aria-labelledby="rc-h-${k}">
    <div class="rc-top"><h3 id="rc-h-${k}">Image ${k + 1}</h3><span class="small muted">${esc(im.file)} · ${im.w} × ${im.h} · ${plural(im.blocks.length, "text block")} found · ${plural(slots, "text box", "text boxes")}</span><span class="od-fill"></span><button class="link danger" data-rc-remove="${k}">Remove</button></div>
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
              <div class="rc-b-main"><label class="sr-only" for="rc-n-${k}-${j}">Name of text box ${j + 1}</label><input class="input" id="rc-n-${k}-${j}" data-rc-name="${k}:${j}" value="${esc(b.name)}" ${b.keep ? "disabled" : ""}>
                <span class="xs muted">${b.size} px · ${plural(b.lines, "line")} · ${b.align} <span class="sw" style="background:${esc(b.color)}" aria-hidden="true"></span>${esc(b.color)}</span></div>
              <label class="small rc-check"><input type="checkbox" data-rc-slot="${k}:${j}" ${b.keep ? "" : "checked"}>Changes per slide</label>
              <label class="sr-only" for="rc-f-${k}-${j}">Font for block ${j + 1}</label><select class="select rc-font" id="rc-f-${k}-${j}" data-rc-font="${k}:${j}" ${b.keep ? "disabled" : ""}><option value="heading" ${b.font === "heading" ? "selected" : ""}>Heading font</option><option value="body" ${b.font === "body" ? "selected" : ""}>Body font</option></select></li>`,
                )
                .join("")}</ol><p class="hint">Untick “Changes per slide” for text that is the same on every slide, like a brand name. It stays in the image.</p>`
            : `<p class="note" data-tone="warn">${ic("alert")}<span>Edos found no text on this image. Text over a busy photo is hard to spot. If your design has no text, keep only one image. You then place the text boxes yourself.</span></p>`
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
    err.textContent = "Add up to three images: the cover, a middle slide and the last slide.";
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
        err.textContent = `${file.name} is a different size (${bmp.width} × ${bmp.height}). All images must be the same size as the first.`;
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
      upload: file,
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
    err.textContent = "Give the style a short name: lowercase letters, numbers and dashes.";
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
    $("#rc-err").textContent = `Couldn't create the style. ${e.message}`;
  }
}

function viewRecreateResult(rc) {
  const r = rc.result;
  const t = styleById(r.id);
  const brand = r.brandId === null ? null : brands.byId(r.brandId);
  const over = r.preview.flatMap((p) => p.overflow.map((s) => `${ROLE_WORD[p.role]}: ${s}`));
  return `<div class="rc">
    <div class="head" style="margin-bottom:var(--s5)"><h2 tabindex="-1" id="rc-result-h">${esc(t ? t.name : r.slug)} is ready</h2><p>Left: your slide. Right: Edos with sample text. Check that the text sits in the same place, at about the same size.</p></div>
    ${over.length ? `<p class="note" data-tone="warn">${ic("alert")}<span>The sample text was too long for: ${esc(over.join(", "))}. Make those boxes bigger in the box editor.</span></p>` : ""}
    <div class="rc-compare">${r.preview
      .map(
        (p) => `<div class="rc-pair"><span class="sect-label">${ROLE_WORD[p.role]}</span><div class="rc-two"><figure><img src="/api/templates/${esc(r.slug)}/reference/${p.role}" alt="Your image for the ${ROLE_WORD[p.role].toLowerCase()}"><figcaption>Your design</figcaption></figure><figure><img src="${esc(p.url)}" alt="Edos render of the ${ROLE_WORD[p.role].toLowerCase()} with sample text"><figcaption>Edos</figcaption></figure></div></div>`,
      )
      .join("")}</div>
    <div class="formbar" style="margin-top:var(--s5)"><button class="btn btn-primary" id="rc-use">Make carousels with it</button><a class="btn" href="/editor.html?slug=${encodeURIComponent(r.slug)}">Adjust in the box editor</a>${
      brand ? `<a class="btn" href="#/design/brands/${brand.id}">See ${esc(brand.name)}</a>` : ""
    }<button class="link" id="rc-new">Make another style</button></div>
  </div>`;
}

/** onBlankDesign(file, name) takes over when the images are one blank design. */
function bindRecreate({ onBlankDesign }) {
  const root = $("#rc-root");
  rcState().images.forEach((_, k) => rcPaint(k));
  const afterImagesChange = () => {
    const blank = rcBlankDesign();
    if (!blank) {
      rcRedraw();
      return;
    }
    const name = rcState().name;
    state.rc = null;
    onBlankDesign(blank.upload, name);
  };
  root.addEventListener("change", async (e) => {
    const rc = rcState();
    const t = e.target;
    if (t.id === "rc-files") {
      $("#rc-file-err").hidden = true;
      t.disabled = true;
      await rcLoad(t.files);
      afterImagesChange();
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
      afterImagesChange();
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
  toast("Loaded the slides from that top post. Pick a brand for the new style.");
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
  // The brands module is made below. These run later, when a person saves a writing style.
  brandList: () => brands.ui.brands,
  reloadBrands: () => brands.load(),
});

/** Sends a style to Create, with its brand. */
function useStyleInRun(id) {
  const s = styleById(id);
  if (!s) return;
  Object.assign(state.create, { brandId: brands.keyOfStyle(id), styleIds: [id] });
  if (state.create.archetype && !fitAll(archByKey(state.create.archetype), [s]).ok) state.create.archetype = "";
  location.hash = "#/carousels";
  toast(`${s.name} is selected.`);
}

const tones = createTonesModule({ api, esc, ic, toast, confirmDlg });

const brands = createBrandsModule({
  api,
  esc,
  ic,
  plural,
  toast,
  confirmDlg,
  templates: () => state.templates,
  tones,
  isTyped,
  ratioOf,
  shapeOf,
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
  templates: () => state.templates,
  tones,
  onCreditsChanged: () => void loadCredits(),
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
      location.hash = "#/carousels";
      toast("Your new styles are selected.");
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

const board = createBoardModule({ api, esc, ic, plural, toast, when, badge, RSTATE, brandNames: brandNamesOfStyles });

/* ======================================================================
   Polling, router, settings, theme
   ====================================================================== */
function stopPoll() {
  clearTimeout(state.poll);
  state.poll = null;
}

/** True for each hash of the My Carousels page. No hash opens the same page. */
const onCarousels = (hash) => hash === "" || /^#\/carousels(\/(list|board))?\/?$/.test(hash);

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
      } else if (onCarousels(hash) && state.lib.view === "board") {
        // The board moves each card from Making to Ready while the person watches.
        if (!board.anyLive()) return;
        const changed = await board.load();
        if (location.hash !== hash) return;
        if (changed) paintLibBody();
        schedulePoll();
      } else if (!researchLocked() && /^#\/intel\/studies\/\d+$/.test(hash) && intel.ui.study) {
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
  if (/^#\/(transcripts|history|library)\/?$/.test(hash)) return libHash();
  if (/^#\/(runs|create|signup)\/?$/.test(hash)) return "#/carousels";
  if (/^#\/styles/.test(hash) || /^#\/design\/styles/.test(hash)) return "#/design/brands";
  if (/^#\/archetypes/.test(hash)) return "#/design/archetypes";
  const direction = hash.match(/^#\/design\/directions(\/\d+)?/);
  if (direction) return `#/design/new-style${direction[1] || ""}/direction`;
  if (/^#\/design\/editor/.test(hash)) return "#/design/new-style/screenshots";
  if (/^#\/design\/import/.test(hash)) return "#/design/brands";
  return null;
}

const GOOGLE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.55-5.17 3.55-8.87Z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.28 14.29a7.18 7.18 0 0 1 0-4.58V6.62H1.29a12 12 0 0 0 0 10.76l3.99-3.09Z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09c.95-2.85 3.6-4.96 6.72-4.96Z"/></svg>`;

function userInitials(user) {
  const source = ((user && (user.name || user.email)) || "?").trim();
  const words = source.split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : source.slice(0, 2)).toUpperCase();
}

/** The server switch ENABLE_RESEARCH opens Research. Research stays locked until the health check says it is open. */
function researchLocked() {
  return !(state.health && state.health.research);
}

function viewResearchLocked() {
  return `<div class="locked-wrap">
    <section class="card card-pad locked-card" aria-labelledby="lk-h">
      <span class="locked-badge" aria-hidden="true">${ic("lock")}</span>
      <p class="eyebrow">Research</p>
      <h1 id="lk-h" tabindex="-1" class="pfocus">Research is not open yet</h1>
      <p class="muted">Research finds the carousels that do best for the creators and the keywords that you follow. It opens soon.</p>
      <div class="od-cluster" style="margin-top:var(--s2)">
        <a class="btn btn-primary" href="#/carousels">Go to My Carousels</a>
        <a class="btn" href="#/design/brands">Open Brands</a>
      </div>
    </section>
  </div>`;
}

/** The CSS shows the lock and the "Soon" label only on a link with the is-locked class. */
function syncNavResearchLock() {
  $("#nav-intel")?.classList.toggle("is-locked", researchLocked());
}
const creditTag = (n) => (n === 0 ? "Free" : `${n} AI ${n === 1 ? "credit" : "credits"}`);
function creditCostOfStyle(t) {
  return Number(t && typeof t.credit_cost === "number" ? t.credit_cost : 0);
}
function creditCostOfRun(styleIds, variants) {
  const v = Math.max(1, Number(variants) || 1);
  return stylesIn(styleIds).reduce((sum, t) => sum + creditCostOfStyle(t) * v, 0);
}

function planLabelOf(plan) {
  if (plan === "pro") return "Pro";
  if (plan === "creator") return "Creator";
  if (plan === "solo") return "Solo";
  return "No plan";
}

/** What the workspace can use: its paid plan, staff access, or no plan. */
function accessLabel(c) {
  if (c.access === "staff") return "Staff access";
  if (c.access === "none") return "No plan";
  return `${c.planName || planLabelOf(c.plan)} plan`;
}

function ledgerKindMeta(entry) {
  if (entry.kind === "included") return { label: "Included", tone: "info", delta: "Free", cls: "is-free" };
  if (entry.kind === "refund") {
    return {
      label: "Refund",
      tone: "ok",
      delta: entry.delta > 0 ? `+${entry.delta}` : "Restored",
      cls: "is-pos",
    };
  }
  if (entry.kind === "plan_grant" && entry.delta === 0) {
    // The plan had not started yet, so the credits wait on hold for it.
    return { label: "Grant", tone: "info", delta: "On hold", cls: "is-free" };
  }
  if (entry.kind === "starter_grant" || entry.kind === "plan_grant") {
    return { label: "Grant", tone: "ok", delta: `+${entry.delta}`, cls: "is-pos" };
  }
  if (entry.kind === "plan_expired") return { label: "Expired", tone: "warn", delta: `${entry.delta}`, cls: "is-neg" };
  if (entry.kind === "plan_restored") return { label: "Came back", tone: "ok", delta: `+${entry.delta}`, cls: "is-pos" };
  if (entry.kind === "topup") return { label: "Top-up", tone: "ok", delta: `+${entry.delta}`, cls: "is-pos" };
  return { label: "AI art", tone: "warn", delta: `${entry.delta}`, cls: "is-neg" };
}

function standardUsageLine(c) {
  const used = Number(c.standardUsed || 0);
  if (c.access === "none") return "Choose a plan to make carousels";
  if (c.access === "staff") return `${used.toLocaleString()} used this month · no limit`;
  return `${used.toLocaleString()} used this month · Unlimited*`;
}

function paintCredits() {
  const wrap = $("#cred");
  const btn = $("#cred-btn");
  const lbl = $("#cred-label");
  const pop = $("#cred-pop");
  if (!wrap || !btn || !lbl || !pop) return;
  const on = state.auth.signedIn && state.credits;
  wrap.hidden = !on;
  // With no plan, no AI step works. The note says so on every page.
  $("#plan-note").hidden = !(on && state.credits.access === "none");
  if (!on) return;
  const c = state.credits;
  const bal = Number(c.balance || 0);
  lbl.textContent = `${bal} AI ${bal === 1 ? "credit" : "credits"}`;
  btn.classList.toggle("is-low", bal <= 5);
  const rates = c.rates || { extract_ideas: 0, refine_idea: 0, standard_carousel: 0, premium_carousel: 6, photo_carousel: 10, slide_image: 2, slide_photo: 3 };
  const recent = (c.recent || []).slice(0, 6);
  const plans = c.plans || [];
  pop.innerHTML = `<div class="cred-head">
      <div>
        <span class="label">AI art credits</span>
        <strong class="cred-big">${bal} <span class="small muted">${bal === 1 ? "credit" : "credits"}</span></strong>
        <span class="xs muted">Standard carousels: ${esc(standardUsageLine(c))}</span>
      </div>
      <span class="badge" data-tone="info">${esc(accessLabel(c))}</span>
    </div>
    <div class="pop-row">
      <span class="label">Action costs</span>
      <dl class="cred-rates">
        <div><dt>Find ideas &amp; rewrites</dt><dd>${creditTag(rates.extract_ideas)}</dd></div>
        <div><dt>Standard carousel</dt><dd>${rates.standard_carousel > 0 ? creditTag(rates.standard_carousel) : "Included"}</dd></div>
        <div><dt>Revibe 3D / 2D</dt><dd>${creditTag(rates.premium_carousel)}</dd></div>
        <div><dt>Revibe Photo</dt><dd>${creditTag(rates.photo_carousel)}</dd></div>
        <div><dt>AI slide image / mascot</dt><dd>${creditTag(rates.slide_image)}</dd></div>
        <div><dt>AI slide photo</dt><dd>${creditTag(rates.slide_photo)}</dd></div>
        <div><dt>Manual edits, Shapes &amp; ZIP</dt><dd>Free</dd></div>
      </dl>
      <span class="xs muted">Failed runs refund automatically.</span>
    </div>
    ${
      recent.length
        ? `<div class="pop-row">
            <div class="od-cluster" style="justify-content:space-between;align-items:center">
              <span class="label">Recent ledger</span>
              <a class="link xs" href="#/credits" id="cred-ledger-link">View full ledger</a>
            </div>
            <ul class="cred-ledger">${recent
              .map((r) => {
                const m = ledgerKindMeta(r);
                return `<li>
                  <span class="od-truncate">${esc(r.note || r.action)}</span>
                  <span class="cred-delta ${m.cls}">${esc(m.delta)}</span>
                </li>`;
              })
              .join("")}</ul>
          </div>`
        : `<div class="pop-row"><a class="link xs" href="#/credits" id="cred-ledger-link">View full ledger</a></div>`
    }
    ${
      plans.length
        ? `<div class="pop-row">
            <div class="od-cluster" style="justify-content:space-between;align-items:center">
              <span class="label">Plans</span>
              ${
                state.billing?.configured
                  ? `<a class="link xs" href="#/credits" id="cred-plans-link">Upgrade / Top up</a>`
                  : `<span class="soon-pill">Billing setup</span>`
              }
            </div>
            <ul class="cred-plans">${plans
              .map(
                (p) =>
                  `<li><div><strong>${esc(p.name)}</strong><span class="xs muted" style="display:block">${esc(p.standardLabel)} std · ${p.credits} AI credits/mo, roll over</span></div><strong>$${p.priceMonthlyUsd}/mo</strong></li>`,
              )
              .join("")}</ul>
          </div>`
        : ""
    }`;
  const link = $("#cred-ledger-link");
  if (link) link.onclick = () => closeCred(false);
  const plink = $("#cred-plans-link");
  if (plink) plink.onclick = () => closeCred(false);
}

function fmtLedgerTime(iso) {
  if (!iso) return "";
  const d = new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function fmtLedgerDay(iso) {
  if (!iso) return "";
  const d = new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function viewCreditsLedger(c, billing, checkoutState = "") {
  if (!c) return `<div class="wrap"><div class="empty"><h2>Couldn't load credits</h2></div></div>`;
  const rates = c.rates || { extract_ideas: 0, refine_idea: 0, standard_carousel: 0, premium_carousel: 6, photo_carousel: 10, slide_image: 2, slide_photo: 3 };
  const rows = c.recent || [];
  const plans = (billing && billing.plans) || c.plans || [];
  const topups = (billing && billing.topups) || c.topups || [];
  const sub = billing?.subscription || {
    plan: c.plan,
    planName: c.planName || planLabelOf(c.plan),
    status: c.plan === "free" ? "free" : "active",
    hasCustomer: false,
    hasSubscription: false,
    cancelAtPeriodEnd: false,
    currentPeriodEnd: null,
  };
  const checkoutBanner =
    checkoutState === "success"
      ? `<p class="note" data-tone="ok">${ic("check")}<span><strong>Payment received.</strong> Your plan and AI art credits update automatically as soon as Bachs confirms the payment.</span></p>`
      : checkoutState === "cancel"
        ? `<p class="note" data-tone="warn">${ic("alert")}<span>Checkout was cancelled. No charge was made.</span></p>`
        : "";
  const pastDueBanner =
    sub.status === "past_due" || sub.status === "unpaid"
      ? `<p class="note" data-tone="err">${ic("alert")}<span><strong>Payment issue.</strong> Your last renewal failed. Update your payment method in Manage billing to keep your plan.</span></p>`
      : "";
  const accessBanner =
    c.access === "none"
      ? `<p class="note" data-tone="warn">${ic("alert")}<span><strong>Choose a plan to use Edos.</strong> Every AI step needs a plan: finding ideas, rewrites, carousels and Research.</span></p>`
      : c.access === "staff"
        ? `<p class="note" data-tone="ok">${ic("check")}<span><strong>Staff access.</strong> Every AI step works with no plan, and no credits are taken.</span></p>`
        : "";
  const used = Number(c.standardUsed || 0).toLocaleString();
  const standardBody =
    c.access === "none"
      ? `<strong class="ledger-big">0</strong><p class="xs muted">A plan includes Editorial Paper, Dark Editorial, Quote Cards &amp; Revibe Shapes.</p>`
      : c.access === "staff"
        ? `<strong class="ledger-big">${used} <span class="small muted">· no limit</span></strong><p class="xs muted">Staff access has no monthly limit.</p>`
        : `<strong class="ledger-big">${used} <span class="small muted">· Unlimited*</span></strong><p class="xs muted">Editorial Paper, Dark Editorial, Quote Cards &amp; Revibe Shapes are included (fair use up to ${Number(c.standardLimit || 300).toLocaleString()}/month).</p>`;
  const comebackDays = Number(c.planCreditsComebackDays || 30);
  const planCredits = Number(c.planCredits || 0);
  const planCreditsNote = planCredits
    ? `<p class="xs muted" style="margin-top:4px">${planCredits.toLocaleString()} of these are plan credits. Unused plan credits roll over each month while your plan renews. Other credits never expire.</p>`
    : "";
  const cancelNote = sub.cancelAtPeriodEnd
    ? `<p class="xs muted" style="margin-top:4px">Your plan ends${sub.currentPeriodEnd ? ` on ${esc(fmtLedgerDay(sub.currentPeriodEnd))}` : " at the end of this billing period"}. Then your unused plan credits expire. Start a plan again within ${comebackDays} days to get them back.</p>`
    : "";
  const heldBanner = Number(c.heldPlanCredits || 0)
    ? `<p class="note" data-tone="warn">${ic("alert")}<span><strong>${Number(c.heldPlanCredits).toLocaleString()} plan credits expired</strong> when your plan ended. Start a plan by ${esc(fmtLedgerDay(c.heldUntil))} to get them back.</span></p>`
    : "";

  return `<div class="wrap ledger-wrap">
    <a class="crumb" href="#/carousels">${ic("left")}Back to My Carousels</a>
    <div class="head">
      <div class="od-cluster" style="justify-content:space-between;align-items:center;gap:12px">
        <h1 tabindex="-1" class="pfocus">Credits &amp; billing</h1>
        <div class="od-cluster" style="--od-gap:8px">
          ${billing?.mode === "sandbox" ? `<span class="badge" data-tone="warn">Bachs sandbox</span>` : ""}
          ${sub.hasCustomer ? `<button type="button" class="btn btn-sm" id="bill-portal">Manage billing</button>` : ""}
          ${sub.hasSubscription && !sub.cancelAtPeriodEnd ? `<button type="button" class="btn btn-sm" id="bill-cancel">Cancel plan</button>` : ""}
        </div>
      </div>
      <p>Every action in your workspace is logged below. Standard carousels and text tools are included with your plan; AI art credits are only spent on OpenAI 3D/2D artwork.</p>
    </div>

    ${accessBanner}
    ${checkoutBanner}
    ${pastDueBanner}
    ${heldBanner}

    <div class="ledger-cards">
      <section class="card card-pad">
        <div class="od-cluster" style="justify-content:space-between;align-items:center">
          <span class="label">AI art credits</span>
          <span class="badge" data-tone="${sub.status === "past_due" ? "err" : "info"}">${esc(accessLabel(c))}${sub.status === "past_due" ? " · past due" : ""}</span>
        </div>
        <strong class="ledger-big">${Number(c.balance || 0).toLocaleString()}</strong>
        <p class="xs muted">Used only for Revibe 3D/2D carousels (${rates.premium_carousel} credits), Revibe Photo carousels (${rates.photo_carousel} credits), AI slide images or mascots (${rates.slide_image} credits) and AI slide photos (${rates.slide_photo} credits).</p>
        ${planCreditsNote}
        ${cancelNote}
      </section>

      <section class="card card-pad">
        <span class="label">Standard carousels this month</span>
        ${standardBody}
      </section>

      <section class="card card-pad">
        <span class="label">Action costs</span>
        <dl class="cred-rates" style="margin-top:6px">
          <div><dt>Split talk into ideas</dt><dd>${creditTag(rates.extract_ideas)}</dd></div>
          <div><dt>Rewrite an idea</dt><dd>${creditTag(rates.refine_idea)}</dd></div>
          <div><dt>Standard carousel</dt><dd>Included (0 AI credits)</dd></div>
          <div><dt>Revibe 3D / 2D carousel</dt><dd>${creditTag(rates.premium_carousel)}</dd></div>
          <div><dt>Revibe Photo carousel</dt><dd>${creditTag(rates.photo_carousel)}</dd></div>
          <div><dt>AI slide image / mascot</dt><dd>${creditTag(rates.slide_image)}</dd></div>
          <div><dt>AI slide photo</dt><dd>${creditTag(rates.slide_photo)}</dd></div>
          <div><dt>Manual edits, photos, Shapes &amp; ZIP</dt><dd>Free</dd></div>
        </dl>
      </section>
    </div>

    ${
      plans.length
        ? `<section class="od-stack" style="--od-gap:10px">
            <div class="od-cluster" style="justify-content:space-between;align-items:center">
              <h2 class="label">Monthly plans</h2>
              ${
                billing?.configured
                  ? `<span class="xs muted">Secure checkout via Bachs · cancel anytime</span>`
                  : `<span class="soon-pill">Set BACHS_API_KEY on server</span>`
              }
            </div>
            <div class="ledger-plans">${plans
              .map((p) => {
                const active = p.id === c.plan;
                const cta = active
                  ? `<span class="xs muted ledger-plan-cta">Active plan</span>`
                  : sub.hasSubscription
                    ? // A second checkout would start a second subscription, and both would bill.
                      `<span class="xs muted ledger-plan-cta">Change your plan in Manage billing</span>`
                    : p.checkoutReady
                      ? `<button type="button" class="btn btn-primary btn-sm ledger-plan-cta" data-checkout-kind="plan" data-checkout-item="${esc(p.id)}">Choose ${esc(p.name)}</button>`
                      : `<span class="xs muted ledger-plan-cta">${billing?.configured ? "Product ID not set yet" : "Configure Bachs to enable"}</span>`;
                return `<div class="card card-pad ledger-plan${active ? " is-active" : ""}">
                  <div class="od-cluster" style="justify-content:space-between;align-items:center">
                    <strong>${esc(p.name)}</strong>
                    ${active ? `<span class="badge" data-tone="info">${ic("check")}Current</span>` : ""}
                  </div>
                  <div class="ledger-price"><strong>$${p.priceMonthlyUsd}</strong><span class="xs muted">/month</span></div>
                  <p class="xs">${esc(p.standardLabel)} standard carousels</p>
                  <p class="xs muted">${p.credits} AI art credits/mo</p>
                  <p class="xs muted">Unused credits roll over while the plan renews</p>
                  ${cta}
                </div>`;
              })
              .join("")}</div>
          </section>`
        : ""
    }

    ${
      topups.length
        ? `<section class="od-stack" style="--od-gap:10px">
            <div class="od-cluster" style="justify-content:space-between;align-items:center">
              <h2 class="label">One-time AI art credit packs</h2>
              <span class="xs muted">Never expire · add to your plan</span>
            </div>
            <div class="ledger-topups">${topups
              .map(
                (t) => `<div class="card card-pad ledger-topup">
                  <div>
                    <strong>${esc(t.name)}</strong>
                    <p class="xs muted" style="margin-top:2px">${esc(t.summary)}</p>
                  </div>
                  ${
                    // A pack adds to a plan: with no plan, no AI step could use it.
                    t.checkoutReady && c.access === "plan"
                      ? `<button type="button" class="btn btn-sm" data-checkout-kind="topup" data-checkout-item="${esc(t.id)}">Buy · $${t.priceUsd}</button>`
                      : `<span class="xs muted">$${t.priceUsd}${c.access === "plan" ? "" : " · needs a plan"}</span>`
                  }
                </div>`,
              )
              .join("")}</div>
          </section>`
        : ""
    }

    <section class="card card-pad od-stack" style="--od-gap:12px">
      <div class="od-cluster" style="justify-content:space-between;align-items:center">
        <h2 class="label">Activity ledger · ${rows.length} ${rows.length === 1 ? "entry" : "entries"}</h2>
        <span class="xs muted">Failed runs refund automatically</span>
      </div>
      ${
        rows.length
          ? `<div class="ledger-table-wrap"><table class="ledger-table">
              <thead><tr><th>When</th><th>Action</th><th>Type</th><th class="num">Credits</th><th class="num">Balance</th></tr></thead>
              <tbody>${rows
                .map((r) => {
                  const m = ledgerKindMeta(r);
                  return `<tr>
                    <td class="xs muted" style="white-space:nowrap">${esc(fmtLedgerTime(r.created_at))}</td>
                    <td>${esc(r.note || r.action)}</td>
                    <td><span class="badge" data-tone="${m.tone}">${esc(m.label)}</span></td>
                    <td class="num cred-delta ${m.cls}">${esc(m.delta)}</td>
                    <td class="num mono xs">${Number(r.balance_after)}</td>
                  </tr>`;
                })
                .join("")}</tbody>
            </table></div>`
          : `<p class="muted small">No activity recorded yet.</p>`
      }
    </section>
  </div>`;
}

function bindCreditsLedger(checkoutState) {
  const main = $("#main");
  if (!main) return;
  main.onclick = async (e) => {
    const buyBtn = e.target.closest("[data-checkout-kind]");
    if (buyBtn) {
      const kind = buyBtn.dataset.checkoutKind;
      const item_id = buyBtn.dataset.checkoutItem;
      const orig = buyBtn.textContent;
      buyBtn.disabled = true;
      buyBtn.textContent = "Opening checkout…";
      try {
        const out = await api("/api/billing/checkout", { method: "POST", json: { kind, item_id } });
        if (out && out.checkout_url) {
          location.href = out.checkout_url;
          return;
        }
        throw new Error("No checkout link returned.");
      } catch (err) {
        toast(`Couldn't start checkout. ${err.message}`);
        buyBtn.disabled = false;
        buyBtn.textContent = orig;
      }
      return;
    }

    const portalBtn = e.target.closest("#bill-portal");
    if (portalBtn) {
      portalBtn.disabled = true;
      try {
        const out = await api("/api/billing/portal", { method: "POST", json: {} });
        if (out && out.url) {
          location.href = out.url;
          return;
        }
        throw new Error("No portal link returned.");
      } catch (err) {
        toast(`Couldn't open billing portal. ${err.message}`);
        portalBtn.disabled = false;
      }
      return;
    }

    if (e.target.closest("#bill-cancel")) {
      confirmDlg(
        "Cancel your monthly plan?",
        `Your plan stays active until the end of this billing period. Then your unused plan credits expire. Start a plan again within ${Number(state.credits?.planCreditsComebackDays || 30)} days to get them back. Credit packs never expire.`,
        "Cancel at period end",
        async () => {
          try {
            state.billing = await api("/api/billing/cancel", { method: "POST", json: {} });
            toast("Plan will cancel at the end of this billing period.");
            void render();
          } catch (err) {
            toast(`Couldn't cancel plan. ${err.message}`);
          }
        },
      );
    }
  };

  // After returning from Bachs checkout, poll briefly so webhook credit grants appear live.
  if (checkoutState === "success") {
    let tries = 0;
    const prevBal = state.credits?.balance;
    const prevPlan = state.credits?.plan;
    const poll = async () => {
      tries += 1;
      if (tries > 5 || !location.hash.startsWith("#/credits")) return;
      const [freshCredits, freshBilling] = await Promise.all([
        api("/api/credits?limit=200").catch(() => null),
        api("/api/billing").catch(() => null),
      ]);
      if (!location.hash.startsWith("#/credits")) return;
      if (freshCredits) state.credits = freshCredits;
      if (freshBilling) state.billing = freshBilling;
      paintCredits();
      if (freshCredits && (freshCredits.balance !== prevBal || freshCredits.plan !== prevPlan)) {
        main.innerHTML = viewCreditsLedger(state.credits, state.billing, "success");
        bindCreditsLedger("");
        toast("Your plan and credits are updated!");
        return;
      }
      state.poll = setTimeout(poll, 2500);
    };
    state.poll = setTimeout(poll, 2000);
  }
}

async function loadCredits() {
  if (!state.auth.signedIn) return;
  try {
    state.credits = await api("/api/credits");
    paintCredits();
  } catch {}
}

function syncAuthHeader() {
  syncNavResearchLock();
  const on = state.auth.signedIn;
  const nav = $("#main-nav");
  const acct = $("#acct");
  if (nav) nav.hidden = !on;
  if (acct) acct.hidden = !on;
  paintCredits();
  syncServices();
  if (on && state.auth.user) {
    const u = state.auth.user;
    const ws = state.auth.workspace;
    $("#acct-av").textContent = userInitials(u);
    $("#acct-label").textContent = u.name || u.email;
    $("#acct-name").textContent = u.name || u.email;
    $("#acct-email").textContent = u.email || "";
    $("#acct-ws").textContent = ws ? ws.name : u.name || u.email;
  }
}

function clearWorkspaceState() {
  stopPoll();
  libRuns = [];
  state.health = null;
  state.credits = null;
  state.billing = null;
  state.templates = [];
  state.archetypes = [];
  state.transcripts = [];
  state.t = null;
  state.run = null;
  state.results = null;
  state.proposal = null;
  state.rc = null;
  state.arch = { key: null, draft: null, dirty: false };
  state.create = { text: "", brandId: null, styleIds: null, variants: 1, archetype: "", toneKey: "", feel: "", route: null, ytTitle: "", moreOpen: false };
  tones.reset();
  brands.ui.brands = [];
  brands.ui.open = null;
  brands.ui.form = null;
  brands.ui.styleDraft = null;
  directions.ui.loaded = false;
  if (intel && intel.ui) {
    intel.ui.study = null;
    intel.ui.studies = [];
    intel.ui.watchlist = [];
  }
  updateNavCount();
}

function enterSignedOut(notice = "") {
  clearWorkspaceState();
  state.auth.signedIn = false;
  state.auth.user = null;
  state.auth.workspace = null;
  state.auth.busy = false;
  state.auth.error = "";
  state.auth.notice = notice;
  closeAcct(false);
  closeCred(false);
  syncAuthHeader();
  void render();
}

async function loadSession() {
  try {
    const res = await fetch("/api/me", { credentials: "same-origin" });
    const me = await res.json();
    state.auth.signedIn = Boolean(me.signedIn);
    state.auth.user = me.user || null;
    state.auth.workspace = me.workspace || null;
    state.credits = me.credits ? { ...(state.credits || {}), ...me.credits } : null;
    if (me.providers) state.auth.providers = me.providers;
  } catch {
    state.auth.signedIn = false;
    state.auth.user = null;
    state.auth.workspace = null;
    state.credits = null;
  }
  syncAuthHeader();
}

async function loadWorkspaceData() {
  const [templates, health, credits, billing] = await Promise.all([
    api("/api/templates").catch(() => []),
    api("/api/health").catch(() => null),
    api("/api/credits").catch(() => null),
    api("/api/billing").catch(() => null),
    loadArchetypes(),
    tones.load(),
    brands.load(),
  ]);
  state.templates = templates;
  state.health = health;
  if (credits) state.credits = credits;
  if (billing) state.billing = billing;
  paintCredits();
  showHealth(health);
  const first = templates.find(isTyped) || templates[0];
  state.create.brandId = null;
  state.create.styleIds = first ? [first.id] : null;
}

function viewAuth() {
  const a = state.auth;
  const signup = a.mode === "signup";
  const heading = signup ? "Create your Edos account" : "Sign in to Edos";
  const sub = signup
    ? "Your brands, styles, transcripts and carousels stay in your own workspace."
    : "Sign in to open your brands, styles and carousels.";
  const googleBlock = a.providers.google
    ? `<button type="button" class="btn btn-lg auth-google" id="au-google" ${a.busy ? "disabled" : ""}>${GOOGLE_SVG}Continue with Google</button>
       <div class="auth-div"><span>or with email</span></div>`
    : "";
  return `<div class="auth-wrap">
    <section class="card card-pad auth-card" aria-labelledby="au-h">
      <div class="auth-head">
        <p class="eyebrow">Account</p>
        <h1 id="au-h" tabindex="-1" class="pfocus">${esc(heading)}</h1>
        <p class="small muted">${esc(sub)}</p>
      </div>
      ${a.notice ? `<p class="auth-note" role="status">${esc(a.notice)}</p>` : ""}
      <div class="seg auth-tabs" role="group" aria-label="Account action">
        <button type="button" data-au-mode="signin" aria-pressed="${!signup}">Sign in</button>
        <button type="button" data-au-mode="signup" aria-pressed="${signup}">Create account</button>
      </div>
      ${googleBlock}
      <form class="auth-form" id="au-form" novalidate>
        ${
          signup
            ? `<div class="field"><label class="label" for="au-name">Name</label><input class="input" id="au-name" type="text" autocomplete="name" maxlength="80" value="${esc(a.name)}" placeholder="Adaeze Okafor" required></div>`
            : ""
        }
        <div class="field"><label class="label" for="au-email">Email</label><input class="input" id="au-email" type="email" autocomplete="email" value="${esc(a.email)}" placeholder="you@example.com" required></div>
        <div class="field">
          <label class="label" for="au-pass">Password</label>
          <input class="input" id="au-pass" type="password" autocomplete="${signup ? "new-password" : "current-password"}" placeholder="${signup ? "At least 8 characters" : "Your password"}" required>
        </div>
        <p class="err" id="au-err" role="alert" ${a.error ? "" : "hidden"}>${esc(a.error)}</p>
        <button class="btn btn-primary btn-lg" type="submit" id="au-go" ${a.busy ? "disabled" : ""}>${
          a.busy ? `${ic("spin", "ic-spin")}${signup ? "Creating account" : "Signing in"}` : signup ? "Create account" : "Sign in"
        }</button>
      </form>
    </section>
  </div>`;
}

function bindAuth() {
  const main = $("#main");
  const a = state.auth;
  const paintAuth = (focusId) => {
    main.innerHTML = viewAuth();
    bindAuth();
    if (focusId) $(`#${focusId}`)?.focus();
  };

  $$("[data-au-mode]", main).forEach((btn) =>
    btn.addEventListener("click", () => {
      const next = btn.dataset.auMode;
      if (next === a.mode || a.busy) return;
      a.mode = next;
      a.error = "";
      a.notice = "";
      paintAuth(next === "signup" ? "au-name" : "au-email");
    }),
  );

  $("#au-google", main)?.addEventListener("click", async () => {
    a.error = "";
    a.busy = true;
    paintAuth();
    try {
      const callbackURL = `${location.pathname}${location.hash || "#/carousels"}`;
      const out = await authCall("/api/auth/sign-in/social", { provider: "google", callbackURL });
      if (out && out.url) {
        location.href = out.url;
        return;
      }
      throw new Error("Google sign-in did not return a redirect link.");
    } catch (err) {
      a.busy = false;
      a.error = err.message;
      paintAuth("au-google");
    }
  });

  $("#au-form", main)?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (a.busy) return;
    const signup = a.mode === "signup";
    const nameEl = $("#au-name");
    const emailEl = $("#au-email");
    const passEl = $("#au-pass");
    a.name = nameEl ? nameEl.value.trim() : a.name;
    a.email = emailEl ? emailEl.value.trim() : "";
    const password = passEl ? passEl.value : "";
    a.error = "";

    if (signup && !a.name) {
      a.error = "Enter your name.";
      return paintAuth("au-name");
    }
    if (!a.email || !a.email.includes("@")) {
      a.error = "Enter a valid email address.";
      return paintAuth("au-email");
    }
    if (!password || (signup && password.length < 8)) {
      a.error = signup ? "Use a password with at least 8 characters." : "Enter your password.";
      return paintAuth("au-pass");
    }

    a.busy = true;
    paintAuth();
    try {
      if (signup) {
        await authCall("/api/auth/sign-up/email", { name: a.name, email: a.email, password });
      } else {
        await authCall("/api/auth/sign-in/email", { email: a.email, password });
      }
      a.busy = false;
      a.notice = "";
      a.error = "";
      await loadSession();
      if (!state.auth.signedIn) throw new Error("Sign-in succeeded, but no session cookie was saved.");
      await loadWorkspaceData();
      lastHash = "";
      await render();
    } catch (err) {
      a.busy = false;
      a.error = err.message;
      paintAuth("au-pass");
    }
  });
}

let lastHash = "";
let firstRender = true;
async function render() {
  if (!state.auth.signedIn) {
    stopPoll();
    const main = $("#main");
    main.onclick = null;
    main.oninput = null;
    main.onchange = null;
    main.innerHTML = viewAuth();
    bindAuth();
    document.title = `${state.auth.mode === "signup" ? "Create account" : "Sign in"} · Edos`;
    return;
  }
  const hash = location.hash || "#/carousels";
  const moved = legacy(hash);
  if (moved) {
    history.replaceState(null, "", moved);
    return render();
  }
  // An archetype with unsaved changes asks before the route changes.
  if (state.arch.dirty && lastHash.startsWith("#/design/archetypes") && !hash.startsWith("#/design/archetypes")) {
    history.replaceState(null, "", lastHash);
    confirmDlg("Discard the unsaved changes?", "This format has unsaved changes.", "Discard", () => {
      state.arch.dirty = false;
      state.arch.draft = null;
      location.hash = hash;
    });
    return;
  }
  stopPoll();
  let jumpToList = false;
  const [hashPath, hashQuery] = hash.replace(/^#\/?/, "").split("?");
  const p = hashPath.split("/");
  const query = new URLSearchParams(hashQuery || "");
  const sec = p[0] || "carousels";
  const main = $("#main");
  main.onclick = null;
  main.oninput = null;
  main.onchange = null;
  reviewKeys = null;
  state.proposal = null;
  let navSec = sec;
  let title = "My Carousels";
  const stale = () => (location.hash || "#/carousels") !== hash;

  if (sec === "carousels") {
    // #/carousels/list and #/carousels/board choose the view. #/carousels keeps the last one.
    if (p[1] === "list" || p[1] === "board") {
      state.lib.view = p[1];
      localStorage.setItem("edos2:libView", p[1]);
    }
    const boardLoad = state.lib.view === "board" ? board.load().catch((err) => toast(`Couldn't load the board. ${err.message}`)) : null;
    await Promise.all([loadTranscripts(), loadLibraryRuns(), boardLoad]);
    if (stale()) return;
    // A deleted brand leaves the filter.
    if (!brands.choices().some((o) => brands.sameKey(o.key, state.lib.brand))) state.lib.brand = "all";
    main.innerHTML = viewCreate();
    bindCreate();
    bindLibrary();
    // #/carousels/list and #/carousels/board open the same page at the carousels, for the links back from a transcript or a run.
    jumpToList = p[1] === "list" || p[1] === "board";
    if (state.lib.view === "board") schedulePoll();
  } else if (sec === "t") {
    const id = Number(p[1]);
    let t;
    try {
      t = await api(`/api/transcripts/${id}`);
    } catch {
      toast(`Transcript ${id} was not found.`);
      location.hash = libHash();
      return;
    }
    if (stale()) return;
    if (!state.t || state.t.id !== t.id) state.editing = false;
    state.t = t;
    navSec = "carousels";
    if (p[2] === "results") {
      state.results = await loadResults(t);
      if (stale()) return;
      main.innerHTML = viewResults(t, state.results);
      // A handler property that returns false cancels the click, so return nothing.
      main.onclick = (e) => {
        openFromClick(e);
      };
      title = "Carousels";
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
      toast("Couldn't find those carousels.");
      location.hash = libHash();
      return;
    }
    if (stale()) return;
    main.innerHTML = viewRun(state.run);
    bindRun();
    navSec = "carousels";
    title = state.run.title || `Carousels #${id}`;
  } else if (sec === "credits") {
    const [full, billing] = await Promise.all([
      api("/api/credits?limit=200").catch(() => state.credits),
      api("/api/billing").catch(() => state.billing),
    ]);
    if (stale()) return;
    if (full) state.credits = full;
    if (billing) state.billing = billing;
    paintCredits();
    const checkoutState = query.get("checkout") || "";
    main.innerHTML = viewCreditsLedger(state.credits, state.billing, checkoutState);
    bindCreditsLedger(checkoutState);
    navSec = "carousels";
    title = "Credits & Billing";
  } else if (sec === "intel") {
    navSec = "intel";
    if (researchLocked()) {
      main.innerHTML = viewResearchLocked();
      title = "Research";
    } else if (p[1] === "studies" && p[2]) {
      try {
        await intel.loadStudy(Number(p[2]));
      } catch {
        toast("Couldn't find that report.");
        location.hash = "#/intel";
        return;
      }
      if (stale()) return;
      const paintStudy = () => {
        main.innerHTML = intel.viewStudyDetail(intel.ui.study);
        intel.bindStudyDetail(intel.ui.study, paintStudy);
      };
      paintStudy();
      title = intel.ui.study.title || "Report";
      if (isLive(intel.ui.study.status)) schedulePoll();
    } else {
      await intel.loadOverview();
      if (stale()) return;
      const paintIntel = () => {
        main.innerHTML = intel.viewOverview(state.health);
        intel.bindOverview(paintIntel);
      };
      paintIntel();
      title = "Research";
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
    location.hash = "#/carousels";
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
  if (jumpToList) showList(false);
  firstRender = false;
}
window.addEventListener("hashchange", render);
window.addEventListener("beforeunload", (e) => {
  if (state.arch.dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});

// Account, Credits & Settings popovers
const credBtn = $("#cred-btn");
const credPop = $("#cred-pop");
const closeCred = (focus) => {
  if (!credPop || !credBtn) return;
  credPop.hidden = true;
  credBtn.setAttribute("aria-expanded", "false");
  if (focus) credBtn.focus();
};
const acctBtn = $("#acct-btn");
const acctPop = $("#acct-pop");
const closeAcct = (focus) => {
  if (!acctPop || !acctBtn) return;
  acctPop.hidden = true;
  acctBtn.setAttribute("aria-expanded", "false");
  if (focus) acctBtn.focus();
};
const setBtn = $("#set-btn");
const setPop = $("#set-pop");
const closeSet = (focus) => {
  setPop.hidden = true;
  setBtn.setAttribute("aria-expanded", "false");
  if (focus) setBtn.focus();
};
credBtn?.addEventListener("click", () => {
  const open = credPop.hidden;
  closeAcct(false);
  closeSet(false);
  credPop.hidden = !open;
  credBtn.setAttribute("aria-expanded", open);
  if (open) void loadCredits();
});
acctBtn?.addEventListener("click", () => {
  const open = acctPop.hidden;
  closeCred(false);
  closeSet(false);
  acctPop.hidden = !open;
  acctBtn.setAttribute("aria-expanded", open);
  if (open) acctPop.querySelector("button")?.focus();
});
$("#acct-out")?.addEventListener("click", async () => {
  try {
    await authCall("/api/auth/sign-out", {});
  } catch {}
  enterSignedOut();
  toast("Signed out.");
});
setBtn.addEventListener("click", () => {
  const open = setPop.hidden;
  closeCred(false);
  closeAcct(false);
  setPop.hidden = !open;
  setBtn.setAttribute("aria-expanded", open);
  if (open) setPop.querySelector("button").focus();
});
document.addEventListener("click", (e) => {
  if (!setPop.hidden && !e.target.closest("#set-btn") && !e.target.closest("#set-pop")) closeSet(false);
  if (acctPop && !acctPop.hidden && !e.target.closest("#acct")) closeAcct(false);
  if (credPop && !credPop.hidden && !e.target.closest("#cred")) closeCred(false);
  const mp = $("#t-more-pop");
  if (mp && !mp.hidden && !e.target.closest(".morepop")) {
    mp.hidden = true;
    $("#t-more")?.setAttribute("aria-expanded", "false");
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !setPop.hidden) closeSet(true);
  if (e.key === "Escape" && acctPop && !acctPop.hidden) closeAcct(true);
  if (e.key === "Escape" && credPop && !credPop.hidden) closeCred(true);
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
 * The header chips: the state of each job. A job that runs on sample data,
 * or that is not set up, gets a warning tone, so that nobody takes its
 * output for the real thing.
 */
function serviceChips(h) {
  if (!h) return [{ label: "Status unknown", tone: "warn" }];
  const chips = [
    h.contentSource === "mock"
      ? { label: "Writing · sample text", tone: "warn" }
      : { label: h.slideWriter && h.slideWriter !== "mock" ? `Writing · ${h.slideWriter}` : "Writing · live" },
    h.visual3d === "mock" ? { label: "Images · sample art", tone: "warn" } : { label: "Images · live" },
    h.visionCheck === "off" ? { label: "Design check · off", tone: "off" } : { label: "Design check · on" },
  ];
  if (h.research) {
    chips.push(
      h.intelScanner === "apify"
        ? { label: "Research · live" }
        : h.intelScanner === "mock"
          ? { label: "Research · sample data", tone: "warn" }
          : { label: "Research · not set up", tone: "off" },
    );
  }
  return chips;
}

const isAdmin = () => Boolean(state.health && state.health.admin);

/**
 * Only the owner workspace sees the services and their settings. Every other
 * user sees a note only when the writing service is off, because then the
 * slides get sample text.
 */
function syncServices() {
  const on = state.auth.signedIn;
  const admin = on && isAdmin();
  $("#chips").hidden = !admin;
  $("#set-service-rows").hidden = !admin;
  $("#svc-note").hidden = !(on && !admin && state.health && state.health.contentSource === "mock");
}

function showHealth(h) {
  syncNavResearchLock();
  syncServices();
  $("#chips").innerHTML = serviceChips(h)
    .map((c) => `<span class="chip"${c.tone ? ` data-tone="${c.tone}"` : ""}>${esc(c.label)}</span>`)
    .join("");
  $("#set-src").textContent = !h
    ? "Unknown"
    : h.contentSource === "mock"
      ? "Sample text. Set OPENAI_API_KEY or DEEPSEEK_API_KEY on the server to go live."
      : h.slideWriter && h.slideWriter !== "mock"
        ? `Live · ${h.slideWriter}`
        : "Live";
  const el3d = $("#set-3d");
  if (el3d) el3d.textContent = !h ? "Unknown" : h.visual3d === "mock" ? "Sample art. Set OPENAI_API_KEY on the server to go live." : "Live";
  $("#set-vision").textContent = !h ? "Unknown" : h.visionCheck === "off" ? "Off. Set OPENAI_API_KEY on the server to turn it on." : "On";
  $("#set-workers").textContent = h ? `${h.jobConcurrency}. Set on the server.` : "Unknown";
}

(async function start() {
  await loadSession();
  if (state.auth.signedIn) {
    await loadWorkspaceData();
  }
  await render();
})();
