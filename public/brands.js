/* ======================================================================
   Brands (#/design/brands). A brand holds its styles. A style is in a
   brand when its schema.json names the brand as "group". The server
   writes that link, so each change here goes through the brand API.
   ====================================================================== */

const MAX_COLORS = 6;
const NEW_COLOR = "#3345FF";

export function createBrandsModule(deps) {
  const { api, esc, ic, plural, toast, confirmDlg, templates, isTyped, ratioOf, onUseStyle, onStylesChanged } = deps;

  const ui = {
    brands: [],
    open: null, // the id of the brand in view
    form: null, // the brand form while it is open
    styleDraft: null, // { id, text, busy } while a person changes the writing style of a brand
  };

  async function load() {
    try {
      ui.brands = (await api("/api/brands")).brands || [];
    } catch (err) {
      ui.brands = [];
      toast(`Couldn't load the brands. ${err.message}`);
    }
  }

  /* ---------- Lookups that Create and the Library share ---------- */

  const byId = (id) => ui.brands.find((b) => b.id === Number(id)) || null;
  /** The brand of a style, or null when the style has no brand. */
  const brandOfStyle = (styleId) => ui.brands.find((b) => b.style_ids.includes(Number(styleId))) || null;
  /** The key of a brand in a picker: its id, or "none" for the styles with no brand. */
  const keyOfStyle = (styleId) => brandOfStyle(styleId)?.id ?? "none";
  const sameKey = (a, b) => String(a) === String(b);
  const unbranded = () => templates().filter((t) => !brandOfStyle(t.id));

  function stylesFor(key) {
    if (sameKey(key, "none")) return unbranded();
    const brand = byId(key);
    return brand ? templates().filter((t) => brand.style_ids.includes(t.id)) : [];
  }

  /** The choices of a brand picker. "No brand" is there only when a style has no brand. */
  function choices() {
    const list = ui.brands.map((b) => ({ key: b.id, label: b.name, brand: b }));
    if (unbranded().length) list.push({ key: "none", label: "No brand", brand: null });
    return list;
  }

  const meta = (brand, key) => [brand && brand.handle, plural(stylesFor(key).length, "style")].filter(Boolean).join(" · ");

  /* ---------- Avatar ---------- */

  function initials(name) {
    const words = name.trim().split(/\s+/).filter(Boolean);
    const two = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 2);
    return two.toUpperCase();
  }

  /** Dark or light text for a ground: the one with the higher WCAG contrast. */
  function inkOn(hex) {
    const n = parseInt(hex.slice(1), 16);
    const lin = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const luminance = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return luminance > 0.179 ? "#0E1116" : "#FFFFFF";
  }

  /** The logo of the brand, or its initials on its first colour. The name always shows next to it. */
  function avatar(brand, size) {
    const box = `--av:${size}px`;
    if (!brand) return `<span class="avatar avatar-none" style="${box}" aria-hidden="true"></span>`;
    if (brand.logo) return `<img class="avatar" style="${box}" src="${esc(brand.logo)}" alt="">`;
    const ground = /^#[0-9A-F]{6}$/i.test(brand.palette[0] || "") ? brand.palette[0] : null;
    const paint = ground ? `;background:${ground};color:${inkOn(ground)}` : "";
    return `<span class="avatar" style="${box}${paint}" aria-hidden="true">${esc(initials(brand.name))}</span>`;
  }

  /* ---------- The Brands screen ---------- */

  function styleCard(t, brandKey) {
    const ar = ratioOf(t.width, t.height);
    const previews = (t.previews || []).slice(0, 3);
    const strip = previews.length
      ? previews.map((p) => (p.image_url ? `<img src="${esc(p.image_url)}" alt="" loading="lazy" style="--ar:${ar}">` : `<span class="noimg" style="--ar:${ar}"></span>`)).join("")
      : `<span class="noimg" style="--ar:${ar}">No preview</span>`;
    const moveTo = [...ui.brands.map((b) => [b.id, b.name]), ["none", "No brand"]]
      .map(([k, n]) => `<option value="${k}" ${sameKey(k, brandKey) ? "selected" : ""}>${esc(n)}</option>`)
      .join("");
    const facts = `${t.width}×${t.height} · ${isTyped(t) ? plural(t.slide_types.length, "slide type") : "cover, middle and last"}`;
    return `<li class="card style-card">
      <div class="style-prev" aria-hidden="true">${strip}</div>
      <div><h4>${esc(t.name)}</h4><p class="style-meta">${esc(facts)}</p>${t.description ? `<p class="style-desc">${esc(t.description)}</p>` : ""}</div>
      <div class="style-acts">
        <button type="button" class="btn btn-sm" data-use-style="${t.id}">Use</button>
        ${t.kind === "image" ? `<a class="btn btn-sm" href="/editor.html?slug=${encodeURIComponent(t.slug)}">Edit layout</a>` : ""}
        <label class="style-move"><span class="label">Brand</span><span class="sr-only"> of ${esc(t.name)}</span><select class="select" data-move="${esc(t.slug)}">${moveTo}</select></label>
      </div>
    </li>`;
  }

  function openBrandHTML(b) {
    const styles = stylesFor(b.id);
    const s = b.direction_settings || {};
    const details = [b.handle, b.website, b.brief].filter(Boolean).map(esc).join(" · ");
    const palette = b.palette.length
      ? `<div class="swatches">${b.palette.map((hex) => `<span class="brand-sw" style="background:${esc(hex)}" title="${esc(hex)}"></span>`).join("")}</div>`
      : `<span class="hint">No colours yet.</span>`;
    const typeNote = b.direction_name ? `<span class="hint">From the ${esc(b.direction_name)} theme${s.rounded_corners ? " · rounded corners" : ""}</span>` : "";
    const mascot = b.mascot_url
      ? `<div class="fact fact-mascot"><img src="${esc(b.mascot_url)}" alt="The mascot of ${esc(b.name)}"><div class="od-stack" style="--od-gap:4px"><p class="label">Mascot</p><span>${esc(s.character_brief || "Your 3D character")}</span></div></div>`
      : "";
    return `<section class="card brand-open" aria-labelledby="br-name">
      <div class="brand-head">${avatar(b, 64)}
        <div class="brand-id"><h2 id="br-name" tabindex="-1">${esc(b.name)}</h2><p>${details || "No handle, website or brief yet."}</p></div>
        <button type="button" class="btn" data-br-edit="${b.id}">Edit brand</button>
      </div>
      <div class="brand-facts">
        <div class="fact"><p class="label">Palette</p>${palette}</div>
        <div class="fact"><p class="label">Fonts</p><span class="fact-big">${esc(b.font_label || "Set by each style")}</span>${typeNote}</div>
        ${mascot}
      </div>
      ${writingStyleHTML(b)}
      <div class="od-stack" style="--od-gap:12px">
        <h3 class="label">Styles · ${styles.length}</h3>
        <ul class="style-grid">${styles.map((t) => styleCard(t, b.id)).join("")}
          <li><a class="add-style" href="#/design/new-style/${b.id}"><span class="plus" aria-hidden="true">+</span><b>Add a style to ${esc(b.name)}</b><span class="hint">From a theme, your existing slides, or a background image</span></a></li>
        </ul>
      </div>
    </section>`;
  }

  /** The writing style of a brand. The slide writer follows it. A person can save it from a Research report or type it. */
  function writingStyleHTML(b) {
    const draft = ui.styleDraft && ui.styleDraft.id === b.id ? ui.styleDraft : null;
    const text = draft ? draft.text : b.writing_style;
    const changed = text !== b.writing_style;
    const source = b.writing_style_source ? `Started from ${esc(b.writing_style_source)}.` : "";
    return `<form class="od-stack brand-style" id="bws" data-brand="${b.id}" novalidate aria-labelledby="bws-h" style="--od-gap:8px">
        <h3 class="label" id="bws-h">Writing style</h3>
        <p class="hint" id="bws-help">Edos writes the slides of ${esc(b.name)} in this style. Save a style from a Research report, or type one here. Leave it empty for no style.</p>
        <textarea class="textarea" id="bws-text" rows="7" maxlength="2000" aria-labelledby="bws-h" aria-describedby="bws-help bws-src">${esc(text)}</textarea>
        <p class="hint" id="bws-src">${source}</p>
        <div><button class="btn btn-primary" type="submit" ${!changed || (draft && draft.busy) ? "disabled" : ""}>Save the writing style</button></div>
      </form>`;
  }

  function brandRow(b) {
    return `<li class="card brand-row">${avatar(b, 44)}<div class="brand-id"><b>${esc(b.name)}</b><span>${esc(meta(b, b.id))}</span></div><button type="button" class="btn" data-br-open="${b.id}">Open</button></li>`;
  }

  function formHTML(f) {
    const colors = f.colors
      .map(
        (hex, i) =>
          `<span class="colorpick"><input type="color" value="${esc(hex)}" data-ci="${i}" aria-label="Colour ${i + 1}"><span class="mono xs">${esc(hex)}</span><button type="button" class="iconbtn" data-cdel="${i}" aria-label="Remove colour ${i + 1}">${ic("x")}</button></span>`,
      )
      .join("");
    return `<form class="card card-pad brand-form" id="bf" novalidate aria-labelledby="bf-h">
      <h2 id="bf-h">${f.id ? `Edit ${esc(f.original)}` : "New brand"}</h2>
      <div class="field"><label class="label" for="bf-name">Name</label><input class="input" id="bf-name" maxlength="60" required value="${esc(f.name)}" aria-describedby="bf-err"></div>
      <div class="two-up">
        <div class="field"><label class="label" for="bf-handle">Handle</label><input class="input" id="bf-handle" maxlength="44" placeholder="@morningbread" value="${esc(f.handle)}"></div>
        <div class="field"><label class="label" for="bf-web">Website</label><input class="input" id="bf-web" maxlength="60" placeholder="morningbread.org" value="${esc(f.website)}"></div>
      </div>
      <div class="field"><label class="label" for="bf-brief">What the brand does, and how it sounds</label><textarea class="textarea" id="bf-brief" maxlength="260" rows="2">${esc(f.brief)}</textarea></div>
      <fieldset class="field"><legend class="label">Colours</legend><div class="od-cluster" style="--od-gap:10px">${colors}${
        f.colors.length < MAX_COLORS ? `<button type="button" class="btn btn-sm" id="bf-cadd">${ic("plus")}Add a colour</button>` : ""
      }</div></fieldset>
      <p class="err" id="bf-err" ${f.error ? "" : "hidden"}>${esc(f.error)}</p>
      <div class="brand-form-acts">
        <button class="btn btn-primary" type="submit" ${f.busy ? "disabled" : ""}>${f.id ? "Save the brand" : "Create the brand"}</button>
        <button class="btn" type="button" id="bf-cancel">Cancel</button>
        ${f.id ? `<button class="btn btn-danger" type="button" id="bf-del">${ic("trash")}Delete the brand</button>` : ""}
      </div>
    </form>`;
  }

  function view() {
    const loose = unbranded();
    const open = byId(ui.open) || ui.brands.find((b) => stylesFor(b.id).length) || ui.brands[0] || null;
    const bar = `<div class="brands-bar"><p class="muted">Each brand has its own styles. Pick a brand when you make carousels.</p>
      <div class="od-cluster"><button type="button" class="btn" id="br-new">${ic("plus")}New brand</button><a class="btn btn-primary" href="#/design/new-style">New style</a></div></div>`;
    const form = ui.form ? formHTML(ui.form) : "";
    if (!ui.brands.length && !loose.length) {
      return `${bar}${form}<div class="empty"><h2>No brands yet</h2><p>Start with a theme, such as Revibe. It makes your first brand and its styles.</p><a class="btn btn-primary" href="#/design/new-style/direction">Start from a theme</a></div>`;
    }
    const others = ui.brands.filter((b) => b !== open);
    return `${bar}<div class="od-stack" style="--od-gap:20px">${form}
      ${open ? openBrandHTML(open) : ""}
      ${others.length ? `<section class="od-stack" style="--od-gap:10px" aria-labelledby="br-others"><h2 class="label" id="br-others">Other brands</h2><ul class="brand-rows">${others.map(brandRow).join("")}</ul></section>` : ""}
      ${loose.length ? `<section class="od-stack" style="--od-gap:12px" aria-labelledby="br-loose"><h2 class="label" id="br-loose">Styles with no brand · ${loose.length}</h2><ul class="style-grid">${loose.map((t) => styleCard(t, "none")).join("")}</ul></section>` : ""}
    </div>`;
  }

  /* ---------- Actions ---------- */

  const blankForm = () => ({ id: null, original: "", name: "", handle: "", website: "", brief: "", colors: [], error: "", busy: false });
  const formFrom = (b) => ({ ...blankForm(), id: b.id, original: b.name, name: b.name, handle: b.handle, website: b.website, brief: b.brief, colors: [...b.colors] });

  async function moveStyle(slug, key) {
    const style = templates().find((t) => t.slug === slug);
    try {
      const out = await api(`/api/brands/styles/${encodeURIComponent(slug)}`, { method: "PUT", json: { brand_id: sameKey(key, "none") ? null : Number(key) } });
      ui.brands = out.brands;
      await onStylesChanged();
      toast(sameKey(key, "none") ? `${style ? style.name : slug} has no brand now.` : `Moved ${style ? style.name : slug} to ${byId(key).name}.`);
    } catch (err) {
      toast(`Couldn't move the style. ${err.message}`);
    }
  }

  /** Sends the brand form. It returns the selector of the control that gets focus next. */
  async function saveForm() {
    const f = ui.form;
    try {
      const body = { name: f.name, handle: f.handle, website: f.website, brief: f.brief, colors: f.colors };
      const saved = await api(f.id ? `/api/brands/${f.id}` : "/api/brands", { method: f.id ? "PUT" : "POST", json: body });
      await load();
      // A new name changes the group of each style of the brand.
      if (f.id && saved.name !== f.original) await onStylesChanged();
      toast(f.id ? `Saved ${saved.name}.` : `Created ${saved.name}.`);
      ui.open = saved.id;
      ui.form = null;
      return "#br-name";
    } catch (err) {
      f.busy = false;
      f.error = err.message;
      return "#bf-name";
    }
  }

  /** Keeps what a person types in the writing style, and turns the save button on when the text changed. */
  function styleTyped(text) {
    const form = document.getElementById("bws");
    const id = Number(form.dataset.brand);
    ui.styleDraft = { id, text, busy: false };
    form.querySelector("button[type=submit]").disabled = text === (byId(id)?.writing_style ?? "");
  }

  /** Sends the writing style of the open brand. It returns the selector of the control that gets focus next. */
  async function saveWritingStyle() {
    const draft = ui.styleDraft;
    try {
      const saved = await api(`/api/brands/${draft.id}/writing-style`, { method: "PUT", json: { writing_style: draft.text } });
      await load();
      ui.styleDraft = null;
      toast(saved.writing_style ? `Saved the writing style of ${saved.name}.` : `${saved.name} has no writing style now.`);
    } catch (err) {
      draft.busy = false;
      toast(`Couldn't save the writing style. ${err.message}`);
    }
    return "#bws-text";
  }

  function bind(rerender) {
    const root = document.getElementById("main");
    if (!root) return;
    const paint = (focusSel) => {
      rerender();
      if (focusSel) document.querySelector(focusSel)?.focus();
    };

    root.oninput = (e) => {
      const f = ui.form;
      const t = e.target;
      if (t.id === "bws-text") {
        styleTyped(t.value);
        return;
      }
      if (!f) return;
      if (t.dataset.ci !== undefined) {
        f.colors[Number(t.dataset.ci)] = t.value.toUpperCase();
        const label = t.nextElementSibling;
        if (label) label.textContent = f.colors[Number(t.dataset.ci)];
      } else if (t.id === "bf-name") f.name = t.value;
      else if (t.id === "bf-handle") f.handle = t.value;
      else if (t.id === "bf-web") f.website = t.value;
      else if (t.id === "bf-brief") f.brief = t.value;
    };

    root.onchange = async (e) => {
      const sel = e.target.closest("[data-move]");
      if (!sel) return;
      const slug = sel.dataset.move;
      await moveStyle(slug, sel.value);
      paint(`[data-move="${CSS.escape(slug)}"]`);
    };

    root.onclick = (e) => {
      const use = e.target.closest("[data-use-style]");
      if (use) {
        onUseStyle(Number(use.dataset.useStyle));
        return;
      }
      const openBtn = e.target.closest("[data-br-open]");
      if (openBtn) {
        ui.open = Number(openBtn.dataset.brOpen);
        ui.form = null;
        paint("#br-name");
        document.getElementById("br-name")?.scrollIntoView({ block: "center" });
        return;
      }
      const edit = e.target.closest("[data-br-edit]");
      if (edit) {
        ui.form = formFrom(byId(edit.dataset.brEdit));
        return paint("#bf-name");
      }
      if (e.target.closest("#br-new")) {
        ui.form = blankForm();
        return paint("#bf-name");
      }
      if (e.target.closest("#bf-cancel")) {
        ui.form = null;
        return paint("#br-new");
      }
      if (e.target.closest("#bf-cadd")) {
        ui.form.colors.push(NEW_COLOR);
        return paint(`[data-ci="${ui.form.colors.length - 1}"]`);
      }
      const del = e.target.closest("[data-cdel]");
      if (del) {
        ui.form.colors.splice(Number(del.dataset.cdel), 1);
        return paint(ui.form.colors.length < MAX_COLORS ? "#bf-cadd" : null);
      }
      if (e.target.closest("#bf-del")) {
        const f = ui.form;
        confirmDlg(`Delete ${f.original}?`, "Its styles stay, without a brand.", "Delete the brand", async () => {
          try {
            await api(`/api/brands/${f.id}`, { method: "DELETE" });
            await load();
            await onStylesChanged();
            ui.form = null;
            ui.open = null;
            toast(`Deleted ${f.original}.`);
            paint("#br-new");
          } catch (err) {
            toast(`Couldn't delete the brand. ${err.message}`);
          }
        });
      }
    };

    const styleForm = document.getElementById("bws");
    if (styleForm) {
      styleForm.onsubmit = async (e) => {
        e.preventDefault();
        if (!ui.styleDraft) return;
        ui.styleDraft.busy = true;
        paint(null);
        paint(await saveWritingStyle());
      };
    }

    const form = document.getElementById("bf");
    if (form) {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const f = ui.form;
        if (!f.name.trim()) {
          f.error = "Enter a name for the brand.";
          paint("#bf-name");
          return;
        }
        f.error = "";
        f.busy = true;
        paint(null);
        paint(await saveForm());
      };
    }
  }

  return { ui, load, byId, brandOfStyle, keyOfStyle, sameKey, stylesFor, choices, meta, avatar, view, bind };
}
