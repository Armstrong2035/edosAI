const $ = (sel) => document.querySelector(sel);

const els = {
  form: $("#run-form"),
  inputText: $("#input-text"),
  charCount: $("#char-count"),
  templateList: $("#template-list"),
  variants: $("#variants"),
  jobEstimate: $("#job-estimate"),
  submit: $("#submit"),
  formError: $("#form-error"),
  runList: $("#run-list"),
  results: $("#results"),
  statusChips: $("#status-chips"),
  lightbox: $("#lightbox"),
  lightboxImg: $("#lightbox-img"),
  lightboxClose: $("#lightbox-close"),
};

let templates = [];
let activeRunId = null;
let pollTimer = null;

const TERMINAL = new Set(["complete", "failed"]);

async function api(path, options) {
  const res = await fetch(path, options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `${res.status} ${res.statusText}`);
  return body;
}

/* --------------------------------------------------------------- startup */

async function loadHealth() {
  try {
    const health = await api("/api/health");
    els.statusChips.innerHTML = `
      <span class="chip">content <strong>${health.contentSource}</strong></span>
      <span class="chip">vision <strong>${health.visionCheck}</strong></span>
      <span class="chip">workers <strong>${health.jobConcurrency}</strong></span>`;
  } catch {
    els.statusChips.innerHTML = `<span class="chip">server unreachable</span>`;
  }
}

async function loadTemplates() {
  templates = await api("/api/templates");

  els.templateList.innerHTML = templates
    .map((t) => {
      const thumb = t.thumbnail_url
        ? `<img src="${t.thumbnail_url}" alt="">`
        : `<img alt="" style="visibility:hidden">`;
      return `
        <label class="template-option">
          <input type="checkbox" name="template" value="${t.id}" checked>
          ${thumb}
          <span>
            <span class="template-option__name">${escapeHtml(t.name)}</span><br>
            <span class="template-option__meta">
              ${t.width}&times;${t.height} &middot; ${t.min_slides}&ndash;${t.max_slides} slides
            </span>
          </span>
        </label>`;
    })
    .join("");

  els.templateList.addEventListener("change", updateEstimate);
  updateEstimate();
}

async function loadRuns() {
  const runs = await api("/api/runs");
  els.runList.innerHTML = runs.length
    ? runs
        .map(
          (r) => `
      <li>
        <button type="button" data-run="${r.id}">
          <span class="run-meta">
            <span>Run ${r.id} &middot; ${r.status}</span>
            <span>${r.counts.passed}/${r.counts.total} passed</span>
          </span>
          <span class="run-excerpt">${escapeHtml(r.excerpt)}</span>
        </button>
      </li>`,
        )
        .join("")
    : `<li class="run-excerpt" style="color:var(--muted)">No runs yet.</li>`;
}

/* ------------------------------------------------------------------ form */

function selectedTemplateIds() {
  return [...els.templateList.querySelectorAll("input:checked")].map((i) => Number(i.value));
}

function updateEstimate() {
  const count = selectedTemplateIds().length;
  const variants = Number(els.variants.value) || 0;
  const jobs = count * variants;
  els.jobEstimate.textContent = jobs
    ? `${count} template${count === 1 ? "" : "s"} × ${variants} variant${variants === 1 ? "" : "s"} = ${jobs} job${jobs === 1 ? "" : "s"}`
    : "Select at least one template.";
}

els.inputText.addEventListener("input", () => {
  els.charCount.textContent = els.inputText.value.trim().length;
});
els.variants.addEventListener("input", updateEstimate);

els.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  els.formError.textContent = "";
  els.submit.disabled = true;

  try {
    const { id } = await api("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        input_text: els.inputText.value,
        template_ids: selectedTemplateIds(),
        variants_per_template: Number(els.variants.value),
      }),
    });
    watchRun(id);
    await loadRuns();
  } catch (err) {
    els.formError.textContent = err.message;
  } finally {
    els.submit.disabled = false;
  }
});

els.runList.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-run]");
  if (button) watchRun(Number(button.dataset.run));
});

