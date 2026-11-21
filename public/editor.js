const $ = (s) => document.querySelector(s);

const els = {
  list: $("#tpl-list"),
  uploadForm: $("#upload-form"),
  uploadFile: $("#upload-file"),
  uploadSlug: $("#upload-slug"),
  uploadName: $("#upload-name"),
  uploadBtn: $("#upload-btn"),
  uploadError: $("#upload-error"),
  stageTitle: $("#stage-heading"),
  stageEmpty: $("#stage-empty"),
  stageHint: $("#stage-hint"),
  stageActions: $("#stage-actions"),
  roleTabs: $("#role-tabs"),
  canvas: $("#canvas"),
  canvasBg: $("#canvas-bg"),
  props: $("#props"),
  renderStrip: $("#render-strip"),
  btnSave: $("#btn-save"),
  btnRender: $("#btn-render"),
  toast: $("#toast"),
};

const MAX_CANVAS_W = 560;

let templates = [];
let slug = null;
let schema = null;
let role = "first";
let selected = null;
let scale = 1;
let dirty = false;

/* ------------------------------------------------------------------- utils */

async function api(path, options) {
  const res = await fetch(path, options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `${res.status} ${res.statusText}`);
  return body;
}

let toastTimer;
function toast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.classList.toggle("is-error", isError);
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (els.toast.hidden = true), isError ? 6000 : 2600);
}

function esc(v) {
  return String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

function setDirty(value) {
  dirty = value;
  els.btnSave.textContent = value ? "Save •" : "Save";
}

function visibleInRole(def) {
  if (def.type === "auto" || def.applies_to === "all_slides") return true;
  return (
    (def.applies_to === "slide_1_only" && role === "first") ||
    (def.applies_to === "middle_slides" && role === "middle") ||
    (def.applies_to === "last_slide_only" && role === "last")
  );
}

/* --------------------------------------------------------------- templates */

async function loadTemplates(keepSelection = true) {
  templates = await api("/api/templates");
  els.list.innerHTML = templates
    .map(
      (t) => `<li>
        <button type="button" data-slug="${esc(t.slug)}" aria-current="${t.slug === slug}">
          <img src="${t.thumbnail_url || ""}" alt="">
          <span>
            <span class="n">${esc(t.name)}</span><br>
            <span class="m">${t.width}&times;${t.height}</span>
          </span>
          <span class="kind kind--${esc(t.kind)}">${esc(t.kind)}</span>
        </button>
      </li>`,
    )
    .join("");

  if (keepSelection && slug && !templates.some((t) => t.slug === slug)) reset();
}

els.list.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-slug]");
  if (!button) return;
  if (dirty && !confirm("You have unsaved changes. Discard them?")) return;
  void selectTemplate(button.dataset.slug);
});

function reset() {
  slug = null;
  schema = null;
  selected = null;
  setDirty(false);
  els.canvas.hidden = true;
  els.stageEmpty.hidden = false;
  els.roleTabs.hidden = true;
  els.stageActions.hidden = true;
  els.stageHint.hidden = true;
  els.renderStrip.hidden = true;
  els.stageTitle.textContent = "Select a template";
  els.props.innerHTML = `<p class="empty">Select a box.</p>`;
}

async function selectTemplate(next) {
  const data = await api(`/api/templates/${next}/edit`);
  slug = next;
  schema = data.schema;
  selected = null;
  role = "first";
  setDirty(false);

  els.stageTitle.textContent = `${schema.name || slug}  ·  ${schema.width}×${schema.height}`;
  els.renderStrip.hidden = true;
  els.renderStrip.innerHTML = "";

  for (const tab of els.roleTabs.querySelectorAll("button")) {
    tab.classList.toggle("is-active", tab.dataset.role === role);
  }

  if (!data.editable) {
    els.canvas.hidden = true;
    els.stageEmpty.hidden = false;
    els.stageEmpty.textContent =
      "This is an HTML template. Its layout lives in template.html, so it is not editable here.";
    els.roleTabs.hidden = true;
    els.stageActions.hidden = true;
    els.stageHint.hidden = true;
    els.props.innerHTML = `<p class="empty">HTML templates are edited in their own file.</p>`;
    await loadTemplates();
    return;
  }

  els.stageEmpty.hidden = true;
  els.canvas.hidden = false;
  els.roleTabs.hidden = false;
  els.stageActions.hidden = false;
  els.stageHint.hidden = false;

  els.canvasBg.src = data.background_url;
  await new Promise((resolve) => {
    els.canvasBg.onload = resolve;
    els.canvasBg.onerror = resolve;
  });

  layout();
  drawBoxes();
  renderProps();
  await loadTemplates();
}

