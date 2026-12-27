/* ======================================================================
   Styles (#/design/brands). A brand holds its styles. A style is in a
   brand when its schema.json names the brand as "group". The server
   writes that link, so each change here goes through the brand API.

   For now the app shows no brands. A workspace shows one set of details
   (the main brand) and all of its styles. The brands stay in the data,
   because a later workspaces build brings them back.
   ====================================================================== */

const MAX_COLORS = 6;
const MAX_PHOTOS = 8;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const NEW_COLOR = "#3345FF";

export function createBrandsModule(deps) {
  const { api, esc, ic, toast, templates, tones, ratioOf, shapeOf, onUseStyle, onStylesChanged } = deps;

  const ui = {
    brands: [],
    open: null, // the id of the brand in view
    form: null, // the brand form while it is open
    styleDraft: null, // { id, text, busy } while a person changes the writing style of a brand
    photoBusy: false,
  };

  async function load() {
    try {
      ui.brands = (await api("/api/brands")).brands || [];
    } catch (err) {
      ui.brands = [];
      toast(`Couldn't load the brands. ${err.message}`);
    }
  }

  /* ---------- Lookups that My Carousels shares ---------- */

  const byId = (id) => ui.brands.find((b) => b.id === Number(id)) || null;
  /** The brand of a style, or null when the style has no brand. */
  const brandOfStyle = (styleId) => ui.brands.find((b) => b.style_ids.includes(Number(styleId))) || null;
  const stylesOf = (brand) => templates().filter((t) => brand.style_ids.includes(t.id));

  /**
   * The brand whose details the app shows: the brand in view, else the first
   * brand with styles, else the first brand. Null before the first style.
   */
  const main = () => byId(ui.open) || ui.brands.find((b) => stylesOf(b).length) || ui.brands[0] || null;

  /**
   * The name of a style without the name of its brand, such as "Revibe 3D". A new
   * style takes the name "<brand> — <theme>", and a list under the brand needs only the theme.
   */
  function shortName(style) {
    const brand = brandOfStyle(style.id);
    const prefix = brand ? `${brand.name} — ` : "";
    return prefix && style.name.startsWith(prefix) && style.name.length > prefix.length ? style.name.slice(prefix.length) : style.name;
  }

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

  function styleCard(t) {
    const ar = ratioOf(t.width, t.height);
    const previews = (t.previews || []).slice(0, 3);
    const strip = previews.length
      ? previews.map((p) => (p.image_url ? `<img src="${esc(p.image_url)}" alt="" loading="lazy" style="--ar:${ar}">` : `<span class="noimg" style="--ar:${ar}"></span>`)).join("")
      : `<span class="noimg" style="--ar:${ar}">No preview</span>`;
    return `<li class="card style-card">
      <div class="style-prev" aria-hidden="true">${strip}</div>
      <div><h4 title="${esc(t.name)}">${esc(shortName(t))}</h4><p class="style-meta">${esc(shapeOf(t.width, t.height))}</p></div>
      <div class="style-acts">
        <button type="button" class="btn btn-sm" data-use-style="${t.id}">Use</button>
        ${t.kind === "image" ? `<a class="btn btn-sm" href="/editor.html?slug=${encodeURIComponent(t.slug)}">Edit layout</a>` : ""}
      </div>
    </li>`;
  }

  /** The details of the workspace: the name, the handle, the colours, the photos and the writing tone. */
  function detailsHTML(b) {
    const s = b.direction_settings || {};
    const details = [b.handle, b.website, b.brief].filter(Boolean).map(esc).join(" · ");
    const palette = b.palette.length
      ? `<div class="swatches">${b.palette.map((hex) => `<span class="brand-sw" style="background:${esc(hex)}" title="${esc(hex)}"></span>`).join("")}</div>`
      : `<span class="hint">No colours yet.</span>`;
    const mascot = b.mascot_url
      ? `<div class="fact fact-mascot"><img src="${esc(b.mascot_url)}" alt="The mascot of ${esc(b.name)}"><div class="od-stack" style="--od-gap:4px"><p class="label">Mascot</p><span>${esc(s.character_brief || "Your 3D character")}</span></div></div>`
      : "";
    return `<section class="card brand-open" aria-labelledby="br-name">
      <div class="brand-head">${avatar(b, 64)}
        <div class="brand-id"><h2 id="br-name" tabindex="-1">${esc(b.name)}</h2>${details ? `<p>${details}</p>` : ""}</div>
        <button type="button" class="btn" data-br-edit="${b.id}">Edit details</button>
      </div>
      <div class="brand-facts">
        <div class="fact"><p class="label">Palette</p>${palette}</div>
        <div class="fact"><p class="label">Fonts</p><span class="fact-big">${esc(b.font_label || "Set by each style")}</span></div>
        ${mascot}
      </div>
      ${photosHTML(b)}
      ${writingStyleHTML(b)}
    </section>`;
  }

  /** Every style of the workspace, with a tile that adds one. A new style goes to the main brand. */
  function stylesHTML(b) {
    const styles = templates();
    return `<section class="od-stack" style="--od-gap:12px" aria-labelledby="st-h">
      <h2 class="label" id="st-h">Styles · ${styles.length}</h2>
      <ul class="style-grid">${styles.map(styleCard).join("")}
        <li><a class="add-style" href="#/design/new-style${b ? `/${b.id}` : ""}"><span class="plus" aria-hidden="true">+</span><b>Add a style</b></a></li>
      </ul>
    </section>`;
  }

  /** Reusable speaker, founder, or product photos owned by the brand. */
  function photosHTML(b) {
    const photos = b.photos || [];
    const cards = photos
      .map(
        (p) => `<li class="brand-photo-card">
          <div class="brand-photo-thumb"><img src="${esc(p.url)}" alt="${esc(p.label || "Photo")}" loading="lazy"></div>
          <div class="brand-photo-foot">
            <span class="xs muted brand-photo-label" title="${esc(p.label || "Photo")}">${esc(p.label || "Photo")}</span>
            <button type="button" class="iconbtn" data-photo-del="${p.id}" data-brand-id="${b.id}" aria-label="Remove ${esc(p.label || "photo")}">${ic("x")}</button>
          </div>
        </li>`,
      )
      .join("");
    const upload =
      photos.length < MAX_PHOTOS
        ? `<label class="btn btn-sm" style="cursor:pointer">
            <input type="file" id="br-photo-upload" data-brand-id="${b.id}" accept="image/png,image/jpeg,image/webp" hidden ${ui.photoBusy ? "disabled" : ""}>
            ${ui.photoBusy ? `${ic("spin", "ic-spin")} Uploading…` : `${ic("plus")}Add photo`}
          </label>`
        : `<span class="xs muted">Limit of ${MAX_PHOTOS} photos reached.</span>`;
    return `<section class="od-stack brand-photos-sec" style="--od-gap:10px" aria-labelledby="br-photos-h">
      <div class="od-cluster" style="justify-content:space-between;align-items:center">
        <h3 class="label" id="br-photos-h" title="Edos uses them on covers and avatars, in every style">Photos · ${photos.length} / ${MAX_PHOTOS}</h3>
        ${upload}
      </div>
      ${photos.length ? `<ul class="brand-photos">${cards}</ul>` : ""}
    </section>`;
  }

  /** The writing tone and optional extra rules of a brand. */
  function writingStyleHTML(b) {
    const draft = ui.styleDraft && ui.styleDraft.id === b.id ? ui.styleDraft : null;
    const text = draft ? draft.text : b.writing_style;
    const changed = text !== b.writing_style;
    const source = b.writing_style_source ? `Started from ${esc(b.writing_style_source)}.` : "";
    const activeKey = b.tone_key || (b.writing_style.trim() ? "" : tones?.ui.defaultToneId || "plain_simple");
    const presets = tones?.ui.presets || [];
    const custom = tones?.ui.custom || [];
    const cardHTML = (t, isCustom) => {
      const on = activeKey === t.key;
      const sample = t.sampleLine || (t.sample_lines ? t.sample_lines.split("\n").find((l) => l.trim()) : "") || "";
      return `<div class="tone-card${on ? " is-active" : ""}">
        <button type="button" class="tone-card-pick" data-tone-pick="${esc(t.key)}" data-brand-id="${b.id}" aria-pressed="${on}" title="${esc(t.tagline || "")}">
          <div class="tone-card-top">
            <strong>${esc(t.name)}</strong>
            ${isCustom ? `<span class="soon-pill">Custom</span>` : ""}
            ${on ? `<span class="badge" data-tone="info">${ic("check")}Active</span>` : ""}
          </div>
          ${sample ? `<span class="tone-sample">“${esc(sample)}”</span>` : ""}
        </button>
        ${isCustom ? `<button type="button" class="link xs tone-edit-btn" data-tone-edit="${t.id}">Edit</button>` : ""}
      </div>`;
    };
    const tonePicker = tones
      ? `<div class="od-stack" style="--od-gap:10px">
          <div class="od-cluster" style="justify-content:space-between;align-items:center">
            <h3 class="label" id="bws-h">Writing tone</h3>
            <button type="button" class="btn btn-sm" id="bws-new-tone">${ic("plus")}Create custom tone</button>
          </div>
          ${tones.ui.editor ? tones.builderHTML() : ""}
          <div class="tone-grid" role="group" aria-labelledby="bws-h">
            ${presets.map((p) => cardHTML(p, false)).join("")}
            ${custom.map((c) => cardHTML(c, true)).join("")}
          </div>
        </div>`
      : `<h3 class="label" id="bws-h">Writing style</h3><p class="hint" id="bws-help">Edos writes the slides of ${esc(b.name)} in this style.</p>`;

    return `<section class="od-stack brand-style" style="--od-gap:12px" aria-labelledby="bws-h">
      ${tonePicker}
      <details class="disc" ${text.trim() || changed ? "open" : ""}>
        <summary>Extra writing rules${text.trim() ? ` <span class="more-sum">· saved</span>` : ""}</summary>
        <form class="od-stack" id="bws" data-brand="${b.id}" novalidate style="--od-gap:8px;margin-top:8px">
          <textarea class="textarea" id="bws-text" rows="5" maxlength="2000" aria-label="Extra writing rules" aria-describedby="bws-src" placeholder="Do's and don'ts on top of the tone">${esc(text)}</textarea>
          <p class="hint" id="bws-src">${source}</p>
          <div><button class="btn btn-primary btn-sm" type="submit" ${!changed || (draft && draft.busy) ? "disabled" : ""}>Save extra rules</button></div>
        </form>
      </details>
    </section>`;
  }

  function formHTML(f) {
    const colors = f.colors
      .map(
        (hex, i) =>
          `<span class="colorpick"><input type="color" value="${esc(hex)}" data-ci="${i}" aria-label="Colour ${i + 1}"><span class="mono xs">${esc(hex)}</span><button type="button" class="iconbtn" data-cdel="${i}" aria-label="Remove colour ${i + 1}">${ic("x")}</button></span>`,
      )
      .join("");
    return `<form class="card card-pad brand-form" id="bf" novalidate aria-labelledby="bf-h">
      <h2 id="bf-h">Your details</h2>
      <div class="field"><label class="label" for="bf-name">Name</label><input class="input" id="bf-name" maxlength="60" required value="${esc(f.name)}" aria-describedby="bf-err"></div>
      <div class="two-up">
        <div class="field"><label class="label" for="bf-handle">Handle</label><input class="input" id="bf-handle" maxlength="44" placeholder="@morningbread" value="${esc(f.handle)}"></div>
        <div class="field"><label class="label" for="bf-web">Website</label><input class="input" id="bf-web" maxlength="60" placeholder="morningbread.org" value="${esc(f.website)}"></div>
      </div>
      <div class="field"><label class="label" for="bf-brief">What you do, and how you sound</label><textarea class="textarea" id="bf-brief" maxlength="260" rows="2">${esc(f.brief)}</textarea></div>
      <fieldset class="field"><legend class="label">Colours</legend><div class="od-cluster" style="--od-gap:10px">${colors}${
        f.colors.length < MAX_COLORS ? `<button type="button" class="btn btn-sm" id="bf-cadd">${ic("plus")}Add a colour</button>` : ""
      }</div></fieldset>
      <p class="err" id="bf-err" ${f.error ? "" : "hidden"}>${esc(f.error)}</p>
      <div class="brand-form-acts">
        <button class="btn btn-primary" type="submit" ${f.busy ? "disabled" : ""}>Save</button>
        <button class="btn" type="button" id="bf-cancel">Cancel</button>
      </div>
    </form>`;
  }

  function view() {
    const b = main();
    const bar = `<div class="brands-bar"><span></span><a class="btn btn-primary" href="#/design/new-style${b ? `/${b.id}` : ""}">New style</a></div>`;
    if (!b && !templates().length) {
      return `<div class="empty"><h2>No styles yet</h2><a class="btn btn-primary" href="#/design/new-style/direction">Start from a theme</a></div>`;
    }
    return `${bar}<div class="od-stack" style="--od-gap:20px">${ui.form ? formHTML(ui.form) : ""}
      ${b ? detailsHTML(b) : ""}
      ${stylesHTML(b)}
    </div>`;
  }

  /* ---------- Actions ---------- */

  const formFrom = (b) => ({ id: b.id, original: b.name, name: b.name, handle: b.handle, website: b.website, brief: b.brief, colors: [...b.colors], error: "", busy: false });

  /** Sends the details form. It returns the selector of the control that gets focus next. */
  async function saveForm() {
    const f = ui.form;
    try {
      const body = { name: f.name, handle: f.handle, website: f.website, brief: f.brief, colors: f.colors };
      const saved = await api(`/api/brands/${f.id}`, { method: "PUT", json: body });
      await load();
      // A new name changes the group of each style of the brand.
      if (saved.name !== f.original) await onStylesChanged();
      toast("Saved your details.");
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
      toast(saved.writing_style ? "Saved the extra writing rules." : "Removed the extra writing rules.");
    } catch (err) {
      draft.busy = false;
      toast(`Couldn't save the writing style. ${err.message}`);
    }
    return "#bws-text";
  }

  function replaceBrand(saved) {
    const idx = ui.brands.findIndex((x) => x.id === saved.id);
    if (idx >= 0) ui.brands[idx] = saved;
    else ui.brands.push(saved);
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("Could not read file."));
      reader.readAsDataURL(file);
    });
  }

  async function uploadBrandPhoto(brandId, file, paint) {
    if (file.size > MAX_PHOTO_BYTES) {
      toast("Photo is too large. Keep uploads under 5 MB.");
      return;
    }
    ui.photoBusy = true;
    paint(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const label = file.name.replace(/\.[^.]+$/, "").slice(0, 60);
      const saved = await api(`/api/brands/${brandId}/photos`, {
        method: "POST",
        json: { image_data_url: dataUrl, label },
      });
      replaceBrand(saved);
      toast("Added the photo.");
    } catch (err) {
      toast(`Couldn't upload the photo. ${err.message}`);
    } finally {
      ui.photoBusy = false;
      paint(null);
    }
  }

  async function removeBrandPhoto(brandId, assetId, paint) {
    try {
      const saved = await api(`/api/brands/${brandId}/photos/${assetId}`, { method: "DELETE" });
      replaceBrand(saved);
      toast("Removed photo.");
      paint(null);
    } catch (err) {
      toast(`Couldn't remove the photo. ${err.message}`);
    }
  }

  async function setBrandTone(brandId, toneKey, paint) {
    try {
      const saved = await api(`/api/brands/${brandId}/writing-style`, {
        method: "PUT",
        json: { tone_key: toneKey },
      });
      replaceBrand(saved);
      toast(`Edos now writes in the "${saved.tone_name}" tone.`);
      paint(null);
    } catch (err) {
      toast(`Couldn't change tone. ${err.message}`);
    }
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
      const t = e.target;
      if (t.id === "br-photo-upload" && t.files && t.files[0]) {
        const brandId = Number(t.dataset.brandId);
        const file = t.files[0];
        t.value = "";
        await uploadBrandPhoto(brandId, file, paint);
        return;
      }
    };

    root.onclick = (e) => {
      if (e.target.closest("#tf")) return;
      const tonePick = e.target.closest("[data-tone-pick]");
      if (tonePick) {
        setBrandTone(Number(tonePick.dataset.brandId), tonePick.dataset.tonePick, paint);
        return;
      }
      if (e.target.closest("#bws-new-tone") && tones) {
        tones.openNew();
        paint("#tf-name");
        return;
      }
      const toneEdit = e.target.closest("[data-tone-edit]");
      if (toneEdit && tones) {
        tones.openEdit(Number(toneEdit.dataset.toneEdit));
        paint("#tf-name");
        return;
      }
      const photoDel = e.target.closest("[data-photo-del]");
      if (photoDel) {
        removeBrandPhoto(Number(photoDel.dataset.brandId), Number(photoDel.dataset.photoDel), paint);
        return;
      }
      const use = e.target.closest("[data-use-style]");
      if (use) {
        onUseStyle(Number(use.dataset.useStyle));
        return;
      }
      const edit = e.target.closest("[data-br-edit]");
      if (edit) {
        ui.form = formFrom(byId(edit.dataset.brEdit));
        return paint("#bf-name");
      }
      if (e.target.closest("#bf-cancel")) {
        ui.form = null;
        return paint("[data-br-edit]");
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

    if (tones && tones.ui.editor) {
      const openBrand = main();
      tones.bindBuilder(rerender, {
        onSaved: async (savedTone) => {
          if (openBrand) {
            const updated = await api(`/api/brands/${openBrand.id}/writing-style`, {
              method: "PUT",
              json: { tone_key: savedTone.key },
            });
            replaceBrand(updated);
          }
        },
        onDeleted: async () => {
          await load();
        },
      });
    }

    const form = document.getElementById("bf");
    if (form) {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const f = ui.form;
        if (!f.name.trim()) {
          f.error = "Enter a name.";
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

  return { ui, load, byId, main, shortName, view, bind };
}
