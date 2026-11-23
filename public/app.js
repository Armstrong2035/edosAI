/*
 * Edos dashboard. A small hash router over the real API.
 *
 * The layout and the components come from the design handoff. Import and
 * match shows a short "later stage" page until it is built.
 */

/* ------------------------------------------------------------- helpers */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) =>
  String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ic = (n, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad2 = (n) => String(n).padStart(2, "0");

async function api(path, options) {
  const res = await fetch(path, options);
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
  const today = new Date();
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return d.toDateString() === today.toDateString()
    ? `Today, ${time}`
    : `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}, ${time}`;
}

const ratioOf = (w, h) => (w && h ? `${w} / ${h}` : "4 / 5");
const canvasOf = (w, h) => `${w} × ${h}`;

/* --------------------------------------------------------------- state */
const state = {
  templates: [],
  health: null,
  runs: [],
  run: null, // the open run, from /api/runs/:id
  form: { text: "", styleId: null, archetype: "", variants: 2, multi: false, maxIdeas: 5 },
  // Ideas from a long text: { sourceId, list: [{ title, summary, text, archetype, suggested, on }], busy }.
  ideas: null,
  view: "cards",
  cmp: {},
  openText: {},
  poll: null,
  announced: new Set(),
  archetypes: [], // shared, from /api/archetypes
  arch: { key: null, draft: null, dirty: false },
};

/* -------------------------------------------------------------- badges */
const VSTATE = {
  pending: ["Pending", "neutral", "history"],
  content_ready: ["Content ready", "info", "text"],
  rendered: ["Rendered", "info", "styles"],
  passed: ["Passed", "ok", "check"],
  failed_validation: ["Failed validation", "err", "x"],
};
const RSTATE = {
  pending: ["Pending", "neutral", "history"],
  running: ["Running", "info", "spin"],
  complete: ["Complete", "ok", "check"],
  failed: ["Failed", "err", "x"],
};
const badge = (map, key) => {
  const [label, tone, icon] = map[key] || [key, "neutral", "history"];
  return `<span class="badge" data-tone="${tone}">${ic(icon, icon === "spin" ? "ic-spin" : "")}${esc(label)}</span>`;
};
const isDone = (v) => v.status === "passed" || v.status === "failed_validation";

/* --------------------------------------------------------------- toast */
function toast(msg) {
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = ic("check", "ic-sm") + `<span>${esc(msg)}</span>`;
  $("#toasts").appendChild(el);
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 200);
  }, 3600);
}

/* ======================================================================
   Styles and archetypes, from /api/templates
   ====================================================================== */
const styleById = (id) => state.templates.find((t) => t.id === Number(id)) || null;
const groupOf = (t) => t.group || "General";
const isTypedStyle = (t) => !!(t && t.slide_types && t.slide_types.length);

function styleOptions(sel, list = state.templates) {
  const groups = new Map();
  for (const t of list) {
    if (!groups.has(groupOf(t))) groups.set(groupOf(t), []);
    groups.get(groupOf(t)).push(t);
  }
  // "General" goes last, so the brands come first.
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "General") - (b === "General"))
    .map(
      ([g, list]) =>
        `<optgroup label="${esc(g)}">${list
          .map((t) => `<option value="${t.id}" ${t.id === sel ? "selected" : ""}>${esc(t.name)}</option>`)
          .join("")}</optgroup>`,
    )
    .join("");
}

/** How an archetype fits a style, from the server: { ok, problem, count }. */
const fitFor = (a, style) => (a && style ? a.fits.find((f) => f.template_id === style.id) : null) || null;

function archOptions(style, sel) {
  const list = state.archetypes;
  return (
    `<optgroup label="Automatic"><option value="" ${sel ? "" : "selected"}>Let the model choose</option></optgroup>` +
    (list.length
      ? `<optgroup label="Archetypes">${list
          .map((a) => {
            const fit = fitFor(a, style);
            if (!fit || !fit.ok) return `<option value="${esc(a.key)}" disabled>${esc(a.name)} · not for this style</option>`;
            const c = fit.count.min === fit.count.max ? fit.count.min : `${fit.count.min}–${fit.count.max}`;
            return `<option value="${esc(a.key)}" ${a.key === sel ? "selected" : ""}>${esc(a.name)} · ${c} slides</option>`;
          })
          .join("")}</optgroup>`
      : "")
  );
}

function orderChips(steps) {
  return `<ol class="order" aria-label="Slide-type order">${steps
    .map(
      (s, i) =>
        `${i ? '<li class="arrow" aria-hidden="true">→</li>' : ""}<li>${esc(typeLabel(s.type))}${
          s.min === 1 && s.max === 1 ? "" : `<span class="rep">×${s.min === s.max ? s.min : `${s.min}–${s.max}`}</span>`
        }</li>`,
    )
    .join("")}</ol>`;
}

function stylePreview(s) {
  if (!s) return "";
  const img = s.thumbnail_url
    ? `<img class="slimg" src="${esc(s.thumbnail_url)}" alt="" style="--ar:${ratioOf(s.width, s.height)}">`
    : `<div class="slimg" style="--ar:${ratioOf(s.width, s.height)}"></div>`;
  const ratio = s.width === s.height ? "1:1" : "4:5";
  return `<div class="style-prev"><div>${img}</div>
    <dl>
      <div><dt>Group</dt><dd>${esc(groupOf(s))}</dd></div>
      <div><dt>Canvas</dt><dd class="od-nowrap">${canvasOf(s.width, s.height)} · ${ratio}</dd></div>
      <div><dt>Slides</dt><dd class="od-nowrap">${s.min_slides}–${s.max_slides}</dd></div>
      <div><dt>Structure</dt><dd>${isTypedStyle(s) ? `${s.slide_types.length} slide types` : "Fixed roles"}</dd></div>
    </dl></div>`;
}

function archHint(s, key) {
  if (!s) return "";
  if (!key) {
    return `<div class="arch-hint"><p class="small">The model chooses the narrative${isTypedStyle(s) ? " and the slide types" : ""} that suit the text. <a href="#/archetypes">Edit archetypes</a></p></div>`;
  }
  const a = archByKey(key);
  if (!a) return "";
  return `<div class="arch-hint">${a.description ? `<p class="small">${esc(a.description)}</p>` : ""}${a.steps ? orderChips(a.steps) : ""}<details class="disc"><summary>Instruction for the model</summary><p class="small muted" style="white-space:pre-wrap">${esc(a.instruction)}</p></details></div>`;
}

function jobsLine(n) {
  const workers = state.health ? state.health.jobConcurrency : 3;
  n = Number(n) || 1;
  return n <= workers
    ? `${n} ${n === 1 ? "job" : "jobs"}, all in parallel on ${workers} workers. About 10–60 seconds each.`
    : `${n} jobs. ${workers} run at once and ${n - workers} wait for a free worker.`;
}

/* ======================================================================
   Screen: Runs
   ====================================================================== */
const EXAMPLE_TEXT =
  "Most people try to build a habit by relying on motivation, and motivation fades within a week. " +
  "A better approach is to make the habit small enough that it needs almost no willpower: two minutes of reading, " +
  "one push-up, one sentence in a journal. Attach it to something you already do every day, such as making coffee. " +
  "Track it where you can see it. When you miss a day, do not try to make up for it; simply start again the next day. " +
  "After a few weeks the small habit becomes automatic, and only then is it time to make it bigger.";

const minChars = () => (state.form.multi ? 200 : 40);

function viewRuns() {
  const f = state.form;
  const style = styleById(f.styleId);
  const run = state.run;
  const multi = f.multi;
  return `<div class="page">
    <div class="page-head"><div><h1 tabindex="-1" class="pfocus">Runs</h1><p>Paste one block of text, pick a style and a narrative archetype, and compare the variants that come back. A long text, such as a transcript, can give several carousels.</p></div></div>
    <div class="dash ${run ? "has-run" : ""}">
      <div class="od-stack" style="--od-gap:16px">
        <section class="card pane" aria-labelledby="nr-h">
          <div class="pane-head"><h2 id="nr-h" style="font-size:20px">New run</h2><button type="button" class="linkbtn" id="nr-sample">Use example text</button></div>
          <form class="nr-form" id="nr-form" novalidate>
            <div class="field">
              <div class="label-row"><label class="label" for="nr-text">Input text</label><span class="count" id="nr-count" aria-live="polite"></span></div>
              <textarea class="textarea" id="nr-text" rows="${multi ? 12 : 7}" placeholder="${multi ? "Paste a full transcript, a long article or a set of notes" : "Paste notes, a transcript extract or an article"}" aria-describedby="nr-count nr-text-err nr-text-hint">${esc(f.text)}</textarea>
              <p class="err" id="nr-text-err" hidden></p>
              <p class="hint" id="nr-text-hint">${multi ? "Edos finds the separate ideas in the text. Each idea you keep starts its own run." : "Edos sets the slide count from how much the text supports."}</p>
            </div>
            <div class="field">
              <label class="check"><input type="checkbox" id="nr-multi" ${multi ? "checked" : ""}><span><strong>Several ideas</strong> · The text is long and holds more than one idea, such as a transcript.</span></label>
            </div>
            <div class="field">
              <label class="label" for="nr-style">Style</label>
              <select class="select" id="nr-style">${state.templates.length ? styleOptions(f.styleId) : "<option>No styles found</option>"}</select>
              <div id="nr-style-prev">${stylePreview(style)}</div>
            </div>
            ${multi ? `<div class="field">
              <label class="label" for="nr-max">Most ideas</label>
              <input class="input" id="nr-max" type="number" inputmode="numeric" min="1" max="10" value="${f.maxIdeas}" aria-describedby="nr-max-hint">
              <p class="hint" id="nr-max-hint">Edos finds fewer when the text holds fewer strong ideas. You pick an archetype for each idea after.</p>
            </div>` : `<div class="field">
              <label class="label" for="nr-arch">Narrative archetype</label>
              ${archSelect(style)}
              <div id="nr-arch-hint">${archHint(style, f.archetype)}</div>
            </div>`}
            <div class="field">
              <label class="label" for="nr-var">${multi ? "Variants for each idea" : "Variants"}</label>
              <div class="stepper"><button type="button" class="btn" id="nr-dec" aria-label="Fewer variants">${ic("minus")}</button><input class="input" id="nr-var" type="number" inputmode="numeric" min="1" max="10" value="${f.variants}" aria-describedby="nr-jobs"><button type="button" class="btn" id="nr-inc" aria-label="More variants">${ic("plus")}</button></div>
              <p class="hint" id="nr-jobs">${jobsLine(f.variants)}</p>
            </div>
            <div class="field">
              <button class="btn btn-primary btn-block" type="submit" id="nr-submit">${multi ? `${ic("search")}Find ideas` : `${ic("play")}Generate`}</button>
              <div class="form-err" id="nr-err" role="alert"></div>
            </div>
          </form>
        </section>
        <section class="card pane" aria-labelledby="rr-h" style="gap:12px">
          <div class="pane-head"><h2 id="rr-h" style="font-size:20px">Recent runs</h2><a class="linkbtn" href="#/history">All runs</a></div>
          <ul class="recent" id="recent">${recentList()}</ul>
        </section>
      </div>
      <section class="results" id="results" aria-label="Results">${run ? resultsHTML(run) : state.ideas ? ideasHTML() : emptyResults()}</section>
    </div></div>`;
}

