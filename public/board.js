/* ======================================================================
   The board of My Carousels (#/carousels/board). It has four fixed
   columns. The server sets the column of each card. A person moves a
   carousel only between "Ready to post" and "Posted": with the button on
   the card, or with a mouse drag.
   ====================================================================== */

// An empty column shows an empty area, as on a familiar board. The column names and the "Mark as posted" button say enough.
const COLUMNS = [
  { key: "review", name: "To review", tab: "Review" },
  { key: "making", name: "Making", tab: "Making" },
  { key: "ready", name: "Ready to post", tab: "Ready" },
  { key: "posted", name: "Posted", tab: "Posted" },
];
/** A column shows this many cards at first, so that one full column does not make the page very long. */
const PAGE = 5;
/** "Show more" adds this many cards to a column. */
const STEP = 10;
/**
 * Each talk gets a colour from this list, so that the cards of one talk look
 * alike in every column. Talks with ids in sequence get hues far apart. The
 * list has no red, orange or yellow, because those colours mean an error or a
 * warning in the app.
 */
const TALK_HUES = [230, 125, 300, 160, 335, 195, 90, 265];
/** The filter key of the carousels that come from a pasted text, not from a talk. */
const PASTED = "pasted";
/** After a paint, these elements get focus with a scroll, because the click moved them. */
const SCROLL_TO = /^(more:|talk-clear$)/;

const isLiveCard = (c) => c.kind === "carousel" && (c.status === "pending" || c.status === "running");
const sqliteTime = (s) => new Date(String(s).replace(" ", "T") + "Z").getTime();
/** A posted card sorts by the time that the person posted it. Other cards sort by the time that Edos made them. */
const timeOf = (c) => sqliteTime(c.column === "posted" ? c.posted_at : c.created_at);
const talkHue = (talkId) => TALK_HUES[talkId % TALK_HUES.length];
/** The talk of a card, or PASTED. The talk filter compares this key. */
const sourceOf = (c) => (c.kind === "talk" ? c.id : c.talk ? c.talk.id : PASTED);