/* ------------------------------------------------------------------ canvas */

function layout() {
  if (!schema) return;
  const available = els.canvas.parentElement.clientWidth || MAX_CANVAS_W;
  const width = Math.min(available, MAX_CANVAS_W);
  els.canvas.style.width = `${width}px`;
  scale = width / schema.width;
  positionBoxes();
}

function drawBoxes() {
  for (const old of els.canvas.querySelectorAll(".box")) old.remove();

  for (const [name, def] of Object.entries(schema.slots)) {
    if (!def.box) continue;
    const box = document.createElement("div");
    box.className = `box${def.type === "auto" ? " is-auto" : ""}`;
    box.dataset.slot = name;
    box.innerHTML =
      `<span class="box__label">${esc(name)}</span>` +
      ["nw", "ne", "sw", "se"]
        .map((d) => `<span class="box__handle" data-dir="${d}"></span>`)
        .join("");
    els.canvas.appendChild(box);
  }
  positionBoxes();
}

function positionBoxes() {
  for (const box of els.canvas.querySelectorAll(".box")) {
    const def = schema.slots[box.dataset.slot];
    if (!def?.box) continue;
    box.style.left = `${def.box.x * scale}px`;
    box.style.top = `${def.box.y * scale}px`;
    box.style.width = `${def.box.w * scale}px`;
    box.style.height = `${def.box.h * scale}px`;
    box.hidden = !visibleInRole(def);
    box.classList.toggle("is-selected", box.dataset.slot === selected);
  }
}

/* ------------------------------------------------------- drag and resize */

let drag = null;

els.canvas.addEventListener("pointerdown", (event) => {
  const box = event.target.closest(".box");
  if (!box) return;

  selected = box.dataset.slot;
  positionBoxes();
  renderProps();

  const handle = event.target.closest(".box__handle");
  const start = { ...schema.slots[selected].box };

  drag = {
    slot: selected,
    dir: handle ? handle.dataset.dir : null,
    startX: event.clientX,
    startY: event.clientY,
    start,
  };

  box.setPointerCapture(event.pointerId);
  event.preventDefault();
});

els.canvas.addEventListener("pointermove", (event) => {
  if (!drag) return;

  const dx = Math.round((event.clientX - drag.startX) / scale);
  const dy = Math.round((event.clientY - drag.startY) / scale);
  const def = schema.slots[drag.slot];
  const s = drag.start;
  const MIN = 24;

  if (!drag.dir) {
    def.box.x = clamp(s.x + dx, 0, schema.width - s.w);
    def.box.y = clamp(s.y + dy, 0, schema.height - s.h);
  } else {
    let { x, y, w, h } = s;
    if (drag.dir.includes("w")) {
      const nx = clamp(s.x + dx, 0, s.x + s.w - MIN);
      w = s.w + (s.x - nx);
      x = nx;
    }
    if (drag.dir.includes("e")) w = clamp(s.w + dx, MIN, schema.width - s.x);
    if (drag.dir.includes("n")) {
      const ny = clamp(s.y + dy, 0, s.y + s.h - MIN);
      h = s.h + (s.y - ny);
      y = ny;
    }
    if (drag.dir.includes("s")) h = clamp(s.h + dy, MIN, schema.height - s.y);
    def.box = { x, y, w, h };
  }

  setDirty(true);
  positionBoxes();
  syncBoxInputs();
});

