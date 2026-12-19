import { getTemplate, listRuns, listSlidesForVariant, listVariantsForRun } from "../db/repo.js";
import { toAbsolute, versioned } from "../storage/paths.js";
import { formatTime } from "../transcripts/parse.js";
import { type Transcript, getTranscript, ideaForRun, listIdeas, listTranscripts } from "../transcripts/store.js";
import type { GenerationRun, RunStatus } from "../types.js";

/**
 * The board of My Carousels. It puts each talk with ideas to review, and each
 * carousel, in one of four fixed columns. The data sets each column, except
 * "posted": only the person knows when they posted a carousel.
 */

export type CarouselColumn = "making" | "ready" | "posted";
export type BoardColumn = "review" | CarouselColumn;

/** A talk with ideas that wait for approval. */
export interface TalkCard {
  kind: "talk";
  column: "review";
  /** The transcript. */
  id: number;
  title: string;
  to_review: number;
  ideas: number;
  duration_text: string;
  style_ids: number[];
  created_at: string;
}

/** One carousel: the run of an approved idea, or the run of one pasted text. */
export interface CarouselCard {
  kind: "carousel";
  column: CarouselColumn;
  /** The run. */
  id: number;
  title: string;
  talk: { id: number; title: string } | null;
  /** The number of the idea in its talk. Null for a pasted text. */
  idea_position: number | null;
  status: RunStatus;
  ready: number;
  versions: number;
  /** The first slide of the best version, with the size of its style. Null before a slide renders. */
  cover: { url: string; width: number; height: number } | null;
  style_ids: number[];
  created_at: string;
  posted_at: string | null;
}

export type BoardCard = TalkCard | CarouselCard;

/** The most runs that the board reads. The list of My Carousels reads the same number. */
const MAX_RUNS = 1000;
const TITLE_WORDS = 8;

/**
 * The column of one carousel. A failed carousel stays in "making" with a
 * mark, because it needs work before the person can post it.
 */
export function carouselColumn(run: Pick<GenerationRun, "status" | "posted_at">): CarouselColumn {
  if (run.posted_at) return "posted";
  if (run.status === "complete") return "ready";
  return "making";
}

/** A person can mark a carousel as posted only when at least one version is ready. */
export const canMarkPosted = (run: Pick<GenerationRun, "status">): boolean => run.status === "complete";

function talkCard(t: Transcript): TalkCard | null {
  const ideas = listIdeas(t.id);
  const toReview = ideas.filter((i) => i.status === "draft").length;
  if (!toReview) return null;
  const last = t.segments[t.segments.length - 1];
  return {
    kind: "talk",
    column: "review",
    id: t.id,
    title: t.title,
    to_review: toReview,
    ideas: ideas.length,
    duration_text: t.timed && last ? formatTime(last.end) : "",
    style_ids: t.template_ids,
    created_at: t.created_at,
  };
}

/** The first rendered slide of a run. A version that passed comes before the others. */
function coverOf(runId: number): CarouselCard["cover"] {
  const variants = listVariantsForRun(runId);
  const ordered = [...variants.filter((v) => v.status === "passed"), ...variants.filter((v) => v.status !== "passed")];
  for (const variant of ordered) {
    const slide = listSlidesForVariant(variant.id).find((s) => s.image_path);
    if (!slide?.image_path) continue;
    const template = getTemplate(variant.template_id);
    return {
      url: versioned(`/storage/${slide.image_path}`, toAbsolute(slide.image_path)),
      width: template?.width ?? 0,
      height: template?.height ?? 0,
    };
  }
  return null;
}

/** The card of one run. The lookup of talks keeps one read for each transcript. */
export function carouselCard(run: GenerationRun, talkOf: (id: number) => Transcript | null = getTranscript): CarouselCard {
  const variants = listVariantsForRun(run.id);
  const talk = run.source_id ? talkOf(run.source_id) : null;
  return {
    kind: "carousel",
    column: carouselColumn(run),
    id: run.id,
    title: run.title || run.input_text.split(/\s+/).slice(0, TITLE_WORDS).join(" "),
    talk: talk ? { id: talk.id, title: talk.title } : null,
    idea_position: ideaForRun(run.id)?.position ?? null,
    status: run.status,
    ready: variants.filter((v) => v.status === "passed").length,
    versions: variants.length,
    cover: coverOf(run.id),
    style_ids: [...new Set(variants.map((v) => v.template_id))],
    created_at: run.created_at,
    posted_at: run.posted_at,
  };
}

/** Every card of the workspace, newest first. */
export function boardCards(workspaceId: number): BoardCard[] {
  const talks = listTranscripts(workspaceId);
  const byId = new Map(talks.map((t) => [t.id, t]));
  const talkCards = talks.map(talkCard).filter((c): c is TalkCard => c !== null);
  const carouselCards = listRuns(workspaceId, MAX_RUNS).map((run) => carouselCard(run, (id) => byId.get(id) ?? null));
  return [...talkCards, ...carouselCards];
}
