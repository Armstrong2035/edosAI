/**
 * Arcs in the app. A database from before arcs keeps its ideas. A new
 * transcript gets arcs from find_arcs, and the review data carries the kind,
 * the map and the context of each arc.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import Database from "better-sqlite3";
import express from "express";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-arcs-"));
process.env.DB_PATH = path.join(tmpDir, "test.db");
// With no key, find_arcs uses its offline mock.
process.env.DEEPSEEK_API_KEY = "";

// A database from before arcs: the ideas have no kind and no context, and the sources have no map.
const old = new Database(process.env.DB_PATH);
old.exec(`
  CREATE TABLE sources (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, title TEXT, timed INTEGER NOT NULL DEFAULT 0,
    segments TEXT, template_id INTEGER, variants INTEGER NOT NULL DEFAULT 2, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE ideas (id INTEGER PRIMARY KEY AUTOINCREMENT, source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, ranges TEXT NOT NULL,
    archetype TEXT, suggested TEXT, suggested_reason TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft', run_id INTEGER,
    text_edited INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
  INSERT INTO sources (text, title, segments) VALUES ('An old idea.', 'Old talk', '[{"start":null,"end":null,"text":"An old idea."}]');
  INSERT INTO ideas (source_id, position, title, summary, text, ranges) VALUES (1, 1, 'Old idea', 'One sentence.', 'An old idea.', '[[0,0]]');
`);
old.close();

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { setWorkspacePlan } = await import("../src/credits/store.js");
const store = await import("../src/transcripts/store.js");
const { api } = await import("../src/server/routes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

const ws = createWorkspace("Arcs test", null);
// There is no free plan: every AI step needs a paid plan.
setWorkspacePlan(ws, "pro");

after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const segments = [0, 1, 2, 3].map((i) => ({ start: i * 10, end: i * 10 + 10, text: `Segment ${i}.` }));

function arcTranscript(): number {
  const id = store.createTranscript({
    workspaceId: ws,
    text: segments.map((s) => s.text).join(" "),
    title: "A talk",
    timed: true,
    segments,
    sections: [{ first: 0, last: 3, teaching: true, label: "The talk" }],
    templateIds: [],
    variants: 1,
  });
  store.addArcs(id, [{ title: "A", central_idea: "A claim.", primary: [[2, 3]], context: [[0, 0]] }], segments);
  return id;
}

test("an old transcript keeps its ideas after the migration", () => {
  const t = store.getTranscript(1)!;
  assert.equal(t.kind, "idea");
  assert.deepEqual(t.sections, []);
  const [idea] = store.listIdeas(1);
  assert.equal(idea!.kind, "idea");
  assert.deepEqual(idea!.context, []);
});

test("an arc keeps its central idea, the text of its primary segments, and its context", () => {
  const id = arcTranscript();
  const t = store.getTranscript(id)!;
  assert.equal(t.kind, "arc");
  assert.equal(t.sections.length, 1);
  const [arc] = store.listIdeas(id);
  assert.equal(arc!.kind, "arc");
  assert.equal(arc!.summary, "A claim.");
  assert.equal(arc!.text, "Segment 2. Segment 3.");
  assert.deepEqual(arc!.context, [[0, 0]]);
  assert.equal(arc!.archetype, null);
});

test("a new transcript gets arcs, and the review data has the map and the context", async () => {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use("/api", withWorkspace(ws), api);
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  try {
    const text = Array.from({ length: 30 }, (_, i) => `[${i}:00] Sentence ${i} of a talk about faith and patience.`).join("\n");
    const made = await fetch(`${base}/transcripts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input_text: text }),
    });
    assert.equal(made.status, 201);
    const { id } = (await made.json()) as { id: number };
    const t = (await (await fetch(`${base}/transcripts/${id}`)).json()) as {
      kind: string;
      title: string;
      sections: unknown[];
      ideas: Array<{ kind: string; title: string; summary: string }>;
    };
    assert.equal(t.kind, "arc");
    // With no title from YouTube, the transcript takes the title of its first idea, not its first words.
    assert.equal(t.title, t.ideas[0]!.title);
    assert.ok(t.sections.length >= 1, "the transcript has no map");
    assert.ok(t.ideas.length >= 1, "the transcript has no arcs");
    for (const arc of t.ideas) {
      assert.equal(arc.kind, "arc");
      assert.ok(arc.summary, "an arc has no central idea");
    }

    const withContext = (await (await fetch(`${base}/transcripts/${arcTranscript()}`)).json()) as {
      ideas: Array<{ context_text: string; context_time_text: string }>;
    };
    assert.equal(withContext.ideas[0]!.context_text, "Segment 0.");
    assert.equal(withContext.ideas[0]!.context_time_text, "0:00–0:10");
  } finally {
    server.close();
  }
});