/* --------------------------------------------------------------- results */

function watchRun(runId) {
  activeRunId = runId;
  clearTimeout(pollTimer);
  void pollRun();
}

async function pollRun() {
  if (activeRunId === null) return;

  try {
    const run = await api(`/api/runs/${activeRunId}`);
    renderRun(run);

    if (!TERMINAL.has(run.status)) {
      pollTimer = setTimeout(pollRun, 1500);
    } else {
      await loadRuns();
    }
  } catch (err) {
    els.results.innerHTML = `<p class="empty">${escapeHtml(err.message)}</p>`;
  }
}

function renderRun(run) {
  const all = run.groups.flatMap((g) => g.variants);
  const passed = all.filter((v) => v.status === "passed").length;
  const failed = all.filter((v) => v.status === "failed_validation").length;
  const working = all.length - passed - failed;

  els.results.innerHTML = `
    <div class="results-head">
      <h2>Run ${run.id}</h2>
      <span class="sub">
        ${run.status} &middot; ${passed} passed &middot; ${failed} failed
        ${working ? `&middot; ${working} in progress` : ""}
      </span>
    </div>
    ${run.groups.map(renderGroup).join("")}`;
}

function renderGroup(group) {
  return `
    <section class="group">
      <div class="group__head">
        <h3>${escapeHtml(group.template_name)}</h3>
        <span class="dims">${group.width}&times;${group.height}</span>
      </div>
      <div class="variant-grid">
        ${group.variants.map(renderVariant).join("")}
      </div>
    </section>`;
}

function renderVariant(v) {
  const slides = v.slides.filter((s) => s.image_url);

  const strip = slides.length
    ? slides
        .map(
          (s) =>
            `<img src="${s.image_url}" alt="Slide ${s.slide_index}" loading="lazy" data-full="${s.image_url}">`,
        )
        .join("")
    : `<div class="placeholder">${v.status === "failed_validation" ? "no render" : "rendering…"}</div>`;

  const visionNotes = (v.vision_checks || [])
    .filter((c) => c.verdict !== "pass")
    .map(
      (c) =>
        `<li>slide ${c.slide_index}: ${escapeHtml(c.issues.join(", ") || "flagged")}${
          c.note ? ` — ${escapeHtml(c.note)}` : ""
        }</li>`,
    )
    .join("");

  return `
    <article class="variant ${v.status === "failed_validation" ? "variant--failed" : ""}">
      <div class="variant__head">
        <span class="variant__title">Variant ${v.variant_index + 1}</span>
        <span class="badge badge--${v.status}">${v.status.replace("_", " ")}</span>
      </div>

      <div class="slide-strip">${strip}</div>

      <div class="variant__foot">
        <span class="dims" style="font-size:12px;color:var(--muted)">
          ${v.slide_count ? `${v.slide_count} slides` : "—"}
        </span>
        ${
          v.zip_url
            ? `<a class="btn btn--small" href="${v.zip_url}">Download .zip</a>`
            : `<span class="dims" style="font-size:12px;color:var(--muted)">no zip</span>`
        }
      </div>

      ${v.error ? `<p class="variant__error">${escapeHtml(v.error)}</p>` : ""}
      ${visionNotes ? `<ul class="vision-notes">${visionNotes}</ul>` : ""}
    </article>`;
}

/* -------------------------------------------------------------- lightbox */

els.results.addEventListener("click", (event) => {
  const img = event.target.closest("img[data-full]");
  if (!img) return;
  els.lightboxImg.src = img.dataset.full;
  els.lightboxImg.alt = img.alt;
  els.lightbox.hidden = false;
});

function closeLightbox() {
  els.lightbox.hidden = true;
  els.lightboxImg.src = "";
}

els.lightboxClose.addEventListener("click", closeLightbox);
els.lightbox.addEventListener("click", (e) => {
  if (e.target === els.lightbox) closeLightbox();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeLightbox();
});

/* ------------------------------------------------------------------ util */

function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

void loadHealth();
void loadTemplates();
void loadRuns();