function archSelect(style) {
  const options = style ? archOptions(style, state.form.archetype) : "<option>Pick a style first</option>";
  return `<select class="select" id="nr-arch" aria-describedby="nr-arch-hint" ${style ? "" : "disabled"}>${options}</select>`;
}

function recentList() {
  if (!state.runs.length) return `<li class="snip muted small" style="padding:8px 12px">No runs yet.</li>`;
  const cur = state.run ? state.run.id : null;
  return state.runs
    .slice(0, 8)
    .map(
      (r) => `<li><a href="#/runs/${r.id}" ${cur === r.id ? 'aria-current="true"' : ""}>
        <span class="top"><strong>Run ${r.id}</strong>${badge(RSTATE, r.status)}<span class="od-fill">${r.counts.passed} / ${r.counts.total} passed</span></span>
        <span class="snip od-truncate">${r.title ? `<strong>${esc(r.title)}</strong> · ` : ""}${esc(r.excerpt)}</span></a></li>`,
    )
    .join("");
}

function emptyResults() {
  return `<div class="card empty">${ic("runs")}<h2>Results appear here</h2><p>Start a run on the left, or open a recent run. Each variant shows its slides as they arrive.</p></div>`;
}

function runCounts(run) {
  const all = run.groups.flatMap((g) => g.variants);
  return {
    passed: all.filter((v) => v.status === "passed").length,
    failed: all.filter((v) => v.status === "failed_validation").length,
    prog: all.filter((v) => !isDone(v)).length,
    total: all.length,
  };
}

function resultsHTML(run) {
  return `<div id="run-head-wrap">${runHead(run)}</div>${run.groups.map((g) => groupHTML(run, g)).join("")}`;
}

function archetypeLabel(g) {
  if (!g.archetype) return "Let the model choose";
  return g.archetype.deleted ? `${g.archetype.name} (deleted)` : g.archetype.name;
}

function runHead(run) {
  const c = runCounts(run);
  const g = run.groups[0];
  const live = run.status === "running" || run.status === "pending";
  return `<header class="card run-head">
    <div class="od-row run-title"><h2 style="font-size:28px">Run ${run.id}</h2>${badge(RSTATE, run.status)}</div>
    ${run.title ? `<p class="run-idea">${esc(run.title)}</p>` : ""}
    ${run.source && run.source.runs.length > 1 ? sourceNav(run) : ""}
    <p class="run-counts"><strong>${c.passed}</strong> passed · <strong>${c.failed}</strong> failed · <strong>${c.prog}</strong> in progress <span class="muted">of ${c.total} ${c.total === 1 ? "variant" : "variants"}</span></p>
    ${live ? `<p class="live"><span class="pulse" aria-hidden="true"></span>Live. The run updates every 1.5 seconds.</p>` : ""}
    ${run.status === "failed" ? `<div class="alert" data-tone="err">${ic("x")}<span>No variant passed. Shorten the input text, or try a style with larger text boxes, then run again.</span></div>` : ""}
    ${g ? `<dl class="meta">
      <div><dt>Style</dt><dd>${esc(g.template_name)}</dd></div>
      <div><dt>Narrative archetype</dt><dd>${esc(archetypeLabel(g))}</dd></div>
      <div><dt>Canvas</dt><dd class="od-nowrap">${canvasOf(g.width, g.height)}</dd></div>
      <div><dt>Started</dt><dd>${esc(when(run.created_at))}</dd></div>
    </dl>` : ""}
    ${g && g.archetype && g.archetype.steps ? orderChips(g.archetype.steps) : ""}
    <details class="disc"><summary>Input text · ${run.input_text.length} characters</summary><p class="input-text">${esc(run.input_text)}</p></details>
  </header>`;
}

/** Links to the other runs that came from the same long text. */
function sourceNav(run) {
  const list = run.source.runs;
  const k = list.findIndex((r) => r.id === run.id);
  return `<nav class="idea-nav" aria-label="Runs from the same text"><span class="muted small">Idea ${k + 1} of ${list.length} from one text</span><ol>${list
    .map((r, i) => `<li><a href="#/runs/${r.id}" ${r.id === run.id ? 'aria-current="true"' : ""} title="${esc(r.title || "")}">${i + 1}. ${esc(r.title || `Run ${r.id}`)}</a></li>`)
    .join("")}</ol></nav>`;
}

function groupHTML(run, g) {
  const showCompare = state.view === "compare";
  return `<div class="results-bar">
      <div class="style-group-head"><h2 style="font-size:20px">${esc(g.template_name)}</h2><span class="muted small od-nowrap">${canvasOf(g.width, g.height)}${g.template_group ? ` · ${esc(g.template_group)}` : ""}</span></div>
      <div class="seg" role="group" aria-label="Results view"><button type="button" data-view="cards" aria-pressed="${!showCompare}">${ic("styles", "ic-sm")}Cards</button><button type="button" data-view="compare" aria-pressed="${showCompare}">${ic("compare", "ic-sm")}Compare</button></div>
    </div>
    <div class="results-body" data-group="${g.template_id}">${showCompare ? compareHTML(run, g) : `<div class="vgrid">${g.variants.map((v, i) => variantCard(g, v, i)).join("")}</div>`}</div>`;
}

/** Slide numbers named in a failure message, such as "slide 4: body still overflows". */
function failedSlides(v) {
  const out = new Set();
  for (const m of String(v.error || "").matchAll(/slide (\d+)/g)) out.add(Number(m[1]));
  return out;
}
function flaggedSlides(v) {
  const out = new Map();
  for (const c of v.vision_checks || []) if (c.verdict !== "pass") out.set(c.slide_index, c);
  return out;
}

function skeleton(label, n, typeText) {
  return `<div class="skel" role="listitem" aria-label="${esc(label)}"><div class="skel-box"><div class="skel-lines"><i style="width:40%"></i><i></i><i style="width:70%"></i></div></div><span class="thumb-cap"><span class="n">${pad2(n)}</span>${typeText ? `<span class="t">${esc(typeText)}</span>` : '<span class="muted">Waiting</span>'}</span></div>`;
}

function variantCard(g, v, i) {
  const key = `${g.template_id}-${v.id}`;
  const n = v.variant_index + 1;
  const count = v.slide_count || v.slides.length;
  const failed = failedSlides(v);
  const flagged = flaggedSlides(v);
  const withImages = v.slides.filter((s) => s.image_url);
  const ar = ratioOf(g.width, g.height);

  let strip;
  if (withImages.length) {
    strip = withImages
      .map((s) => {
        const k = s.slide_index;
        const label = typeLabel(s.type, k, count);
        const isFailed = failed.has(k);
        const flag = flagged.get(k);
        return `<div role="listitem"><button type="button" class="thumb ${isFailed ? "is-failed" : ""} ${flag ? "is-flag" : ""}" data-open="${g.template_id}:${v.id}:${k}" aria-label="Open slide ${k} of ${count}, ${esc(label)}${isFailed ? ", failed" : ""}${flag ? ", flagged by the vision check" : ""}">
          <img class="slimg" src="${esc(s.image_url)}" alt="" loading="lazy" style="--ar:${ar}">
          <span class="thumb-cap"><span class="n">${pad2(k)}</span><span class="t">${esc(label)}</span>${isFailed ? `<span class="flag">${ic("x", "ic-sm")}Overflow</span>` : ""}${flag ? `<span class="flag">${ic("alert", "ic-sm")}Check</span>` : ""}</span></button></div>`;
      })
      .join("");
  } else if (v.slides.length) {
    // Content is written, the render is still running.
    strip = v.slides
      .map((s) => skeleton(`Slide ${s.slide_index}, ${typeLabel(s.type, s.slide_index, count)}, text written, rendering`, s.slide_index, typeLabel(s.type, s.slide_index, count)))
      .join("");
  } else if (!isDone(v)) {
    strip = Array.from({ length: 5 }, (_, k) => skeleton("Waiting for content", k + 1, "")).join("");
  } else {
    strip = `<p class="small muted" style="padding:0 16px">No slides were rendered.</p>`;
  }

  const steps = ["pending", "content_ready", "rendered"];
  const cur = steps.indexOf(v.status);
  const open = !!state.openText[key] && v.slides.length > 0;
  const vision = [...flagged.values()];

  return `<article class="card vcard" id="vc-${key}" style="--i:${i};--ar:${ar}" aria-labelledby="vt-${key}">
    <div class="pad vcard-head"><h3 id="vt-${key}">Variant ${n}</h3>${badge(VSTATE, v.status)}<span class="od-fill muted small">${v.status === "pending" ? "Writing content" : `${count} slides`}</span></div>
    ${!isDone(v) ? `<div class="pad"><ol class="vsteps" aria-label="Progress">${["Content ready", "Rendered", "Checked"].map((l, k) => `<li class="${k < cur ? "done" : k === cur ? "now" : ""}">${k < cur ? ic("check", "ic-sm") : ""}${l}</li>`).join("")}</ol></div>` : ""}
    ${v.status === "failed_validation" && v.error ? `<div class="pad"><div class="alert" data-tone="err">${ic("x")}<span><strong>Failed validation.</strong> ${esc(v.error)}</span></div></div>` : ""}
    ${vision.length && isDone(v) ? `<div class="pad"><div class="alert" data-tone="warn">${ic("alert")}<span><strong>Vision check:</strong> ${vision.map((c) => `slide ${c.slide_index}: ${esc((c.issues || []).join(", ") || "flagged")}${c.note ? ` (${esc(c.note)})` : ""}`).join("; ")}.${v.status === "passed" ? " The variant still passed." : ""}</span></div></div>` : ""}
    <div class="strip od-rail" role="list" aria-label="Slides of variant ${n}">${strip}</div>
    ${open ? `<div class="pad vtext">${slideTextList(v, count)}</div>` : ""}
    <div class="pad vcard-foot">
      <button type="button" class="btn btn-sm" data-text="${key}" aria-expanded="${open}" ${v.slides.length ? "" : "disabled"}>${ic("text", "ic-sm")}${open ? "Hide text" : "Show text"}</button>
      <span class="od-fill"></span>
      ${v.zip_url ? `<a class="btn btn-sm btn-primary" href="${esc(v.zip_url)}" download>${ic("download", "ic-sm")}Download .zip</a>` : ""}
    </div></article>`;
}

