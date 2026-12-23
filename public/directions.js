/* ======================================================================
   Design Directions & Brand Onboarding: step 2 of New style when the
   person starts from a direction (#/design/new-style/<brand id>/direction).
   Compiles a Brand Brief + Design Direction (such as Revibe) into one or
   several ready-to-run Edos templates with WCAG-verified grounds and 3D
   studio cutout slots.
   ====================================================================== */

export function createDirectionsModule(deps) {
  const { api, esc, ic, plural, toast, templates, tones, onTemplatesCreated, onCreditsChanged } = deps;

  const TWO_COLOR_META = {
    editorial_paper: { labels: ["Paper", "Accent"], defaults: ["#F7F3EC", "#B84A27"] },
    dark_editorial: { labels: ["Ground", "Accent"], defaults: ["#0D0E12", "#FF5A3C"] },
    quote_cards: { labels: ["Canvas", "Accent"], defaults: ["#ECEAE4", "#1D4ED8"] },
    cinematic: { labels: ["Subtitles", "Accent"], defaults: ["#FFE6A6", "#F0A548"] },
    comic_strip: { labels: ["Page", "Bursts"], defaults: ["#FFD400", "#E8212E"] },
    riso_zine: { labels: ["Key ink", "Spot ink"], defaults: ["#0078BF", "#FF48B0"] },
    archive: { labels: ["Label", "Caption pills"], defaults: ["#FFE11A", "#FFFFFF"] },
    scrapbook: { labels: ["Marker", "Tape"], defaults: ["#A3140F", "#F3E2A0"] },
    whiteboard: { labels: ["Marker", "Sticky note"], defaults: ["#D7261E", "#FFE45C"] },
    swiss: { labels: ["Ground", "Colour"], defaults: ["#F4F3EF", "#E3241B"] },
  };

  const FALLBACK_TEXTURES = [
    { id: "none", label: "Clean", hint: "Flat digital ground with no surface grain." },
    { id: "paper_grain", label: "Paper grain", hint: "Subtle tactile paper noise so slides feel printed." },
    { id: "dot_grid", label: "Dot grid", hint: "Micro-dot stationery grid behind each card." },
    { id: "editorial_grid", label: "Editorial grid", hint: "Architectural hairline grid like a print broadsheet." },
  ];

  const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
  // The long side of the picture that the browser sends to read its style (PICTURE_MAX_SIDE on the server).
  const PICTURE_MAX_SIDE = 256;

  const blankForm = () => ({
    brandId: null, // the brand that gets the new styles, or null for a new brand
    directionId: "editorial_paper",
    brandName: "",
    brandBrief: "",
    toneKey: "plain_simple",
    handle: "",
    website: "",
    palettePresetId: "warm_rust",
    useCustomColors: false,
    customColors: ["#F5B700", "#D7261E", "#0B7A5C", "#163B88", "#5B2A9D"],
    themeColors: {
      editorial_paper: [...TWO_COLOR_META.editorial_paper.defaults],
      dark_editorial: [...TWO_COLOR_META.dark_editorial.defaults],
      quote_cards: [...TWO_COLOR_META.quote_cards.defaults],
      cinematic: [...TWO_COLOR_META.cinematic.defaults],
      comic_strip: [...TWO_COLOR_META.comic_strip.defaults],
      riso_zine: [...TWO_COLOR_META.riso_zine.defaults],
      archive: [...TWO_COLOR_META.archive.defaults],
      scrapbook: [...TWO_COLOR_META.scrapbook.defaults],
      whiteboard: [...TWO_COLOR_META.whiteboard.defaults],
      swiss: [...TWO_COLOR_META.swiss.defaults],
    },
    fontPairingId: "garamond_radio",
    surfaceTexture: "paper_grain",
    textureTouched: false,
    roundedCorners: false,
    logoDataUri: null,
    logoName: "",
    brandPhotos: [],
    coverPhotoId: null,
    coverPhotoDataUri: null,
    coverPhotoName: "",
    visualMode: "3d_object",
    characterBrief: "",
    characterSheetDataUrl: null,
    characterSheetMocked: false,
    sheetBusy: false,
    pictureBusy: false,
    pictureNote: "",
    pictureError: "",
    editions: {
      "3d_flyer": true,
      "2d_flyer": false,
      "photo_flyer": false,
      "shapes_flyer": false,
      paper_editorial: true,
      dark_editorial: true,
      quote_cards: true,
      cinematic: true,
      comic_strip: true,
      riso_zine: true,
      archive: true,
      scrapbook: true,
      whiteboard: true,
      swiss: true,
    },
    busy: false,
    error: "",
  });

  function activeColorsFor(f, dirId) {
    return TWO_COLOR_META[dirId] ? f.themeColors[dirId] : f.customColors;
  }

  const ui = {
    loaded: false,
    directions: [],
    upcoming: [],
    textures: [...FALLBACK_TEXTURES],
    imagesMode: "mock",
    form: blankForm(),
    created: null,
    sampleEdition: null, // the edition of the sample carousel in the theme section, or null for the first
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
   * state while the brand stays the same. Each visit opens on the form, not on
   * the screen of the last styles that the form made.
   */
  async function useBrand(brand) {
    const id = brand ? brand.id : null;
    ui.created = null;
    if (ui.form.brandId === id) {
      if (brand) ui.form.brandPhotos = brand.photos || [];
      return;
    }
    const f = blankForm();
    ui.form = f;
    if (!brand) return;
    const s = brand.direction_settings || {};
    Object.assign(f, {
      brandId: brand.id,
      brandName: brand.name,
      brandBrief: brand.brief,
      toneKey: brand.tone_key || tones?.ui.defaultToneId || "plain_simple",
      handle: brand.handle,
      website: brand.website,
      logoDataUri: brand.logo,
      logoName: brand.logo ? "Brand logo" : "",
      brandPhotos: brand.photos || [],
      roundedCorners: Boolean(s.rounded_corners),
      characterBrief: s.character_brief || "",
    });
    if (brand.colors.length) {
      f.useCustomColors = true;
      f.customColors = [...brand.colors];
    }
    if (s.palette_preset_id) f.palettePresetId = s.palette_preset_id;
    if (s.font_pairing_id) f.fontPairingId = s.font_pairing_id;
    if (s.surface_texture) {
      f.surfaceTexture = s.surface_texture;
      f.textureTouched = true;
    }
    // An old brand can keep "type_only" from the removed Bold Type style. It gets the default.
    if (s.visual_mode === "3d_mascot") f.visualMode = "3d_mascot";
    if (brand.mascot_url) {
      try {
        f.characterSheetDataUrl = await dataUrlOf(brand.mascot_url);
      } catch (err) {
        toast(`Couldn't load the mascot of ${brand.name}. Make a new one in step 3. ${err.message}`);
      }
    }
  }

  /** Aligns preset, font, texture and edition selections with a chosen theme. */
  function syncThemeDefaults(dir) {
    if (!dir) return;
    const f = ui.form;
    f.directionId = dir.id;
    if (!dir.palettePresets.some((p) => p.id === f.palettePresetId) && dir.palettePresets[0]) {
      f.palettePresetId = dir.palettePresets[0].id;
    }
    if (!dir.fontPairings.some((fp) => fp.id === f.fontPairingId) && dir.fontPairings[0]) {
      f.fontPairingId = dir.fontPairings[0].id;
    }
    if (!f.textureTouched) {
      f.surfaceTexture = dir.defaultTexture || "none";
    }
    const anyChecked = dir.editions.some((ed) => Boolean(f.editions[ed.key]));
    if (!anyChecked && dir.editions[0]) {
      f.editions[dir.editions[0].key] = true;
    }
  }

  async function load() {
    const res = await api("/api/directions").catch(() => ({ directions: [], upcoming: [], textures: FALLBACK_TEXTURES, imagesMode: "mock" }));
    ui.directions = res.directions || [];
    ui.upcoming = res.upcoming || [];
    ui.textures = res.textures && res.textures.length ? res.textures : [...FALLBACK_TEXTURES];
    ui.imagesMode = res.imagesMode || "mock";
    ui.loaded = true;
    syncThemeDefaults(currentDirection());
  }

  function currentDirection() {
    return ui.directions.find((d) => d.id === ui.form.directionId) || ui.directions[0] || null;
  }

  function firstPreviewOf(dir) {
    const previews = (dir && dir.previews) || {};
    for (const ed of dir.editions || []) {
      if (previews[ed.key] && previews[ed.key][0]) return previews[ed.key][0];
    }
    return null;
  }

  /** Miniature slide preview for coming-soon theme placeholder cards. */
  function upcomingThumb(kind) {
    if (kind === "dark_editorial") {
      return `<div class="dir-soon-art dir-soon-art--dark" aria-hidden="true">
        <span class="ds-bar"></span>
        <span class="ds-serif">Aa</span>
        <span class="ds-line"></span>
        <span class="ds-line is-short"></span>
      </div>`;
    }
    return `<div class="dir-soon-art dir-soon-art--quote" aria-hidden="true">
      <div class="ds-card">
        <div class="ds-head"><span class="ds-dot"></span><span class="ds-line is-short"></span></div>
        <span class="ds-line"></span>
        <span class="ds-line"></span>
        <span class="ds-line is-mid"></span>
      </div>
    </div>`;
  }

  function themePicker(active) {
    if (ui.directions.length <= 1 && !ui.upcoming.length) return "";
    const liveCards = ui.directions
      .map((d) => {
        const cover = firstPreviewOf(d);
        const on = d.id === active.id;
        const isPremium = d.tier === "premium";
        return `<button type="button" class="dir-theme-card${isPremium ? " is-premium" : ""}" data-dir-pick="${esc(d.id)}" aria-pressed="${on}">
          ${
            cover
              ? `<img class="dir-theme-thumb" src="${esc(cover)}" alt="" width="540" height="675">`
              : `<div class="dir-soon-art" aria-hidden="true"></div>`
          }
          <div class="dir-theme-body">
            <div class="dir-theme-top">
              <strong>${esc(d.name)}</strong>
              ${isPremium ? `<span class="premium-pill">Premium</span>` : ""}
              ${on ? `<span class="badge" data-tone="info">${ic("check")}Selected</span>` : ""}
            </div>
            <span class="xs muted">${esc(d.tagline)}</span>
            ${
              isPremium
                ? `<span class="xs dir-token-hint">${esc(creditRangeLabel(d))} / carousel${esc(includedStyleNote(d))}</span>`
                : `<span class="xs muted">Included · 0 AI credits</span>`
            }
          </div>
        </button>`;
      })
      .join("");
    const soonCards = ui.upcoming
      .map(
        (u) => `<div class="dir-theme-card is-soon" aria-disabled="true">
          ${upcomingThumb(u.previewKind)}
          <div class="dir-theme-body">
            <div class="dir-theme-top"><strong>${esc(u.name)}</strong><span class="soon-pill">Soon</span></div>
            <span class="xs muted">${esc(u.tagline)}</span>
          </div>
        </div>`,
      )
      .join("");
    return `<section class="dir-picker" aria-label="Themes">
      <span class="sect-label" style="margin:0">Pick a theme</span>
      <div class="dir-theme-grid">${liveCards}${soonCards}</div>
    </section>`;
  }

  function premiumNote(dir) {
    if (!dir || dir.tier !== "premium") return "";
    const detail = dir.usageNote || "Uses more tokens per carousel.";
    return `<p class="note dir-premium-note" data-tone="warn">${ic("alert")}<span><strong>Premium theme — uses more tokens.</strong> ${esc(detail)}</span></p>`;
  }

  function modeNote(dir) {
    if (dir && dir.usesImages === false) return "";
    if (ui.imagesMode === "mock") {
      return `<p class="note" data-tone="warn">${ic("alert")}<span><strong>Sample images.</strong> 3D, 2D, comic, photo and film-still images are not on yet, so those styles get sample art. Revibe Shapes works in full without an image key, and you can upload your own PNG on any slide.</span></p>`;
    }
    return "";
  }

  /** The slides of the sample carousel of one edition. A slide opens full size in a new tab. */
  function sampleSlides(slides) {
    return slides
      .map(
        (url, i) => `<a class="dir-sample-slide" href="${esc(url)}" target="_blank" rel="noopener">
          <img src="${esc(url)}" alt="Slide ${i + 1} of ${slides.length} of the sample carousel" width="540" height="675" ${i > 3 ? 'loading="lazy"' : ""}>
        </a>`,
      )
      .join("");
  }

  /**
   * The sample carousel of the theme, so that a person sees the theme before they make
   * styles from it. With more than one edition, a switch picks the edition to show.
   */
  function sampleView(dir) {
    const previews = dir.previews || {};
    const editions = dir.editions.filter((ed) => previews[ed.key] && previews[ed.key].length);
    if (!editions.length) return "";
    const shown = editions.find((ed) => ed.key === ui.sampleEdition) || editions[0];
    const switcher =
      editions.length > 1
        ? `<div class="seg" role="group" aria-label="Style of the sample">
            ${editions
              .map((ed) => `<button type="button" data-sample-edition="${esc(ed.key)}" aria-pressed="${ed.key === shown.key}">${esc(ed.label)}</button>`)
              .join("")}
          </div>`
        : "";
    return `<figure class="dir-sample">
      ${switcher}
      <div class="dir-sample-row">${sampleSlides(previews[shown.key])}</div>
      <figcaption class="xs muted">Your styles get your colours, logo and handle.</figcaption>
    </figure>`;
  }

  /** The first slides of the preview of a style. */
  function previewStrip(style) {
    const previews = ((style && style.previews) || []).filter((p) => p.image_url).slice(0, 4);
    return previews.map((p) => `<img src="${esc(p.image_url)}" alt="" loading="lazy" width="1080" height="1350">`).join("");
  }

  /**
   * The screen after "Make the styles". It shows the new styles and the next step,
   * so that the person knows what to do with the styles.
   */
  function doneView() {
    const made = ui.created;
    const count = made.templates.length;
    const several = count > 1;
    const styles = made.templates
      .map((t) => {
        const style = templates().find((x) => x.id === t.id);
        return `<li><div class="dir-done-strip" aria-hidden="true">${previewStrip(style)}</div><strong>${esc(t.name)}</strong></li>`;
      })
      .join("");
    const noAiImages =
      made.templates.length > 0 &&
      made.templates.every(
        (t) =>
          t.edition === "shapes_flyer" ||
          t.edition === "paper_editorial" ||
          t.edition === "dark_editorial" ||
          t.edition === "quote_cards",
      );
    return `<div class="dir-wrap">
      <section class="dir-done" aria-labelledby="dir-done-h">
        <span class="badge" data-tone="ok">${ic("check")}Brand styles ready</span>
        <h3 tabindex="-1" id="dir-done-h">Made ${plural(count, "style")} for ${esc(made.brand_name)}</h3>
        <ul class="dir-done-styles">${styles}</ul>
        <p class="hint">${
          noAiImages
            ? "These previews use sample text with your brand's colours and fonts."
            : "These previews use sample text, with simple shapes in place of the images."
        }</p>
      </section>

      <section class="dir-next" aria-labelledby="dir-next-h">
        <h3 id="dir-next-h">Next: make carousels</h3>
        <p class="muted">Paste a talk, notes or a YouTube link. Edos finds the ideas worth posting, and you pick the ones that become carousels. ${several ? "Your new styles are" : "Your new style is"} already selected.</p>
        <div class="od-cluster" style="--od-gap:16px">
          <button type="button" class="btn btn-primary btn-lg" id="dir-use-all">Make carousels</button>
          <button type="button" class="link" id="dir-again">Make more styles</button>
        </div>
        <p class="small muted">Optional: <a href="#/design/brands/${made.brand_id}">add a writing style to ${esc(made.brand_name)}</a>, so that the slides sound like you.</p>
      </section>
    </div>`;
  }

  /** " (Revibe Shapes included)" when a style of a premium theme costs no AI credits, else "". */
  function includedStyleNote(dir) {
    const free = dir.editions.find((ed) => !ed.credits);
    return free ? ` (${free.label} included)` : "";
  }

  /** The AI credits of one carousel in the styles of a theme that make images, such as "6–10 AI credits". */
  function creditRangeLabel(dir) {
    const costs = dir.editions.map((ed) => ed.credits || 0).filter((n) => n > 0);
    if (!costs.length) return "0 AI credits";
    const low = Math.min(...costs);
    const high = Math.max(...costs);
    return low === high ? plural(low, "AI credit") : `${low}–${high} AI credits`;
  }

  /** Takes the colours, the fonts, the texture and the corners from a picture that the person likes. */
  function pictureField(f) {
    const busy = f.pictureBusy;
    return `<div class="field">
      <span class="label">Start from a picture (optional)</span>
      <div class="od-cluster" style="--od-gap:12px">
        <label class="btn btn-sm" style="cursor:pointer;${busy ? "opacity:.5;pointer-events:none" : ""}">
          <input type="file" id="dir-picture" accept="image/png,image/jpeg,image/webp" hidden ${busy ? "disabled" : ""}>
          ${busy ? `${ic("spin", "ic-spin")} Reading the picture…` : f.pictureNote ? "Use another picture" : "Choose a picture"}
        </label>
      </div>
      <span class="hint">${
        f.pictureNote
          ? esc(f.pictureNote)
          : "Edos takes the colours, the fonts and the texture from a poster or a photo that you like. Included in your plan."
      }</span>
      ${f.pictureError ? `<p class="err" role="alert">${esc(f.pictureError)}</p>` : ""}
    </div>`;
  }

  /** The picture as a small PNG data URL, so the request stays small. */
  async function smallPng(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(1, PICTURE_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** Reads the style of a picture and puts it into the form. Each field stays open to change. */
  async function readPicture(file, rerender) {
    const f = ui.form;
    const dirId = f.directionId;
    f.pictureBusy = true;
    f.pictureError = "";
    rerender();
    try {
      const res = await api("/api/directions/read-picture", {
        method: "POST",
        json: { direction_id: dirId, image_base64: await smallPng(file) },
      });
      if (TWO_COLOR_META[dirId]) {
        const ground = dirId === "dark_editorial" ? res.colors.dark : res.colors.light;
        f.themeColors[dirId] = [ground, res.colors.accent];
      } else {
        f.customColors = [...res.colors.palette, ...f.customColors].slice(0, f.customColors.length);
      }
      f.useCustomColors = true;
      f.fontPairingId = res.font_pairing_id;
      f.surfaceTexture = res.surface_texture;
      f.textureTouched = true;
      f.roundedCorners = res.rounded_corners;
      f.pictureNote = res.note;
      toast("The colours, fonts and texture now follow the picture. Change any of them.");
    } catch (err) {
      f.pictureError = `Couldn't read the picture. ${err.message}`;
    } finally {
      f.pictureBusy = false;
      rerender();
    }
  }

  function coverPhotoHint(dirId) {
    if (dirId === "dark_editorial") return "Appears as a moody monochrome backdrop behind the Slide 1 headline.";
    if (dirId === "editorial_paper") return "Appears in a crisp editorial portrait frame on Slide 1.";
    if (dirId === "quote_cards") return "Appears as the circular speaker avatar on every post card.";
    if (dirId === "swiss") return "Appears in black and white inside the big circle of Slide 1.";
    return "Optional photo embedded in your style with no AI image credits.";
  }

  function coverPhotoField(dir, f) {
    if (dir.usesImages !== false) return "";
    const photos = f.brandPhotos || [];
    const strip = photos.length
      ? `<div class="dir-photo-strip" role="group" aria-label="Saved brand photos">
          <button type="button" class="dir-photo-pick dir-photo-none" data-photo-pick="" aria-pressed="${!f.coverPhotoId && !f.coverPhotoDataUri}">None</button>
          ${photos
            .map(
              (p) => `<button type="button" class="dir-photo-pick" data-photo-pick="${p.id}" aria-pressed="${f.coverPhotoId === p.id && !f.coverPhotoDataUri}" title="${esc(p.label || "Saved photo")}">
                <img src="${esc(p.url)}" alt="${esc(p.label || "Saved photo")}">
              </button>`,
            )
            .join("")}
        </div>`
      : "";
    return `<div class="field">
      <span class="label">Speaker or cover photo (optional)</span>
      ${strip}
      <div class="od-cluster" style="--od-gap:12px">
        <label class="btn btn-sm" style="cursor:pointer">
          <input type="file" id="dir-cover-photo" accept="image/png,image/jpeg,image/webp" hidden>
          ${f.coverPhotoDataUri ? "Change uploaded photo" : "Upload PNG / JPG"}
        </label>
        ${
          f.coverPhotoDataUri
            ? `<span class="dir-logo-chip"><img src="${esc(f.coverPhotoDataUri)}" alt=""><span>${esc(f.coverPhotoName || "Photo")}</span><button type="button" class="link danger" id="dir-cover-photo-clear">Remove</button></span>`
            : ""
        }
      </div>
      <span class="hint">${esc(coverPhotoHint(dir.id))} Saved to your brand for reuse.</span>
    </div>`;
  }

  function textureField(f) {
    const textures = ui.textures.length ? ui.textures : FALLBACK_TEXTURES;
    const active = textures.find((t) => t.id === f.surfaceTexture) || textures[0];
    return `<div class="field">
      <span class="label" id="dir-tex-lbl">Surface texture</span>
      <div class="seg" role="group" aria-labelledby="dir-tex-lbl">
        ${textures
          .map(
            (tx) =>
              `<button type="button" data-texture="${esc(tx.id)}" aria-pressed="${f.surfaceTexture === tx.id}">${esc(tx.label)}</button>`,
          )
          .join("")}
      </div>
      <span class="hint">${esc(active ? active.hint : "")}</span>
    </div>`;
  }

  function view() {
    const dir = currentDirection();
    if (!dir) {
      return `<div class="empty"><h2>No themes found</h2><p>Restart the server to load the built-in themes.</p></div>`;
    }
    if (ui.created) return doneView();
    const f = ui.form;
    const preset = dir.palettePresets.find((p) => p.id === f.palettePresetId) || dir.palettePresets[0];

    const usesImages = dir.usesImages !== false;
    const activeColors = activeColorsFor(f, dir.id);
    const colorLabels = TWO_COLOR_META[dir.id] ? TWO_COLOR_META[dir.id].labels : null;

    const isPremium = dir.tier === "premium";

    return `<div class="dir-wrap">
      ${themePicker(dir)}
      <section class="dir-hero">
        <div class="od-stack" style="--od-gap:8px">
          <div class="od-cluster" style="--od-gap:10px">
            <span class="sect-label" style="margin:0">Theme</span>
            ${
              isPremium
                ? `<span class="premium-pill">Premium · More tokens</span>`
                : `<span class="badge" data-tone="info">${ic("check")}Standard</span>`
            }
          </div>
          <h2>${esc(dir.name)}</h2>
          <p class="muted" style="max-width:68ch">${esc(dir.description)}</p>
          ${sampleView(dir)}
          ${premiumNote(dir)}
          ${modeNote(dir)}
        </div>
      </section>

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
              <span class="hint">Edos uses this to understand your brand.</span>
            </div>
            ${
              tones
                ? `<div class="field">
                    <label class="label" for="dir-tone">Writing tone</label>
                    <select class="select" id="dir-tone">${tones.selectOptionsHTML(f.toneKey)}</select>
                    ${
                      tones.sampleFor(f.toneKey)
                        ? `<span class="hint">“${esc(tones.sampleFor(f.toneKey))}”</span>`
                        : `<span class="hint">You can change or create custom tones anytime on the Brands page.</span>`
                    }
                  </div>`
                : ""
            }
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
            ${coverPhotoField(dir, f)}
          </div>

          <div class="dir-card">
            <h3>2. Colours and fonts</h3>
            <p class="small muted">${esc(dir.colorHint || "Each slide uses a different colour from the set. Edos keeps the text easy to read.")}</p>
            ${pictureField(f)}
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
                      ${activeColors
                        .map(
                          (hex, idx) => `<label class="dir-color-pick">
                            ${colorLabels ? `<span class="xs muted">${esc(colorLabels[idx] || "")}</span>` : ""}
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

            ${
              dir.surfaceOptions === false
                ? ""
                : `${textureField(f)}

            <label class="rc-check small">
              <input type="checkbox" id="dir-round" ${f.roundedCorners ? "checked" : ""}>
              Rounded corners
            </label>`
            }
          </div>
        </div>

        <div class="dir-card">
          <h3>${usesImages ? "3. Images and styles" : "3. Style to make"}</h3>
          <p class="small muted">${
            dir.editions.length > 1
              ? "Pick the styles to make. You can make more than one at once."
              : usesImages
                ? "This theme makes one style, with AI images on its slides."
                : "Pure typography — ready to run right away with no image key."
          }</p>

          ${
            dir.mascotOption
              ? `<div class="field">
                  <span class="label" id="dir-vmode-lbl">Images</span>
                  <div class="seg" role="group" aria-labelledby="dir-vmode-lbl">
                    <button type="button" data-vmode="3d_object" aria-pressed="${f.visualMode === "3d_object"}">3D objects</button>
                    <button type="button" data-vmode="3d_mascot" aria-pressed="${f.visualMode === "3d_mascot"}">3D mascot</button>
                  </div>
                  <span class="hint">This choice is for the 3D Flyer. The 2D Flyer gets flat 2D illustrations, Revibe Photo gets AI photos, and Revibe Shapes draws flat shapes in your colours with no image key.</span>
                </div>`
              : ""
          }

          ${
            dir.mascotOption && f.visualMode === "3d_mascot"
              ? `<div class="dir-mascot-box">
                  <div class="field" style="flex:1;min-width:240px">
                    <label class="label" for="dir-char">Describe your mascot</label>
                    <input class="input" id="dir-char" type="text" maxlength="220" placeholder="e.g. A smiling red scotch-bonnet chilli pepper wearing a gold luchador mask" value="${esc(f.characterBrief)}">
                    <span class="hint">Edos keeps the same mascot on every slide.</span>
                    <div class="od-cluster" style="margin-top:8px;--od-gap:10px">
                      <button type="button" class="btn btn-sm" id="dir-gen-sheet" ${f.sheetBusy ? "disabled" : ""}>
                        ${f.sheetBusy ? `${ic("spin", "ic-spin")} Making the mascot…` : f.characterSheetDataUrl ? "Make a new one · 2 AI credits" : "Preview the mascot · 2 AI credits"}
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
            <span class="label">${dir.editions.length > 1 ? "Styles to make" : "Included style"}</span>
            <div class="dir-editions">
              ${dir.editions
                .map((ed) => {
                  const cover = dir.previews && dir.previews[ed.key] ? dir.previews[ed.key][0] : null;
                  return `<label class="dir-edition">
                    <input type="checkbox" data-edition="${esc(ed.key)}" ${f.editions[ed.key] ? "checked" : ""} ${dir.editions.length === 1 ? "disabled" : ""}>
                    <div>
                      <div class="od-cluster" style="--od-gap:8px">
                        <strong>${esc(ed.label)}</strong>
                        ${
                          isPremium
                            ? ed.credits
                              ? `<span class="premium-pill">${plural(ed.credits, "AI credit")}</span>`
                              : `<span class="soon-pill">Included · 0 AI credits</span>`
                            : ""
                        }
                      </div>
                      <p class="small muted">${esc(ed.summary)}</p>
                    </div>
                    ${cover ? `<img class="dir-edition-cover" src="${esc(cover)}" alt="" width="540" height="675">` : ""}
                  </label>`;
                })
                .join("")}
            </div>
          </div>

          <p class="err" id="dir-err" ${f.error ? "" : "hidden"}>${esc(f.error)}</p>

          <div class="formbar">
            <button type="submit" class="btn btn-primary btn-lg" id="dir-submit" ${f.busy ? "disabled" : ""}>
              ${
                f.busy
                  ? `${ic("spin", "ic-spin")} ${dir.editions.length > 1 ? "Making the styles…" : "Making the style…"}`
                  : dir.editions.length > 1
                    ? "Make the styles"
                    : "Make the style"
              }
            </button>
          </div>
        </div>
      </form>
    </div>`;
  }

  function selectedEditions() {
    const f = ui.form;
    const dir = currentDirection();
    const allowed = new Set((dir?.editions || []).map((e) => e.key));
    const out = Object.entries(f.editions)
      .filter(([k, on]) => allowed.has(k) && Boolean(on))
      .map(([k]) => k);
    return out.length ? out : [dir?.editions?.[0]?.key || "3d_flyer"];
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
        const list = activeColorsFor(f, f.directionId);
        list[idx] = e.target.value.toUpperCase();
        const span = e.target.parentElement.querySelector(".mono");
        if (span) span.textContent = list[idx];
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
      } else if (t.id === "dir-tone") {
        f.toneKey = t.value;
        rerender();
      } else if (t.id === "dir-font") {
        f.fontPairingId = t.value;
        rerender();
      } else if (t.id === "dir-round") {
        f.roundedCorners = t.checked;
      } else if (t.dataset && t.dataset.edition) {
        f.editions[t.dataset.edition] = t.checked;
      } else if (t.id === "dir-picture" && t.files && t.files[0]) {
        readPicture(t.files[0], rerender);
      } else if (t.id === "dir-logo" && t.files && t.files[0]) {
        const file = t.files[0];
        const reader = new FileReader();
        reader.onload = () => {
          f.logoDataUri = String(reader.result || "");
          f.logoName = file.name;
          rerender();
        };
        reader.readAsDataURL(file);
      } else if (t.id === "dir-cover-photo" && t.files && t.files[0]) {
        const file = t.files[0];
        if (file.size > MAX_PHOTO_BYTES) {
          f.error = "Photo is too large. Keep uploads under 5 MB.";
          rerender();
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          f.coverPhotoDataUri = String(reader.result || "");
          f.coverPhotoName = file.name;
          f.coverPhotoId = null;
          f.error = "";
          rerender();
        };
        reader.readAsDataURL(file);
      }
    };

    root.onclick = async (e) => {
      const dirBtn = e.target.closest("[data-dir-pick]");
      if (dirBtn) {
        syncInputs();
        const chosen = ui.directions.find((d) => d.id === dirBtn.dataset.dirPick);
        if (chosen) {
          ui.sampleEdition = null;
          f.textureTouched = false;
          syncThemeDefaults(chosen);
          rerender();
        }
        return;
      }

      const texBtn = e.target.closest("[data-texture]");
      if (texBtn) {
        syncInputs();
        f.surfaceTexture = texBtn.dataset.texture;
        f.textureTouched = true;
        rerender();
        return;
      }

      const photoBtn = e.target.closest("[data-photo-pick]");
      if (photoBtn) {
        syncInputs();
        const raw = photoBtn.dataset.photoPick;
        f.coverPhotoId = raw ? Number(raw) : null;
        f.coverPhotoDataUri = null;
        f.coverPhotoName = "";
        rerender();
        return;
      }

      if (e.target.closest("#dir-cover-photo-clear")) {
        syncInputs();
        f.coverPhotoDataUri = null;
        f.coverPhotoName = "";
        rerender();
        return;
      }

      const sampleBtn = e.target.closest("[data-sample-edition]");
      if (sampleBtn) {
        syncInputs();
        ui.sampleEdition = sampleBtn.dataset.sampleEdition;
        rerender();
        return;
      }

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
        // The choice is for the 3D Flyer, so the 3D Flyer goes on.
        f.editions["3d_flyer"] = true;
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
          onCreditsChanged?.();
          toast("Mascot ready.");
        } catch (err) {
          f.error = err.message;
          onCreditsChanged?.();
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

      // Back to the form. It keeps the brand, so the next styles go into the same brand.
      if (e.target.closest("#dir-again")) {
        ui.created = null;
        rerender();
        document.querySelector(".dir-wrap")?.scrollIntoView({ block: "start" });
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
        let made = false;
        try {
          const usesImages = currentDirection()?.usesImages !== false;
          const out = await api("/api/directions/compile", {
            method: "POST",
            json: {
              direction_id: f.directionId,
              brand_id: f.brandId ?? undefined,
              brand_name: f.brandName.trim(),
              brand_brief: f.brandBrief.trim(),
              tone_key: f.toneKey || undefined,
              handle: f.handle.trim(),
              website: f.website.trim(),
              palette_preset_id: f.palettePresetId,
              colors: f.useCustomColors ? activeColorsFor(f, f.directionId) : [],
              font_pairing_id: f.fontPairingId,
              surface_texture: f.surfaceTexture,
              rounded_corners: f.roundedCorners,
              logo_data_uri: f.logoDataUri,
              cover_photo_id: usesImages ? undefined : f.coverPhotoId ?? undefined,
              cover_photo_data_uri: usesImages ? undefined : f.coverPhotoDataUri || undefined,
              cover_photo_label:
                usesImages || !f.coverPhotoName ? undefined : f.coverPhotoName.replace(/\.[^.]+$/, "").slice(0, 60),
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
          f.coverPhotoDataUri = null;
          f.coverPhotoName = "";
          await onTemplatesCreated(
            (out.templates || []).map((t) => t.id),
            false,
            out.brand_id,
          );
          onCreditsChanged?.();
          made = true;
        } catch (err) {
          f.error = err.message;
          onCreditsChanged?.();
        } finally {
          f.busy = false;
          rerender();
        }
        // The done screen takes the place of the form. The page moves up to it from the
        // bottom of the form, and its heading gets the focus for screen readers.
        if (made) {
          document.querySelector(".dir-done")?.scrollIntoView({ block: "start" });
          document.getElementById("dir-done-h")?.focus({ preventScroll: true });
        }
      };
    }
  }

  return { ui, load, useBrand, view, bind };
}
