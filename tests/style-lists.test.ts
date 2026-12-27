/**
 * The style lists of a transcript and its arcs. An arc uses the styles of its
 * transcript until it gets its own list, and approval starts a run with the
 * list of the arc. The tests use copies of two templates in a scratch folder.
 * The archetype "quote_spotlight" locks an order of editorial slide types, so it
 * fits god-protocol-editorial-v1 and does not fit bold-quote-v1.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import express from "express";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-style-lists-"));
const templatesDir = path.join(tmpDir, "templates");
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.TEMPLATES_DIR = templatesDir;
process.env.DEEPSEEK_API_KEY = "";

const realTemplates = fileURLToPath(new URL("../templates", import.meta.url));
for (const slug of ["bold-quote-v1", "god-protocol-editorial-v1"]) {
  fs.cpSync(path.join(realTemplates, slug), path.join(templatesDir, slug), { recursive: true });
}

// A database from before style lists: a transcript keeps one style in template_id.
const old = new Database(process.env.DB_PATH);
old.exec(`
  CREATE TABLE sources (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, title TEXT, timed INTEGER NOT NULL DEFAULT 0,
    segments TEXT, template_id INTEGER, variants INTEGER NOT NULL DEFAULT 2, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  INSERT INTO sources (text, title, segments, template_id) VALUES ('An old talk.', 'Old talk', '[]', 7);
`);
old.close();

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { setWorkspacePlan } = await import("../src/credits/store.js");
const { assignUnownedTemplates, getTemplateBySlug } = await import("../src/db/repo.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const store = await import("../src/transcripts/store.js");
const { api } = await import("../src/server/routes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

const ws = createWorkspace("Style lists test", null);
// There is no free plan: every AI step needs a paid plan.
setWorkspacePlan(ws, "pro");
syncTemplates();
assignUnownedTemplates(ws);

const BOLD = getTemplateBySlug("bold-quote-v1")!.id;
const GOD = getTemplateBySlug("god-protocol-editorial-v1")!.id;
const LOCKED = "quote_spotlight";

const app = express();
app.use(express.json());
app.use("/api", withWorkspace(ws), api);
const server = app.listen(0);
let base = "";
before(() => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
after(() => {
  server.close();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const segments = [0, 1, 2, 3].map((i) => ({ start: i * 10, end: i * 10 + 10, text: `Segment ${i} of a talk about patience and faith.` }));

/** A transcript with the styles given and two draft arcs that use the locked archetype. */
function transcriptWith(templateIds: number[]): { id: number; arcs: number[] } {
  const id = store.createTranscript({
    workspaceId: ws,
    text: segments.map((s) => s.text).join(" "),
    title: "A talk",
    timed: true,
    segments,
    sections: [{ first: 0, last: 3, teaching: true, label: "The talk" }],
    templateIds,
    variants: 1,
  });
  store.addArcs(
    id,
    [
      { title: "A", central_idea: "A claim.", primary: [[0, 1]], context: [] },
      { title: "B", central_idea: "B claim.", primary: [[2, 3]], context: [] },
    ],
    segments,
  );
  const arcs = store.listIdeas(id).map((i) => i.id);
  for (const arcId of arcs) store.updateIdea(arcId, { archetype: LOCKED });
  return { id, arcs };
}

async function send(method: string, url: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${base}${url}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

test("the style of an old transcript becomes a list of one style", () => {
  assert.deepEqual(store.getTranscript(1)!.template_ids, [7]);
});

test("an arc uses the styles of its transcript until it gets its own list", async () => {
  const { id, arcs } = transcriptWith([GOD]);
  const t = () => store.getTranscript(id)!;
  const arc = () => store.getIdea(arcs[0]!)!;
  assert.deepEqual(store.stylesOfIdea(t(), arc()), [GOD]);

  const own = await send("PUT", `/ideas/${arcs[0]}`, { template_ids: [GOD, BOLD, GOD] });
  assert.equal(own.status, 200);
  assert.deepEqual(own.json.template_ids, [GOD, BOLD]);
  assert.deepEqual(store.stylesOfIdea(t(), arc()), [GOD, BOLD]);

  // The list of the transcript, in any order, makes the arc follow the transcript again.
  await send("PUT", `/transcripts/${id}`, { template_ids: [BOLD, GOD] });
  assert.equal((await send("PUT", `/ideas/${arcs[0]}`, { template_ids: [GOD, BOLD] })).json.template_ids, null);
  await send("PUT", `/ideas/${arcs[0]}`, { template_ids: [GOD] });
  assert.equal((await send("PUT", `/ideas/${arcs[0]}`, { template_ids: null })).json.template_ids, null);

  assert.equal((await send("PUT", `/ideas/${arcs[0]}`, { template_ids: [] })).status, 400);
  assert.equal((await send("PUT", `/ideas/${arcs[0]}`, { template_ids: [9999] })).status, 400);
});

test("a new style list clears an archetype that does not fit each style", async () => {
  const { id, arcs } = transcriptWith([GOD]);
  const [follows, own] = arcs as [number, number];
  await send("PUT", `/ideas/${own}`, { template_ids: [GOD] });
  // The arc already has the list of its transcript, so it follows the transcript.
  assert.equal(store.getIdea(own)!.template_ids, null);

  const ownList = await send("PUT", `/ideas/${own}`, { template_ids: [BOLD] });
  assert.equal(ownList.json.archetype, null);
  store.updateIdea(own, { archetype: LOCKED, template_ids: [GOD] });

  const changed = await send("PUT", `/transcripts/${id}`, { template_ids: [GOD, BOLD] });
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.json.template_ids, [GOD, BOLD]);
  const ideas = changed.json.ideas as Array<{ id: number; archetype: string | null }>;
  assert.equal(ideas.find((i) => i.id === follows)!.archetype, null);
  assert.equal(ideas.find((i) => i.id === own)!.archetype, LOCKED);
});

test("approval uses the style list of the arc", async () => {
  const { arcs } = transcriptWith([GOD]);
  // The styles of the transcript fit the archetype, and the own list of the arc does not.
  store.updateIdea(arcs[0]!, { template_ids: [BOLD] });
  const unfit = await send("POST", `/ideas/${arcs[0]}/approve`, {});
  assert.equal(unfit.status, 400);
  // The message names the style of the arc, not the style of the transcript.
  assert.ok(String(unfit.json.error).includes(getTemplateBySlug("bold-quote-v1")!.name), String(unfit.json.error));

  // A list whose styles are all gone cannot start a run.
  store.updateIdea(arcs[1]!, { template_ids: [9999] });
  const empty = await send("POST", `/ideas/${arcs[1]}/approve`, {});
  assert.equal(empty.status, 400);
  assert.equal(empty.json.error, "pick at least one style for this idea first");
  assert.equal(store.getIdea(arcs[1]!)!.status, "draft");
});

test("a transcript gets the style list of the Create form", async () => {
  const text = Array.from({ length: 30 }, (_, i) => `[${i}:00] Sentence ${i} of a talk about faith and patience.`).join("\n");
  const made = await send("POST", "/transcripts", { input_text: text, template_ids: [BOLD, GOD], variants: 1 });
  assert.equal(made.status, 201);
  assert.deepEqual(store.getTranscript(made.json.id as number)!.template_ids, [BOLD, GOD]);
  const bad = await send("POST", "/transcripts", { input_text: text, template_ids: [9999] });
  assert.equal(bad.status, 400);
});