function slideTextList(v, count) {
  return `<ol aria-label="Text the model wrote">${v.slides
    .map(
      (s) => `<li><div><span class="mono muted">${pad2(s.slide_index)}</span> <strong class="small">${esc(typeLabel(s.type, s.slide_index, count))}</strong></div><div>${s.slots
        .map((sl) => {
          const over = sl.text.length > sl.limit;
          return `<div class="slot"><span class="k">${esc(sl.name)}</span><span>${esc(sl.text)}</span><span class="c" ${over ? 'style="color:var(--err)"' : ""}>${sl.text.length}/${sl.limit}</span></div>`;
        })
        .join("")}</div></li>`,
    )
    .join("")}</ol>`;
}

function compareHTML(run, g) {
  const avail = g.variants.filter((v) => v.slides.some((s) => s.image_url));
  if (avail.length < 2) {
    return `<div class="card empty">${ic("compare")}<h2>Two variants are necessary to compare</h2><p>Compare opens when at least two variants have rendered slides.</p></div>`;
  }
  let c = state.cmp[g.template_id];
  if (!c || !avail.find((v) => v.id === c.a) || !avail.find((v) => v.id === c.b)) {
    c = state.cmp[g.template_id] = { a: avail[0].id, b: avail[1].id };
  }
  const A = g.variants.find((v) => v.id === c.a);
  const B = g.variants.find((v) => v.id === c.b);
  const ar = ratioOf(g.width, g.height);
  const opt = (sel) =>
    avail.map((v) => `<option value="${v.id}" ${v.id === sel ? "selected" : ""}>Variant ${v.variant_index + 1} · ${VSTATE[v.status][0]}</option>`).join("");
  const n = Math.max(A.slides.length, B.slides.length);
  const cell = (v, k) => {
    const s = v.slides.find((x) => x.slide_index === k);
    if (!s || !s.image_url) return `<div class="cmp-cell muted small">No slide ${k}</div>`;
    const main = s.slots.find((x) => x.text.length > 12) || s.slots[0];
    return `<div class="cmp-cell"><button type="button" class="thumb" data-open="${g.template_id}:${v.id}:${k}" aria-label="Open variant ${v.variant_index + 1}, slide ${k}"><img class="slimg" src="${esc(s.image_url)}" alt="" loading="lazy" style="--ar:${ar}"></button><p class="cmp-txt">${esc(main ? main.text : "")}</p></div>`;
  };
  const rows = Array.from({ length: n }, (_, j) => {
    const k = j + 1;
    const sa = A.slides.find((x) => x.slide_index === k);
    const sb = B.slides.find((x) => x.slide_index === k);
    const ta = sa ? typeLabel(sa.type, k, A.slides.length) : "";
    const tb = sb ? typeLabel(sb.type, k, B.slides.length) : "";
    return `<div class="cmp-row"><div class="cmp-idx"><span class="mono muted">${pad2(k)}</span><strong>${esc(ta || tb)}</strong>${ta && tb && ta !== tb ? `<span class="small" style="color:var(--warn)">Right: ${esc(tb)}</span>` : ""}</div>${cell(A, k)}${cell(B, k)}</div>`;
  }).join("");
  return `<div class="card"><div class="cmp-controls"><div class="field"><label class="label" for="cmp-a-${g.template_id}">Left</label><select class="select" id="cmp-a-${g.template_id}" data-cmp="a" data-group="${g.template_id}">${opt(c.a)}</select></div><div class="field"><label class="label" for="cmp-b-${g.template_id}">Right</label><select class="select" id="cmp-b-${g.template_id}" data-cmp="b" data-group="${g.template_id}">${opt(c.b)}</select></div><p class="small muted" style="padding-bottom:10px">${A.slides.length} slides against ${B.slides.length} slides.</p></div>
    <div class="cmp"><div class="cmp-row head"><div>Slide</div><div>Variant ${A.variant_index + 1}</div><div>Variant ${B.variant_index + 1}</div></div>${rows}</div></div>`;
}

/* ---------------------------------------------------- Runs: behaviour */
/* ---------------------------------------------------- ideas from a long text */
function ideasHTML() {
  const I = state.ideas;
  if (I.busy) {
    return `<div class="card empty" aria-busy="true">${ic("spin", "ic-spin")}<h2>Edos reads the text</h2><p>The model looks for the separate ideas. A long transcript can take a minute.</p></div>`;
  }
  const on = I.list.filter((i) => i.on).length;
  return `<header class="card run-head">
      <div class="od-row run-title"><h2 style="font-size:28px">Ideas</h2><span class="muted small" id="ideas-count">${I.list.length} found · ${on} selected</span></div>
      <p class="small muted">Clear the ideas that you do not want. You can change the title, the archetype and the text of each idea. Each selected idea starts its own run with the style and the variants on the left.</p>
      <div class="od-row ideas-actions"><button type="button" class="btn btn-primary" data-idea-go ${on ? "" : "disabled"}>${ic("play")}<span id="ideas-go-label">${goLabel(on)}</span></button><button type="button" class="btn" data-idea-discard>Discard ideas</button></div>
      <div class="form-err" id="ideas-err" role="alert"></div>
    </header>
    <ol class="ideas">${I.list.map(ideaCard).join("")}</ol>`;
}

const goLabel = (n) => `Start ${n} ${n === 1 ? "run" : "runs"}`;

function ideaCard(i, k) {
  const style = styleById(state.form.styleId);
  const sug = i.suggested ? archByKey(i.suggested) : null;
  const note = !sug
    ? ""
    : fitFor(sug, style)?.ok
      ? `<p class="hint">The model suggests ${esc(sug.name)}.</p>`
      : `<p class="hint">The model suggests ${esc(sug.name)}, which this style cannot use.</p>`;
  return `<li class="card idea ${i.on ? "" : "is-off"}" data-idea="${k}">
    <label class="check"><input type="checkbox" data-idea-on="${k}" ${i.on ? "checked" : ""}><span><strong>Idea ${k + 1}</strong>${i.summary ? ` · ${esc(i.summary)}` : ""}</span></label>
    <div class="field"><label class="label" for="idea-t-${k}">Title</label><input class="input" id="idea-t-${k}" data-idea-title="${k}" maxlength="120" value="${esc(i.title)}"></div>
    <div class="field"><label class="label" for="idea-a-${k}">Narrative archetype</label><select class="select" id="idea-a-${k}" data-idea-arch="${k}" ${style ? "" : "disabled"}>${style ? archOptions(style, i.archetype) : "<option>Pick a style first</option>"}</select>${note}</div>
    <details class="disc"><summary>Text for this idea · <span data-idea-len="${k}">${i.text.trim().length}</span> characters</summary><textarea class="textarea" id="idea-x-${k}" data-idea-text="${k}" rows="7" aria-label="Text for idea ${k + 1}">${esc(i.text)}</textarea></details>
  </li>`;
}

/** Keeps only the archetypes that the selected style can use. */
function fitIdeasToStyle() {
  const style = styleById(state.form.styleId);
  for (const i of state.ideas.list) if (i.archetype && !fitFor(archByKey(i.archetype), style)?.ok) i.archetype = "";
}

function updateIdeaCount() {
  const on = state.ideas.list.filter((i) => i.on).length;
  $("#ideas-count").textContent = `${state.ideas.list.length} found · ${on} selected`;
  $("#ideas-go-label").textContent = goLabel(on);
  $("[data-idea-go]").disabled = !on;
}

async function startIdeaRuns(btn) {
  const I = state.ideas;
  const style = styleById(state.form.styleId);
  const fe = $("#ideas-err");
  const chosen = I.list.map((i, k) => ({ ...i, k })).filter((i) => i.on);
  if (!style) {
    fe.innerHTML = `<p class="err">${ic("alert", "ic-sm")}Pick a style first.</p>`;
    return;
  }
  const short = chosen.find((i) => i.text.trim().length < 40);
  if (short) {
    fe.innerHTML = `<p class="err">${ic("alert", "ic-sm")}The text of idea ${short.k + 1} has fewer than 40 characters. Add text or clear the idea.</p>`;
    return;
  }
  fe.innerHTML = "";
  btn.disabled = true;
  const ids = [];
  try {
    for (const i of chosen) {
      const { id } = await api("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          input_text: i.text,
          title: i.title,
          source_id: I.sourceId,
          template_ids: [style.id],
          variants_per_template: state.form.variants,
          archetype: i.archetype || null,
        }),
      });
      ids.push(id);
    }
  } catch (error) {
    const started = ids.length ? ` Runs ${ids.join(", ")} started before the error.` : "";
    fe.innerHTML = `<p class="err">${ic("alert", "ic-sm")}Not all runs started. ${esc(error.message)}${esc(started)}</p>`;
    btn.disabled = false;
    if (!ids.length) return;
    // Keep the ideas that did not start, so that the person can try again.
    I.list = I.list.filter((_, k) => !chosen.slice(0, ids.length).some((c) => c.k === k));
    await loadRuns();
    $("#recent").innerHTML = recentList();
    return;
  }
  state.ideas = null;
  state.view = "cards";
  await loadRuns();
  toast(`${ids.length} ${ids.length === 1 ? "run" : "runs"} started, one for each idea.`);
  location.hash = `#/runs/${ids[0]}`;
}

