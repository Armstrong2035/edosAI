import type { BoardCard, CarouselCard, TalkCard } from "../board/board.js";
import { MCP_LIST_ITEMS } from "../behaviour/limits.js";
import type { getCreditSummary } from "../credits/store.js";
import type { FormatResponse, IdeaResponse, RunResponse, StyleResponse, TranscriptResponse } from "../server/routes.js";
import type { IdeaStatus } from "../transcripts/store.js";
import type { VariantStatus } from "../types.js";
import type { AppLinks } from "./address.js";

/**
 * The views that the MCP tools give the model. Each view keeps the fields that an assistant needs,
 * in the words of the app, and adds a link to the same item in the app. The routes give much more,
 * for example the segments of a talk or the fit of each slot, and the model does not need it.
 */

/** The status of an idea, in the words of the app. */
const IDEA_STATUS_NAMES: Record<IdeaStatus, "to_review" | "approved" | "skipped"> = {
  draft: "to_review",
  approved: "approved",
  rejected: "skipped",
};

/** The status of a version, in the words of the app. */
const VERSION_STATUS_NAMES: Record<VariantStatus, "making" | "ready" | "failed"> = {
  pending: "making",
  content_ready: "making",
  rendered: "making",
  passed: "ready",
  failed_validation: "failed",
};

export type CreditsResponse = ReturnType<typeof getCreditSummary>;

export function accountView(credits: CreditsResponse, links: AppLinks) {
  return {
    plan: credits.planName,
    // "staff" uses everything with no plan. "none" can use no step that calls a model.
    access: credits.access,
    credits: credits.balance,
    standard_carousels_this_month: credits.standardUnlimited
      ? { used: credits.standardUsed, limit: "unlimited" }
      : { used: credits.standardUsed, limit: credits.standardLimit },
    prices_in_credits: credits.rates,
    link: links.credits(),
  };
}

export function styleView(style: StyleResponse) {
  return {
    id: style.id,
    name: style.name,
    group: style.group,
    description: style.description,
    credits_per_carousel: style.credit_cost,
    slides: { min: style.min_slides, max: style.max_slides },
  };
}

export function formatView(format: FormatResponse) {
  return {
    key: format.key,
    name: format.name,
    description: format.description,
    slides: format.range_text,
  };
}

export function ideaView(idea: IdeaResponse, links: AppLinks) {
  return {
    id: idea.id,
    number: idea.position,
    title: idea.title,
    main_point: idea.summary,
    status: IDEA_STATUS_NAMES[idea.status],
    time_in_talk: idea.time_text || null,
    format: idea.archetype,
    suggested_format: idea.suggested ? { key: idea.suggested, reason: idea.suggested_reason } : null,
    // Null: the idea uses the styles of its talk.
    style_ids: idea.template_ids,
    text: idea.text,
    text_edited_by_hand: idea.text_edited,
    carousel: idea.run
      ? {
          id: idea.run.id,
          status: idea.run.status,
          ready_versions: idea.run.passed,
          versions: idea.run.total,
          link: links.carousel(idea.run.id),
        }
      : null,
  };
}

export function talkView(talk: TranscriptResponse, links: AppLinks) {
  return {
    id: talk.id,
    title: talk.title,
    created_at: talk.created_at,
    length: talk.duration_text || `${talk.characters} characters`,
    style_ids: talk.template_ids,
    versions_per_style: talk.variants,
    feel: talk.feel,
    ideas_count: {
      to_review: talk.counts.draft,
      approved: talk.counts.approved,
      skipped: talk.counts.rejected,
      total: talk.counts.total,
    },
    making_carousels: talk.running,
    link: links.talk(talk.id),
    ...(talk.ideas ? { ideas: talk.ideas.map((idea) => ideaView(idea, links)) } : {}),
  };
}

export type VersionResponse = RunResponse["groups"][number]["variants"][number];

export function versionView(version: VersionResponse) {
  return {
    id: version.id,
    number: version.variant_index,
    status: VERSION_STATUS_NAMES[version.status],
    error: version.error,
    slides: version.slides.map((slide) => ({
      slide: slide.slide_index,
      type: slide.type,
      // The text boxes that edit_slide can change. An image box holds the brief of its picture.
      texts: Object.fromEntries(slide.slots.filter((slot) => slot.kind !== "image").map((slot) => [slot.name, slot.text])),
      has_image: slide.image_url !== null,
    })),
  };
}

export function carouselView(run: RunResponse, links: AppLinks) {
  return {
    id: run.id,
    title: run.title,
    status: run.status,
    feel: run.feel,
    talk: run.source?.transcript ? { id: run.source.id, title: run.source.title, link: links.talk(run.source.id) } : null,
    idea_id: run.idea?.id ?? null,
    link: links.carousel(run.id),
    styles: run.groups.map((group) => ({
      style_id: group.template_id,
      style: group.template_name,
      format: group.archetype?.name ?? "chosen by Edos",
      versions: group.variants.map(versionView),
    })),
  };
}

function talkCardView(card: TalkCard, links: AppLinks) {
  return { talk_id: card.id, title: card.title, ideas_to_review: card.to_review, ideas: card.ideas, link: links.talk(card.id) };
}

export function carouselCardView(card: CarouselCard, links: AppLinks) {
  return {
    carousel_id: card.id,
    title: card.title,
    status: card.status,
    ready_versions: card.ready,
    versions: card.versions,
    talk: card.talk?.title ?? null,
    posted_at: card.posted_at,
    link: links.carousel(card.id),
  };
}

/** One column of the board: its newest items, at most MCP_LIST_ITEMS, and its total. */
function columnView<T>(items: T[]) {
  return { total: items.length, items: items.slice(0, MCP_LIST_ITEMS) };
}

export function boardView(cards: BoardCard[], links: AppLinks) {
  const talks = cards.filter((card): card is TalkCard => card.kind === "talk");
  const carousels = cards.filter((card): card is CarouselCard => card.kind === "carousel");
  const inColumn = (column: CarouselCard["column"]) =>
    carousels.filter((card) => card.column === column).map((card) => carouselCardView(card, links));
  return {
    to_review: columnView(talks.map((card) => talkCardView(card, links))),
    making: columnView(inColumn("making")),
    ready_to_post: columnView(inColumn("ready")),
    posted: columnView(inColumn("posted")),
  };
}