function endDrag() {
  drag = null;
}
els.canvas.addEventListener("pointerup", endDrag);
els.canvas.addEventListener("pointercancel", endDrag);

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, Math.round(v)));
}

document.addEventListener("keydown", (event) => {
  if (!selected || !schema) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "")) return;
  const step = event.shiftKey ? 10 : 1;
  const box = schema.slots[selected].box;
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  const move = moves[event.key];
  if (!move) return;

  box.x = clamp(box.x + move[0], 0, schema.width - box.w);
  box.y = clamp(box.y + move[1], 0, schema.height - box.h);
  setDirty(true);
  positionBoxes();
  syncBoxInputs();
  event.preventDefault();
});

/* -------------------------------------------------------------- role tabs */

els.roleTabs.addEventListener("click", (event) => {
  const tab = event.target.closest("button[data-role]");
  if (!tab) return;
  role = tab.dataset.role;
  for (const b of els.roleTabs.querySelectorAll("button")) {
    b.classList.toggle("is-active", b === tab);
  }
  positionBoxes();
});

/* ------------------------------------------------------------- properties */

const SELECTS = {
  applies_to: ["slide_1_only", "middle_slides", "last_slide_only", "all_slides"],
  align: ["left", "center", "right"],
  valign: ["top", "center", "bottom"],
  transform: ["none", "uppercase", "lowercase"],
};

function field(label, inner, full = false) {
  return `<label class="${full ? "full" : ""}"><span class="prop-name">${label}</span>${inner}</label>`;
}

function numberInput(path, value, step = 1) {
  return `<input type="number" step="${step}" data-path="${path}" value="${value ?? ""}">`;
}

function selectInput(path, value, options) {
  return `<select data-path="${path}">${options
    .map((o) => `<option value="${o}"${o === value ? " selected" : ""}>${o}</option>`)
    .join("")}</select>`;
}