function bindRuns() {
  const f = state.form;
  const txt = $("#nr-text");
  const cnt = $("#nr-count");
  const err = $("#nr-text-err");
  const upd = () => {
    const n = txt.value.trim().length;
    const min = minChars();
    cnt.textContent = n < min ? `${n} characters · ${min - n} more to reach ${min}` : `${n} characters`;
    cnt.className = "count " + (n === 0 ? "" : n < min ? "is-low" : "is-ok");
  };
  const showErr = (msg) => {
    err.hidden = !msg;
    err.innerHTML = msg ? ic("alert", "ic-sm") + esc(msg) : "";
    txt.setAttribute("aria-invalid", msg ? "true" : "false");
  };
  upd();
  txt.addEventListener("input", () => {
    f.text = txt.value;
    upd();
    if (txt.value.trim().length >= minChars()) showErr("");
  });
  txt.addEventListener("blur", () => {
    const n = txt.value.trim().length;
    const min = minChars();
    if (n > 0 && n < min) showErr(`The input text has ${n} characters. Add at least ${min - n} more so that Edos has enough to write from.`);
  });
  $("#nr-multi").addEventListener("change", (e) => {
    f.multi = e.target.checked;
    $("#main").innerHTML = viewRuns();
    bindRuns();
    $("#nr-multi").focus();
  });
  const maxIn = $("#nr-max");
  if (maxIn) maxIn.addEventListener("change", () => (maxIn.value = f.maxIdeas = clamp(Math.round(Number(maxIn.value) || 5), 1, 10)));
  $("#nr-sample").addEventListener("click", () => {
    txt.value = f.text = EXAMPLE_TEXT;
    upd();
    showErr("");
    txt.focus();
  });

  $("#nr-style").addEventListener("change", (e) => {
    f.styleId = Number(e.target.value);
    const s = styleById(f.styleId);
    if (f.archetype && !fitFor(archByKey(f.archetype), s)?.ok) f.archetype = "";
    $("#nr-style-prev").innerHTML = stylePreview(s);
    if (state.ideas && !state.ideas.busy && !state.run) {
      fitIdeasToStyle();
      $("#results").innerHTML = ideasHTML();
    }
    if (!$("#nr-arch")) return;
    $("#nr-arch").outerHTML = archSelect(s);
    $("#nr-arch").addEventListener("change", onArch);
    $("#nr-arch-hint").innerHTML = archHint(s, f.archetype);
  });
  const onArch = (e) => {
    f.archetype = e.target.value;
    $("#nr-arch-hint").innerHTML = archHint(styleById(f.styleId), f.archetype);
  };
  if ($("#nr-arch")) $("#nr-arch").addEventListener("change", onArch);

  const vin = $("#nr-var");
  const setV = (n) => {
    n = clamp(Math.round(Number(n) || 1), 1, 10);
    f.variants = n;
    vin.value = n;
    $("#nr-jobs").textContent = jobsLine(n);
  };
  vin.addEventListener("change", () => setV(vin.value));
  $("#nr-dec").addEventListener("click", () => setV(f.variants - 1));
  $("#nr-inc").addEventListener("click", () => setV(f.variants + 1));

  $("#nr-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const n = txt.value.trim().length;
    const fe = $("#nr-err");
    const min = minChars();
    if (n < min) {
      showErr(n === 0 ? `Paste the input text first. Edos needs at least ${min} characters.` : `The input text has ${n} characters. Add at least ${min - n} more.`);
      fe.innerHTML = `<p class="err">${ic("alert", "ic-sm")}The run did not start. Fix the input text above.</p>`;
      txt.focus();
      return;
    }
    const style = styleById(f.styleId);
    if (!style) {
      fe.innerHTML = `<p class="err">${ic("alert", "ic-sm")}Pick a style first.</p>`;
      return;
    }
    fe.innerHTML = "";
    const btn = $("#nr-submit");
    if (f.multi) {
      await findIdeasFor(txt.value, btn, fe);
      return;
    }
    btn.disabled = true;
    try {
      const { id } = await api("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          input_text: txt.value,
          template_ids: [style.id],
          variants_per_template: f.variants,
          archetype: f.archetype || null,
        }),
      });
      state.view = "cards";
      toast(`Run ${id} started with ${f.variants} ${f.variants === 1 ? "variant" : "variants"}.`);
      location.hash = `#/runs/${id}`;
    } catch (error) {
      fe.innerHTML = `<p class="err">${ic("alert", "ic-sm")}The run did not start. ${esc(error.message)}</p>`;
    } finally {
      btn.disabled = false;
    }
  });

  const results = $("#results");
  results.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b && state.ideas && !state.run) {
      if (b.hasAttribute("data-idea-go")) startIdeaRuns(b);
      if (b.hasAttribute("data-idea-discard")) {
        confirmDlg("Discard the ideas?", "The ideas go away. The input text on the left stays.", "Discard", () => {
          state.ideas = null;
          results.innerHTML = emptyResults();
        });
      }
      return;
    }
    if (!b || !state.run) return;
    if (b.dataset.view) {
      state.view = b.dataset.view;
      results.innerHTML = resultsHTML(state.run);
      return;
    }
    if (b.dataset.open) {
      const [gid, vid, k] = b.dataset.open.split(":").map(Number);
      openLightbox(gid, vid, k, b);
      return;
    }
    if (b.dataset.text) {
      state.openText[b.dataset.text] = !state.openText[b.dataset.text];
      refreshCard(b.dataset.text, `[data-text="${b.dataset.text}"]`);
    }
  });
  results.addEventListener("input", (e) => {
    if (!state.ideas) return;
    const t = e.target;
    if (t.dataset.ideaTitle) state.ideas.list[t.dataset.ideaTitle].title = t.value;
    if (t.dataset.ideaText) {
      state.ideas.list[t.dataset.ideaText].text = t.value;
      $(`[data-idea-len="${t.dataset.ideaText}"]`).textContent = t.value.trim().length;
    }
  });
  results.addEventListener("change", (e) => {
    const t = e.target;
    if (state.ideas && !state.run && (t.dataset.ideaOn || t.dataset.ideaArch)) {
      if (t.dataset.ideaOn) {
        state.ideas.list[t.dataset.ideaOn].on = t.checked;
        t.closest(".idea").classList.toggle("is-off", !t.checked);
        updateIdeaCount();
      } else {
        state.ideas.list[t.dataset.ideaArch].archetype = t.value;
      }
      return;
    }
    const sel = e.target.closest("select[data-cmp]");
    if (!sel || !state.run) return;
    const gid = Number(sel.dataset.group);
    state.cmp[gid][sel.dataset.cmp] = Number(sel.value);
    const g = state.run.groups.find((x) => x.template_id === gid);
    const body = $(`.results-body[data-group="${gid}"]`);
    body.innerHTML = compareHTML(state.run, g);
    $(`#${sel.id}`).focus();
  });
}

/** Sends the long text to the idea finder and shows the ideas on the right. */
async function findIdeasFor(text, btn, fe) {
  btn.disabled = true;
  const label = btn.innerHTML;
  btn.innerHTML = `${ic("spin", "ic-spin")}Finding ideas`;
  state.ideas = { sourceId: null, list: [], busy: true };
  if (state.run) {
    // Leave the open run. The route shows the ideas pane.
    state.run = null;
    history.replaceState(null, "", "#/runs");
    lastHash = "#/runs";
    stopPolling();
  }
  $("#results").innerHTML = ideasHTML();
  try {
    const out = await api("/api/ideas", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input_text: text, max_ideas: state.form.maxIdeas }),
    });
    state.ideas = {
      sourceId: out.source_id,
      busy: false,
      list: out.ideas.map((i) => ({ ...i, suggested: i.archetype, on: true })),
    };
    fitIdeasToStyle();
    toast(`Edos found ${out.ideas.length} ${out.ideas.length === 1 ? "idea" : "ideas"}.`);
  } catch (error) {
    state.ideas = null;
    fe.innerHTML = `<p class="err">${ic("alert", "ic-sm")}Edos did not find the ideas. ${esc(error.message)}</p>`;
  } finally {
    btn.disabled = false;
    btn.innerHTML = label;
  }
  if (!$("#results")) return; // the screen changed while the model worked
  $("#results").innerHTML = state.ideas ? ideasHTML() : emptyResults();
  const first = $(".ideas .idea input");
  if (first) first.focus();
}

function findVariant(key) {
  const [gid, vid] = key.split("-").map(Number);
  const g = state.run && state.run.groups.find((x) => x.template_id === gid);
  const i = g ? g.variants.findIndex((v) => v.id === vid) : -1;
  return g && i >= 0 ? { g, v: g.variants[i], i } : null;
}

function refreshCard(key, focusSel) {
  const el = document.getElementById(`vc-${key}`);
  const found = findVariant(key);
  if (!el || !found) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = variantCard(found.g, found.v, found.i);
  const nu = wrap.firstElementChild;
  nu.style.animation = "none";
  el.replaceWith(nu);
  if (focusSel) {
    const f = $(focusSel, nu);
    if (f) f.focus();
  }
}

/* ---------------------------------------------------- live polling */
const signature = (v) => JSON.stringify([v.status, v.error, v.zip_url, v.slides.map((s) => [s.image_url, s.slots.length]), (v.vision_checks || []).length]);

function stopPolling() {
  clearTimeout(state.poll);
  state.poll = null;
}

