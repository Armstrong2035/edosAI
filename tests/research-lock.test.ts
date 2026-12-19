/**
 * The ENABLE_RESEARCH switch is off by default. Then the health check tells
 * the screen to lock Research, and the Research API refuses each request, so
 * that no user starts a scan that uses Apify credits.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import express from "express";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-research-lock-"));
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.TEMPLATES_DIR = path.join(tmpDir, "templates");
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";
process.env.APIFY_TOKEN = "";
delete process.env.ENABLE_RESEARCH;

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { listStudies } = await import("../src/intel/store.js");
const { intelApi } = await import("../src/server/intelRoutes.js");
const { api } = await import("../src/server/routes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

const ws = createWorkspace("Research lock test", null);

const app = express();
app.use(express.json());
app.use("/api/intel", withWorkspace(ws), intelApi);
app.use("/api", withWorkspace(ws), api);
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(() => {
  server.close();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("the health check says that Research is locked", async () => {
  const health = (await (await fetch(`${base}/api/health`)).json()) as { research: boolean };
  assert.equal(health.research, false);
});

test("each Research request gets a 403, and no report starts", async () => {
  const requests: Array<[string, string, unknown?]> = [
    ["GET", "/api/intel/studies"],
    ["GET", "/api/intel/watchlist"],
    ["POST", "/api/intel/watchlist", { platform: "instagram", handle: "creator" }],
    ["POST", "/api/intel/studies", { queries: ["carousel tips"] }],
  ];
  for (const [method, route, body] of requests) {
    const res = await fetch(`${base}${route}`, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(res.status, 403, `${method} ${route}`);
    assert.deepEqual(await res.json(), { error: "Research is locked for now." });
  }
  assert.deepEqual(listStudies(ws), []);
});
