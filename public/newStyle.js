/* ======================================================================
   New style (#/design/new-style). The person answers one question: do
   they have a design? "I don't have a design" opens the theme form (a
   design direction in the code). "I have a design" takes 1 to 3 images
   (the screenshot flow). Edos looks for text on them. When one image has
   no text, it is a blank design, and the person goes on to the blank
   design step to place the text boxes. HTML import is a terminal tool for
   the team, so it is not on this screen.

   The hash holds the brand and the step, so that a reload keeps them:
   #/design/new-style[/<brand id>][/direction|screenshots|background]
   The app shows no brands for now. A new style goes to the main brand
   of the workspace, or to a new brand when the workspace has none.
   ====================================================================== */

/** The same slug rule as the server (src/templates/scaffold.ts). */
export const STYLE_SLUG = /^[a-z0-9][a-z0-9-]{0,48}$/;

/** A slug from a style name: lower-case words with dashes between them. */
export const slugFrom = (name) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "my-style";

/** The two answers to the question of Step 1. */
const METHODS = [
  {
    key: "direction",
    title: "I don't have a design",
    text: "Start from a theme",
    needs: "2 min",
  },
  {
    key: "screenshots",
    title: "I have a design",
    text: "Upload 1 to 3 slides",
    needs: "PNG, JPG or WEBP",
  },
];

/** The heading of Step 2 for each step key in the hash. The blank design step belongs to "I have a design". */
const STEPS = { direction: "Set up the theme", screenshots: "Add your design", background: "Add your design" };
const cardOf = (step) => (step === "background" ? "screenshots" : step);

export function createNewStyleModule(deps) {
  const { api, esc, ic, brands, directions, viewScreenshots, bindScreenshots } = deps;

  // foundNoText: the screenshot flow sent the image here because Edos found no text on it.
  const blankBackground = () => ({ file: null, previewUrl: "", name: "", slug: "", busy: false, error: "", foundNoText: false });

  const ui = {
    brandId: null, // the brand that gets the new style, or null for a style with no brand
    method: null, // a key of STEPS, or null before the person picks a card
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

  /** Opens the screen from the parts of the hash after "new-style". A hash with no brand takes the main brand. */
  async function open(parts) {
    const id = parts.find((x) => /^\d+$/.test(x));
    ui.brandId = id && brands.byId(id) ? Number(id) : (brands.main()?.id ?? null);
    ui.method = parts.find((x) => x in STEPS) || null;
    await prepareMethod();
  }

  /** A direction can make a new brand. The screen then follows that brand. */
  function followBrand(id) {
    if (id === null || id === undefined || !location.hash.startsWith("#/design/new-style")) return;
    ui.brandId = Number(id);
    syncHash();
  }

  /* ---------- View ---------- */

  function methodCard(m) {
    const checked = ui.method !== null && cardOf(ui.method) === m.key;
    return `<label class="ns-opt"><input type="radio" name="ns-method" value="${m.key}" ${checked ? "checked" : ""}><b>${esc(m.title)}</b><span>${esc(m.text)}</span><span class="ns-needs">${esc(m.needs)}</span></label>`;
  }

  function backgroundForm() {
    const bg = ui.bg;
    // A note shows only when the screenshot flow sent the image here, so that the person knows why the step changed.
    return `<form class="ns-bg" id="ns-bg" novalidate>
      ${bg.foundNoText ? `<p class="muted">Edos found no text on this image. You place the text boxes next.</p>` : ""}
      <div class="ns-bg-file">
        <div class="field"><label class="label" for="ns-bg-file">Your blank design</label><input id="ns-bg-file" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="ns-bg-file-hint"><span class="hint" id="ns-bg-file-hint">One image with no text</span></div>
        ${bg.previewUrl ? `<img class="ns-bg-prev" src="${esc(bg.previewUrl)}" alt="The chosen design">` : ""}
      </div>
      <div class="ns-two">
        <div class="field"><label class="label" for="ns-bg-name">Name</label><input class="input" id="ns-bg-name" maxlength="80" value="${esc(bg.name)}" placeholder="Spring series"></div>
        <div class="field"><label class="label" for="ns-bg-slug">Short name</label><input class="input" id="ns-bg-slug" maxlength="49" value="${esc(bg.slug)}" placeholder="spring-series" title="Lowercase letters, numbers and dashes"></div>
      </div>
      <p class="err" id="ns-bg-err" role="alert">${esc(bg.error)}</p>
      <div class="formbar"><button class="btn btn-primary" type="submit" id="ns-bg-go" ${bg.busy ? "disabled" : ""}>${bg.busy ? `${ic("spin", "ic-spin")}Uploading` : "Upload and add text boxes"}</button><button class="link" type="button" id="ns-bg-back">Choose other images</button></div>
    </form>`;
  }

  function stepTwo() {
    if (ui.method === null) return "";
    const body =
      ui.method === "direction" ? directions.view() : ui.method === "screenshots" ? `<div id="rc-root">${viewScreenshots()}</div>` : backgroundForm();
    return `<section class="card card-pad ns-step" aria-labelledby="ns-step2-h"><h2 class="label" id="ns-step2-h" tabindex="-1">Step 2 · ${esc(STEPS[ui.method])}</h2>${body}</section>`;
  }

  function view() {
    return `<div class="wrap ns" id="ns-root">
      <a class="ns-back" href="#/design/brands">${ic("left")}Styles</a>
      <div class="ns-head">
        <div class="ns-title"><h1 tabindex="-1" class="pfocus">New style</h1></div>
      </div>
      <section class="ns-choose" aria-labelledby="ns-q">
        <p class="label">Step 1</p>
        <h2 id="ns-q">What do you have to start from?</h2>
        <div class="ns-opts" role="radiogroup" aria-labelledby="ns-q">${METHODS.map(methodCard).join("")}</div>
      </section>
      ${stepTwo()}
    </div>`;
  }

  /* ---------- Blank design ---------- */

  /** Moves to the blank design step, with the image and the name from the screenshot flow. */
  function useBlankDesign(file, name, repaint) {
    chooseBackground(null);
    ui.bg = { ...blankBackground(), name, slug: name ? slugFrom(name) : "", foundNoText: true };
    chooseBackground(file);
    ui.method = "background";
    syncHash();
    repaint("#ns-step2-h");
  }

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
      bg.error = "Choose the image of your blank design.";
      return repaint("#ns-bg-file");
    }
    if (!STYLE_SLUG.test(bg.slug)) {
      bg.error = "Give the style a short name: lowercase letters, numbers and dashes.";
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
      bg.error = `Couldn't create the style. ${err.message}`;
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
    else if (ui.method === "screenshots") bindScreenshots({ onBlankDesign: (file, name) => useBlankDesign(file, name, repaint) });
    // A repaint makes a new, empty file control. It gets the chosen file back, so it names it.
    const fileInput = document.getElementById("ns-bg-file");
    if (fileInput && ui.bg.file) {
      const chosen = new DataTransfer();
      chosen.items.add(ui.bg.file);
      fileInput.files = chosen.files;
    }

    document.getElementById("ns-bg-back")?.addEventListener("click", () => {
      chooseBackground(null);
      ui.bg = blankBackground();
      ui.method = "screenshots";
      syncHash();
      repaint("#rc-files");
    });

    root.addEventListener("change", async (e) => {
      const t = e.target;
      if (t.name === "ns-method") {
        ui.method = t.value;
        syncHash();
        await prepareMethod();
        repaint(`input[name="ns-method"][value="${t.value}"]`);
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
