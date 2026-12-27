/**
 * The board of My Carousels. The data sets the column of each card, except
 * "posted", which only the person sets. A workspace sees only its own cards.
 * The page of a carousel names its talk, for the link back to the talk.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-board-"));
const templatesDir = path.join(tmpDir, "templates");
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.TEMPLATES_DIR = templatesDir;
process.env.DEEPSEEK_API_KEY = "";

const realTemplates = fileURLToPath(new URL("../templates", import.meta.url));
fs.cpSync(path.join(realTemplates, "bold-quote-v1"), path.join(templatesDir, "bold-quote-v1"), { recursive: true });

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const repo = await import("../src/db/repo.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const store = await import("../src/transcripts/store.js");
const { boardCards, carouselColumn } = await import("../src/board/board.js");
const { boardApi } = await import("../src/server/boardRoutes.js");
const { api } = await import("../src/server/routes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

const ws = createWorkspace("Board test", null);
const other = createWorkspace("Other board test", null);
syncTemplates();
repo.assignUnownedTemplates(ws);
const STYLE = repo.getTemplateBySlug("bold-quote-v1")!;

const app = express();
app.use(express.json());
app.use("/ws", withWorkspace(ws), boardApi);
app.use("/other", withWorkspace(other), boardApi);
app.use("/api", withWorkspace(ws), api);
const server = app.listen(0);
let base = "";
before(() => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.close();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function markPosted(prefix: string, runId: number, posted: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${base}${prefix}/runs/${runId}/posted`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ posted }),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

const segments = [0, 1, 2, 3].map((i) => ({ start: i * 60, end: i * 60 + 60, text: `Segment ${i} of a talk about growth.` }));

function talkWithTwoIdeas(): number {
  const id = store.createTranscript({
    workspaceId: ws,
    text: segments.map((s) => s.text).join(" "),
    title: "A talk on growth",
    timed: true,
    segments,
    templateIds: [STYLE.id],
    variants: 1,
  });
  store.addArcs(
    id,
    [
      { title: "First idea", central_idea: "A claim.", primary: [[0, 1]], context: [] },
      { title: "Second idea", central_idea: "B claim.", primary: [[2, 3]], context: [] },
    ],
    segments,
  );
  return id;
}

/** A run of one idea of the talk, with one version and a rendered cover slide. */
function carouselOf(talkId: number, ideaIndex: number): number {
  const idea = store.listIdeas(talkId)[ideaIndex]!;
  const run = repo.createRun(ws, idea.text, [STYLE.id], 1, { title: idea.title, sourceId: talkId });
  store.updateIdea(idea.id, { status: "approved", run_id: run.id });
  const variant = repo.createVariant(run.id, STYLE.id, 0);
  const slide = repo.upsertSlide(variant.id, 0, { slide_index: 0 });
  repo.saveSlideRender(slide.id, `runs/${run.id}/slide-1.png`, []);
  repo.updateVariant(variant.id, { status: "passed" });
  return run.id;
}

const cardOf = (workspaceId: number, kind: string, id: number) => boardCards(workspaceId).find((c) => c.kind === kind && c.id === id);

test("the column of a carousel follows its status, and a posted mark wins", () => {
  assert.equal(carouselColumn({ status: "pending", posted_at: null }), "making");
  assert.equal(carouselColumn({ status: "running", posted_at: null }), "making");
  assert.equal(carouselColumn({ status: "failed", posted_at: null }), "making");
  assert.equal(carouselColumn({ status: "complete", posted_at: null }), "ready");
  assert.equal(carouselColumn({ status: "running", posted_at: "2026-12-18 10:00:00" }), "posted");
});

test("a talk with ideas to review is one card, and each approved idea is one carousel card", () => {
  const talk = talkWithTwoIdeas();
  const review = cardOf(ws, "talk", talk);
  assert.ok(review && review.kind === "talk");
  assert.equal(review.column, "review");
  assert.equal(review.to_review, 2);
  assert.equal(review.duration_text, "4:00");

  const runId = carouselOf(talk, 0);
  assert.equal((cardOf(ws, "talk", talk) as { to_review: number }).to_review, 1);
  const card = cardOf(ws, "carousel", runId);
  assert.ok(card && card.kind === "carousel");
  assert.equal(card.column, "making");
  assert.equal(card.title, "First idea");
  assert.deepEqual(card.talk, { id: talk, title: "A talk on growth" });
  assert.equal(card.idea_position, 1);
  assert.deepEqual(card.style_ids, [STYLE.id]);
  assert.equal(card.cover?.url, `/storage/runs/${runId}/slide-1.png`);
  assert.equal(card.cover?.width, STYLE.width);

  // A talk with no idea left to review leaves the "To review" column.
  carouselOf(talk, 1);
  assert.equal(cardOf(ws, "talk", talk), undefined);
});

test("a person marks a ready carousel as posted, and moves it back", async () => {
  const runId = carouselOf(talkWithTwoIdeas(), 0);

  const early = await markPosted("/ws", runId, true);
  assert.equal(early.status, 409, "a carousel with no ready version can't be posted");

  repo.setRunStatus(runId, "complete");
  assert.equal(cardOf(ws, "carousel", runId)?.column, "ready");

  const posted = await markPosted("/ws", runId, true);
  assert.equal(posted.status, 200);
  assert.equal(posted.json.column, "posted");
  assert.ok(posted.json.posted_at);

  const back = await markPosted("/ws", runId, false);
  assert.equal(back.status, 200);
  assert.equal(back.json.column, "ready");
  assert.equal(back.json.posted_at, null);

  assert.equal((await markPosted("/ws", runId, "yes")).status, 400);
});

test("the page of a carousel names its talk and its idea, for the link back to the talk", async () => {
  const talk = talkWithTwoIdeas();
  const runId = carouselOf(talk, 1);
  const res = await fetch(`${base}/api/runs/${runId}`);
  assert.equal(res.status, 200);
  const run = (await res.json()) as { source: { id: number; title: string | null }; idea: { position: number } };
  assert.equal(run.source.id, talk);
  assert.equal(run.source.title, "A talk on growth");
  assert.equal(run.idea.position, 2);
});

test("a workspace sees and moves only its own cards", async () => {
  const runId = carouselOf(talkWithTwoIdeas(), 0);
  repo.setRunStatus(runId, "complete");
  assert.equal((await markPosted("/other", runId, true)).status, 404);
  assert.equal(cardOf(ws, "carousel", runId)?.column, "ready");

  const res = await fetch(`${base}/other`);
  assert.equal(res.status, 200);
  assert.deepEqual(((await res.json()) as { cards: unknown[] }).cards, []);
});
