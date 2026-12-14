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
  const { api, esc, ic, badge, RSTATE, when, plural, toast, confirmDlg, loadArchetypes, openRecreateFromUrls } = deps;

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
      return `<p class="note" data-tone="warn">${ic("alert")}<span><strong>APIFY_TOKEN is not set.</strong> Add <code>APIFY_TOKEN</code> to <code>.env</code> and restart the server to scan live TikTok, Instagram and YouTube posts.</span></p>`;
    }
    if (health.intelScanner === "mock") {
      return `<p class="note">${ic("clock")}<span>Running in <strong>offline mock mode</strong> (no API keys set). Studies use built-in sample posts so you can test the full workflow locally.</span></p>`;
    }
    const vis =
      health.visionDeconstruct && health.visionDeconstruct !== "text_fallback"
        ? `OpenAI vision (${esc(health.visionDeconstruct)}) inspects top outlier slides`
        : "Caption-only fallback (set OPENAI_API_KEY for visual slide inspection)";
    return `<p class="small muted" style="margin-bottom:var(--s4)">Live Apify scanner ready · ${vis}.</p>`;
  }

  function viewOverview(health) {
    const f = ui.form;
    const wl = ui.watchlist;
    const activeCount = wl.filter((w) => w.active).length;

    return `<div class="wrap intel">
      <div class="head">
        <h1 tabindex="-1" class="pfocus">Carousel Intelligence</h1>
        <p>Scan TikTok Photo Mode, Instagram carousels and YouTube for posts that outperform their creator's baseline, deconstruct the slides, and turn what works into Edos archetypes and templates.</p>
      </div>
      ${scannerBanner(health)}

      <div class="intel-grid">
        <section class="intel-panel" aria-labelledby="intel-new-h">
          <h2 id="intel-new-h">Run a new study</h2>
          <form id="intel-study-form" class="od-stack" style="--od-gap:var(--s4);margin-top:var(--s4)" novalidate>
            <div class="field">
              <label class="label" for="is-title">Study title <span class="muted" style="font-weight:400">(optional)</span></label>
              <input class="input" id="is-title" maxlength="120" placeholder="e.g. Church & faith carousels — Q4" value="${esc(f.title)}">
            </div>

            <div class="field">
              <span class="label">Platforms to scan</span>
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
              <span>Include active watchlist accounts (${plural(activeCount, "account")})</span>
            </label>

            <div class="field">
              <label class="label" for="is-queries">Keywords or hashtags <span class="muted" style="font-weight:400">(comma or new line)</span></label>
              <input class="input" id="is-queries" placeholder="e.g. #biblestudy, christian carousel, sermon notes" value="${esc(f.queries)}">
            </div>

            <div class="field">
              <label class="label" for="is-extra">Extra accounts or URLs <span class="muted" style="font-weight:400">(optional)</span></label>
              <textarea class="textarea" id="is-extra" rows="2" placeholder="e.g. instagram:@thegodprotocol, tiktok:@creator, https://youtube.com/@bibleproject">${esc(f.extraTargets)}</textarea>
              <span class="hint">Prefix with <code>tiktok:</code>, <code>instagram:</code> or <code>youtube:</code>, or paste profile URLs.</span>
            </div>

            <div class="intel-two">
              <div class="field">
                <label class="label" for="is-max">Posts per target</label>
                <input class="input" id="is-max" type="number" min="3" max="50" value="${f.maxPerTarget}">
              </div>
              <div class="field">
                <label class="label" for="is-top">Top outliers to deconstruct</label>
                <input class="input" id="is-top" type="number" min="1" max="15" value="${f.topOutliers}">
              </div>
            </div>

            <p class="err" id="is-err" hidden></p>
            <div>
              <button class="btn btn-primary btn-lg" type="submit" id="is-go" ${f.busy ? "disabled" : ""}>
                ${f.busy ? `${ic("spin", "ic-spin")} Starting study…` : "Scan & write study"}
              </button>
            </div>
          </form>
        </section>

        <section class="intel-panel" aria-labelledby="intel-wl-h">
          <div class="od-row" style="justify-content:space-between">
            <h2 id="intel-wl-h">Creator watchlist</h2>
            <span class="xs muted">${plural(wl.length, "account")}</span>
          </div>
          <p class="small muted" style="margin-top:4px">Scanning 10+ posts per account lets Edos measure true outlier multipliers against each creator's own median.</p>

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
              : `<p class="small muted" style="margin-top:var(--s4)">No accounts saved yet. Add creators in your niche to track their breakout carousels.</p>`
          }
        </section>
      </div>

      <section class="recent" aria-labelledby="intel-past-h">
        <h2 id="intel-past-h">Studies</h2>
        ${
          ui.studies.length
            ? `<ul class="rows">${ui.studies
                .map(
                  (s) => `<li><a class="rowlink" href="#/intel/studies/${s.id}">
                    <span class="t">${esc(s.title)}</span>
                    <span class="m">${esc(s.platforms.map((p) => PLAT_LABEL[p] || p).join(" · "))} · ${
                      s.status === "complete"
                        ? `${plural(s.post_count, "post")} ranked, ${plural(s.analyzed_count, "outlier")} deconstructed${s.headline ? ` — ${esc(s.headline)}` : ""}`
                        : s.status === "failed"
                          ? esc(s.error || "Failed")
                          : esc(s.step)
                    }</span>
                    <span class="s">${badge(RSTATE, s.status)}<span class="d">${esc(when(s.created_at))}</span></span>
                  </a></li>`,
                )
                .join("")}</ul>`
            : `<p class="small muted">No studies yet. Run your first cross-platform scan above.</p>`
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
        toast("Added to watchlist.");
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
        ${canRecreate ? `<button type="button" class="btn btn-sm" data-intel-recreate="${p.id}">Rebuild as template</button>` : ""}
        <a class="link" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Source ↗</a>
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
              <div class="intel-hook-line"><span class="xs muted">SLIDE 1 HOOK</span><p><strong>“${esc(a.hook_text)}”</strong></p></div>
              <div class="intel-a-grid">
                <div><span class="xs muted">Hook mechanism</span><p class="small">${esc(a.hook_mechanism)}</p></div>
                <div><span class="xs muted">Narrative arc</span><p class="small">${esc(a.narrative_arc)}</p></div>
                <div><span class="xs muted">Visual style ${a.visual_inspected ? "(Vision)" : "(Metadata)"}</span><p class="small">${esc(a.visual_style)}</p></div>
                <div><span class="xs muted">Why it performed</span><p class="small">${esc(a.why_it_performed)}</p></div>
              </div>
              ${
                a.slides && a.slides.length
                  ? `<details class="disc"><summary>Slide-by-slide breakdown (${a.slides.length})</summary>
                      <ol class="intel-slist">${a.slides
                        .map(
                          (s) =>
                            `<li><span class="mono xs muted">${String(s.slide_index).padStart(2, "0")} · ${esc(s.role)} (${s.word_count}w)</span><span>${esc(s.extracted_text)}</span></li>`,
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

  function viewStudyDetail(s) {
    const r = s.summary;
    const isRunning = s.status === "pending" || s.status === "running";

    return `<div class="wrap intel-detail">
      <a class="crumb" href="#/intel">${ic("left")}Carousel Intelligence</a>
      <div class="thead">
        <div class="thead-top">
          <h1 tabindex="-1" class="pfocus">${esc(s.title)}</h1>
          <div class="od-cluster">
            ${s.markdown ? `<a class="btn" href="/api/intel/studies/${s.id}/markdown">${ic("download")}Download .md</a>` : ""}
            <button type="button" class="btn" id="intel-del-study">${ic("trash")}Delete</button>
          </div>
        </div>
        <div class="progress">
          ${badge(RSTATE, s.status)}
          <span class="muted">${esc(s.config.platforms.map((p) => PLAT_LABEL[p] || p).join(" · "))} · ${plural(s.post_count, "post")} ranked · ${plural(s.analyzed_count, "outlier")} deconstructed · ${esc(when(s.created_at))}</span>
        </div>
      </div>

      ${
        isRunning
          ? `<div class="waiting"><p><strong>${ic("spin", "ic-spin")} ${esc(s.step)}</strong></p><p class="small muted">This page updates automatically as scraping, vision deconstruction and study synthesis finish.</p></div>`
          : s.status === "failed"
            ? `<p class="note" data-tone="err">${ic("alert")}<span><strong>Study failed:</strong> ${esc(s.error || "Unknown error")}</span></p>`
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
                  <h2>Winning hook formulas</h2>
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
                  <h2>Pacing & visual rules</h2>
                  <div class="od-stack" style="--od-gap:var(--s3);margin-top:var(--s3)">
                    <div><span class="xs muted">IDEAL SLIDE COUNT</span><p><strong>${r.pacing_and_structure.ideal_slide_range[0]}–${r.pacing_and_structure.ideal_slide_range[1]} slides</strong></p></div>
                    <div><span class="xs muted">WORD DENSITY</span><p class="small">${esc(r.pacing_and_structure.density_rule)}</p></div>
                    ${
                      r.pacing_and_structure.progression_patterns?.length
                        ? `<div><span class="xs muted">PROGRESSION</span><ul class="intel-bullets">${r.pacing_and_structure.progression_patterns.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`
                        : ""
                    }
                    ${
                      r.visual_principles?.length
                        ? `<div><span class="xs muted">VISUAL PRINCIPLES</span><ul class="intel-bullets">${r.visual_principles.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`
                        : ""
                    }
                    ${
                      r.topic_and_angle_signals?.length
                        ? `<div><span class="xs muted">TOPIC & YOUTUBE SIGNALS</span><ul class="intel-bullets">${r.topic_and_angle_signals.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`
                        : ""
                    }
                  </div>
                </section>
              </div>

              <section class="intel-panel" style="margin-top:var(--s5)">
                <div class="od-row" style="justify-content:space-between;flex-wrap:wrap">
                  <div>
                    <h2>Proposed Edos Narrative Archetypes</h2>
                    <p class="small muted">Distilled from this cohort's winning carousels. Save any archetype to use it immediately on Create.</p>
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
                            ? `<span class="badge" data-tone="ok">${ic("check")}Saved as ${esc(a.saved_key)}</span>`
                            : `<button type="button" class="btn btn-primary btn-sm" data-save-arch="${idx}">Save to Archetypes</button>`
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

      ${
        s.posts && s.posts.length
          ? `<section style="margin-top:var(--s6)">
              <h2 style="margin-bottom:var(--s4)">Ranked outlier carousels & signals (${s.posts.length})</h2>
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
      confirmDlg("Delete this study?", `“${s.title}” and its cached slide images will be removed.`, "Delete", async () => {
        try {
          await api(`/api/intel/studies/${s.id}`, { method: "DELETE" });
          toast("Study deleted.");
          location.hash = "#/intel";
        } catch (err) {
          toast(err.message);
        }
      });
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
          toast(`Saved archetype "${out.key}".`);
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
          rcBtn.textContent = "Rebuild as template";
          toast(`Could not load slides: ${err.message}`);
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