async function poll(runId) {
  stopPolling();
  if (currentRunId() !== runId) return;
  let fresh;
  try {
    fresh = await api(`/api/runs/${runId}`);
  } catch {
    state.poll = setTimeout(() => poll(runId), 3000);
    return;
  }
  if (currentRunId() !== runId) return;

  const old = state.run;
  state.run = fresh;
  const head = $("#run-head-wrap");
  if (head && !head.contains(document.activeElement)) head.innerHTML = runHead(fresh);

  if (state.view === "compare") {
    for (const g of fresh.groups) {
      const body = $(`.results-body[data-group="${g.template_id}"]`);
      if (body && !body.contains(document.activeElement)) body.innerHTML = compareHTML(fresh, g);
    }
  } else if (old) {
    for (const g of fresh.groups) {
      const before = old.groups.find((x) => x.template_id === g.template_id);
      for (const v of g.variants) {
        const prev = before && before.variants.find((x) => x.id === v.id);
        if (!prev || signature(prev) !== signature(v)) refreshCard(`${g.template_id}-${v.id}`);
      }
    }
  }

  const terminal = fresh.status === "complete" || fresh.status === "failed";
  if (terminal) {
    if (old && old.status !== fresh.status && !state.announced.has(runId)) {
      state.announced.add(runId);
      const c = runCounts(fresh);
      toast(`Run ${runId} ${fresh.status === "complete" ? "is complete" : "failed"}: ${c.passed} of ${c.total} variants passed.`);
    }
    await loadRuns();
    const list = $("#recent");
    if (list && !list.contains(document.activeElement)) list.innerHTML = recentList();
    return;
  }
  state.poll = setTimeout(() => poll(runId), 1500);
}

/* ---------------------------------------------------- large view */
let lb = null;
function openLightbox(gid, vid, k, opener) {
  lb = { gid, vid, k, opener };
  renderLightbox();
  $("#lightbox").showModal();
  $('[data-lb="close"]', $("#lightbox")).focus();
}
function lbVariant() {
  const g = state.run.groups.find((x) => x.template_id === lb.gid);
  return { g, v: g.variants.find((x) => x.id === lb.vid) };
}
function renderLightbox() {
  const d = $("#lightbox");
  const { g, v } = lbVariant();
  const slides = v.slides.filter((s) => s.image_url);
  const s = slides.find((x) => x.slide_index === lb.k) || slides[0];
  const pos = slides.indexOf(s);
  const count = v.slide_count || v.slides.length;
  const isFailed = failedSlides(v).has(s.slide_index);
  const flag = flaggedSlides(v).get(s.slide_index);
  d.innerHTML = `<div class="lb-inner">
    <div class="lb-head"><h2 id="lb-title" class="od-fill">Run ${state.run.id} · Variant ${v.variant_index + 1} · Slide ${s.slide_index} of ${count}</h2><button class="btn btn-ghost btn-icon od-touch" data-lb="close" aria-label="Close large view">${ic("x")}</button></div>
    <div class="lb-body">
      <div class="lb-stage"><div class="frame" style="--ar:${ratioOf(g.width, g.height)}"><img class="slimg" src="${esc(s.image_url)}" alt="Slide ${s.slide_index}, ${esc(typeLabel(s.type, s.slide_index, count))}" style="--ar:${ratioOf(g.width, g.height)}"></div></div>
      <aside class="lb-side" aria-label="Slide details">
        <div class="od-stack" style="--od-gap:4px"><span class="eyebrow">Slide type</span><strong style="font-size:20px;font-family:var(--font-display)">${esc(typeLabel(s.type, s.slide_index, count))}</strong><span class="small muted">${esc(g.template_name)} · ${canvasOf(g.width, g.height)} · slide-${pad2(s.slide_index)}.png</span></div>
        ${isFailed ? `<div class="alert" data-tone="err">${ic("x")}<span>${esc(v.error)}</span></div>` : ""}
        ${flag ? `<div class="alert" data-tone="warn">${ic("alert")}<span>Vision check: ${esc((flag.issues || []).join(", ") || "flagged")}${flag.note ? `. ${esc(flag.note)}` : ""}</span></div>` : ""}
        <div class="od-stack" style="--od-gap:12px"><span class="eyebrow">Text the model wrote</span>
        ${s.slots
          .map((sl) => {
            const over = sl.text.length > sl.limit;
            return `<div class="lb-slot"><span class="k"><span>${esc(sl.name)}</span><span class="od-nowrap" ${over ? 'style="color:var(--err)"' : ""}>${sl.text.length} / ${sl.limit}</span></span><span>${esc(sl.text)}</span>${sl.guidance && !sl.guidance.startsWith("TODO") ? `<span class="xs muted">${esc(sl.guidance)}</span>` : ""}</div>`;
          })
          .join("")}</div>
        ${v.zip_url ? `<a class="btn btn-sm" href="${esc(v.zip_url)}" download>${ic("download", "ic-sm")}Download the variant (.zip)</a>` : ""}
      </aside>
    </div>
    <div class="lb-foot"><button class="btn" data-lb="prev" ${pos <= 0 ? "disabled" : ""}>${ic("left")}Previous</button><span class="small muted">Use the arrow keys to move. Press Escape to close.</span><button class="btn" data-lb="next" ${pos >= slides.length - 1 ? "disabled" : ""}>Next${ic("right")}</button></div>
  </div>`;
}
(function bindLightbox() {
  const d = $("#lightbox");
  const move = (dir) => {
    const { v } = lbVariant();
    const slides = v.slides.filter((s) => s.image_url);
    const pos = slides.findIndex((s) => s.slide_index === lb.k);
    const next = slides[clamp(pos + dir, 0, slides.length - 1)];
    if (!next || next.slide_index === lb.k) return;
    lb.k = next.slide_index;
    renderLightbox();
    const b = $(`[data-lb="${dir < 0 ? "prev" : "next"}"]`, d);
    (b && !b.disabled ? b : $('[data-lb="close"]', d)).focus();
  };
  d.addEventListener("click", (e) => {
    if (e.target === d) return d.close();
    const b = e.target.closest("[data-lb]");
    if (!b) return;
    if (b.dataset.lb === "close") d.close();
    else move(b.dataset.lb === "prev" ? -1 : 1);
  });
  d.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); move(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); move(1); }
  });
  d.addEventListener("close", () => {
    if (lb && lb.opener && document.contains(lb.opener)) lb.opener.focus();
  });
})();

/* ======================================================================
   Screen: Run history
   ====================================================================== */
const histDefaults = () => ({ q: "", status: "", template: "", archetype: "" });
state.hist = histDefaults();
let histTotal = 0;
let histTimer = null;

/** Archetype filter values: a key, or "auto" when the model chose. */
function archetypeFilterOptions(sel) {
  const opts = [["", "All archetypes"], ["auto", "Let the model choose"], ...state.archetypes.map((a) => [a.key, a.name])];
  return opts.map(([v, l]) => `<option value="${esc(v)}" ${sel === v ? "selected" : ""}>${esc(l)}</option>`).join("");
}

function viewHistory() {
  const h = state.hist;
  const states = [["", "All states"], ["complete", "Complete"], ["failed", "Failed"], ["running", "Running"], ["pending", "Pending"]];
  return `<div class="page"><div class="page-head"><div><h1 tabindex="-1" class="pfocus">Run history</h1><p>Find a past run by its input text, state, style or archetype, and open it again.</p></div><a class="btn btn-primary" href="#/runs">${ic("plus", "ic-sm")}New run</a></div>
    <div class="card">
      <div class="filters" role="search">
        <div class="field search"><label class="label" for="h-q">Search input text</label>${ic("search")}<input class="input" id="h-q" type="search" value="${esc(h.q)}" placeholder="Words from the input text"></div>
        <div class="field"><label class="label" for="h-st">State</label><select class="select" id="h-st">${states.map(([v, l]) => `<option value="${v}" ${h.status === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="field"><label class="label" for="h-style">Style</label><select class="select" id="h-style"><option value="">All styles</option>${styleOptions(Number(h.template) || null)}</select></div>
        <div class="field"><label class="label" for="h-arch">Archetype</label><select class="select" id="h-arch">${archetypeFilterOptions(h.archetype)}</select></div>
      </div>
      <p class="small muted" style="padding:0 16px 12px" id="h-count" aria-live="polite">Loading runs…</p>
      <div id="h-body"></div>
    </div></div>`;
}

async function historyRows() {
  const h = state.hist;
  const params = new URLSearchParams({ limit: "1000" });
  if (h.q.trim()) params.set("q", h.q.trim());
  if (h.status) params.set("status", h.status);
  if (h.template) params.set("template", h.template);
  if (h.archetype) params.set("archetype", h.archetype);
  let list;
  try {
    list = await api(`/api/runs?${params}`);
  } catch (error) {
    $("#h-count").textContent = "";
    $("#h-body").innerHTML = `<div class="empty">${ic("alert")}<h2>The runs did not load</h2><p>${esc(error.message)}</p></div>`;
    return;
  }
  if (!$("#h-body")) return; // the screen changed while loading
  $("#h-count").textContent = `${list.length} of ${histTotal} ${histTotal === 1 ? "run" : "runs"}`;
  if (!list.length) {
    $("#h-body").innerHTML = histTotal
      ? `<div class="empty">${ic("search")}<h2>No runs match these filters</h2><p>Change the search text or the filters.</p><button class="btn" id="h-clear">Clear filters</button></div>`
      : `<div class="empty">${ic("runs")}<h2>No runs yet</h2><p>Start a run on the Runs screen. It appears here when it starts.</p><a class="btn btn-primary" href="#/runs">${ic("plus", "ic-sm")}New run</a></div>`;
    return;
  }
  $("#h-body").innerHTML = `<table class="htable"><caption class="sr-only">Past runs, newest first</caption>
    <thead><tr><th scope="col">Run</th><th scope="col">State</th><th scope="col">Passed</th><th scope="col">Input text</th><th scope="col">Style</th><th scope="col">Archetype</th><th scope="col">Started</th></tr></thead><tbody>
    ${list
      .map(
        (r) => `<tr data-run="${r.id}"><td><a class="runlink" href="#/runs/${r.id}">Run ${r.id}</a></td><td>${badge(RSTATE, r.status)}</td><td class="num c-count">${r.counts.passed} / ${r.counts.total}</td><td class="c-snip"><span class="snip od-truncate">${r.title ? `<strong>${esc(r.title)}</strong> · ` : ""}${esc(r.excerpt)}</span></td><td class="c-style">${esc(r.styles.map((s) => s.name).join(", "))}</td><td class="c-arch">${esc([...new Set(r.styles.map((s) => s.archetype_name))].join(", "))}</td><td class="c-date num">${esc(when(r.created_at))}</td></tr>`,
      )
      .join("")}</tbody></table>`;
}

async function bindHistory() {
  const h = state.hist;
  try {
    histTotal = (await api("/api/runs?limit=1000")).length;
  } catch {
    histTotal = 0;
  }
  historyRows();
  $("#h-q").addEventListener("input", (e) => {
    h.q = e.target.value;
    clearTimeout(histTimer);
    histTimer = setTimeout(historyRows, 250);
  });
  [["h-st", "status"], ["h-style", "template"], ["h-arch", "archetype"]].forEach(([id, k]) =>
    $(`#${id}`).addEventListener("change", (e) => {
      h[k] = e.target.value;
      historyRows();
    }),
  );
  $("#h-body").addEventListener("click", (e) => {
    if (e.target.closest("#h-clear")) {
      state.hist = histDefaults();
      render();
      return;
    }
    const tr = e.target.closest("tr[data-run]");
    if (tr && !e.target.closest("a")) location.hash = `#/runs/${tr.dataset.run}`;
  });
}

