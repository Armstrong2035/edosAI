/* ======================================================================
   Writing tones: built-in presets + workspace custom tones.
   Shared by Brands, Theme onboarding, and Create ("More options").
   ====================================================================== */

export function createTonesModule(deps) {
  const { api, esc, ic, toast, confirmDlg } = deps;

  const ui = {
    loaded: false,
    defaultToneId: "plain_simple",
    presets: [],
    custom: [],
    options: {
      readingLevels: [
        { id: "ultra_simple", label: "Ultra-simple", hint: "Everyday Grade 6–7 words anyone can scan in 2 seconds." },
        { id: "everyday", label: "Everyday clear", hint: "Natural spoken English — clear, human, never stiff." },
        { id: "smart_crisp", label: "Smart & crisp", hint: "Sharp editorial vocabulary with zero academic bloat." },
      ],
      rhythms: [
        { id: "short_punchy", label: "Short & punchy", hint: "Under 10–12 words per sentence. Clean line breaks." },
        { id: "balanced", label: "Balanced", hint: "Mix of short hooks and one fuller supporting line." },
        { id: "flowing", label: "Measured & calm", hint: "Unrushed cadence with room to breathe." },
      ],
      traits: [
        { id: "warm", label: "Warm", hint: "Human, caring, approachable." },
        { id: "direct", label: "Direct", hint: "Says the point cleanly with zero hedging." },
        { id: "calm", label: "Calm", hint: "Steady and composed, never shouting." },
        { id: "story_led", label: "Story-led", hint: "Opens with a concrete moment or person." },
        { id: "witty", label: "Playful wit", hint: "Light, sharp personality without cringe slang." },
        { id: "no_hype", label: "No hype", hint: "Zero buzzwords or dramatic exaggeration." },
        { id: "speak_to_you", label: "Speak to 'you'", hint: "Direct second-person conversation." },
        { id: "grounded", label: "Grounded", hint: "Honest, humble, lived-in wisdom." },
      ],
    },
    editor: null, // draft state when creating or editing a custom tone
  };

  function reset() {
    ui.loaded = false;
    ui.presets = [];
    ui.custom = [];
    ui.editor = null;
  }

  async function load() {
    try {
      const data = await api("/api/tones");
      ui.defaultToneId = data.defaultToneId || "plain_simple";
      ui.presets = data.presets || [];
      ui.custom = data.custom || [];
      if (data.options) ui.options = data.options;
      ui.loaded = true;
    } catch (err) {
      toast(`Couldn't load tones. ${err.message}`);
    }
  }

  const all = () => [...ui.presets, ...ui.custom];
  const byKey = (key) => all().find((t) => t.key === key || t.id === key) || null;
  const labelFor = (key, fallback = "Plain & Simple") => byKey(key)?.name || fallback;

  function sampleFor(key) {
    const t = byKey(key);
    if (!t) return "";
    if (t.sampleLine) return t.sampleLine;
    if (t.sample_lines) return t.sample_lines.split("\n").find((l) => l.trim()) || t.tagline || "";
    return t.tagline || "";
  }

  /** Renders <option> groups for presets + custom tones. Optional blankLabel adds an empty-value first option. */
  function selectOptionsHTML(selectedKey, blankLabel = null) {
    const out = [];
    if (blankLabel !== null) {
      out.push(`<option value="" ${!selectedKey ? "selected" : ""}>${esc(blankLabel)}</option>`);
    }
    if (ui.presets.length) {
      out.push(
        `<optgroup label="Built-in tones">${ui.presets
          .map((p) => `<option value="${esc(p.key)}" ${selectedKey === p.key ? "selected" : ""}>${esc(p.name)}</option>`)
          .join("")}</optgroup>`,
      );
    }
    if (ui.custom.length) {
      out.push(
        `<optgroup label="Your custom tones">${ui.custom
          .map((c) => `<option value="${esc(c.key)}" ${selectedKey === c.key ? "selected" : ""}>${esc(c.name)}</option>`)
          .join("")}</optgroup>`,
      );
    }
    return out.join("");
  }

  function blankEditor(fromPreset = null) {
    return {
      id: null,
      originalName: "",
      name: fromPreset ? `${fromPreset.name} (Custom)` : "",
      tagline: fromPreset ? fromPreset.tagline : "",
      reading_level: fromPreset ? fromPreset.reading_level : "ultra_simple",
      rhythm: fromPreset ? fromPreset.rhythm : "short_punchy",
      traits: fromPreset ? [...(fromPreset.traits || [])] : ["direct", "speak_to_you"],
      always_use: "",
      avoid_words: "",
      rules: fromPreset ? fromPreset.rules : "",
      sample_lines: fromPreset ? fromPreset.sampleLine || "" : "",
      error: "",
      busy: false,
    };
  }

  function openNew(presetKey = null) {
    const preset = presetKey ? ui.presets.find((p) => p.key === presetKey) : null;
    ui.editor = blankEditor(preset);
  }

  function openEdit(customId) {
    const found = ui.custom.find((c) => c.id === Number(customId));
    if (!found) return;
    ui.editor = {
      id: found.id,
      originalName: found.name,
      name: found.name,
      tagline: found.tagline || "",
      reading_level: found.reading_level || "ultra_simple",
      rhythm: found.rhythm || "short_punchy",
      traits: [...(found.traits || [])],
      always_use: found.always_use || "",
      avoid_words: found.avoid_words || "",
      rules: found.rules || "",
      sample_lines: found.sample_lines || "",
      error: "",
      busy: false,
    };
  }

  function closeEditor() {
    ui.editor = null;
  }

  function builderHTML() {
    const e = ui.editor;
    if (!e) return "";
    const levels = ui.options.readingLevels || [];
    const rhythms = ui.options.rhythms || [];
    const traits = ui.options.traits || [];
    const activeLevel = levels.find((l) => l.id === e.reading_level) || levels[0];
    const activeRhythm = rhythms.find((r) => r.id === e.rhythm) || rhythms[0];
    const startFrom =
      !e.id && ui.presets.length
        ? `<div class="field">
            <label class="label" for="tf-preset">Start from a built-in tone (optional)</label>
            <select class="select" id="tf-preset">
              <option value="">Start blank…</option>
              ${ui.presets.map((p) => `<option value="${esc(p.key)}">${esc(p.name)} — ${esc(p.tagline)}</option>`).join("")}
            </select>
          </div>`
        : "";
    return `<form class="card card-pad tone-builder" id="tf" novalidate aria-labelledby="tf-h">
      <div class="od-cluster" style="justify-content:space-between;align-items:center">
        <h4 id="tf-h">${e.id ? `Edit tone · ${esc(e.originalName)}` : "Create a custom tone"}</h4>
        <button type="button" class="iconbtn" id="tf-close" aria-label="Close tone editor">${ic("x")}</button>
      </div>
      ${startFrom}
      <div class="two-up">
        <div class="field">
          <label class="label" for="tf-name">Tone name</label>
          <input class="input" id="tf-name" maxlength="60" placeholder="e.g. God Protocol — Simple" value="${esc(e.name)}" required>
        </div>
        <div class="field">
          <label class="label" for="tf-tag">Short description (optional)</label>
          <input class="input" id="tf-tag" maxlength="140" placeholder="e.g. Warm, everyday English for 3-second slides" value="${esc(e.tagline)}">
        </div>
      </div>
      <div class="field">
        <span class="label" id="tf-lvl-lbl">Simplicity / reading level</span>
        <div class="seg" role="group" aria-labelledby="tf-lvl-lbl">
          ${levels
            .map(
              (l) =>
                `<button type="button" data-tf-level="${esc(l.id)}" aria-pressed="${e.reading_level === l.id}">${esc(l.label)}</button>`,
            )
            .join("")}
        </div>
        <span class="hint">${esc(activeLevel ? activeLevel.hint : "")}</span>
      </div>
      <div class="field">
        <span class="label" id="tf-rhy-lbl">Sentence rhythm</span>
        <div class="seg" role="group" aria-labelledby="tf-rhy-lbl">
          ${rhythms
            .map(
              (r) =>
                `<button type="button" data-tf-rhythm="${esc(r.id)}" aria-pressed="${e.rhythm === r.id}">${esc(r.label)}</button>`,
            )
            .join("")}
        </div>
        <span class="hint">${esc(activeRhythm ? activeRhythm.hint : "")}</span>
      </div>
      <div class="field">
        <span class="label">Voice traits</span>
        <div class="tone-traits" role="group" aria-label="Voice traits">
          ${traits
            .map(
              (tr) =>
                `<button type="button" class="tone-trait" data-tf-trait="${esc(tr.id)}" aria-pressed="${e.traits.includes(tr.id)}" title="${esc(tr.hint)}">${esc(tr.label)}</button>`,
            )
            .join("")}
        </div>
      </div>
      <div class="two-up">
        <div class="field">
          <label class="label" for="tf-use">Words or phrases to favor (optional)</label>
          <input class="input" id="tf-use" maxlength="300" placeholder="e.g. everyday examples, 'you', short questions" value="${esc(e.always_use)}">
        </div>
        <div class="field">
          <label class="label" for="tf-avoid">Words or habits to avoid (optional)</label>
          <input class="input" id="tf-avoid" maxlength="300" placeholder="e.g. jargon, corporate words, long clauses" value="${esc(e.avoid_words)}">
        </div>
      </div>
      <div class="field">
        <label class="label" for="tf-samples">Sample lines that sound like you (optional)</label>
        <textarea class="textarea" id="tf-samples" rows="3" maxlength="900" placeholder="Paste 2–3 short sentences written the way you want slides to read.">${esc(e.sample_lines)}</textarea>
        <span class="hint">This is the fastest way to teach Edos your exact voice.</span>
      </div>
      <div class="field">
        <label class="label" for="tf-rules">Extra rules (optional)</label>
        <textarea class="textarea" id="tf-rules" rows="3" maxlength="1200" placeholder="Any other do's and don'ts for this tone.">${esc(e.rules)}</textarea>
      </div>
      <p class="err" id="tf-err" ${e.error ? "" : "hidden"}>${esc(e.error)}</p>
      <div class="brand-form-acts">
        <button class="btn btn-primary" type="submit" ${e.busy ? "disabled" : ""}>${e.id ? "Save tone" : "Create tone"}</button>
        <button class="btn" type="button" id="tf-cancel">Cancel</button>
        ${e.id ? `<button class="btn btn-danger" type="button" id="tf-del">${ic("trash")}Delete tone</button>` : ""}
      </div>
    </form>`;
  }

  /** Wires inputs and submit on `#tf` inside the current page. Calls `onSaved(tone)` or `onDeleted(key)` after API writes. */
  function bindBuilder(rerender, { onSaved, onDeleted } = {}) {
    const form = document.getElementById("tf");
    if (!form || !ui.editor) return;
    const e = ui.editor;

    const sync = () => {
      const n = document.getElementById("tf-name");
      const tag = document.getElementById("tf-tag");
      const u = document.getElementById("tf-use");
      const a = document.getElementById("tf-avoid");
      const s = document.getElementById("tf-samples");
      const r = document.getElementById("tf-rules");
      if (n) e.name = n.value;
      if (tag) e.tagline = tag.value;
      if (u) e.always_use = u.value;
      if (a) e.avoid_words = a.value;
      if (s) e.sample_lines = s.value;
      if (r) e.rules = r.value;
    };

    form.oninput = () => {
      sync();
      if (e.error && e.name.trim()) {
        e.error = "";
        const errEl = document.getElementById("tf-err");
        if (errEl) errEl.hidden = true;
      }
    };

    form.onchange = (ev) => {
      if (ev.target.id === "tf-preset" && ev.target.value) {
        const preset = ui.presets.find((p) => p.key === ev.target.value);
        if (preset) {
          ui.editor = blankEditor(preset);
          rerender();
          document.getElementById("tf-name")?.focus();
        }
      }
    };

    form.onclick = (ev) => {
      const lvl = ev.target.closest("[data-tf-level]");
      if (lvl) {
        sync();
        e.reading_level = lvl.dataset.tfLevel;
        rerender();
        return;
      }
      const rhy = ev.target.closest("[data-tf-rhythm]");
      if (rhy) {
        sync();
        e.rhythm = rhy.dataset.tfRhythm;
        rerender();
        return;
      }
      const tr = ev.target.closest("[data-tf-trait]");
      if (tr) {
        sync();
        const id = tr.dataset.tfTrait;
        e.traits = e.traits.includes(id) ? e.traits.filter((x) => x !== id) : [...e.traits, id];
        rerender();
        return;
      }
      if (ev.target.closest("#tf-close") || ev.target.closest("#tf-cancel")) {
        ui.editor = null;
        rerender();
        return;
      }
      if (ev.target.closest("#tf-del") && e.id) {
        const delId = e.id;
        const delName = e.originalName;
        confirmDlg(
          `Delete "${delName}"?`,
          "Brands using this tone will fall back to Plain & Simple.",
          "Delete tone",
          async () => {
            try {
              await api(`/api/tones/${delId}`, { method: "DELETE" });
              await load();
              ui.editor = null;
              toast(`Deleted "${delName}".`);
              await onDeleted?.(`custom:${delId}`);
              rerender();
            } catch (err) {
              toast(`Couldn't delete tone. ${err.message}`);
            }
          },
        );
      }
    };

    form.onsubmit = async (ev) => {
      ev.preventDefault();
      sync();
      if (!e.name.trim()) {
        e.error = "Give the tone a name.";
        rerender();
        document.getElementById("tf-name")?.focus();
        return;
      }
      e.error = "";
      e.busy = true;
      rerender();
      try {
        const payload = {
          name: e.name.trim(),
          tagline: e.tagline.trim(),
          reading_level: e.reading_level,
          rhythm: e.rhythm,
          traits: e.traits,
          always_use: e.always_use.trim(),
          avoid_words: e.avoid_words.trim(),
          rules: e.rules.trim(),
          sample_lines: e.sample_lines.trim(),
        };
        const saved = await api(e.id ? `/api/tones/${e.id}` : "/api/tones", {
          method: e.id ? "PUT" : "POST",
          json: payload,
        });
        await load();
        ui.editor = null;
        toast(e.id ? `Saved tone "${saved.name}".` : `Created tone "${saved.name}".`);
        await onSaved?.(saved);
        rerender();
      } catch (err) {
        e.busy = false;
        e.error = err.message;
        rerender();
      }
    };
  }

  return {
    ui,
    reset,
    load,
    all,
    byKey,
    labelFor,
    sampleFor,
    selectOptionsHTML,
    openNew,
    openEdit,
    closeEditor,
    builderHTML,
    bindBuilder,
  };
}
