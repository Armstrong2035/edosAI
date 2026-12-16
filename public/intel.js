/* ======================================================================
   Carousel Intelligence screen (#/intel and #/intel/studies/:id).
   Scans TikTok, Instagram and YouTube for outlier carousels, deconstructs
   their slides, writes a study, saves proposed Edos archetypes, and sends
   winning carousel slides straight into the Template Editor.
   ====================================================================== */

const PLAT_LABEL = {
  tiktok: "TikTok",
  instagram: "Instagram",
  youtube: "YouTube",
};

export function createIntelModule(deps) {
  const { api, esc, ic, badge, RSTATE, when, plural, toast, confirmDlg, loadArchetypes, openRecreateFromUrls, brandList, reloadBrands } = deps;

  const STYLE_KIND = { hook: "First slide", story: "Story", words: "Wording", ending: "Last slide" };

  const ui = {
    watchlist: [],
    studies: [],
    study: null,
    form: {
      title: "",
      platforms: { tiktok: true, instagram: true, youtube: true },
      useWatchlist: true,
      queries: "",
      extraTargets: "",
      maxPerTarget: 15,
      topOutliers: 6,
      busy: false,
    },
    wlForm: { platform: "instagram", handle: "", label: "", busy: false },
    styleBrandId: null, // the brand that the writing style of a report goes to
  };

  async function loadOverview() {
    const [watchlist, studies] = await Promise.all([
      api("/api/intel/watchlist").catch(() => []),
      api("/api/intel/studies").catch(() => []),
    ]);
    ui.watchlist = watchlist;
    ui.studies = studies;
  }

  async function loadStudy(id) {
    ui.study = await api(`/api/intel/studies/${id}`);
    return ui.study;
  }

  function scannerBanner(health) {
    if (!health) return "";
    if (health.intelScanner === "needs_apify_token") {
      return `<p class="note" data-tone="warn">${ic("alert")}<span><strong>Live scanning is off.</strong> Set <code>APIFY_TOKEN</code> on the server to scan real TikTok, Instagram and YouTube posts.</span></p>`;
    }
    if (health.intelScanner === "mock") {
      return `<p class="note">${ic("clock")}<span><strong>Sample data.</strong> Reports use built-in sample posts until the server has its API keys.</span></p>`;
    }
    const vis =
      health.visionDeconstruct && health.visionDeconstruct !== "text_fallback"
        ? "Edos looks at the slides of each top post"
        : "Edos reads captions only. Set OPENAI_API_KEY on the server to look at the slides";
    return `<p class="small muted" style="margin-bottom:var(--s4)">Live scanning is on · ${vis}.</p>`;
  }

  function viewOverview(health) {
    const f = ui.form;
    const wl = ui.watchlist;
    const activeCount = wl.filter((w) => w.active).length;

    return `<div class="wrap intel">
      <div class="head">
        <h1 tabindex="-1" class="pfocus">Research</h1>
        <p>Find the carousels that beat a creator's usual numbers, see why they work, and turn them into formats and styles.</p>
      </div>
      ${scannerBanner(health)}

      <div class="intel-grid">
        <section class="intel-panel" aria-labelledby="intel-new-h">
          <h2 id="intel-new-h">New report</h2>
          <form id="intel-study-form" class="od-stack" style="--od-gap:var(--s4);margin-top:var(--s4)" novalidate>
            <div class="field">
              <label class="label" for="is-title">Report name <span class="muted" style="font-weight:400">(optional)</span></label>
              <input class="input" id="is-title" maxlength="120" placeholder="e.g. Church & faith carousels — Q4" value="${esc(f.title)}">
            </div>

            <div class="field">
              <span class="label">Platforms</span>
              <div class="intel-checks">
                ${["tiktok", "instagram", "youtube"]
                  .map(
                    (p) => `<label class="intel-chk"><input type="checkbox" data-plat="${p}" ${f.platforms[p] ? "checked" : ""}><span>${PLAT_LABEL[p]}${p === "youtube" ? ' <span class="xs muted">(Community + Shorts/videos)</span>' : ""}</span></label>`,
                  )
                  .join("")}
              </div>
            </div>

            <label class="intel-chk">
              <input type="checkbox" id="is-use-wl" ${f.useWatchlist ? "checked" : ""}>
              <span>Include the creators you track (${activeCount})</span>
            </label>

            <div class="field">
              <label class="label" for="is-queries">Keywords or hashtags <span class="muted" style="font-weight:400">(separate with commas)</span></label>
              <input class="input" id="is-queries" placeholder="e.g. #biblestudy, christian carousel, sermon notes" value="${esc(f.queries)}">
            </div>

            <div class="field">
              <label class="label" for="is-extra">Extra accounts or URLs <span class="muted" style="font-weight:400">(optional)</span></label>
              <textarea class="textarea" id="is-extra" rows="2" placeholder="e.g. instagram:@thegodprotocol, tiktok:@creator, https://youtube.com/@bibleproject">${esc(f.extraTargets)}</textarea>
              <span class="hint">Prefix with <code>tiktok:</code>, <code>instagram:</code> or <code>youtube:</code>, or paste profile URLs.</span>
            </div>

            <div class="intel-two">
              <div class="field">
                <label class="label" for="is-max">Posts per account</label>
                <input class="input" id="is-max" type="number" min="3" max="50" value="${f.maxPerTarget}">
              </div>
              <div class="field">
                <label class="label" for="is-top">Top posts to study</label>
                <input class="input" id="is-top" type="number" min="1" max="15" value="${f.topOutliers}">
              </div>
            </div>

            <p class="err" id="is-err" hidden></p>
            <div>
              <button class="btn btn-primary btn-lg" type="submit" id="is-go" ${f.busy ? "disabled" : ""}>
                ${f.busy ? `${ic("spin", "ic-spin")} Starting…` : "Find top posts"}
              </button>
            </div>
          </form>
        </section>

        <section class="intel-panel" aria-labelledby="intel-wl-h">
          <div class="od-row" style="justify-content:space-between">
            <h2 id="intel-wl-h">Creators you track</h2>
            <span class="xs muted">${plural(wl.length, "account")}</span>
          </div>
          <p class="small muted" style="margin-top:4px">Edos compares each post with the creator's usual numbers. Scan 10 or more posts per account for the best results.</p>

          <form id="intel-wl-form" class="intel-wl-add" novalidate>
            <label class="sr-only" for="wl-plat">Platform</label>
            <select class="select" id="wl-plat">
              ${["instagram", "tiktok", "youtube"]
                .map((p) => `<option value="${p}" ${ui.wlForm.platform === p ? "selected" : ""}>${PLAT_LABEL[p]}</option>`)
                .join("")}
            </select>
            <label class="sr-only" for="wl-handle">Handle or URL</label>
            <input class="input" id="wl-handle" placeholder="@handle or profile URL" value="${esc(ui.wlForm.handle)}">
            <button class="btn" type="submit" ${ui.wlForm.busy ? "disabled" : ""}>${ic("plus")} Add</button>
          </form>
          <p class="err" id="wl-err" hidden></p>

          ${
            wl.length
              ? `<ul class="intel-wl-list">${wl
                  .map(
                    (item) => `<li class="intel-wl-row ${item.active ? "" : "is-off"}">
                    <label class="intel-chk od-fill">
                      <input type="checkbox" data-wl-toggle="${item.id}" ${item.active ? "checked" : ""}>
                      <span class="intel-plat" data-p="${esc(item.platform)}">${esc(PLAT_LABEL[item.platform] || item.platform)}</span>
                      <span class="mono">@${esc(item.handle)}</span>
                    </label>
                    <button type="button" class="link danger" data-wl-del="${item.id}" aria-label="Remove @${esc(item.handle)}">Remove</button>
                  </li>`,
                  )
                  .join("")}</ul>`
              : `<p class="small muted" style="margin-top:var(--s4)">No creators yet. Add creators in your niche to spot their best carousels.</p>`
          }
        </section>
      </div>

      <section class="recent" aria-labelledby="intel-past-h">
        <h2 id="intel-past-h">Reports</h2>
        ${
          ui.studies.length
            ? `<ul class="rows">${ui.studies
                .map(
                  (s) => `<li><a class="rowlink" href="#/intel/studies/${s.id}">
                    <span class="t">${esc(s.title)}</span>
                    <span class="m">${esc(s.platforms.map((p) => PLAT_LABEL[p] || p).join(" · "))} · ${
                      s.status === "complete"
                        ? `${plural(s.post_count, "post")} ranked, ${plural(s.analyzed_count, "top post")} studied${s.headline ? ` — ${esc(s.headline)}` : ""}`
                        : s.status === "failed"
                          ? esc(s.error || "Failed")
                          : esc(s.step)
                    }</span>
                    <span class="s">${badge(RSTATE, s.status)}<span class="d">${esc(when(s.created_at))}</span></span>
                  </a></li>`,
                )
                .join("")}</ul>`
            : `<p class="small muted">No reports yet.</p>`
        }
      </section>
    </div>`;
  }

  function bindOverview(rerender) {
    const sf = document.getElementById("intel-study-form");
    const wf = document.getElementById("intel-wl-form");

    sf?.addEventListener("input", (e) => {
      const t = e.target;
      if (t.id === "is-title") ui.form.title = t.value;
      else if (t.id === "is-queries") ui.form.queries = t.value;
      else if (t.id === "is-extra") ui.form.extraTargets = t.value;
      else if (t.id === "is-max") ui.form.maxPerTarget = Number(t.value) || 15;
      else if (t.id === "is-top") ui.form.topOutliers = Number(t.value) || 6;
    });

    sf?.addEventListener("change", (e) => {
      const t = e.target;
      if (t.dataset.plat) ui.form.platforms[t.dataset.plat] = t.checked;
      else if (t.id === "is-use-wl") ui.form.useWatchlist = t.checked;
    });

    sf?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("is-err");
      errEl.hidden = true;
      const platforms = Object.entries(ui.form.platforms)
        .filter(([, on]) => on)
        .map(([k]) => k);
      ui.form.busy = true;
      rerender();
      try {
        const out = await api("/api/intel/studies", {
          method: "POST",
          json: {
            title: ui.form.title || undefined,
            platforms,
            use_watchlist: ui.form.useWatchlist,
            queries: ui.form.queries,
            extra_targets: ui.form.extraTargets,
            max_per_target: ui.form.maxPerTarget,
            top_outliers: ui.form.topOutliers,
          },
        });
        ui.form.busy = false;
        ui.form.title = "";
        location.hash = `#/intel/studies/${out.id}`;
      } catch (err) {
        ui.form.busy = false;
        rerender();
        const freshErr = document.getElementById("is-err");
        if (freshErr) {
          freshErr.textContent = err.message;
          freshErr.hidden = false;
        }
      }
    });

    wf?.addEventListener("input", (e) => {
      if (e.target.id === "wl-handle") ui.wlForm.handle = e.target.value;
    });
    wf?.addEventListener("change", (e) => {
      if (e.target.id === "wl-plat") ui.wlForm.platform = e.target.value;
    });
    wf?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const handle = ui.wlForm.handle.trim();
      if (!handle) {
        document.getElementById("wl-handle")?.focus();
        return;
      }
      ui.wlForm.busy = true;
      try {
        await api("/api/intel/watchlist", {
          method: "POST",
          json: { platform: ui.wlForm.platform, handle },
        });
        ui.wlForm.handle = "";
        ui.wlForm.busy = false;
        await loadOverview();
        rerender();
        toast("Creator added.");
      } catch (err) {
        ui.wlForm.busy = false;
        const el = document.getElementById("wl-err");
        if (el) {
          el.textContent = err.message;
          el.hidden = false;
        }
      }
    });

    document.querySelector(".intel")?.addEventListener("change", async (e) => {
      const id = e.target.dataset?.wlToggle;
      if (!id) return;
      try {
        await api(`/api/intel/watchlist/${id}`, { method: "PUT", json: { active: e.target.checked } });
        await loadOverview();
        rerender();
      } catch (err) {
        toast(err.message);
      }
    });

    document.querySelector(".intel")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-wl-del]");
      if (!btn) return;
      try {
        await api(`/api/intel/watchlist/${btn.dataset.wlDel}`, { method: "DELETE" });
        await loadOverview();
        rerender();
      } catch (err) {
        toast(err.message);
      }
    });
  }

  function metricsLine(m) {
    const parts = [];
    if (m.views !== null && m.views !== undefined) parts.push(`${Number(m.views).toLocaleString()} views`);
    parts.push(`${Number(m.likes || 0).toLocaleString()} likes`);
    parts.push(`${Number(m.comments || 0).toLocaleString()} comments`);
    if (m.shares !== null && m.shares !== undefined) parts.push(`${Number(m.shares).toLocaleString()} shares`);
    if (m.saves !== null && m.saves !== undefined) parts.push(`${Number(m.saves).toLocaleString()} saves`);
    return parts.join(" · ");
  }

  function renderPostCard(p, rank) {
    const a = p.analysis;
    const slides = p.local_slide_urls && p.local_slide_urls.length ? p.local_slide_urls : p.slide_urls || [];
    const canRecreate = p.kind === "carousel" && p.local_slide_urls && p.local_slide_urls.length > 0;

    return `<article class="intel-post">
      <div class="intel-post-top">
        <span class="mono xs muted">#${rank}</span>
        <span class="intel-plat" data-p="${esc(p.platform)}">${esc(PLAT_LABEL[p.platform] || p.platform)} ${p.kind === "video" ? "Video/Short" : "Carousel"}</span>
        <strong>@${esc(p.author_handle)}</strong>
        <span class="intel-mult">${esc(p.outlier_reason)}</span>
        <span class="od-fill"></span>
        ${canRecreate ? `<button type="button" class="btn btn-sm" data-intel-recreate="${p.id}">Use as a style</button>` : ""}
        <a class="link" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">View post ↗</a>
      </div>

      <p class="small muted">${esc(metricsLine(p.metrics))}${p.slide_urls?.length ? ` · ${plural(p.slide_urls.length, "slide")}` : ""}</p>

      ${
        slides.length
          ? `<div class="intel-strip">${slides
              .slice(0, 8)
              .map(
                (u, idx) =>
                  `<figure class="intel-slide"><img src="${esc(u)}" alt="Slide ${idx + 1} from @${esc(p.author_handle)}" loading="lazy"><figcaption class="mono xs">0${idx + 1}</figcaption></figure>`,
              )
              .join("")}</div>`
          : ""
      }

      ${
        a
          ? `<div class="intel-analysis">
              <div class="intel-hook-line"><span class="xs muted">HOOK</span><p><strong>“${esc(a.hook_text)}”</strong></p></div>
              <div class="intel-a-grid">
                <div><span class="xs muted">Why the hook works</span><p class="small">${esc(a.hook_mechanism)}</p></div>
                <div><span class="xs muted">How it flows</span><p class="small">${esc(a.narrative_arc)}</p></div>
                <div><span class="xs muted">Look ${a.visual_inspected ? "(from the slides)" : "(from the caption)"}</span><p class="small">${esc(a.visual_style)}</p></div>
                <div><span class="xs muted">Why it did well</span><p class="small">${esc(a.why_it_performed)}</p></div>
              </div>
              ${
                a.slides && a.slides.length
                  ? `<details class="disc"><summary>Slide by slide (${a.slides.length})</summary>
                      <ol class="intel-slist">${a.slides
                        .map(
                          (s) =>
                            `<li><span class="mono xs muted">${String(s.slide_index).padStart(2, "0")} · ${esc(s.role)} · ${plural(s.word_count, "word")}</span><span>${esc(s.extracted_text)}</span></li>`,
                        )
                        .join("")}</ol>
                    </details>`
                  : ""
              }
            </div>`
          : `<p class="small">${esc((p.caption || p.title || "").slice(0, 260))}</p>`
      }
    </article>`;
  }

  /** A count from the stats: "8", or "6–9 (median 8)" for the range of the lower and the upper quartile. */
  const spread = ([low, median, high]) => (low === high ? `${median}` : `${low}–${high} (median ${median})`);

  /** The writing style of a report: the rules with their evidence, the word counts, and the save to a brand. */
  function writingStyleHTML(s) {
    const style = s.writing_style;
    if (!style && !s.writing_style_error) return "";
    const head = `<h2 id="ws-h">Writing style</h2>`;
    if (!style) {
      return `<section class="intel-panel" style="margin-top:var(--s5)" aria-labelledby="ws-h">${head}<p class="small muted">${esc(s.writing_style_error)}</p></section>`;
    }
    const st = style.stats;
    const counts = st
      ? [
          ["Slides in a post", spread(st.slides)],
          ["Words on the first slide", `about ${st.first_slide_words}`],
          ["Words on a middle slide", spread(st.middle_slide_words)],
          ...(st.last_slide_words !== null ? [["Words on the last slide", `about ${st.last_slide_words}`]] : []),
        ]
      : [];
    const rules = style.rules.length
      ? `<ul class="ws-rules">${style.rules
          .map(
            (r) =>
              `<li><span class="xs muted">${esc(STYLE_KIND[r.kind] || r.kind)}</span><p class="small">${esc(r.text)}</p><p class="xs muted">${plural(r.posts, "post")} · ${plural(r.creators, "creator")}</p></li>`,
          )
          .join("")}</ul>`
      : `<p class="small muted">No rule is shared by two or more creators.</p>`;
    const stats = counts.length
      ? `<dl class="ws-stats">${counts.map(([k, v]) => `<div><dt class="xs muted">${esc(k)}</dt><dd><strong>${esc(v)}</strong></dd></div>`).join("")}</dl>
         <p class="xs muted">The counts come from the slides of ${plural(st.posts, "post")}.</p>`
      : "";
    return `<section class="intel-panel" style="margin-top:var(--s5)" aria-labelledby="ws-h">
      ${head}
      <p class="small muted">From ${plural(style.post_count, "top post")} by ${plural(style.creator_count, "creator")}. Edos keeps a rule only when two or more creators use it.</p>
      ${rules}
      ${stats}
      ${style.rules.length || counts.length ? saveStyleHTML() : ""}
    </section>`;
  }

  /** The brand picker and the button that save a writing style to a brand. */
  function saveStyleHTML() {
    const list = brandList();
    if (!list.length) return `<p class="hint">Make a brand on the Brands screen. Then you can save this writing style to it.</p>`;
    const picked = list.some((b) => b.id === ui.styleBrandId) ? ui.styleBrandId : list[0].id;
    const options = list.map((b) => `<option value="${b.id}" ${b.id === picked ? "selected" : ""}>${esc(b.name)}</option>`).join("");
    return `<form class="ws-save" id="ws-save" novalidate>
        <div class="field"><label class="label" for="ws-brand">Brand</label><select class="select" id="ws-brand">${options}</select></div>
        <button class="btn btn-primary" type="submit">Save to brand</button>
      </form>
      <p class="hint">Edos writes the slides of the brand in this style. This replaces the writing style that the brand has now. You can change the text on the Brands screen.</p>`;
  }

  function viewStudyDetail(s) {
    const r = s.summary;
    const isRunning = s.status === "pending" || s.status === "running";

    return `<div class="wrap intel-detail">
      <a class="crumb" href="#/intel">${ic("left")}Research</a>
      <div class="thead">
        <div class="thead-top">
          <h1 tabindex="-1" class="pfocus">${esc(s.title)}</h1>
          <div class="od-cluster">
            ${s.markdown ? `<a class="btn" href="/api/intel/studies/${s.id}/markdown">${ic("download")}Download</a>` : ""}
            <button type="button" class="btn" id="intel-del-study">${ic("trash")}Delete</button>
          </div>
        </div>
        <div class="progress">
          ${badge(RSTATE, s.status)}
          <span class="muted">${esc(s.config.platforms.map((p) => PLAT_LABEL[p] || p).join(" · "))} · ${plural(s.post_count, "post")} ranked · ${plural(s.analyzed_count, "top post")} studied · ${esc(when(s.created_at))}</span>
        </div>
      </div>

      ${
        isRunning
          ? `<div class="waiting"><p><strong>${ic("spin", "ic-spin")} ${esc(s.step)}</strong></p><p class="small muted">This page updates by itself as Edos works.</p></div>`
          : s.status === "failed"
            ? `<p class="note" data-tone="err">${ic("alert")}<span><strong>The report failed:</strong> ${esc(s.error || "Unknown error")}</span></p>`
            : ""
      }

      ${
        r
          ? `<section class="intel-report">
              <div class="intel-callout">
                <span class="xs muted">KEY FINDING</span>
                <h2>${esc(r.headline)}</h2>
                <div class="intel-exec">${esc(r.executive_summary)
                  .split(/\n{2,}/)
                  .map((para) => `<p>${para}</p>`)
                  .join("")}</div>
              </div>

              <div class="intel-two-col">
                <section class="intel-panel">
                  <h2>Hooks that work</h2>
                  <div class="od-stack" style="--od-gap:var(--s4);margin-top:var(--s3)">
                    ${r.hook_patterns
                      .map(
                        (h) => `<div class="intel-item">
                        <h3>${esc(h.name)}</h3>
                        <p class="mono small intel-formula">${esc(h.formula)}</p>
                        <p class="small muted">${esc(h.why_it_works)}</p>
                        ${h.examples?.length ? `<p class="xs muted">e.g. ${esc(h.examples.join(" · "))}</p>` : ""}
                      </div>`,
                      )
                      .join("")}
                  </div>
                </section>

                <section class="intel-panel">
                  <h2>Pacing and look</h2>
                  <div class="od-stack" style="--od-gap:var(--s3);margin-top:var(--s3)">
                    <div><span class="xs muted">BEST SLIDE COUNT</span><p><strong>${r.pacing_and_structure.ideal_slide_range[0]}–${r.pacing_and_structure.ideal_slide_range[1]} slides</strong></p></div>
                    <div><span class="xs muted">WORDS PER SLIDE</span><p class="small">${esc(r.pacing_and_structure.density_rule)}</p></div>
                    ${
                      r.pacing_and_structure.progression_patterns?.length
                        ? `<div><span class="xs muted">FLOW</span><ul class="intel-bullets">${r.pacing_and_structure.progression_patterns.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`
                        : ""
                    }
                    ${
                      r.visual_principles?.length
                        ? `<div><span class="xs muted">LOOK</span><ul class="intel-bullets">${r.visual_principles.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`
                        : ""
                    }
                    ${
                      r.topic_and_angle_signals?.length
                        ? `<div><span class="xs muted">TOPICS AND ANGLES</span><ul class="intel-bullets">${r.topic_and_angle_signals.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`
                        : ""
                    }
                  </div>
                </section>
              </div>

              <section class="intel-panel" style="margin-top:var(--s5)">
                <div class="od-row" style="justify-content:space-between;flex-wrap:wrap">
                  <div>
                    <h2>Formats to try</h2>
                    <p class="small muted">Based on the top posts. Save one to use it on Create.</p>
                  </div>
                </div>
                <div class="intel-arch-grid">
                  ${r.proposed_archetypes
                    .map(
                      (a, idx) => `<div class="intel-arch-card">
                      <div class="od-row" style="justify-content:space-between">
                        <h3>${esc(a.name)}</h3>
                        <span class="mono xs muted">${a.min_slides}–${a.max_slides} slides</span>
                      </div>
                      <p class="small muted">${esc(a.description)}</p>
                      <p class="small intel-arch-inst">${esc(a.instruction)}</p>
                      <div>
                        ${
                          a.saved_key
                            ? `<span class="badge" data-tone="ok">${ic("check")}Saved</span>`
                            : `<button type="button" class="btn btn-primary btn-sm" data-save-arch="${idx}">Save format</button>`
                        }
                      </div>
                    </div>`,
                    )
                    .join("")}
                </div>
              </section>
            </section>`
          : ""
      }

      ${writingStyleHTML(s)}

      ${
        s.posts && s.posts.length
          ? `<section style="margin-top:var(--s6)">
              <h2 style="margin-bottom:var(--s4)">Top posts (${s.posts.length})</h2>
              <div class="od-stack" style="--od-gap:var(--s4)">
                ${s.posts.map((p, idx) => renderPostCard(p, idx + 1)).join("")}
              </div>
            </section>`
          : ""
      }
    </div>`;
  }

  function bindStudyDetail(s, rerender) {
    document.getElementById("intel-del-study")?.addEventListener("click", () => {
      confirmDlg("Delete this report?", `This removes “${s.title}” and its saved slide images.`, "Delete", async () => {
        try {
          await api(`/api/intel/studies/${s.id}`, { method: "DELETE" });
          toast("Report deleted.");
          location.hash = "#/intel";
        } catch (err) {
          toast(err.message);
        }
      });
    });

    const styleForm = document.getElementById("ws-save");
    styleForm?.addEventListener("change", (e) => {
      if (e.target.id === "ws-brand") ui.styleBrandId = Number(e.target.value);
    });
    styleForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const brandId = Number(document.getElementById("ws-brand").value);
      const button = styleForm.querySelector("button[type=submit]");
      button.disabled = true;
      try {
        const brand = await api(`/api/intel/studies/${s.id}/writing-style/save`, { method: "POST", json: { brand_id: brandId } });
        await reloadBrands();
        toast(`Saved the writing style to ${brand.name}.`);
      } catch (err) {
        toast(`Couldn't save the writing style. ${err.message}`);
      } finally {
        button.disabled = false;
      }
    });

    document.querySelector(".intel-detail")?.addEventListener("click", async (e) => {
      const saveBtn = e.target.closest("[data-save-arch]");
      if (saveBtn) {
        const idx = Number(saveBtn.dataset.saveArch);
        saveBtn.disabled = true;
        try {
          const out = await api(`/api/intel/studies/${s.id}/archetypes/${idx}/save`, { method: "POST" });
          await loadArchetypes();
          await loadStudy(s.id);
          rerender();
          toast("Format saved.");
        } catch (err) {
          saveBtn.disabled = false;
          toast(err.message);
        }
        return;
      }

      const rcBtn = e.target.closest("[data-intel-recreate]");
      if (rcBtn) {
        const post = s.posts.find((p) => p.id === Number(rcBtn.dataset.intelRecreate));
        if (!post || !post.local_slide_urls?.length) return;
        const urls = post.local_slide_urls;
        const picked = urls.length <= 3 ? urls : [urls[0], urls[1], urls[urls.length - 1]];
        rcBtn.disabled = true;
        rcBtn.textContent = "Loading slides…";
        try {
          await openRecreateFromUrls(picked, `${post.author_handle} ${post.platform}`);
        } catch (err) {
          rcBtn.disabled = false;
          rcBtn.textContent = "Use as a style";
          toast(`Couldn't load the slides. ${err.message}`);
        }
      }
    });
  }

  return {
    ui,
    loadOverview,
    loadStudy,
    viewOverview,
    bindOverview,
    viewStudyDetail,
    bindStudyDetail,
  };
}