/* ======================================================================
   Screen: Styles library
   ====================================================================== */
function viewStyles() {
  const groups = new Map();
  for (const t of state.templates) {
    if (!groups.has(groupOf(t))) groups.set(groupOf(t), []);
    groups.get(groupOf(t)).push(t);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => (a === "General") - (b === "General"));
  const body = ordered.length
    ? ordered
        .map(([g, list], gi) => {
          return `<section class="group" aria-labelledby="g-${gi}"><div class="group-head"><h2 id="g-${gi}">${esc(g)}</h2><span class="muted small">${list.length} ${list.length === 1 ? "style" : "styles"}</span></div>${list.map(styleCard).join("")}</section>`;
        })
        .join("")
    : `<div class="card empty">${ic("styles")}<h2>No styles yet</h2><p>Add a style to the templates folder, or import a design with <code>npm run import-html</code>.</p></div>`;
  return `<div class="page"><div class="page-head"><div><h1 tabindex="-1" class="pfocus">Styles library</h1><p>Each style gives a look to a set of slide types. A brand defines its slide types once, and several styles can share them.</p></div><a class="btn" href="#/import">${ic("import", "ic-sm")}Import a design</a></div>${body}</div>`;
}

function styleCard(s) {
  const typed = isTypedStyle(s);
  const ar = ratioOf(s.width, s.height);
  const previews = s.previews || [];
  return `<article class="card scard" aria-labelledby="sc-${s.id}">
    <div class="scard-meta"><h3 id="sc-${s.id}">${esc(s.name)}</h3>${s.description ? `<p class="small muted">${esc(s.description)}</p>` : ""}
      <dl>
        <div><dt>Canvas</dt><dd class="od-nowrap">${canvasOf(s.width, s.height)}</dd></div>
        <div><dt>Slides</dt><dd>${s.min_slides}–${s.max_slides}</dd></div>
        <div><dt>Kind</dt><dd>${s.kind === "image" ? "Image style" : "HTML style"}</dd></div>
        <div><dt>Structure</dt><dd>${typed ? `${s.slide_types.length} slide types` : "Fixed roles"}</dd></div>
      </dl>
      <div class="od-cluster"><button class="btn btn-sm btn-primary" data-use="${s.id}">Use in a new run</button>${s.kind === "image" ? `<a class="btn btn-sm" href="/editor.html">Edit layout</a>` : ""}</div></div>
    <div class="scard-types"><p class="pad eyebrow">${typed ? "Slide types" : "Roles"}</p>
      <div class="od-rail strip" style="--od-rail-pad:24px" role="list" aria-label="${esc(s.name)} ${typed ? "slide types" : "roles"}">${previews
        .map(
          (p) => `<div class="typecard" role="listitem">${
            p.image_url
              ? `<img class="slimg" src="${esc(p.image_url)}" alt="${esc(s.name)}, ${esc(p.label)}" loading="lazy" style="--ar:${ar}">`
              : `<div class="slimg skel-box" style="--ar:${ar}" aria-label="Preview not rendered yet"></div>`
          }<span class="nm">${esc(p.label)}</span><span class="sub">${esc(p.slots.join(" · "))}</span></div>`,
        )
        .join("")}</div></div>
  </article>`;
}

function bindStyles() {
  $("#main .page").addEventListener("click", (e) => {
    const b = e.target.closest("[data-use]");
    if (!b) return;
    const s = styleById(b.dataset.use);
    state.form.styleId = s.id;
    if (state.form.archetype && !fitFor(archByKey(state.form.archetype), s)?.ok) state.form.archetype = "";
    location.hash = "#/runs";
    toast(`${s.name} is selected for the new run.`);
  });
}

/* ======================================================================
   Screen: Archetypes (shared by every style)
   ====================================================================== */
const archByKey = (key) => state.archetypes.find((a) => a.key === key) || null;
/** Every slide type name of every style, in first-seen order. Locked steps pick from these. */
const allTypeNames = () => [...new Set(state.templates.filter(isTypedStyle).flatMap((t) => t.slide_types.map((x) => x.name)))];
const numOrNull = (v) => (v === "" || v === null || v === undefined ? null : clamp(Math.round(Number(v)) || 1, 1, 30));

/** The slide range of a draft in words, from its range and its locked steps. */
function draftRange(d) {
  let lo = d.min ?? 1;
  let hi = d.max ?? Infinity;
  if (d.locked) {
    lo = Math.max(lo, d.steps.reduce((n, s) => n + s.min, 0));
    hi = Math.min(hi, d.steps.reduce((n, s) => n + s.max, 0));
  }
  return [lo, hi];
}
const rangeText = ([lo, hi]) => (hi === Infinity ? `${lo}+` : lo === hi ? String(lo) : `${lo}–${hi}`);

/** The same rule as the server's fitProblem. Returns a reason, or null when the style can use the draft. */
function draftFit(t, d) {
  if (d.locked) {
    if (!isTypedStyle(t)) return "It has fixed roles, not slide types, so it cannot follow a locked order.";
    const names = new Set(t.slide_types.map((x) => x.name));
    const missing = [...new Set(d.steps.map((s) => s.type))].filter((x) => !names.has(x));
    if (missing.length) return `It has no ${missing.map((m) => `“${typeLabel(m)}”`).join(", ")} slide ${missing.length === 1 ? "type" : "types"}.`;
  }
  const [lo, hi] = draftRange(d);
  if (Math.max(lo, t.min_slides) > Math.min(hi, t.max_slides)) return `It allows ${t.min_slides}–${t.max_slides} slides.`;
  return null;
}

