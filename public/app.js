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
  // multi: the transcript mode, which splits the text into ideas first.
  form: { text: "", styleId: null, archetype: "", variants: 2, multi: true, maxIdeas: 5 },
  splitting: false,
  txList: [],
  tx: { id: null, data: null, pending: {}, poll: null }, // the open transcript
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
    <div class="page-head"><div><h1 tabindex="-1" class="pfocus">Runs</h1><p>Paste a transcript. Edos splits it into ideas, and you refine and approve each idea before its carousels are made. A short single text can go straight to a run.</p></div></div>
    <div class="dash ${run ? "has-run" : ""}">
      <div class="od-stack" style="--od-gap:16px">
        <section class="card pane" aria-labelledby="nr-h">
          <div class="pane-head"><h2 id="nr-h" style="font-size:20px">${multi ? "New transcript" : "New run"}</h2>${multi ? "" : `<button type="button" class="linkbtn" id="nr-sample">Use example text</button>`}</div>
          <div class="seg nr-mode" role="group" aria-label="Input type"><button type="button" data-mode="multi" aria-pressed="${multi}">${ic("text", "ic-sm")}Transcript</button><button type="button" data-mode="single" aria-pressed="${!multi}">${ic("play", "ic-sm")}Single text</button></div>
          <form class="nr-form" id="nr-form" novalidate>
            <div class="field">
              <div class="label-row"><label class="label" for="nr-text">${multi ? "Transcript" : "Input text"}</label><span class="count" id="nr-count" aria-live="polite"></span></div>
              <textarea class="textarea" id="nr-text" rows="${multi ? 12 : 7}" placeholder="${multi ? "Paste a transcript. Timestamps such as [12:30] or SRT and VTT files work." : "Paste notes, a transcript extract or an article"}" aria-describedby="nr-count nr-text-err nr-text-hint">${esc(f.text)}</textarea>
              <p class="err" id="nr-text-err" hidden></p>
              <p class="hint" id="nr-text-hint">${multi ? "Edos splits the transcript into ideas and keeps the timestamps. Nothing is generated until you approve an idea." : "Edos sets the slide count from how much the text supports."}</p>
            </div>
            <div class="field">
              <label class="label" for="nr-style">${multi ? "Style for the runs" : "Style"}</label>
              <select class="select" id="nr-style">${state.templates.length ? styleOptions(f.styleId) : "<option>No styles found</option>"}</select>
              <div id="nr-style-prev">${stylePreview(style)}</div>
            </div>
            ${multi ? `<div class="field">
              <label class="label" for="nr-max">Most ideas</label>
              <input class="input" id="nr-max" type="number" inputmode="numeric" min="1" max="10" value="${f.maxIdeas}" aria-describedby="nr-max-hint">
              <p class="hint" id="nr-max-hint">Edos finds fewer when the transcript holds fewer strong ideas. You pick an archetype for each idea when you review it.</p>
            </div>` : `<div class="field">
              <label class="label" for="nr-arch">Narrative archetype</label>
              ${archSelect(style)}
              <div id="nr-arch-hint">${archHint(style, f.archetype)}</div>
            </div>`}
            <div class="field">
              <label class="label" for="nr-var">${multi ? "Variants for each idea" : "Variants"}</label>
              <div class="stepper"><button type="button" class="btn" id="nr-dec" aria-label="Fewer variants">${ic("minus")}</button><input class="input" id="nr-var" type="number" inputmode="numeric" min="1" max="10" value="${f.variants}" aria-describedby="nr-jobs"><button type="button" class="btn" id="nr-inc" aria-label="More variants">${ic("plus")}</button></div>
              <p class="hint" id="nr-jobs">${multi ? "You can change the style and the variants on the transcript page." : jobsLine(f.variants)}</p>
            </div>
            <div class="field">
              <button class="btn btn-primary btn-block" type="submit" id="nr-submit">${multi ? `${ic("text")}Split the transcript` : `${ic("play")}Generate`}</button>
              <div class="form-err" id="nr-err" role="alert"></div>
            </div>
          </form>
        </section>
        <section class="card pane" aria-labelledby="rr-h" style="gap:12px">
          <div class="pane-head"><h2 id="rr-h" style="font-size:20px">Recent runs</h2><a class="linkbtn" href="#/history">All runs</a></div>
          <ul class="recent" id="recent">${recentList()}</ul>
        </section>
      </div>
      <section class="results" id="results" aria-label="Results">${run ? resultsHTML(run) : state.splitting ? splittingHTML() : emptyResults()}</section>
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
    ${run.source ? sourceNav(run) : ""}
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