export function createBoardModule(deps) {
  const { api, esc, ic, plural, toast, when, badge, RSTATE } = deps;

  const ui = {
    cards: [],
    tab: null, // the column in view on a phone
    talk: null, // the filter: a talk id, PASTED, or null for all the cards
    limit: {}, // the number of cards that each column shows, when it is not PAGE
    busy: new Set(), // the runs with a move in progress
    dragging: null, // { id, from } during a mouse drag
    holding: false, // true while the mouse button is down on a card that can move
    stale: false, // true when a paint waits for the mouse to let go
    host: null,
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

  /** Forgets the cards and the choices of the last workspace. */
  function reset() {
    ui.cards = [];
    ui.tab = null;
    ui.talk = null;
    ui.limit = {};
  }

  const anyLive = () => ui.cards.some(isLiveCard);
  /** Every carousel card. The list of My Carousels shows them too. */
  const carousels = () => ui.cards.filter((c) => c.kind === "carousel");

  /* ---------- Cards ---------- */

  /** The first slide of a carousel. Before a slide renders, it shows the state of the carousel. */
  function coverHTML(c) {
    const ratio = c.cover && c.cover.width && c.cover.height ? `${c.cover.width} / ${c.cover.height}` : "4 / 5";
    const failed = c.status === "failed" && !c.cover;
    const inner = c.cover ? `<img src="${esc(c.cover.url)}" alt="" loading="lazy" draggable="false">` : ic(failed ? "alert" : "clock");
    return `<span class="bcard-cover${failed ? " is-failed" : ""}" style="--ratio:${ratio}">${inner}</span>`;
  }

  /**
   * The talk of a carousel, as a label. A click shows only the carousels of
   * that talk. While a filter is on, the chip above the columns names the talk,
   * so the cards do not repeat it.
   */
  function talkTagHTML(c) {
    if (ui.talk !== null) return "";
    const name = c.talk ? c.talk.title : "Pasted text";
    const look = c.talk ? ` style="--hue:${talkHue(c.talk.id)}"` : "";
    return `<button type="button" class="talk-tag${c.talk ? "" : " is-plain"}"${look} data-talk="${sourceOf(c)}" title="${esc(`Show only "${name}"`)}">${c.talk ? ic("play") : ""}<span class="od-truncate">${esc(name)}</span></button>`;
  }

  function talkCardHTML(c) {
    const meta = [c.duration_text, plural(c.ideas, "idea")].filter(Boolean).join(" · ");
    return `<li class="bcard" data-col="review">
      <a class="bcard-link" href="#/t/${c.id}" data-fk="talk:${c.id}">
        <span class="bcard-cover is-talk" style="--hue:${talkHue(c.id)}" aria-hidden="true">${ic("play")}</span>
        <span class="bcard-text"><span class="bcard-title od-clamp-2">${esc(c.title)}</span><span class="bcard-meta od-truncate">${esc(meta)}</span></span>
      </a>
      <div class="bcard-foot"><span class="badge" data-tone="info">${plural(c.to_review, "idea")} to review</span></div>
    </li>`;
  }

  function footHTML(c) {
    const off = ui.busy.has(c.id) ? "disabled" : "";
    if (c.column === "making" && c.status === "failed") {
      return `<span class="bcard-state">${badge(RSTATE, "failed")}</span>`;
    }
    if (c.column === "making") {
      return `<span class="bcard-state">${badge(RSTATE, c.status)}<span class="bcard-note">${c.ready} of ${c.versions} ready</span></span>`;
    }
    if (c.column === "ready") {
      return `<span class="bcard-note">${c.ready > 1 ? `${c.ready} versions` : ""}</span>
        <button type="button" class="btn btn-sm" data-post="${c.id}" data-fk="post:${c.id}" aria-label="Mark ${esc(c.title)} as posted" ${off}>${ic("check")}Mark as posted</button>`;
    }
    return `<span class="bcard-note">Posted ${esc(when(c.posted_at))}</span>
      <button type="button" class="btn btn-sm" data-unpost="${c.id}" data-fk="unpost:${c.id}" aria-label="Move ${esc(c.title)} back to Ready to post" ${off}>${ic("left")}Move back</button>`;
  }

  function carouselCardHTML(c) {
    const movable = c.column === "ready" || c.column === "posted";
    const meta = c.idea_position ? `<span class="bcard-meta">Idea ${c.idea_position}</span>` : "";
    return `<li class="bcard${ui.busy.has(c.id) ? " is-busy" : ""}" data-col="${c.column}" data-run="${c.id}" ${movable ? 'draggable="true"' : ""}>
      ${talkTagHTML(c)}
      <a class="bcard-link" href="#/runs/${c.id}" data-fk="run:${c.id}" draggable="false">
        ${coverHTML(c)}
        <span class="bcard-text"><span class="bcard-title od-clamp-2">${esc(c.title)}</span>${meta}</span>
      </a>
      <div class="bcard-foot">${footHTML(c)}</div>
    </li>`;
  }

  const cardHTML = (c) => (c.kind === "talk" ? talkCardHTML(c) : carouselCardHTML(c));

  /* ---------- Columns ---------- */

  /** The cards that pass the talk filter. */
  const visibleCards = () => (ui.talk === null ? ui.cards : ui.cards.filter((c) => sourceOf(c) === ui.talk));

  /** The cards of each column, newest first. */
  const columnsOf = (cards) =>
    Object.fromEntries(COLUMNS.map((col) => [col.key, cards.filter((c) => c.column === col.key).sort((a, b) => timeOf(b) - timeOf(a))]));

  /** A column shows its first cards. A button under them shows more, or goes back to the first cards. */
  function columnHTML(col, cards) {
    const limit = ui.limit[col.key] || PAGE;
    const shown = cards.slice(0, limit);
    const left = cards.length - shown.length;
    const more = left
      ? { to: limit + STEP, text: `Show ${Math.min(STEP, left)} more` }
      : limit > PAGE && cards.length > PAGE
        ? { to: PAGE, text: "Show fewer" }
        : null;
    const moreHTML = more ? `<button type="button" class="link bcol-more" data-more="${col.key}" data-to="${more.to}" data-fk="more:${col.key}">${more.text}</button>` : "";
    const body = shown.length ? `<ul class="bcards">${shown.map(cardHTML).join("")}</ul>` : `<p class="bcol-empty"><span class="sr-only">Empty</span></p>`;
    return `<section class="bcol${col.key === ui.tab ? " is-tab" : ""}" data-col="${col.key}" aria-labelledby="bcol-${col.key}">
      <header class="bcol-head"><h3 id="bcol-${col.key}">${esc(col.name)}</h3><span class="bcol-n">${cards.length}</span></header>
      ${body}${moreHTML}
    </section>`;
  }

  /** The chip of the talk filter. A click on it shows every card again. */
  function filterHTML() {
    if (ui.talk === null) return "";
    const card = ui.cards.find((c) => sourceOf(c) === ui.talk);
    const name = ui.talk === PASTED ? "Pasted text" : card.kind === "talk" ? card.title : card.talk.title;
    const look = ui.talk === PASTED ? "" : ` style="--hue:${talkHue(ui.talk)}"`;
    return `<div class="board-filter">
      <button type="button" class="talk-tag is-filter${ui.talk === PASTED ? " is-plain" : ""}"${look} data-talk-clear data-fk="talk-clear" aria-label="Show every carousel. The board shows only ${esc(name)}." title="Show every carousel">${ui.talk === PASTED ? "" : ic("play")}<span class="od-truncate">${esc(name)}</span>${ic("x")}</button>
    </div>`;
  }

  /** On a phone or a tablet, the board shows one column. It starts on "Ready to post", or on the first column with cards. */
  function pickTab(byCol) {
    if (ui.tab) return;
    ui.tab = byCol.ready.length ? "ready" : (COLUMNS.find((col) => byCol[col.key].length) || COLUMNS[2]).key;
  }

  /**
   * Paints the board in the host element. The first call gives the host. A
   * later call with no argument paints the same host again.
   */
  function paint(host) {
    if (host) ui.host = host;
    if (!ui.host || !document.contains(ui.host)) return;
    // A paint while the mouse holds a card puts a new card under the mouse. The paint waits until the mouse lets go.
    if (ui.dragging || ui.holding) {
      ui.stale = true;
      return;
    }
    ui.stale = false;
    const active = document.activeElement;
    const asked = ui.focusKey;
    const key = asked || (active && ui.host.contains(active) ? active.dataset.fk : null);
    ui.focusKey = null;

    // A talk with no cards left (for example, a deleted talk) cannot stay as the filter.
    if (ui.talk !== null && !ui.cards.some((c) => sourceOf(c) === ui.talk)) ui.talk = null;
    const byCol = columnsOf(visibleCards());
    pickTab(byCol);
    const tabs = COLUMNS.map(
      (col) => `<button type="button" data-tab="${col.key}" data-fk="tab:${col.key}" aria-pressed="${col.key === ui.tab}">${esc(col.tab)} <span class="bcol-n">${byCol[col.key].length}</span></button>`,
    ).join("");
    ui.host.innerHTML = `<div class="board" tabindex="-1" data-fk="board">
      ${filterHTML()}
      <div class="seg board-tabs" role="group" aria-label="Column">${tabs}</div>
      <div class="bcols">${COLUMNS.map((col) => columnHTML(col, byCol[col.key])).join("")}</div>
    </div>`;
    const root = ui.host.firstElementChild;
    bind(root);
    if (!key) return;
    const target = key === "board" ? root : root.querySelector(`[data-fk="${CSS.escape(key)}"]`);
    target?.focus({ preventScroll: !(asked && SCROLL_TO.test(key)) });
  }

  /** Raises the limit of a column, so that the card that just moved stays in view. */
  function reveal(card) {
    const at = columnsOf(visibleCards())[card.column].findIndex((c) => c.kind === "carousel" && c.id === card.id);
    if (at >= (ui.limit[card.column] || PAGE)) ui.limit[card.column] = at + 1;
  }

  /**
   * Shows only the cards of one talk, or every card when the key is null. Each
   * column starts again at its first cards, and a phone opens a tab with cards.
   */
  function filterTo(key, focusKey) {
    ui.talk = key;
    ui.limit = {};
    ui.tab = null;
    ui.focusKey = focusKey;
    paint();
  }

  /* ---------- Moves ---------- */

  async function move(runId, posted) {
    if (ui.busy.has(runId)) return;
    ui.busy.add(runId);
    paint();
    try {
      const fresh = await api(`/api/board/runs/${runId}/posted`, { method: "POST", json: { posted } });
      ui.cards = ui.cards.map((c) => (c.kind === "carousel" && c.id === runId ? fresh : c));
      reveal(fresh);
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
      const tag = e.target.closest("[data-talk]");
      if (tag) {
        filterTo(tag.dataset.talk === PASTED ? PASTED : Number(tag.dataset.talk), "talk-clear");
        return;
      }
      if (e.target.closest("[data-talk-clear]")) {
        filterTo(null, "board");
        return;
      }
      const more = e.target.closest("[data-more]");
      if (more) {
        ui.limit[more.dataset.more] = Number(more.dataset.to);
        ui.focusKey = more.dataset.fk;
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

  return { ui, load, reset, anyLive, carousels, coverHTML, paint };
}