function archToDraft(a) {
  return {
    key: a.key,
    name: a.name,
    desc: a.description || "",
    instruction: a.instruction || "",
    min: a.min_slides,
    max: a.max_slides,
    locked: !!a.steps,
    steps: a.steps ? a.steps.map((s) => ({ ...s })) : defaultSteps(),
    isNew: false,
  };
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

function viewArch() {
  const a = state.arch;
  const d = archDraft();
  const items = state.archetypes.map((x) => {
    const fits = x.fits.filter((f) => f.ok).length;
    return `<li><button class="item" data-pick="${esc(x.key)}" ${d && !d.isNew && x.key === d.key ? 'aria-current="true"' : ""}><span class="nm">${esc(x.name)}</span><span class="sub">${x.min_slides === null && x.max_slides === null && !x.steps ? "Each style's range" : `${esc(x.range_text)} slides`} · fits ${fits} of ${x.fits.length} styles${x.steps ? " · locked order" : ""}</span></button></li>`;
  });
  if (d && d.isNew) items.push(`<li><button class="item" aria-current="true"><span class="nm">${esc(d.name || "Untitled archetype")}</span><span class="sub">New · not saved</span></button></li>`);

  return `<div class="page"><div class="page-head"><div><h1 tabindex="-1" class="pfocus">Archetypes</h1><p>An archetype tells the model how to tell the story. Every style can use every archetype. The style gives the look, and the archetype gives the narrative.</p></div></div>
    <div class="arch-layout">
      <nav class="card alist" aria-label="Archetypes"><span class="eyebrow">All archetypes</span>
        ${items.length ? `<ul>${items.join("")}</ul>` : `<p class="small muted">No archetypes yet.</p>`}
        <button class="btn btn-sm" id="a-new">${ic("plus", "ic-sm")}New archetype</button></nav>
      ${d ? `<section class="card aedit" aria-labelledby="a-h">
        <div class="od-row" style="flex-wrap:wrap"><h2 id="a-h" class="od-fill">${esc(d.name || "Untitled archetype")}</h2><span id="a-dirty"></span></div>
        <div class="aedit-top">
          <div class="field"><label class="label" for="a-name">Name</label><input class="input" id="a-name" maxlength="60" value="${esc(d.name)}" aria-describedby="a-name-err"><p class="err" id="a-name-err" hidden></p></div>
          <div class="field"><label class="label" for="a-desc">Description</label><input class="input" id="a-desc" maxlength="200" value="${esc(d.desc)}"><p class="hint">The run form shows this text. The model does not see it.</p></div>
        </div>
        <div class="field">
          <div class="label-row"><label class="label" for="a-ins">Instruction for the model</label><span class="count" id="a-ins-count"></span></div>
          <textarea class="textarea" id="a-ins" rows="6" maxlength="2000" aria-describedby="a-ins-hint a-ins-err">${esc(d.instruction)}</textarea>
          <p class="err" id="a-ins-err" hidden></p>
          <p class="hint" id="a-ins-hint">Say how to tell the story: what to open with, what comes next, and how to end. Describe the job of each part, for example “a slide that gives the passage”. Each style maps the job to its own slide types.</p>
        </div>
        <div class="field">
          <span class="label" id="a-range-lbl">Slide range <span class="muted" style="font-weight:400">(optional)</span></span>
          <div class="rep" role="group" aria-labelledby="a-range-lbl"><label for="a-min">From</label><input class="input" type="number" min="1" max="30" id="a-min" value="${d.min ?? ""}" placeholder="—"><label for="a-max">to</label><input class="input" type="number" min="1" max="30" id="a-max" value="${d.max ?? ""}" placeholder="—"><span>slides</span></div>
          <p class="hint">Leave a box empty to use the range of each style.</p>
        </div>
        <div class="field">
          <label class="check"><input type="checkbox" id="a-lock" ${d.locked ? "checked" : ""}> <span><strong>Lock the order of slide types</strong><br><span class="hint">Only styles with each of these slide types can use the archetype. Without a lock, the model picks the slide types that suit the instruction.</span></span></label>
          <div id="a-lockbox" ${d.locked ? "" : "hidden"}>
            <ol class="steps" id="a-steps" aria-label="Locked steps">${stepRows(d)}</ol>
            <div><button class="btn btn-sm" id="a-add">${ic("plus", "ic-sm")}Add step</button></div>
          </div>
        </div>
        <div class="summary" id="a-sum">${archSummary(d)}</div>
        <div id="a-err" role="alert"></div>
        <div class="bar-actions"><button class="btn btn-primary" id="a-save">Save archetype</button><button class="btn" id="a-discard">Discard changes</button><span class="od-fill"></span><button class="btn btn-ghost btn-danger" id="a-del">${ic("trash", "ic-sm")}Delete</button></div>
      </section>` : `<div class="card empty">${ic("arch")}<h2>No archetypes yet</h2><p>Make the first archetype. Until then, the model chooses the narrative of each run.</p></div>`}
    </div></div>`;
}

function stepRows(d) {
  const types = allTypeNames();
  return d.steps
    .map(
      (st, i) => `<li class="step-row" data-i="${i}">
    <span class="step-n">${i + 1}</span>
    <div><label class="sr-only" for="st-t-${i}">Slide type for step ${i + 1}</label><select class="select" id="st-t-${i}" data-f="type">${types.map((t) => `<option value="${esc(t)}" ${t === st.type ? "selected" : ""}>${esc(typeLabel(t))}</option>`).join("")}</select></div>
    <div class="rep"><label for="st-min-${i}">Repeat</label><input class="input" type="number" min="0" max="10" id="st-min-${i}" data-f="min" value="${st.min}"><span aria-hidden="true">to</span><label class="sr-only" for="st-max-${i}">Maximum repeats for step ${i + 1}</label><input class="input" type="number" min="1" max="10" id="st-max-${i}" data-f="max" value="${st.max}"></div>
    <div class="step-actions"><button class="btn btn-ghost btn-icon btn-sm od-touch" data-mv="-1" aria-label="Move step ${i + 1} up" ${i === 0 ? "disabled" : ""}>${ic("up", "ic-sm")}</button><button class="btn btn-ghost btn-icon btn-sm od-touch" data-mv="1" aria-label="Move step ${i + 1} down" ${i === d.steps.length - 1 ? "disabled" : ""}>${ic("down", "ic-sm")}</button><button class="btn btn-ghost btn-icon btn-sm od-touch btn-danger" data-rm aria-label="Remove step ${i + 1}" ${d.steps.length === 1 ? "disabled" : ""}>${ic("trash", "ic-sm")}</button></div>
  </li>`,
    )
    .join("");
}

/** The problems that stop a save, in words. An empty list means the draft can be saved. */
function archProblems(d) {
  const out = [];
  if (d.min !== null && d.max !== null && d.min > d.max) out.push("The slide range starts above its end. Make the first number equal to or smaller than the second.");
  if (d.locked) {
    if (!d.steps.length) out.push("A locked order needs one step or more.");
    const bad = d.steps.findIndex((x) => x.min > x.max);
    if (bad >= 0) out.push(`Step ${bad + 1}: the minimum is larger than the maximum. Make the minimum equal to or smaller than the maximum.`);
  }
  if (!out.length && state.templates.length && state.templates.every((t) => draftFit(t, d))) {
    out.push("No style can use this archetype. Change the slide range or the locked steps.");
  }
  return out;
}

function archSummary(d) {
  const problems = archProblems(d);
  const fits = state.templates.map((t) => ({ t, why: draftFit(t, d) }));
  const fitList = `<ul class="fit" aria-label="Style fit">${fits
    .map(({ t, why }) => `<li><span class="${why ? "no" : "ok"}">${ic(why ? "x" : "check", "ic-sm")}</span><span>${why ? `${esc(t.name)} cannot use it. ${esc(why)}` : `${esc(t.name)} can use it`}</span></li>`)
    .join("")}</ul>`;

  // With a locked order, show the shortest set in the first style that can use it.
  let strip = "";
  const style = d.locked && !problems.length ? fits.find((f) => !f.why && isTypedStyle(f.t))?.t : null;
  if (style) {
    const [lo] = draftRange(d);
    const order = planOrder(d.steps, Math.max(lo, style.min_slides));
    const ar = ratioOf(style.width, style.height);
    const previews = new Map((style.previews || []).map((p) => [p.key, p.image_url]));
    strip = `<div class="od-stack"><span class="eyebrow">Shortest set, in ${esc(style.name)}</span><div class="od-rail mini-strip" role="list">${order
      .map((t, i) => {
        const url = previews.get(t);
        return `<div class="mini" role="listitem">${url ? `<img class="slimg" src="${esc(url)}" alt="" loading="lazy" style="--ar:${ar}">` : `<div class="slimg skel-box" style="--ar:${ar}"></div>`}<span class="cap">${pad2(i + 1)} ${esc(typeLabel(t))}</span></div>`;
      })
      .join("")}</div></div>`;
  }
  const range = draftRange(d);
  return `<div class="od-row" style="flex-wrap:wrap;gap:16px"><div class="kpi"><span class="v">${problems.length ? "—" : rangeText(range)}</span><span class="l">${range[1] === Infinity && range[0] === 1 && !problems.length ? "slides: each style's range" : "slides per variant"}</span></div>${d.locked && d.steps.length ? orderChips(d.steps) : ""}</div>
    ${problems.map((p) => `<div class="alert" data-tone="err">${ic("x")}<span>${esc(p)}</span></div>`).join("")}
    ${fitList}${strip}`;
}

/** The same plan as the server's planTypes: each step at its minimum, then extra slides in order. */
function planOrder(steps, wanted) {
  const counts = steps.map((s) => s.min);
  let extra = wanted - counts.reduce((x, y) => x + y, 0);
  while (extra > 0) {
    let added = false;
    steps.forEach((s, i) => {
      if (extra > 0 && counts[i] < s.max) { counts[i]++; extra--; added = true; }
    });
    if (!added) break;
  }
  return steps.flatMap((s, i) => Array(counts[i]).fill(s.type));
}

function confirmDlg(title, body, okLabel, onOk) {
  const d = $("#confirm");
  const opener = document.activeElement;
  d.innerHTML = `<div class="cfm-inner"><h2 id="cfm-title" style="font-size:20px">${esc(title)}</h2><p class="muted">${esc(body)}</p>
    <div class="cfm-actions"><button class="btn" data-a="cancel">Cancel</button><button class="btn btn-primary" data-a="ok">${esc(okLabel)}</button></div></div>`;
  d.showModal();
  $('[data-a="cancel"]', d).focus();
  d.onclick = (e) => {
    const b = e.target.closest("[data-a]");
    if (e.target === d || (b && b.dataset.a === "cancel")) d.close();
    else if (b && b.dataset.a === "ok") { d.close(); onOk(); }
  };
  d.onclose = () => { if (opener && document.contains(opener)) opener.focus(); };
}

async function loadArchetypes() {
  try {
    state.archetypes = await api("/api/archetypes");
  } catch {
    state.archetypes = [];
  }
}

function bindArch() {
  const a = state.arch;
  const d = a.draft;
  const dirty = (v) => {
    a.dirty = v;
    const el = $("#a-dirty");
    if (el) el.innerHTML = v ? `<span class="dirty">${ic("alert", "ic-sm")}Unsaved changes</span>` : "";
  };
  dirty(a.dirty);
  const guard = (fn) => (a.dirty ? confirmDlg("Discard unsaved changes?", "This archetype has changes that are not saved.", "Discard", fn) : fn());
  const showErr = (msg) => {
    const el = $("#a-err");
    if (el) el.innerHTML = msg ? `<div class="alert" data-tone="err">${ic("x")}<span>${esc(msg)}</span></div>` : "";
  };

  $$("[data-pick]").forEach((b) =>
    b.addEventListener("click", () =>
      guard(() => {
        a.key = b.dataset.pick;
        a.draft = null;
        a.dirty = false;
        render().then(() => $("#a-name") && $("#a-name").focus());
      }),
    ),
  );
  $("#a-new").addEventListener("click", () =>
    guard(() => {
      a.draft = { key: null, name: "Untitled archetype", desc: "", instruction: "", min: null, max: null, locked: false, steps: defaultSteps(), isNew: true };
      a.dirty = true;
      render().then(() => $("#a-name") && $("#a-name").select());
    }),
  );
  if (!d) return;

  const sum = () => { $("#a-sum").innerHTML = archSummary(d); };
  const changed = () => { sum(); dirty(true); };
  const relist = (focusSel) => {
    $("#a-steps").innerHTML = stepRows(d);
    changed();
    if (focusSel) { const f = $(focusSel); if (f) f.focus(); }
  };
  const insCount = () => { $("#a-ins-count").textContent = `${d.instruction.length} / 2000`; };
  insCount();

  $("#a-name").addEventListener("input", (e) => { d.name = e.target.value; $("#a-h").textContent = d.name || "Untitled archetype"; dirty(true); });
  $("#a-desc").addEventListener("input", (e) => { d.desc = e.target.value; dirty(true); });
  $("#a-ins").addEventListener("input", (e) => {
    d.instruction = e.target.value;
    insCount();
    if (d.instruction.trim()) $("#a-ins-err").hidden = true;
    dirty(true);
  });
  for (const id of ["a-min", "a-max"]) {
    $(`#${id}`).addEventListener("change", (e) => {
      const v = numOrNull(e.target.value);
      d[id === "a-min" ? "min" : "max"] = v;
      e.target.value = v ?? "";
      changed();
    });
  }
  $("#a-lock").addEventListener("change", (e) => {
    d.locked = e.target.checked;
    if (d.locked && !d.steps.length) d.steps = defaultSteps();
    $("#a-lockbox").hidden = !d.locked;
    relist();
  });
  $("#a-steps").addEventListener("change", (e) => {
    const f = e.target.dataset.f;
    if (!f) return;
    const i = Number(e.target.closest(".step-row").dataset.i);
    d.steps[i][f] = f === "type" ? e.target.value : clamp(Math.round(Number(e.target.value) || 0), f === "max" ? 1 : 0, 10);
    if (f !== "type") e.target.value = d.steps[i][f];
    changed();
  });
  $("#a-steps").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    const i = Number(b.closest(".step-row").dataset.i);
    if (b.dataset.mv) {
      const j = i + Number(b.dataset.mv);
      [d.steps[i], d.steps[j]] = [d.steps[j], d.steps[i]];
      relist(`#st-t-${j}`);
    } else if (b.hasAttribute("data-rm")) {
      d.steps.splice(i, 1);
      relist(`#st-t-${Math.max(0, i - 1)}`);
    }
  });
  $("#a-add").addEventListener("click", () => {
    const types = allTypeNames();
    const at = Math.max(0, d.steps.length - 1); // before the last step, which is often the close
    d.steps.splice(at, 0, { type: types[1] || types[0], min: 1, max: 1 });
    relist(`#st-t-${at}`);
  });

  $("#a-save").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    showErr("");
    const fieldErr = (id, msg) => {
      const el = $(`#${id}-err`);
      el.hidden = !msg;
      el.innerHTML = msg ? ic("alert", "ic-sm") + esc(msg) : "";
      $(`#${id}`).setAttribute("aria-invalid", msg ? "true" : "false");
    };
    fieldErr("a-name", d.name.trim() ? "" : "Give the archetype a name. The run form lists archetypes by name.");
    fieldErr("a-ins", d.instruction.trim() ? "" : "Write the instruction. The model follows it to tell the story.");
    if (!d.name.trim()) return $("#a-name").focus();
    if (!d.instruction.trim()) return $("#a-ins").focus();
    if (archProblems(d).length) {
      toast("The archetype is not saved. Fix the errors in the summary first.");
      $("#a-sum").scrollIntoView({ block: "nearest" });
      return;
    }
    const body = {
      name: d.name.trim(),
      description: d.desc.trim(),
      instruction: d.instruction.trim(),
      min_slides: d.min,
      max_slides: d.max,
      steps: d.locked ? d.steps : null,
    };
    btn.disabled = true;
    btn.innerHTML = `${ic("spin", "ic-spin")}Saving`;
    try {
      const saved = await api(d.isNew ? "/api/archetypes" : `/api/archetypes/${encodeURIComponent(d.key)}`, {
        method: d.isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      await loadArchetypes();
      a.key = saved.key;
      a.draft = null;
      a.dirty = false;
      await render();
      toast(`Saved “${saved.name}”.`);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = "Save archetype";
      showErr(`The archetype is not saved. ${err.message}`);
    }
  });
  $("#a-discard").addEventListener("click", () => {
    a.draft = null;
    a.dirty = false;
    render();
  });
  $("#a-del").addEventListener("click", () => {
    if (d.isNew) {
      a.draft = null;
      a.dirty = false;
      render();
      return;
    }
    confirmDlg(`Delete “${d.name}”?`, "Past runs keep their slides. New runs cannot use this archetype.", "Delete archetype", async () => {
      try {
        await api(`/api/archetypes/${encodeURIComponent(d.key)}`, { method: "DELETE" });
        await loadArchetypes();
        if (state.form.archetype === d.key) state.form.archetype = "";
        a.key = null;
        a.draft = null;
        a.dirty = false;
        await render();
        toast(`Deleted “${d.name}”.`);
      } catch (err) {
        showErr(`The archetype is not deleted. ${err.message}`);
      }
    });
  });
}

