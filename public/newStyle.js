/* ======================================================================
   New style (#/design/new-style). A brand gets a new style in one of
   three ways: a design direction, images of finished slides, or a clean
   background with text boxes. HTML import is a terminal tool for the
   team, so it is not on this screen.

   The hash holds the brand and the way, so that a reload keeps them:
   #/design/new-style[/<brand id>][/direction|screenshots|background]
   ====================================================================== */

/** The same slug rule as the server (src/templates/scaffold.ts). */
export const STYLE_SLUG = /^[a-z0-9][a-z0-9-]{0,48}$/;

/** A slug from a style name: lower-case words with dashes between them. */
export const slugFrom = (name) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "my-style";

const METHODS = [
  {
    key: "direction",
    title: "A design direction",
    text: "Pick a direction, such as Revibe. Edos makes styles from your brand brief, with colours that pass the WCAG contrast check.",
    fit: "You need no images",
    step: "Make the style from a direction",
  },
  {
    key: "screenshots",
    title: "Images of finished slides",
    text: "Add one to three slides. Edos finds the text, removes it, and puts a text box where each block of text was.",
    fit: "You have old carousels",
    step: "Add the images",
  },
  {
    key: "background",
    title: "A clean background",
    text: "Upload an image with no text on it. Then place the text boxes for the cover, the middle slides and the last slide.",
    fit: "You have a file from a designer",
    step: "Upload the background",
  },
];

