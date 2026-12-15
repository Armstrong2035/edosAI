/* ======================================================================
   Design Directions & Brand Onboarding: step 2 of New style when the
   person starts from a direction (#/design/new-style/<brand id>/direction).
   Compiles a Brand Brief + Design Direction (such as Revibe) into one or
   several ready-to-run Edos templates with WCAG-verified grounds and 3D
   studio cutout slots.
   ====================================================================== */

export function createDirectionsModule(deps) {
  const { api, esc, ic, plural, toast, onTemplatesCreated } = deps;

  const blankForm = () => ({
    brandId: null, // the brand that gets the new styles, or null for a new brand
    directionId: "revibe",
    brandName: "",
    brandBrief: "",
    handle: "",
    website: "",
    palettePresetId: "lagos_flyer",
    useCustomColors: false,
    customColors: ["#F5B700", "#D7261E", "#0B7A5C", "#163B88", "#5B2A9D"],
    fontPairingId: "archivo_radio",
    roundedCorners: false,
    logoDataUri: null,
    logoName: "",
    visualMode: "3d_object",
    characterBrief: "",
    characterSheetDataUrl: null,
    characterSheetMocked: false,
    sheetBusy: false,
    editions: { "3d_flyer": true, bold_type: true },
    busy: false,
    error: "",
  });

  const ui = {
    loaded: false,
    directions: [],
    imagesMode: "mock",
    form: blankForm(),
    created: null,
  };

  /** The image of a stored file as a data URL, so that the form can send it back. */
  async function dataUrlOf(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const blob = await res.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  /**
   * Starts the form for a brand: its details and its last direction choices
   * carry over. Null starts a blank form for a new brand. The form keeps its
   * state while the brand stays the same.
   */
  async function useBrand(brand) {
    const id = brand ? brand.id : null;
    if (ui.form.brandId === id) return;
    const f = blankForm();
    ui.created = null;
    ui.form = f;
    if (!brand) return;
    const s = brand.direction_settings || {};
    Object.assign(f, {
      brandId: brand.id,
      brandName: brand.name,
      brandBrief: brand.brief,
      handle: brand.handle,
      website: brand.website,
      logoDataUri: brand.logo,
      logoName: brand.logo ? "Brand logo" : "",
      roundedCorners: Boolean(s.rounded_corners),
      characterBrief: s.character_brief || "",
    });
    if (brand.colors.length) {
      f.useCustomColors = true;
      f.customColors = [...brand.colors];
    }
    if (s.palette_preset_id) f.palettePresetId = s.palette_preset_id;
    if (s.font_pairing_id) f.fontPairingId = s.font_pairing_id;
    if (s.visual_mode) f.visualMode = s.visual_mode;
    if (brand.mascot_url) {
      try {
        f.characterSheetDataUrl = await dataUrlOf(brand.mascot_url);
      } catch (err) {
        toast(`Couldn't load the mascot of ${brand.name}. Make a new one in step 3. ${err.message}`);
      }
    }
  }

  async function load() {
    const res = await api("/api/directions").catch(() => ({ directions: [], imagesMode: "mock" }));
    ui.directions = res.directions || [];
    ui.imagesMode = res.imagesMode || "mock";
    ui.loaded = true;
    const cur = currentDirection();
    if (cur) {
      ui.form.directionId = cur.id;
      if (!cur.palettePresets.some((p) => p.id === ui.form.palettePresetId) && cur.palettePresets[0]) {
        ui.form.palettePresetId = cur.palettePresets[0].id;
      }
      if (!cur.fontPairings.some((f) => f.id === ui.form.fontPairingId) && cur.fontPairings[0]) {
        ui.form.fontPairingId = cur.fontPairings[0].id;
      }
    }
  }

  function currentDirection() {
    return ui.directions.find((d) => d.id === ui.form.directionId) || ui.directions[0] || null;
  }

  function modeNote() {
    if (ui.imagesMode === "mock") {
      return `<p class="note" data-tone="warn">${ic("alert")}<span><strong>Sample images.</strong> The 3D images are placeholders until <code>OPENAI_API_KEY</code> is set on the server. You can still upload your own PNGs on any slide.</span></p>`;
    }
    return "";
  }

  function view() {
    const dir = currentDirection();
    if (!dir) {
      return `<div class="empty"><h2>No themes found</h2><p>Restart the server to load the built-in themes.</p></div>`;
    }
    const f = ui.form;
    const preset = dir.palettePresets.find((p) => p.id === f.palettePresetId) || dir.palettePresets[0];

    return `<div class="dir-wrap">
      <section class="dir-hero">
        <div class="od-stack" style="--od-gap:8px">
          <div class="od-cluster" style="--od-gap:10px">
            <span class="sect-label" style="margin:0">Theme</span>
            <span class="badge" data-tone="info">${ic("check")}Built-in</span>
          </div>
          <h2>${esc(dir.name)}</h2>
          <p class="muted" style="max-width:68ch">${esc(dir.description)}</p>
          <ul class="dir-rules">
            ${dir.rulesSummary.map((r) => `<li>${ic("check")}<span>${esc(r)}</span></li>`).join("")}
          </ul>
          ${modeNote()}
        </div>
      </section>

      ${
        ui.created
          ? `<section class="dir-done" role="status" aria-live="polite">
              <div class="od-cluster" style="justify-content:space-between;--od-gap:12px">
                <div>
                  <span class="badge" data-tone="ok">${ic("check")}Brand styles ready</span>
                  <h3 style="margin-top:4px">Made ${plural(ui.created.templates.length, "style")} for ${esc(ui.created.brand_name)}</h3>
                </div>
                <div class="od-cluster" style="--od-gap:10px">
                  <button type="button" class="btn btn-primary" id="dir-use-all">Use ${ui.created.templates.length > 1 ? "these styles" : "this style"}</button>
                  <a class="btn" href="#/design/brands/${ui.created.brand_id}">See the brand</a>
                </div>
              </div>
              <ul class="dir-created-list">
                ${ui.created.templates
                  .map(
                    (t) =>
                      `<li><strong>${esc(t.name)}</strong></li>`,
                  )
                  .join("")}
              </ul>
            </section>`
          : ""
      }

      <form class="dir-form" id="dir-form" novalidate>
        <div class="dir-grid">
          <div class="dir-card">
            <h3>1. Your brand</h3>
            ${
              f.brandId
                ? `<p class="small muted">Using the details of <strong>${esc(f.brandName)}</strong>. Changes here update the brand. <a href="#/design/new-style/direction">Start a new brand instead</a></p>`
                : `<p class="small muted">Only the name is required. If a brand with this name exists, the styles go into it.</p>`
            }
            <div class="field">
              <label class="label" for="dir-brand">Brand name</label>
              <input class="input" id="dir-brand" type="text" maxlength="60" placeholder="e.g. Atarodo or Crumb House" value="${esc(f.brandName)}" required ${f.brandId ? "readonly" : ""}>
            </div>
            <div class="field">
              <label class="label" for="dir-brief">What you do, in one line</label>
              <input class="input" id="dir-brief" type="text" maxlength="240" placeholder="e.g. Scotch bonnet hot sauce from Ibadan — funny, bold, concrete" value="${esc(f.brandBrief)}">
              <span class="hint">Edos uses this to write in your voice.</span>
            </div>
            <div class="pgrid">
              <div class="field">
                <label class="label" for="dir-handle">Handle</label>
                <input class="input" id="dir-handle" type="text" maxlength="44" placeholder="@atarodo" value="${esc(f.handle)}">
              </div>
              <div class="field">
                <label class="label" for="dir-web">Website (optional)</label>
                <input class="input" id="dir-web" type="text" maxlength="60" placeholder="atarodo.ng" value="${esc(f.website)}">
              </div>
            </div>
            <div class="field">
              <span class="label">Logo (optional)</span>
              <div class="od-cluster" style="--od-gap:12px">
                <label class="btn btn-sm" style="cursor:pointer">
                  <input type="file" id="dir-logo" accept="image/png,image/svg+xml,image/webp,image/jpeg" hidden>
                  ${f.logoDataUri ? "Change logo" : "Upload PNG / SVG"}
                </label>
                ${
                  f.logoDataUri
                    ? `<span class="dir-logo-chip"><img src="${esc(f.logoDataUri)}" alt=""><span>${esc(f.logoName || "Logo")}</span><button type="button" class="link danger" id="dir-logo-clear">Remove</button></span>`
                    : `<span class="small muted">No logo? ${esc(dir.name)} uses your initials.</span>`
                }
              </div>
            </div>
          </div>

          <div class="dir-card">
            <h3>2. Colours and fonts</h3>
            <p class="small muted">Each slide uses a different colour from the set. Edos keeps the text easy to read.</p>
            <div class="field">
              <span class="label">Colour set</span>
              <div class="dir-presets" role="group" aria-label="Colour sets">
                ${dir.palettePresets
                  .map(
                    (p) => `<button type="button" class="dir-preset" data-preset="${esc(p.id)}" aria-pressed="${!f.useCustomColors && f.palettePresetId === p.id}">
                      <span class="dir-dots">${p.grounds.map((hex) => `<i style="background:${esc(hex)}"></i>`).join("")}</span>
                      <span class="t">${esc(p.label)}</span>
                    </button>`,
                  )
                  .join("")}
              </div>
              <label class="rc-check small" style="margin-top:6px">
                <input type="checkbox" id="dir-custom-chk" ${f.useCustomColors ? "checked" : ""}>
                Use my brand colours instead
              </label>
              ${
                f.useCustomColors
                  ? `<div class="dir-swatches">
                      ${f.customColors
                        .map(
                          (hex, idx) => `<label class="dir-color-pick">
                            <input type="color" data-cidx="${idx}" value="${esc(hex)}">
                            <span class="mono xs">${esc(hex)}</span>
                          </label>`,
                        )
                        .join("")}
                    </div>`
                  : `<span class="hint">${esc(preset ? preset.note : "")}</span>`
              }
            </div>

            <div class="field">
              <label class="label" for="dir-font">Fonts</label>
              <select class="select" id="dir-font">
                ${dir.fontPairings
                  .map(
                    (fp) =>
                      `<option value="${esc(fp.id)}" ${fp.id === f.fontPairingId ? "selected" : ""}>${esc(fp.label)}</option>`,
                  )
                  .join("")}
              </select>
              <span class="hint">${esc((dir.fontPairings.find((x) => x.id === f.fontPairingId) || dir.fontPairings[0]).note)}</span>
            </div>

            <label class="rc-check small">
              <input type="checkbox" id="dir-round" ${f.roundedCorners ? "checked" : ""}>
              Rounded corners
            </label>
          </div>
        </div>

        <div class="dir-card">
          <h3>3. Images and styles</h3>
          <p class="small muted">Pick the styles to make. You can make more than one at once.</p>

          <div class="field">
            <span class="label" id="dir-vmode-lbl">Images</span>
            <div class="seg" role="group" aria-labelledby="dir-vmode-lbl">
              <button type="button" data-vmode="3d_object" aria-pressed="${f.visualMode === "3d_object"}">3D objects</button>
              <button type="button" data-vmode="3d_mascot" aria-pressed="${f.visualMode === "3d_mascot"}">3D mascot</button>
              <button type="button" data-vmode="type_only" aria-pressed="${f.visualMode === "type_only"}">No images</button>
            </div>
          </div>

          ${
            f.visualMode === "3d_mascot"
              ? `<div class="dir-mascot-box">
                  <div class="field" style="flex:1;min-width:240px">
                    <label class="label" for="dir-char">Describe your mascot</label>
                    <input class="input" id="dir-char" type="text" maxlength="220" placeholder="e.g. A smiling red scotch-bonnet chilli pepper wearing a gold luchador mask" value="${esc(f.characterBrief)}">
                    <span class="hint">Edos keeps the same mascot on every slide.</span>
                    <div class="od-cluster" style="margin-top:8px;--od-gap:10px">
                      <button type="button" class="btn btn-sm" id="dir-gen-sheet" ${f.sheetBusy ? "disabled" : ""}>
                        ${f.sheetBusy ? `${ic("spin", "ic-spin")} Making the mascot…` : f.characterSheetDataUrl ? "Make a new one" : "Preview the mascot"}
                      </button>
                    </div>
                  </div>
                  ${
                    f.characterSheetDataUrl
                      ? `<figure class="dir-sheet-prev">
                          <div class="checker"><img src="${esc(f.characterSheetDataUrl)}" alt="Mascot preview"></div>
                          <figcaption class="xs muted">${f.characterSheetMocked ? "Sample image" : "Your mascot"}</figcaption>
                        </figure>`
                      : ""
                  }
                </div>`
              : ""
          }

          <div class="field">
            <span class="label">Styles to make</span>
            <div class="dir-editions">
              ${dir.editions
                .map((ed) => {
                  const disabled = f.visualMode === "type_only" && ed.uses3dVisuals;
                  const checked = !disabled && Boolean(f.editions[ed.key]);
                  return `<label class="dir-edition ${disabled ? "is-off" : ""}">
                    <input type="checkbox" data-edition="${esc(ed.key)}" ${checked ? "checked" : ""} ${disabled ? "disabled" : ""}>
                    <div>
                      <strong>${esc(ed.label)}</strong>
                      <p class="small muted">${esc(ed.summary)}</p>
                    </div>
                  </label>`;
                })
                .join("")}
            </div>
          </div>

          <p class="err" id="dir-err" ${f.error ? "" : "hidden"}>${esc(f.error)}</p>

          <div class="formbar">
            <button type="submit" class="btn btn-primary btn-lg" id="dir-submit" ${f.busy ? "disabled" : ""}>
              ${f.busy ? `${ic("spin", "ic-spin")} Making the styles…` : "Make the styles"}
            </button>
          </div>
        </div>
      </form>
    </div>`;
  }

  function selectedEditions() {
    const f = ui.form;
    if (f.visualMode === "type_only") return ["bold_type"];
    const out = Object.entries(f.editions)
      .filter(([, on]) => Boolean(on))
      .map(([k]) => k);
    return out.length ? out : ["3d_flyer"];
  }

  function bind(rerender) {
    const root = document.getElementById("main");
    if (!root) return;
    const f = ui.form;

    const syncInputs = () => {
      const b = document.getElementById("dir-brand");
      const br = document.getElementById("dir-brief");
      const h = document.getElementById("dir-handle");
      const w = document.getElementById("dir-web");
      const ch = document.getElementById("dir-char");
      if (b) f.brandName = b.value;
      if (br) f.brandBrief = br.value;
      if (h) f.handle = h.value;
      if (w) f.website = w.value;
      if (ch) f.characterBrief = ch.value;
    };

    root.oninput = (e) => {
      syncInputs();
      if (e.target.dataset && e.target.dataset.cidx !== undefined) {
        const idx = Number(e.target.dataset.cidx);
        f.customColors[idx] = e.target.value.toUpperCase();
        const span = e.target.parentElement.querySelector("span");
        if (span) span.textContent = f.customColors[idx];
      }
      if (f.error && f.brandName.trim()) {
        f.error = "";
        const errEl = document.getElementById("dir-err");
        if (errEl) errEl.hidden = true;
      }
    };

    root.onchange = (e) => {
      syncInputs();
      const t = e.target;
      if (t.id === "dir-custom-chk") {
        f.useCustomColors = t.checked;
        rerender();
      } else if (t.id === "dir-font") {
        f.fontPairingId = t.value;
        rerender();
      } else if (t.id === "dir-round") {
        f.roundedCorners = t.checked;
      } else if (t.dataset && t.dataset.edition) {
        f.editions[t.dataset.edition] = t.checked;
      } else if (t.id === "dir-logo" && t.files && t.files[0]) {
        const file = t.files[0];
        const reader = new FileReader();
        reader.onload = () => {
          f.logoDataUri = String(reader.result || "");
          f.logoName = file.name;
          rerender();
        };
        reader.readAsDataURL(file);
      }
    };

    root.onclick = async (e) => {
      const presetBtn = e.target.closest("[data-preset]");
      if (presetBtn) {
        syncInputs();
        f.palettePresetId = presetBtn.dataset.preset;
        f.useCustomColors = false;
        rerender();
        return;
      }

      const vmodeBtn = e.target.closest("[data-vmode]");
      if (vmodeBtn) {
        syncInputs();
        f.visualMode = vmodeBtn.dataset.vmode;
        if (f.visualMode === "type_only") {
          f.editions.bold_type = true;
        } else {
          f.editions["3d_flyer"] = true;
        }
        rerender();
        return;
      }

      if (e.target.closest("#dir-logo-clear")) {
        syncInputs();
        f.logoDataUri = null;
        f.logoName = "";
        rerender();
        return;
      }

      if (e.target.closest("#dir-gen-sheet")) {
        syncInputs();
        if (!f.characterBrief.trim()) {
          f.error = "Describe the mascot first.";
          rerender();
          document.getElementById("dir-char")?.focus();
          return;
        }
        f.sheetBusy = true;
        f.error = "";
        rerender();
        try {
          const out = await api("/api/directions/character-sheet", {
            method: "POST",
            json: { brand_name: f.brandName.trim() || "Brand", character_brief: f.characterBrief.trim() },
          });
          f.characterSheetDataUrl = out.image_data_url;
          f.characterSheetMocked = Boolean(out.mocked);
          toast("Mascot ready.");
        } catch (err) {
          f.error = err.message;
        } finally {
          f.sheetBusy = false;
          rerender();
        }
        return;
      }

      if (e.target.closest("#dir-use-all") && ui.created) {
        onTemplatesCreated(ui.created.templates.map((t) => t.id), true, ui.created.brand_id);
        return;
      }
    };

    const formEl = document.getElementById("dir-form");
    if (formEl) {
      formEl.onsubmit = async (e) => {
        e.preventDefault();
        syncInputs();
        if (!f.brandName.trim()) {
          f.error = "Enter a brand name.";
          rerender();
          document.getElementById("dir-brand")?.focus();
          return;
        }
        const editions = selectedEditions();
        f.busy = true;
        f.error = "";
        rerender();
        try {
          const out = await api("/api/directions/compile", {
            method: "POST",
            json: {
              direction_id: f.directionId,
              brand_id: f.brandId ?? undefined,
              brand_name: f.brandName.trim(),
              brand_brief: f.brandBrief.trim(),
              handle: f.handle.trim(),
              website: f.website.trim(),
              palette_preset_id: f.palettePresetId,
              colors: f.useCustomColors ? f.customColors : [],
              font_pairing_id: f.fontPairingId,
              rounded_corners: f.roundedCorners,
              logo_data_uri: f.logoDataUri,
              visual_mode: f.visualMode,
              character_brief: f.characterBrief.trim(),
              character_sheet_base64: f.characterSheetDataUrl,
              editions,
            },
          });
          ui.created = out;
          // A second generate from this form adds more styles to the same brand.
          f.brandId = out.brand_id;
          f.brandName = out.brand_name;
          await onTemplatesCreated(
            (out.templates || []).map((t) => t.id),
            false,
            out.brand_id,
          );
          toast(`Made ${plural((out.templates || []).length, "style")} for ${out.brand_name}.`);
        } catch (err) {
          f.error = err.message;
        } finally {
          f.busy = false;
          rerender();
        }
      };
    }
  }

  return { ui, load, useBrand, view, bind };
}