window.addEventListener("beforeunload", (e) => {
  if (state.arch.dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});

/* ======================================================================
   Sections for later stages
   ====================================================================== */
const LATER = {
  import: {
    title: "Import and match",
    body: "Upload a design, map its text to slots, and read the match report in the browser. Until then, use <code>npm run import-html</code>, <code>npm run match</code> and <code>npm run check</code>. See \"Importing a design\" in README.md.",
  },
};
function viewLater(sec) {
  const s = LATER[sec];
  return `<div class="page soon"><div class="page-head"><div><h1 tabindex="-1" class="pfocus">${esc(s.title)}</h1></div></div>
    <div class="card empty">${ic("history")}<h2>This screen comes in a later stage</h2><p>${s.body}</p><a class="btn" href="#/runs">${ic("left", "ic-sm")}Back to Runs</a></div></div>`;
}

/* ======================================================================
   Router and shell
   ====================================================================== */
const currentRunId = () => {
  const m = location.hash.match(/^#\/runs\/(\d+)/);
  return m ? Number(m[1]) : null;
};

async function loadRuns() {
  try {
    state.runs = await api("/api/runs");
  } catch {
    state.runs = [];
  }
}

let firstRender = true;
let lastSec = null;
let lastHash = "";

async function render() {
  // An archetype with unsaved changes asks before the route changes.
  if (state.arch.dirty && lastHash.startsWith("#/archetypes") && location.hash !== lastHash) {
    const target = location.hash;
    history.replaceState(null, "", lastHash);
    confirmDlg("Discard unsaved changes?", "This archetype has changes that are not saved.", "Discard", () => {
      state.arch.dirty = false;
      state.arch.draft = null;
      location.hash = target;
    });
    return;
  }
  stopPolling();
  const parts = (location.hash || "#/runs").replace(/^#\//, "").split("/");
  const sec = parts[0] || "runs";
  const main = $("#main");
  const names = { runs: "Runs", history: "Run history", styles: "Styles library", archetypes: "Archetypes", import: "Import and match" };

  if (sec === "runs") {
    const id = parts[1] ? Number(parts[1]) : null;
    state.run = null;
    if (id) {
      try {
        state.run = await api(`/api/runs/${id}`);
      } catch {
        toast(`Run ${id} was not found.`);
      }
    }
    if (currentRunId() !== id) return; // the route changed while loading
    main.innerHTML = viewRuns();
    bindRuns();
    if (state.run && !["complete", "failed"].includes(state.run.status)) state.poll = setTimeout(() => poll(id), 1500);
  } else if (sec === "history") {
    main.innerHTML = viewHistory();
    bindHistory();
  } else if (sec === "styles") {
    main.innerHTML = viewStyles();
    bindStyles();
  } else if (sec === "archetypes") {
    main.innerHTML = viewArch();
    bindArch();
  } else if (LATER[sec]) {
    main.innerHTML = viewLater(sec);
  } else {
    location.hash = "#/runs";
    return;
  }

  $$(".nav a").forEach((a) => (a.dataset.nav === sec ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  document.title = `${names[sec]} · Edos`;
  closeNav();
  lastHash = location.hash;

  const changed = sec !== lastSec;
  lastSec = sec;
  if (!firstRender && changed) {
    const h1 = $(".pfocus");
    if (h1) h1.focus();
    window.scrollTo(0, 0);
  }
  firstRender = false;
}
window.addEventListener("hashchange", render);

/* ---------------------------------------------------- theme and drawer */
function syncThemeBtns() {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  $$(".theme-btn").forEach((b) => {
    b.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    $("use", b).setAttribute("href", dark ? "#i-sun" : "#i-moon");
    const l = $(".theme-lbl", b);
    if (l) l.textContent = dark ? "Light theme" : "Dark theme";
  });
}
$$(".theme-btn").forEach((b) =>
  b.addEventListener("click", () => {
    const t = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("edos:theme", t); } catch {}
    syncThemeBtns();
  }),
);
syncThemeBtns();

function openNav() {
  $("#sidebar").classList.add("is-open");
  $("#scrim").classList.add("is-open");
  $("#menu-btn").setAttribute("aria-expanded", "true");
  ($(".nav a[aria-current]") || $(".nav a")).focus();
}
function closeNav() {
  const s = $("#sidebar");
  if (!s.classList.contains("is-open")) return;
  s.classList.remove("is-open");
  $("#scrim").classList.remove("is-open");
  $("#menu-btn").setAttribute("aria-expanded", "false");
}
$("#menu-btn").addEventListener("click", openNav);
$("#scrim").addEventListener("click", () => { closeNav(); $("#menu-btn").focus(); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#sidebar").classList.contains("is-open")) { closeNav(); $("#menu-btn").focus(); }
});

/* ---------------------------------------------------- system status */
function showHealth() {
  const h = state.health;
  if (!h) {
    $("#st-source").innerHTML = '<span class="dot off"></span>Server unreachable';
    $("#st-vision").textContent = "—";
    $("#st-workers").textContent = "—";
    return;
  }
  const source = h.contentSource === "mock" ? "Mock" : h.contentSource === "deepseek" ? "DeepSeek" : h.contentSource;
  const dd = $("#st-source");
  dd.innerHTML = `<span class="dot ${h.contentSource === "mock" ? "off" : ""}"></span>${esc(source)}`;
  // Mock mode writes test text locally, so a run costs nothing.
  dd.title = h.contentSource === "mock" ? "Free test mode: no API key is set, so runs use local test text." : "";
  $("#st-vision").innerHTML = `<span class="dot ${h.visionCheck === "off" ? "off" : ""}"></span>${h.visionCheck === "off" ? "Off" : "On"}`;
  $("#st-workers").textContent = String(h.jobConcurrency);
}

/* ---------------------------------------------------- start */
(async function start() {
  const [templates, health] = await Promise.all([
    api("/api/templates").catch(() => []),
    api("/api/health").catch(() => null),
    loadRuns(),
    loadArchetypes(),
  ]);
  state.templates = templates;
  state.health = health;
  showHealth();
  // Start on a style with slide types, because that is the main use.
  const first = templates.find(isTypedStyle) || templates[0];
  state.form.styleId = first ? first.id : null;
  if (!location.hash) {
    history.replaceState(null, "", state.runs[0] ? `#/runs/${state.runs[0].id}` : "#/runs");
  }
  render();
})();
