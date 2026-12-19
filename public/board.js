/* ======================================================================
   The board of My Carousels (#/carousels/board). It has four fixed
   columns. The server sets the column of each card. A person moves a
   carousel only between "Ready to post" and "Posted": with the button on
   the card, or with a mouse drag.
   ====================================================================== */

const COLUMNS = [
  { key: "review", name: "To review", tab: "Review", empty: "No ideas wait for your review." },
  { key: "making", name: "Making", tab: "Making", empty: "No carousels in progress." },
  { key: "ready", name: "Ready to post", tab: "Ready", empty: "Approve an idea. Its carousel comes here when a version is ready." },
  { key: "posted", name: "Posted", tab: "Posted", empty: "After you post a carousel, mark it as posted." },
];
/** The Posted column shows the carousels of this many days. A button shows the older ones. */
const RECENT_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const isLiveCard = (c) => c.kind === "carousel" && (c.status === "pending" || c.status === "running");
const sqliteTime = (s) => new Date(String(s).replace(" ", "T") + "Z").getTime();
/** A posted card sorts by the time that the person posted it. Other cards sort by the time that Edos made them. */
const timeOf = (c) => sqliteTime(c.column === "posted" ? c.posted_at : c.created_at);

export function createBoardModule(deps) {
  const { api, esc, ic, plural, toast, when, badge, RSTATE, brandNames } = deps;

  const ui = {
    cards: [],
    tab: null, // the column in view on a phone
    showOld: false,
    busy: new Set(), // the runs with a move in progress
    dragging: null, // { id, from } during a mouse drag
    holding: false, // true while the mouse button is down on a card that can move
    stale: false, // true when a paint waits for the mouse to let go
    host: null,
    matches: () => true,
    focusKey: null, // the element that gets focus after the next paint
  };

  /**
   * Reads the cards and returns true when a card changed. It throws on an
   * error, so that each caller decides how to tell the person.
   */
  async function load() {
    const cards = (await api("/api/board")).cards;
    const changed = JSON.stringify(cards) !== JSON.stringify(ui.cards);
    ui.cards = cards;
    return changed;
  }

  const anyLive = () => ui.cards.some(isLiveCard);
  const count = (matches) => ui.cards.filter(matches).length;

  /* ---------- Cards ---------- */

  function brandLine(c) {
    const names = brandNames(c.style_ids);
    return names.length ? `<span class="bcard-brand od-truncate">${esc(names.join(", "))}</span>` : "";
  }

  function talkCardHTML(c) {
    const meta = [c.duration_text, plural(c.ideas, "idea")].filter(Boolean).join(" · ");
    return `<li class="bcard" data-col="review">
      <a class="bcard-link" href="#/t/${c.id}" data-fk="talk:${c.id}">
        <span class="bcard-cover is-talk" aria-hidden="true">${ic("play")}</span>
        <span class="bcard-text"><span class="bcard-title od-clamp-2">${esc(c.title)}</span><span class="bcard-meta od-truncate">${esc(meta)}</span>${brandLine(c)}</span>
      </a>
      <div class="bcard-foot"><span class="badge" data-tone="info">${plural(c.to_review, "idea")} to review</span></div>
    </li>`;
  }

  function footHTML(c) {
    const off = ui.busy.has(c.id) ? "disabled" : "";
    if (c.column === "making" && c.status === "failed") {
      return `<span class="bcard-state">${badge(RSTATE, "failed")}<span class="bcard-note">Open it to try again</span></span>`;
    }
    if (c.column === "making") {
      return `<span class="bcard-state">${badge(RSTATE, c.status)}<span class="bcard-note">${c.ready} of ${c.versions} ready</span></span>`;
    }
    if (c.column === "ready") {
      return `<span class="bcard-note">${plural(c.ready, "version")} ready</span>
        <button type="button" class="btn btn-sm" data-post="${c.id}" data-fk="post:${c.id}" aria-label="Mark ${esc(c.title)} as posted" ${off}>${ic("check")}Mark as posted</button>`;
    }
    return `<span class="bcard-note">Posted ${esc(when(c.posted_at))}</span>
      <button type="button" class="link" data-unpost="${c.id}" data-fk="unpost:${c.id}" aria-label="Move ${esc(c.title)} back to Ready to post" ${off}>Move back</button>`;
  }

  function carouselCardHTML(c) {
    const movable = c.column === "ready" || c.column === "posted";
    const where = c.talk ? `${c.idea_position ? `Idea ${c.idea_position} · ` : ""}${c.talk.title}` : "Pasted text";
    const ratio = c.cover && c.cover.width && c.cover.height ? `${c.cover.width} / ${c.cover.height}` : "4 / 5";
    const failed = c.status === "failed" && !c.cover;
    // Before a slide renders, the cover shows the state of the carousel.
    const cover = c.cover ? `<img src="${esc(c.cover.url)}" alt="" loading="lazy" draggable="false">` : ic(failed ? "alert" : "clock");
    return `<li class="bcard${ui.busy.has(c.id) ? " is-busy" : ""}" data-col="${c.column}" data-run="${c.id}" ${movable ? 'draggable="true"' : ""}>
      <a class="bcard-link" href="#/runs/${c.id}" data-fk="run:${c.id}" draggable="false">
        <span class="bcard-cover${failed ? " is-failed" : ""}" style="--ratio:${ratio}">${cover}</span>
        <span class="bcard-text"><span class="bcard-title od-clamp-2">${esc(c.title)}</span><span class="bcard-meta od-truncate">${esc(where)}</span>${brandLine(c)}</span>
      </a>
      <div class="bcard-foot">${footHTML(c)}</div>
    </li>`;
  }

  const cardHTML = (c) => (c.kind === "talk" ? talkCardHTML(c) : carouselCardHTML(c));

  /* ---------- Columns ---------- */

  /** The Posted column hides the cards older than RECENT_DAYS until the person asks for them. */
  function postedCards(cards) {
    const cutoff = Date.now() - RECENT_DAYS * DAY_MS;
    const old = cards.filter((c) => timeOf(c) < cutoff).length;
    const shown = ui.showOld ? cards : cards.filter((c) => timeOf(c) >= cutoff);
    const more = old
      ? `<button type="button" class="link bcol-more" data-older data-fk="older">${ui.showOld ? "Hide the older carousels" : `Show ${plural(old, "older carousel")}`}</button>`
      : "";
    return { shown, more };
  }

  function columnHTML(col, cards) {
    const { shown, more } = col.key === "posted" ? postedCards(cards) : { shown: cards, more: "" };
    const body = shown.length ? `<ul class="bcards">${shown.map(cardHTML).join("")}</ul>` : `<p class="bcol-empty">${esc(col.empty)}</p>`;
    return `<section class="bcol${col.key === ui.tab ? " is-tab" : ""}" data-col="${col.key}" aria-labelledby="bcol-${col.key}">
      <header class="bcol-head"><h3 id="bcol-${col.key}">${esc(col.name)}</h3><span class="bcol-n">${cards.length}</span></header>
      ${body}${more}
    </section>`;
  }

  /** On a phone, the board shows one column. It starts on "Ready to post", or on the first column with cards. */
  function pickTab(byCol) {
    if (ui.tab) return;
    ui.tab = byCol.ready.length ? "ready" : (COLUMNS.find((col) => byCol[col.key].length) || COLUMNS[2]).key;
  }

  /**
   * Paints the board in the host element. The first call gives the host and
   * the filter. A later call with no arguments paints the same host again.
   */
  function paint(host, matches) {
    if (host) {
      ui.host = host;
      ui.matches = matches;
    }
    if (!ui.host || !document.contains(ui.host)) return;
    // A paint while the mouse holds a card puts a new card under the mouse. The paint waits until the mouse lets go.
    if (ui.dragging || ui.holding) {
      ui.stale = true;
      return;
    }
    ui.stale = false;
    const active = document.activeElement;
    const key = ui.focusKey || (active && ui.host.contains(active) ? active.dataset.fk : null);
    ui.focusKey = null;

    const cards = ui.cards.filter(ui.matches);
    const byCol = Object.fromEntries(COLUMNS.map((col) => [col.key, cards.filter((c) => c.column === col.key).sort((a, b) => timeOf(b) - timeOf(a))]));
    pickTab(byCol);
    const tabs = COLUMNS.map(
      (col) => `<button type="button" data-tab="${col.key}" data-fk="tab:${col.key}" aria-pressed="${col.key === ui.tab}">${esc(col.tab)} <span class="bcol-n">${byCol[col.key].length}</span></button>`,
    ).join("");
    ui.host.innerHTML = `<div class="board">
      <div class="seg board-tabs" role="group" aria-label="Column">${tabs}</div>
      <div class="bcols">${COLUMNS.map((col) => columnHTML(col, byCol[col.key])).join("")}</div>
    </div>`;
    const root = ui.host.firstElementChild;
    bind(root);
    if (key) root.querySelector(`[data-fk="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }

  /* ---------- Moves ---------- */

  async function move(runId, posted) {
    if (ui.busy.has(runId)) return;
    ui.busy.add(runId);
    paint();
    try {
      const fresh = await api(`/api/board/runs/${runId}/posted`, { method: "POST", json: { posted } });
      ui.cards = ui.cards.map((c) => (c.kind === "carousel" && c.id === runId ? fresh : c));
      ui.focusKey = `run:${runId}`;
      toast(posted ? `"${fresh.title}" is in Posted.` : `"${fresh.title}" is back in Ready to post.`);
    } catch (err) {
      toast(err.message);
    } finally {
      ui.busy.delete(runId);
      paint();
    }
  }

  /** The mouse lets go of a card. A paint that waited runs now. */
  function release() {
    ui.dragging = null;
    ui.holding = false;
    if (ui.stale) paint();
  }
  // A drag ends with "dragend" and no "pointerup", so both release the card.
  document.addEventListener("pointerup", () => {
    if (ui.holding) release();
  });

  function endDrag(root) {
    delete root.dataset.dropTo;
    root.querySelectorAll(".is-drop, .is-dragging").forEach((el) => el.classList.remove("is-drop", "is-dragging"));
  }

  /** The column under the mouse, when the card in the drag can go there. */
  function dropColumn(root, e) {
    const col = e.target.closest(".bcol");
    return col && ui.dragging && col.dataset.col === root.dataset.dropTo ? col : null;
  }

  /** The root is new at each paint, so its listeners go away with it. */
  function bind(root) {
    root.addEventListener("pointerdown", (e) => {
      if (e.button === 0 && e.target.closest('.bcard[draggable="true"]')) ui.holding = true;
    });
    root.addEventListener("click", (e) => {
      const tab = e.target.closest("[data-tab]");
      if (tab) {
        ui.tab = tab.dataset.tab;
        ui.focusKey = `tab:${ui.tab}`;
        paint();
        return;
      }
      if (e.target.closest("[data-older]")) {
        ui.showOld = !ui.showOld;
        ui.focusKey = "older";
        paint();
        return;
      }
      const post = e.target.closest("[data-post]");
      if (post) {
        move(Number(post.dataset.post), true);
        return;
      }
      const unpost = e.target.closest("[data-unpost]");
      if (unpost) move(Number(unpost.dataset.unpost), false);
    });
    root.addEventListener("dragstart", (e) => {
      const card = e.target.closest('.bcard[draggable="true"]');
      if (!card) return;
      ui.dragging = { id: Number(card.dataset.run), from: card.dataset.col };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", card.dataset.run);
      card.classList.add("is-dragging");
      root.dataset.dropTo = ui.dragging.from === "ready" ? "posted" : "ready";
    });
    root.addEventListener("dragover", (e) => {
      const col = dropColumn(root, e);
      if (!col) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      col.classList.add("is-drop");
    });
    root.addEventListener("dragleave", (e) => {
      const col = e.target.closest(".bcol");
      if (col && !col.contains(e.relatedTarget)) col.classList.remove("is-drop");
    });
    root.addEventListener("drop", (e) => {
      const col = dropColumn(root, e);
      if (!col) return;
      e.preventDefault();
      const id = ui.dragging.id;
      endDrag(root);
      ui.dragging = null;
      ui.holding = false;
      move(id, col.dataset.col === "posted");
    });
    root.addEventListener("dragend", () => {
      endDrag(root);
      release();
    });
  }

  return { ui, load, anyLive, count, paint };
}