export function createNewStyleModule(deps) {
  const { api, esc, ic, brands, directions, viewScreenshots, bindScreenshots } = deps;

  const blankBackground = () => ({ file: null, previewUrl: "", name: "", slug: "", busy: false, error: "" });

  const ui = {
    brandId: null, // the brand that gets the new style, or null for a style with no brand
    method: null, // a key of METHODS, or null before the person picks one
    bg: blankBackground(),
  };

  const brand = () => (ui.brandId === null ? null : brands.byId(ui.brandId));
  const hash = () => ["#/design/new-style", ui.brandId, ui.method].filter((x) => x !== null).join("/");
  // replaceState does not fire hashchange, so the router does not paint the screen again.
  const syncHash = () => history.replaceState(null, "", hash());

  /** The direction form needs its data and the details of the brand before it shows. */
  async function prepareMethod() {
    if (ui.method !== "direction") return;
    if (!directions.ui.loaded) await directions.load();
    await directions.useBrand(brand());
  }

  /** Opens the screen from the parts of the hash after "new-style". */
  async function open(parts) {
    const id = parts.find((x) => /^\d+$/.test(x));
    ui.brandId = id && brands.byId(id) ? Number(id) : null;
    ui.method = parts.find((x) => METHODS.some((m) => m.key === x)) || null;
    await prepareMethod();
  }

  /** A direction can make a new brand. The screen then follows that brand. */
  function followBrand(id) {
    if (id === null || id === undefined || !location.hash.startsWith("#/design/new-style")) return;
    ui.brandId = Number(id);
    syncHash();
  }

  /* ---------- View ---------- */

  function whereNote() {
    const b = brand();
    if (b) return `The new style goes into <b>${esc(b.name)}</b>.`;
    if (ui.method === "direction") return "The direction makes a new brand from the name that you give in step 2.";
    return "The new style has no brand. You can move it into a brand later, on the Brands screen.";
  }

  function brandPicker() {
    const current = String(ui.brandId ?? "none");
    const options = [...brands.ui.brands.map((b) => [b.id, b.name]), ["none", "No brand"]]
      .map(([k, n]) => `<option value="${k}" ${String(k) === current ? "selected" : ""}>${esc(n)}</option>`)
      .join("");
    return `<div class="field ns-brandpick"><label class="label" for="ns-brand">Brand</label><select class="select" id="ns-brand">${options}</select></div>`;
  }

  function methodCard(m) {
    return `<label class="ns-opt"><input type="radio" name="ns-method" value="${m.key}" ${ui.method === m.key ? "checked" : ""}><b>${esc(m.title)}</b><span>${esc(m.text)}</span><span class="ns-fit">${esc(m.fit)}</span></label>`;
  }

  function backgroundForm() {
    const bg = ui.bg;
    return `<form class="ns-bg" id="ns-bg" novalidate>
      <p class="muted">The size of the image sets the size of the slides. The box editor opens next, with a text box for the cover, the middle slides and the last slide.</p>
      <div class="ns-bg-file">
        <div class="field"><label class="label" for="ns-bg-file">Background image</label><input id="ns-bg-file" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="ns-bg-file-hint"><span class="hint" id="ns-bg-file-hint">PNG, JPG or WEBP, with no text on it.</span></div>
        ${bg.previewUrl ? `<img class="ns-bg-prev" src="${esc(bg.previewUrl)}" alt="The chosen background">` : ""}
      </div>
      <div class="ns-two">
        <div class="field"><label class="label" for="ns-bg-name">Name</label><input class="input" id="ns-bg-name" maxlength="80" value="${esc(bg.name)}" placeholder="Spring series"></div>
        <div class="field"><label class="label" for="ns-bg-slug">Slug</label><input class="input" id="ns-bg-slug" maxlength="49" value="${esc(bg.slug)}" placeholder="spring-series" aria-describedby="ns-bg-slug-hint"><span class="hint" id="ns-bg-slug-hint">Lower-case letters, digits and dashes.</span></div>
      </div>
      <p class="err" id="ns-bg-err" role="alert">${esc(bg.error)}</p>
      <div class="formbar"><button class="btn btn-primary" type="submit" id="ns-bg-go" ${bg.busy ? "disabled" : ""}>${bg.busy ? `${ic("spin", "ic-spin")}Uploading` : "Upload and place the text boxes"}</button></div>
    </form>`;
  }

  function stepTwo() {
    const m = METHODS.find((x) => x.key === ui.method);
    if (!m) return "";
    const body =
      m.key === "direction" ? directions.view() : m.key === "screenshots" ? `<div id="rc-root">${viewScreenshots()}</div>` : backgroundForm();
    return `<section class="card card-pad ns-step" aria-labelledby="ns-step2-h"><h2 class="label" id="ns-step2-h">Step 2 · ${esc(m.step)}</h2>${body}</section>`;
  }

  function view() {
    const b = brand();
    return `<div class="wrap ns" id="ns-root">
      <a class="ns-back" href="#/design/brands${b ? `/${b.id}` : ""}">${ic("left")}Brands</a>
      <div class="ns-head">
        <div class="ns-title"><h1 tabindex="-1" class="pfocus">New style${b ? ` for <span class="ns-brand">${esc(b.name)}</span>` : ""}</h1><p class="muted">${whereNote()}</p></div>
        ${brandPicker()}
      </div>
      <section class="ns-choose" aria-labelledby="ns-q">
        <p class="label">Step 1 · Start from</p>
        <h2 id="ns-q">How do you want to make this style?</h2>
        <div class="ns-opts" role="radiogroup" aria-labelledby="ns-q">${METHODS.map(methodCard).join("")}</div>
      </section>
      ${stepTwo()}
    </div>`;
  }

  /* ---------- Clean background ---------- */

  function chooseBackground(file) {
    const bg = ui.bg;
    if (bg.previewUrl) URL.revokeObjectURL(bg.previewUrl);
    bg.file = file;
    bg.previewUrl = file ? URL.createObjectURL(file) : "";
    bg.error = "";
    if (file && !bg.name) {
      bg.name = file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim().slice(0, 60);
      bg.slug = slugFrom(bg.name);
    }
  }

  const dataUrlOf = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("The browser could not read the image."));
      reader.readAsDataURL(file);
    });

  /** Makes the style from the background, then opens the box editor on it. */
  async function submitBackground(repaint) {
    const bg = ui.bg;
    bg.error = "";
    if (!bg.file) {
      bg.error = "Choose a background image.";
      return repaint("#ns-bg-file");
    }
    if (!STYLE_SLUG.test(bg.slug)) {
      bg.error = "Give the style a slug: lower-case letters, digits and dashes.";
      return repaint("#ns-bg-slug");
    }
    bg.busy = true;
    repaint();
    try {
      const out = await api("/api/templates", {
        method: "POST",
        json: { slug: bg.slug, name: bg.name.trim() || bg.slug, filename: bg.file.name, image_base64: await dataUrlOf(bg.file), brand_id: ui.brandId },
      });
      chooseBackground(null);
      ui.bg = blankBackground();
      location.href = `/editor.html?slug=${encodeURIComponent(out.slug)}`;
    } catch (err) {
      bg.busy = false;
      bg.error = `The style was not created. ${err.message}`;
      repaint("#ns-bg-go");
    }
  }

  /* ---------- Events ---------- */

  function bind(paint) {
    const root = document.getElementById("ns-root");
    if (!root) return;
    const repaint = (focusSel) => {
      paint();
      if (focusSel) document.querySelector(focusSel)?.focus();
    };
    // The direction form and the screenshot flow bind their own controls.
    if (ui.method === "direction") directions.bind(paint);
    else if (ui.method === "screenshots") bindScreenshots();
    // A repaint makes a new, empty file control. It gets the chosen file back, so it names it.
    const fileInput = document.getElementById("ns-bg-file");
    if (fileInput && ui.bg.file) {
      const chosen = new DataTransfer();
      chosen.items.add(ui.bg.file);
      fileInput.files = chosen.files;
    }

    root.addEventListener("change", async (e) => {
      const t = e.target;
      if (t.name === "ns-method") {
        ui.method = t.value;
        syncHash();
        await prepareMethod();
        repaint(`input[name="ns-method"][value="${t.value}"]`);
      } else if (t.id === "ns-brand") {
        ui.brandId = t.value === "none" ? null : Number(t.value);
        syncHash();
        await prepareMethod();
        repaint("#ns-brand");
      } else if (t.id === "ns-bg-file") {
        chooseBackground(t.files[0] ?? null);
        repaint("#ns-bg-file");
      }
    });

    root.addEventListener("input", (e) => {
      const t = e.target;
      const bg = ui.bg;
      if (t.id === "ns-bg-name") {
        const autoSlug = !bg.slug || bg.slug === slugFrom(bg.name);
        bg.name = t.value;
        if (autoSlug) {
          bg.slug = slugFrom(t.value);
          document.getElementById("ns-bg-slug").value = bg.slug;
        }
      } else if (t.id === "ns-bg-slug") bg.slug = t.value.trim();
    });

    document.getElementById("ns-bg")?.addEventListener("submit", (e) => {
      e.preventDefault();
      submitBackground(repaint);
    });
  }

  return { ui, open, followBrand, view, bind };
}