/** Links to the transcript and to the other runs from it. */
function sourceNav(run) {
  const list = run.source.runs;
  const i = run.idea;
  const from = run.source.transcript
    ? `Idea ${i ? i.position : ""} from <a href="#/transcripts/${run.source.id}">the transcript</a>${i && i.time_text ? ` · <span class="mono">${esc(i.time_text)}</span>` : ""}`
    : "From one long text";
  return `<nav class="idea-nav" aria-label="Runs from the same transcript"><span class="muted small">${from}</span>${list.length > 1 ? `<ol>${list
    .map((r, i) => `<li><a href="#/runs/${r.id}" ${r.id === run.id ? 'aria-current="true"' : ""} title="${esc(r.title || "")}">${i + 1}. ${esc(r.title || `Run ${r.id}`)}</a></li>`)
    .join("")}</ol>` : ""}</nav>`;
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
function splittingHTML() {
  return `<div class="card empty" aria-busy="true">${ic("spin", "ic-spin")}<h2>Edos splits the transcript</h2><p>The model looks for the separate ideas. A long transcript can take a minute. The split opens when it is ready.</p></div>`;
}

/** Sends the transcript to the server, which splits it, then opens the split. */
async function splitTranscript(text, style, btn, fe) {
  btn.disabled = true;
  const label = btn.innerHTML;
  btn.innerHTML = `${ic("spin", "ic-spin")}Splitting`;
  state.splitting = true;
  if (state.run) {
    state.run = null;
    history.replaceState(null, "", "#/runs");
    lastHash = "#/runs";
    stopPolling();
  }
  $("#results").innerHTML = splittingHTML();
  try {
    const { id } = await api("/api/transcripts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input_text: text, max_ideas: state.form.maxIdeas, template_id: style ? style.id : undefined, variants: state.form.variants }),
    });
    state.splitting = false;
    state.form.text = "";
    toast("The transcript is split. Review each idea.");
    location.hash = `#/transcripts/${id}`;
  } catch (error) {
    state.splitting = false;
    fe.innerHTML = `<p class="err">${ic("alert", "ic-sm")}Edos did not split the transcript. ${esc(error.message)}</p>`;
    if ($("#results")) $("#results").innerHTML = emptyResults();
    btn.disabled = false;
    btn.innerHTML = label;
  }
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
  const maxIn = $("#nr-max");
  if (maxIn) maxIn.addEventListener("change", () => (maxIn.value = f.maxIdeas = clamp(Math.round(Number(maxIn.value) || 5), 1, 10)));
  $$("[data-mode]").forEach((b) =>
    b.addEventListener("click", () => {
      f.multi = b.dataset.mode === "multi";
      $("#main").innerHTML = viewRuns();
      bindRuns();
      $(`[data-mode="${b.dataset.mode}"]`).focus();
    }),
  );
  if ($("#nr-sample")) $("#nr-sample").addEventListener("click", () => {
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
      await splitTranscript(txt.value, style, btn, fe);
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
  results.addEventListener("change", (e) => {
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
   Screen: Transcripts
   A transcript shows its split first. Each idea stays a draft until the
   person refines and approves it. Approval starts the run for that idea.
   ====================================================================== */
const ISTATE = {
  draft: ["Draft", "neutral", "text"],
  approved: ["Approved", "ok", "check"],
  rejected: ["Rejected", "err", "x"],
};
const IDEA_COLORS = 6;
const ideaColor = (pos) => `var(--idea-${((pos - 1) % IDEA_COLORS) + 1})`;

async function loadTranscripts() {
  try {
    state.txList = await api("/api/transcripts");
  } catch {
    state.txList = [];
  }
}

function txCounts(c) {
  const parts = [`${c.approved} approved`, `${c.draft} to review`];
  if (c.rejected) parts.push(`${c.rejected} rejected`);
  return parts.join(" · ");
}

function txLength(t) {
  return t.timed ? `${t.duration_text} long` : "No timestamps";
}

function viewTranscripts() {
  const list = state.txList;
  return `<div class="page"><div class="page-head"><div><h1 tabindex="-1" class="pfocus">Transcripts</h1><p>Each transcript shows how Edos split it into ideas. Refine each idea, then approve it to make its carousels.</p></div><a class="btn btn-primary" href="#/runs">${ic("plus", "ic-sm")}New transcript</a></div>
    ${
      list.length
        ? `<ul class="tx-list">${list
            .map(
              (t) => `<li><a class="card tx-row" href="#/transcripts/${t.id}">
                <span class="tx-row-top"><strong>${esc(t.title)}</strong>${t.counts.draft ? `<span class="badge" data-tone="warn">${ic("text")}${t.counts.draft} to review</span>` : ""}</span>
                <span class="small muted">${esc(txLength(t))} · ${t.counts.total} ${t.counts.total === 1 ? "idea" : "ideas"} · ${esc(txCounts(t.counts))} · ${esc(when(t.created_at))}</span>
              </a></li>`,
            )
            .join("")}</ul>`
        : `<div class="card empty">${ic("text")}<h2>No transcripts yet</h2><p>Paste a transcript on the Runs screen. Edos splits it into ideas, and the split appears here.</p><a class="btn btn-primary" href="#/runs">${ic("plus", "ic-sm")}New transcript</a></div>`
    }</div>`;
}

/* ---------------------------------------------------- one transcript */
const segLabel = (t, i) => {
  const s = t.segments[i];
  const words = s.text.length > 48 ? `${s.text.slice(0, 46).trim()}…` : s.text;
  return `${t.timed ? fmtTime(s.start) : `Part ${i + 1}`} · ${words}`;
};

function fmtTime(s) {
  if (s === null || s === undefined) return "";
  const t = Math.floor(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return h ? `${h}:${pad2(m)}:${pad2(t % 60)}` : `${m}:${pad2(t % 60)}`;
}

/** The place of an idea in words: its times, or its parts without timestamps. */
function ideaPlace(t, i) {
  if (t.timed && i.time_text) return i.time_text;
  return i.ranges.map(([a, b]) => (a === b ? `part ${a + 1}` : `parts ${a + 1}–${b + 1}`)).join(", ");
}

function viewTranscript() {
  const t = state.tx.data;
  const style = styleById(t.template_id);
  return `<div class="page tx-page">
    <a class="linkbtn back" href="#/transcripts">${ic("left", "ic-sm")}All transcripts</a>
    <div class="page-head"><div><h1 tabindex="-1" class="pfocus" id="tx-title">${esc(t.title)}</h1><p id="tx-meta">${esc(txMeta(t))}</p></div>
      <div class="od-row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn" id="tx-rename">Rename</button><button type="button" class="btn" id="tx-delete">${ic("trash", "ic-sm")}Delete</button></div></div>
    <section class="card tx-settings" aria-labelledby="tx-set-h">
      <h2 id="tx-set-h" class="sr-only">Settings for the runs</h2>
      <div class="field"><label class="label" for="tx-style">Style for the runs</label><select class="select" id="tx-style">${style ? "" : `<option value="" selected>Pick a style</option>`}${styleOptions(t.template_id)}</select></div>
      <div class="field"><label class="label" for="tx-var">Variants for each idea</label><input class="input" id="tx-var" type="number" inputmode="numeric" min="1" max="10" value="${t.variants}"></div>
      <p class="small muted tx-set-hint">An approved idea uses these settings when its run starts.</p>
    </section>
    <section class="card tx-split" aria-labelledby="tx-split-h">
      <div class="pane-head"><h2 id="tx-split-h" style="font-size:20px">The split</h2><span class="small muted" id="tx-counts">${esc(txCounts(t.counts))}</span></div>
      <div id="tx-timeline">${timelineHTML(t)}</div>
      <details class="disc"><summary>Full transcript · ${t.segments.length} ${t.segments.length === 1 ? "part" : "parts"}</summary><ol class="tx-segs" id="tx-segs">${segmentsHTML(t)}</ol></details>
    </section>
    <h2 class="tx-ideas-h" style="font-size:20px">Ideas</h2>
    <ol class="tx-ideas" id="tx-ideas">${t.ideas.map((i) => ideaCardHTML(t, i)).join("")}</ol>
  </div>`;
}

function txMeta(t) {
  return `${t.timed ? `${t.duration_text} long` : "No timestamps found, so the split uses parts of the text"} · ${t.segments.length} parts · ${t.counts.total} ${t.counts.total === 1 ? "idea" : "ideas"} · ${when(t.created_at)}`;
}

/** The ideas as blocks on a bar that stands for the whole transcript. */
function timelineHTML(t) {
  const n = t.segments.length;
  const total = t.timed ? Math.max(1, t.segments[n - 1].end || 1) : n;
  const pos = (i) => (t.timed ? t.segments[i].start : i);
  const end = (i) => (t.timed ? t.segments[i].end : i + 1);
  const blocks = t.ideas
    .flatMap((idea) =>
      idea.ranges.map(([a, b]) => {
        const left = (pos(a) / total) * 100;
        const width = Math.max(1.2, ((end(b) - pos(a)) / total) * 100);
        return `<button type="button" class="tl-block" data-status="${idea.status}" data-jump="${idea.id}" style="left:${left}%;width:${width}%;--ic:${ideaColor(idea.position)}" aria-label="Idea ${idea.position}: ${esc(idea.title)}, ${esc(ideaPlace(t, idea))}, ${ISTATE[idea.status][0]}">${idea.position}</button>`;
      }),
    )
    .join("");
  const ticks = t.timed
    ? [0, 0.25, 0.5, 0.75, 1].map((f) => `<span style="left:${f * 100}%">${fmtTime(total * f)}</span>`).join("")
    : `<span style="left:0">Start</span><span style="left:100%">End</span>`;
  const legend = t.ideas
    .map(
      (i) => `<li data-status="${i.status}"><button type="button" class="tl-key" data-jump="${i.id}" style="--ic:${ideaColor(i.position)}"><span class="tl-dot">${i.position}</span><span class="tl-name">${esc(i.title)}</span><span class="mono small muted">${esc(ideaPlace(t, i))}</span>${badge(ISTATE, i.status)}</button></li>`,
    )
    .join("");
  return `<div class="tl" role="group" aria-label="Where each idea is in the transcript"><div class="tl-bar">${blocks}</div><div class="tl-ticks" aria-hidden="true">${ticks}</div></div><ol class="tl-legend">${legend}</ol>`;
}

function segmentsHTML(t) {
  const owner = new Map();
  for (const i of t.ideas) if (i.status !== "rejected") for (const [a, b] of i.ranges) for (let k = a; k <= b; k++) if (!owner.has(k)) owner.set(k, i);
  return t.segments
    .map((s, k) => {
      const i = owner.get(k);
      return `<li ${i ? `style="--ic:${ideaColor(i.position)}" class="has-idea"` : ""}><span class="mono small muted">${t.timed ? fmtTime(s.start) : k + 1}</span>${i ? `<span class="tl-dot" title="Idea ${i.position}">${i.position}</span>` : `<span class="tl-dot is-none" title="No idea"></span>`}<span>${esc(s.text)}</span></li>`;
    })
    .join("");
}

function segOptions(t, sel) {
  return t.segments.map((_, k) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(segLabel(t, k))}</option>`).join("");
}

function ideaCardHTML(t, i) {
  const head = `<div class="idea-top"><span class="tl-dot">${i.position}</span><span class="mono small">${esc(ideaPlace(t, i))}</span>${badge(ISTATE, i.status)}<span class="od-fill"></span><span class="small muted save-state" aria-live="polite"></span></div>`;
  const attrs = `class="card idea" id="idea-${i.id}" data-id="${i.id}" data-status="${i.status}" style="--ic:${ideaColor(i.position)}"`;

  if (i.status === "rejected") {
    return `<li ${attrs}>${head}<p class="idea-title-ro">${esc(i.title)}</p><div class="od-row"><button type="button" class="btn btn-sm" data-act="restore">Restore</button></div></li>`;
  }
  if (i.status === "approved") {
    const r = i.run;
    return `<li ${attrs}>${head}<p class="idea-title-ro">${esc(i.title)}</p>${i.summary ? `<p class="small muted">${esc(i.summary)}</p>` : ""}
      ${r ? `<div class="idea-run">${badge(RSTATE, r.status)}<span class="small">${r.passed} / ${r.total} variants passed</span><a class="btn btn-sm" href="#/runs/${r.id}">Open run ${r.id}</a></div>` : ""}
      <p class="small muted">Archetype: ${esc(i.archetype ? archByKey(i.archetype)?.name || i.archetype : "Let the model choose")}</p></li>`;
  }

  const style = styleById(t.template_id);
  const span = [i.ranges[0][0], i.ranges[i.ranges.length - 1][1]];
  const sug = i.suggested ? archByKey(i.suggested) : null;
  const why = i.suggested_reason ? `<span class="why">${esc(i.suggested_reason)}</span>` : "";
  const note = !sug
    ? ""
    : fitFor(sug, style)?.ok || !style
      ? `<p class="hint sug">The model suggests <strong>${esc(sug.name)}</strong>.${why}</p>`
      : `<p class="hint sug">The model suggests <strong>${esc(sug.name)}</strong>, which this style cannot use.${why}</p>`;
  const k = i.id;
  return `<li ${attrs}>${head}
    <div class="field"><label class="label" for="it-${k}">Title</label><input class="input" id="it-${k}" data-f="title" maxlength="120" value="${esc(i.title)}"></div>
    <div class="field"><label class="label" for="is-${k}">Summary</label><textarea class="textarea idea-sum" id="is-${k}" data-f="summary" rows="2" maxlength="300">${esc(i.summary)}</textarea></div>
    <div class="idea-range">
      <div class="field"><label class="label" for="if-${k}">From</label><select class="select" id="if-${k}" data-f="from">${segOptions(t, span[0])}</select></div>
      <div class="field"><label class="label" for="io-${k}">To</label><select class="select" id="io-${k}" data-f="to">${segOptions(t, span[1])}</select></div>
    </div>
    ${i.ranges.length > 1 ? `<p class="hint">This idea has ${i.ranges.length} parts that are apart. A new From or To makes it one part.</p>` : ""}
    <div class="field"><label class="label" for="ia-${k}">Narrative archetype</label><select class="select" id="ia-${k}" data-f="archetype" ${style ? "" : "disabled"}>${style ? archOptions(style, i.archetype || "") : "<option>Pick a style first</option>"}</select>${note}</div>
    <details class="disc"><summary>Text for the run · <span data-len>${i.text.length}</span> characters${i.text_edited ? " · changed by hand" : ""}</summary>
      <textarea class="textarea" id="ix-${k}" data-f="text" rows="8" aria-label="Text for the run of idea ${i.position}">${esc(i.text)}</textarea>
      ${i.text_edited ? `<button type="button" class="linkbtn" data-act="reset-text">Use the transcript text again</button>` : ""}
    </details>
    <div class="field idea-refine"><label class="label" for="ir-${k}">Refine with the model</label><div class="od-row"><input class="input" id="ir-${k}" data-refine placeholder="For example: end before the story about the farmer" maxlength="1000"><button type="button" class="btn" data-act="refine">Refine</button></div></div>
    <div class="form-err" data-err role="alert"></div>
    <div class="od-row idea-actions"><button type="button" class="btn btn-primary" data-act="approve">${ic("check")}Approve and generate</button><button type="button" class="btn" data-act="reject">${ic("x", "ic-sm")}Reject</button></div>
  </li>`;
}

/** Replaces one idea in the state and redraws the parts that show it. */
function putIdea(idea, redrawCard = true) {
  const t = state.tx.data;
  const k = t.ideas.findIndex((x) => x.id === idea.id);
  if (k < 0) return;
  t.ideas[k] = idea;
  t.counts = {
    draft: t.ideas.filter((x) => x.status === "draft").length,
    approved: t.ideas.filter((x) => x.status === "approved").length,
    rejected: t.ideas.filter((x) => x.status === "rejected").length,
    total: t.ideas.length,
  };
  $("#tx-timeline").innerHTML = timelineHTML(t);
  $("#tx-segs").innerHTML = segmentsHTML(t);
  $("#tx-counts").textContent = txCounts(t.counts);
  if (redrawCard) {
    const li = $(`#idea-${idea.id}`);
    if (!li) return;
    // Keep the open panels and the focus through the redraw.
    const open = $$("details", li).map((d) => d.open);
    const focusId = li.contains(document.activeElement) ? document.activeElement.id : "";
    li.outerHTML = ideaCardHTML(t, idea);
    const fresh = $(`#idea-${idea.id}`);
    $$("details", fresh).forEach((d, k) => (d.open = !!open[k]));
    if (focusId && document.getElementById(focusId)) document.getElementById(focusId).focus();
  }
}

function ideaErr(li, msg) {
  const el = $("[data-err]", li);
  if (el) el.innerHTML = msg ? `<p class="err">${ic("alert", "ic-sm")}${esc(msg)}</p>` : "";
}

function saveState(li, text) {
  const el = $(".save-state", li);
  if (el) el.textContent = text;
}

/** Saves one change to an idea. Approval waits for the saves of its idea. */
function saveIdea(li, body, redraw) {
  const id = Number(li.dataset.id);
  const prev = state.tx.pending[id] || Promise.resolve();
  const p = prev.then(async () => {
    saveState(li, "Saving…");
    try {
      const idea = await api(`/api/ideas/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      putIdea(idea, redraw);
      const cur = $(`#idea-${id}`);
      if (cur) {
        ideaErr(cur, "");
        saveState(cur, "Saved");
      }
    } catch (error) {
      ideaErr(li, `The change is not saved. ${error.message}`);
      saveState(li, "");
      throw error;
    }
  });
  state.tx.pending[id] = p.catch(() => {});
  return p;
}

async function ideaAction(li, act, btn) {
  const id = Number(li.dataset.id);
  const t = state.tx.data;
  const idea = t.ideas.find((x) => x.id === id);
  const post = (path, body) => api(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
  ideaErr(li, "");
  if (act === "reset-text") {
    await saveIdea(li, { ranges: idea.ranges }, true).catch(() => {});
    return;
  }
  btn.disabled = true;
  try {
    await (state.tx.pending[id] || Promise.resolve());
    if (act === "refine") {
      const note = $("[data-refine]", li).value.trim();
      if (note.length < 3) {
        ideaErr(li, "Write what the model must change first.");
        return;
      }
      btn.innerHTML = `${ic("spin", "ic-spin")}Refining`;
      putIdea(await post(`/api/ideas/${id}/refine`, { note }));
      toast(`Idea ${idea.position} is refined. Check the new range and text.`);
      $(`#idea-${id} [data-f="title"]`)?.focus();
    } else if (act === "approve") {
      if (!t.template_id) {
        ideaErr(li, "Pick a style for the runs at the top of the page first.");
        $("#tx-style").focus();
        return;
      }
      putIdea(await post(`/api/ideas/${id}/approve`));
      toast(`Idea ${idea.position} is approved. Its run started.`);
      schedulePollTx();
    } else if (act === "reject" || act === "restore") {
      putIdea(await post(`/api/ideas/${id}/status`, { status: act === "reject" ? "rejected" : "draft" }));
    }
  } catch (error) {
    const cur = $(`#idea-${id}`) || li;
    ideaErr(cur, error.message);
  } finally {
    const cur = $(`#idea-${id} [data-act="${act}"]`);
    if (cur) {
      cur.disabled = false;
      if (act === "refine") cur.textContent = "Refine";
    }
  }
}

function bindTranscript() {
  const t = state.tx.data;
  const putTx = async (body) => {
    try {
      state.tx.data = { ...(await api(`/api/transcripts/${t.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })), };
      return true;
    } catch (error) {
      toast(`The change is not saved. ${error.message}`);
      return false;
    }
  };

  $("#tx-style").addEventListener("change", async (e) => {
    if (!(await putTx({ template_id: Number(e.target.value) }))) return;
    // Clear the archetypes that the new style cannot use.
    const style = styleById(state.tx.data.template_id);
    for (const i of state.tx.data.ideas) {
      if (i.status === "draft" && i.archetype && !fitFor(archByKey(i.archetype), style)?.ok) {
        const li = $(`#idea-${i.id}`);
        await saveIdea(li, { archetype: null }, false).catch(() => {});
      }
    }
    $("#tx-ideas").innerHTML = state.tx.data.ideas.map((i) => ideaCardHTML(state.tx.data, i)).join("");
    toast("The runs of approved ideas from now on use this style.");
  });
  $("#tx-var").addEventListener("change", async (e) => {
    const n = clamp(Math.round(Number(e.target.value) || 2), 1, 10);
    e.target.value = n;
    await putTx({ variants: n });
  });
  $("#tx-rename").addEventListener("click", () => {
    const h = $("#tx-title");
    const input = document.createElement("input");
    input.className = "input tx-title-input";
    input.value = state.tx.data.title;
    input.setAttribute("aria-label", "Transcript title");
    h.replaceWith(input);
    input.focus();
    input.select();
    const done = async (save) => {
      const v = input.value.trim();
      if (save && v && v !== state.tx.data.title) await putTx({ title: v });
      const nh = document.createElement("h1");
      nh.id = "tx-title";
      nh.className = "pfocus";
      nh.tabIndex = -1;
      nh.textContent = state.tx.data.title;
      input.replaceWith(nh);
      nh.focus();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") done(true);
      if (e.key === "Escape") done(false);
    });
    input.addEventListener("blur", () => input.isConnected && done(true));
  });
  $("#tx-delete").addEventListener("click", () => {
    confirmDlg("Delete this transcript?", "The transcript and its ideas go away. The runs that started stay in Run history.", "Delete", async () => {
      try {
        await api(`/api/transcripts/${t.id}`, { method: "DELETE" });
        toast("The transcript is deleted.");
        location.hash = "#/transcripts";
      } catch (error) {
        toast(`The transcript is not deleted. ${error.message}`);
      }
    });
  });

  const page = $(".tx-page");
  page.addEventListener("click", (e) => {
    const jump = e.target.closest("[data-jump]");
    if (jump) {
      const li = $(`#idea-${jump.dataset.jump}`);
      if (li) {
        li.scrollIntoView({ behavior: "smooth", block: "start" });
        const f = $("input, button, a", li);
        if (f) f.focus({ preventScroll: true });
      }
      return;
    }
    const b = e.target.closest("[data-act]");
    const li = b && b.closest(".idea");
    if (b && li) ideaAction(li, b.dataset.act, b);
  });
  page.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("[data-refine]")) {
      e.preventDefault();
      const li = e.target.closest(".idea");
      ideaAction(li, "refine", $('[data-act="refine"]', li));
    }
  });
  page.addEventListener("input", (e) => {
    if (e.target.dataset.f === "text") {
      const n = $("[data-len]", e.target.closest(".idea"));
      if (n) n.textContent = e.target.value.trim().length;
    }
  });
  page.addEventListener("change", (e) => {
    const el = e.target;
    const li = el.closest(".idea");
    if (!li || !el.dataset.f) return;
    const f = el.dataset.f;
    if (f === "from" || f === "to") {
      let a = Number($('[data-f="from"]', li).value);
      let b = Number($('[data-f="to"]', li).value);
      if (b < a) [a, b] = f === "from" ? [a, a] : [b, b];
      saveIdea(li, { ranges: [[a, b]] }, true).catch(() => {});
    } else if (f === "archetype") {
      saveIdea(li, { archetype: el.value || null }, false).catch(() => {});
    } else if (f === "text") {
      saveIdea(li, { text: el.value }, true).catch(() => {});
    } else {
      saveIdea(li, { [f]: el.value }, f === "title").catch(() => {});
    }
  });
  schedulePollTx();
}

/** Updates the runs of approved ideas while they work. */
function schedulePollTx() {
  clearTimeout(state.tx.poll);
  const busy = state.tx.data.ideas.some((i) => i.run && (i.run.status === "running" || i.run.status === "pending"));
  if (!busy && !state.tx.data.ideas.some((i) => i.status === "approved" && !i.run)) return;
  const id = state.tx.id;
  state.tx.poll = setTimeout(async () => {
    if (state.tx.id !== id || !$(".tx-page")) return;
    let fresh;
    try {
      fresh = await api(`/api/transcripts/${id}`);
    } catch {
      schedulePollTx();
      return;
    }
    if (state.tx.id !== id || !$(".tx-page")) return;
    for (const idea of fresh.ideas) {
      const old = state.tx.data.ideas.find((x) => x.id === idea.id);
      if (idea.status === "approved" && JSON.stringify(old?.run) !== JSON.stringify(idea.run)) {
        const li = $(`#idea-${idea.id}`);
        if (li && !li.contains(document.activeElement)) li.outerHTML = ideaCardHTML(fresh, idea);
        Object.assign(old, idea);
      }
    }
    schedulePollTx();
  }, 2000);
}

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
  clearTimeout(state.tx.poll);
  const parts = (location.hash || "#/runs").replace(/^#\//, "").split("/");
  const sec = parts[0] || "runs";
  const main = $("#main");
  const names = { runs: "Runs", transcripts: "Transcripts", history: "Run history", styles: "Styles library", archetypes: "Archetypes", import: "Import and match" };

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
  } else if (sec === "transcripts") {
    const id = parts[1] ? Number(parts[1]) : null;
    clearTimeout(state.tx.poll);
    if (id) {
      try {
        state.tx = { id, data: await api(`/api/transcripts/${id}`), pending: {}, poll: null };
      } catch {
        toast(`Transcript ${id} was not found.`);
        location.hash = "#/transcripts";
        return;
      }
      if (location.hash !== `#/transcripts/${id}`) return; // the route changed while loading
      main.innerHTML = viewTranscript();
      bindTranscript();
      document.title = `${state.tx.data.title} · Edos`;
    } else {
      await loadTranscripts();
      if (location.hash.replace(/\/$/, "") !== "#/transcripts") return;
      main.innerHTML = viewTranscripts();
    }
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
  if (!(sec === "transcripts" && parts[1])) document.title = `${names[sec]} · Edos`;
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