function renderProps() {
  if (!schema || !selected) {
    els.props.innerHTML = `<p class="empty">Select a box.</p>`;
    return;
  }

  const def = schema.slots[selected];
  const st = def.style ?? {};
  const isAuto = def.type === "auto";

  els.props.innerHTML = `
    <div class="prop-head">
      <span class="slot-name">${esc(selected)}</span>
      <span class="slot-type">${esc(def.type)}</span>
    </div>

    <div class="prop">
      <div class="prop-grid">
        ${field("X", numberInput("box.x", def.box.x))}
        ${field("Y", numberInput("box.y", def.box.y))}
        ${field("Width", numberInput("box.w", def.box.w))}
        ${field("Height", numberInput("box.h", def.box.h))}

        ${isAuto ? "" : field("Applies to", selectInput("applies_to", def.applies_to, SELECTS.applies_to), true)}
        ${isAuto ? "" : field("Soft char limit", numberInput("soft_char_limit", def.soft_char_limit))}
        ${field("Font size", numberInput("style.size", st.size))}
        ${field("Min size", numberInput("style.minSize", st.minSize))}
        ${field("Weight", numberInput("style.weight", st.weight, 100))}
        ${field("Colour", `<input type="color" data-path="style.color" value="${esc(st.color || "#ffffff")}">`)}
        ${field("Line height", numberInput("style.lineHeight", st.lineHeight, 0.01))}
        ${field("Align", selectInput("style.align", st.align || "left", SELECTS.align))}
        ${field("Vertical", selectInput("style.valign", st.valign || "center", SELECTS.valign))}
        ${field("Letter spacing", numberInput("style.letterSpacing", st.letterSpacing, 0.005))}
        ${field("Transform", selectInput("style.transform", st.transform || "none", SELECTS.transform), true)}

        ${
          isAuto
            ? ""
            : field(
                "Guidance — what this slot is for",
                `<textarea class="guidance" data-path="guidance">${esc(def.guidance || "")}</textarea>`,
                true,
              )
        }
      </div>
    </div>

    <div class="danger">
      <button type="button" class="btn btn--danger" id="btn-delete">Delete this template</button>
    </div>`;
}

function setByPath(target, path, value) {
  const parts = path.split(".");
  let node = target;
  for (const part of parts.slice(0, -1)) {
    node[part] = node[part] ?? {};
    node = node[part];
  }
  node[parts.at(-1)] = value;
}

els.props.addEventListener("input", (event) => {
  const input = event.target.closest("[data-path]");
  if (!input || !selected) return;

  let value = input.value;
  if (input.type === "number") value = value === "" ? undefined : Number(value);
  setByPath(schema.slots[selected], input.dataset.path, value);

  setDirty(true);
  positionBoxes();
});

/** Keeps the x/y/w/h inputs in step while a box is dragged. */
function syncBoxInputs() {
  if (!selected) return;
  const box = schema.slots[selected].box;
  for (const key of ["x", "y", "w", "h"]) {
    const input = els.props.querySelector(`[data-path="box.${key}"]`);
    if (input && document.activeElement !== input) input.value = box[key];
  }
}

els.props.addEventListener("click", async (event) => {
  if (!event.target.closest("#btn-delete")) return;
  if (!confirm(`Delete the template "${slug}"? This removes its folder from disk.`)) return;
  try {
    await api(`/api/templates/${slug}`, { method: "DELETE" });
    toast("Template deleted.");
    reset();
    await loadTemplates(false);
  } catch (err) {
    toast(err.message, true);
  }
});

/* ------------------------------------------------------------ save/render */

els.btnSave.addEventListener("click", async () => {
  if (!schema) return;
  els.btnSave.disabled = true;
  try {
    await api(`/api/templates/${slug}/schema`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ schema }),
    });
    setDirty(false);
    toast("Saved.");
    await loadTemplates();
  } catch (err) {
    toast(err.message, true);
  } finally {
    els.btnSave.disabled = false;
  }
});

els.btnRender.addEventListener("click", async () => {
  if (!schema) return;
  els.btnRender.disabled = true;
  els.btnRender.textContent = "Rendering…";
  try {
    if (dirty) {
      await api(`/api/templates/${slug}/schema`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ schema }),
      });
      setDirty(false);
    }
    const { images } = await api(`/api/templates/${slug}/preview`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ boxes: false }),
    });

    els.renderStrip.hidden = false;
    els.renderStrip.innerHTML = images
      .map(
        (i) => `<figure>
          <img src="${i.url}" alt="${i.role} slide">
          <figcaption class="${i.overflow.length ? "bad" : ""}">
            ${i.role}${i.overflow.length ? ` — overflow: ${esc(i.overflow.join(", "))}` : ""}
          </figcaption>
        </figure>`,
      )
      .join("");
    toast("Rendered with sample copy.");
  } catch (err) {
    toast(err.message, true);
  } finally {
    els.btnRender.disabled = false;
    els.btnRender.textContent = "Render preview";
  }
});

/* ---------------------------------------------------------------- upload */

els.uploadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  els.uploadError.textContent = "";

  const file = els.uploadFile.files?.[0];
  if (!file) return;

  els.uploadBtn.disabled = true;
  els.uploadBtn.textContent = "Reading image…";

  try {
    const image_base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Could not read that file."));
      reader.readAsDataURL(file);
    });

    els.uploadBtn.textContent = "Creating…";
    const created = await api("/api/templates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        slug: els.uploadSlug.value.trim(),
        name: els.uploadName.value.trim(),
        filename: file.name,
        image_base64,
      }),
    });

    els.uploadForm.reset();
    await loadTemplates(false);
    await selectTemplate(created.slug);
    toast(`Created ${created.slug} at ${created.width}×${created.height}.`);
  } catch (err) {
    els.uploadError.textContent = err.message;
  } finally {
    els.uploadBtn.disabled = false;
    els.uploadBtn.textContent = "Create template";
  }
});

/* ------------------------------------------------------------------ init */

window.addEventListener("resize", layout);
window.addEventListener("beforeunload", (event) => {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = "";
});

void loadTemplates();
