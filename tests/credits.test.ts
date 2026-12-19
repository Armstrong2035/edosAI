/**
 * Option A workspace credits & transparent ledger:
 * - Free plan starts with 18 AI art credits + 15 included standard carousels/month.
 * - Solo ($9), Creator ($19), and Pro ($49) offer unlimited* standard carousels + monthly AI art credits.
 * - Standard carousels, Revibe Shapes, and talk idea extraction cost 0 AI art credits and log as `included`.
 * - Revibe 3D/2D costs 6 AI art credits; AI slide image & mascot sheet cost 2 AI art credits.
 * - Atomic 402 enforcement for both AI art credits and monthly standard allowance, idempotent refunds,
 *   and strict workspace isolation.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-credits-"));
const templatesDir = path.join(tmpDir, "templates");
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.TEMPLATES_DIR = templatesDir;
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";

const realTemplates = fileURLToPath(new URL("../templates", import.meta.url));
fs.cpSync(path.join(realTemplates, "_fonts"), path.join(templatesDir, "_fonts"), { recursive: true });

const { closeDb } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const repo = await import("../src/db/repo.js");
const {
  chargeCredits,
  getCreditSummary,
  getWorkspaceCredits,
  grantCredits,
  refundCharge,
  setWorkspacePlan,
  StandardLimitError,
} = await import("../src/credits/store.js");
const { parseBrandDirectionInput, writeDirectionTemplates } = await import("../src/directions/registry.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const { shutdownBrowser } = await import("../src/render/browser.js");
const { api } = await import("../src/server/routes.js");
const { directionApi } = await import("../src/server/directionRoutes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

const wsA = createWorkspace("Workspace A", null);
const wsB = createWorkspace("Workspace B", null);

const [paperBundle] = writeDirectionTemplates(
  parseBrandDirectionInput({ direction_id: "editorial_paper", brand_name: "Paper Co" }),
  { targetRootDir: templatesDir },
);
const revibeBundles = writeDirectionTemplates(
  parseBrandDirectionInput({ direction_id: "revibe", brand_name: "Bold Co", editions: ["3d_flyer", "shapes_flyer"] }),
  { targetRootDir: templatesDir },
);
assert.ok(paperBundle && revibeBundles.length === 2);
syncTemplates();
repo.assignUnownedTemplates(wsA);

const paperTpl = repo.getTemplateBySlug(paperBundle.slug)!;
const revibe3dTpl = repo.getTemplateBySlug(revibeBundles.find((b) => b.edition === "3d_flyer")!.slug)!;
const revibeShapesTpl = repo.getTemplateBySlug(revibeBundles.find((b) => b.edition === "shapes_flyer")!.slug)!;

const app = express();
app.use(express.json({ limit: "4mb" }));
app.use("/api/directions", withWorkspace(wsA), directionApi);
app.use("/api", withWorkspace(wsA), api);
const server = app.listen(0);
let base = "";

const SHORT_INPUT =
  "Clarity beats volume every week. Say one sharp idea plainly and delete the warm-up paragraph. Readers save what they can repeat tomorrow.";

async function waitRun(runId: number) {
  for (let waited = 0; waited < 60_000; waited += 100) {
    const run = repo.getRun(runId);
    if (run && (run.status === "complete" || run.status === "failed")) return run;
    await new Promise((r) => setTimeout(r, 100));
  }
  return repo.getRun(runId);
}

before(() => {
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  server.close();
  await shutdownBrowser();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("new workspaces receive 18 starter AI art credits, 15 standard carousels/mo, and templates report exact costs", async () => {
  const statusA = getWorkspaceCredits(wsA);
  assert.equal(statusA.balance, 18);
  assert.equal(statusA.standardUsed, 0);
  assert.equal(statusA.standardLimit, 15);
  assert.equal(statusA.standardUnlimited, false);
  assert.equal(getWorkspaceCredits(wsB).balance, 18);

  const credRes = await fetch(`${base}/credits?limit=25`);
  assert.equal(credRes.status, 200);
  const summary = (await credRes.json()) as {
    plan: string;
    balance: number;
    standardLimit: number;
    plans: Array<{ id: string; priceMonthlyUsd: number; credits: number }>;
    recent: Array<{ kind: string; delta: number }>;
  };
  assert.equal(summary.plan, "free");
  assert.equal(summary.balance, 18);
  assert.equal(summary.standardLimit, 15);
  assert.deepEqual(
    summary.plans.map((p) => [p.id, p.priceMonthlyUsd, p.credits]),
    [
      ["free", 0, 18],
      ["solo", 9, 60],
      ["creator", 19, 200],
      ["pro", 49, 650],
    ],
  );
  assert.equal(summary.recent[0]?.kind, "starter_grant");
  assert.equal(summary.recent[0]?.delta, 18);

  const tplRes = await fetch(`${base}/templates`);
  const list = (await tplRes.json()) as Array<{ id: number; credit_cost: number; is_premium: boolean }>;
  assert.equal(list.find((t) => t.id === paperTpl.id)?.credit_cost, 0);
  assert.equal(list.find((t) => t.id === paperTpl.id)?.is_premium, false);
  assert.equal(list.find((t) => t.id === revibeShapesTpl.id)?.credit_cost, 0);
  assert.equal(list.find((t) => t.id === revibeShapesTpl.id)?.is_premium, false);
  assert.equal(list.find((t) => t.id === revibe3dTpl.id)?.credit_cost, 6);
  assert.equal(list.find((t) => t.id === revibe3dTpl.id)?.is_premium, true);
});

test("standard & text actions cost 0 AI credits and log to ledger; AI art actions charge 6 / 2 and refuse overspend atomically", async () => {
  // 1) Standard Editorial Paper run: 0 AI credits (stays 18), standardUsed -> 1, logged as `included`.
  const r1 = await fetch(`${base}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input_text: SHORT_INPUT, template_ids: [paperTpl.id], variants_per_template: 1 }),
  });
  assert.equal(r1.status, 201);
  const { id: run1Id } = (await r1.json()) as { id: number };
  assert.equal((await waitRun(run1Id))?.status, "complete");
  assert.equal(getWorkspaceCredits(wsA).balance, 18);
  assert.equal(getWorkspaceCredits(wsA).standardUsed, 1);
  assert.equal(getCreditSummary(wsA).recent[0]?.kind, "included");
  assert.equal(getCreditSummary(wsA).recent[0]?.delta, 0);

  // 2) Trying to run 4 variants of Revibe 3D (24 credits) when balance is 18 fails with 402 and deducts 0.
  const denied = await fetch(`${base}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input_text: SHORT_INPUT, template_ids: [revibe3dTpl.id], variants_per_template: 4 }),
  });
  assert.equal(denied.status, 402);
  const deniedBody = (await denied.json()) as { code: string; needed: number; balance: number };
  assert.equal(deniedBody.code, "insufficient_credits");
  assert.equal(deniedBody.needed, 24);
  assert.equal(deniedBody.balance, 18);
  assert.equal(getWorkspaceCredits(wsA).balance, 18);

  // 3) 1 variant of Revibe 3D (6 AI credits): 18 -> 12.
  const r2 = await fetch(`${base}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input_text: SHORT_INPUT, template_ids: [revibe3dTpl.id], variants_per_template: 1 }),
  });
  assert.equal(r2.status, 201);
  const { id: run2Id } = (await r2.json()) as { id: number };
  assert.equal((await waitRun(run2Id))?.status, "complete");
  assert.equal(getWorkspaceCredits(wsA).balance, 12);

  // 4) Re-rolling an AI slide image on Revibe 3D costs 2 AI credits: 12 -> 10.
  const v3d = repo.listVariantsForRun(run2Id)[0]!;
  const reroll3d = await fetch(`${base}/variants/${v3d.id}/slides/1/visual`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slot: "art", visual_brief: "a shiny red compass" }),
  });
  assert.equal(reroll3d.status, 200);
  assert.equal(getWorkspaceCredits(wsA).balance, 10);

  // 5) Mascot preview costs 2 AI credits: 10 -> 8.
  const mascot = await fetch(`${base}/directions/character-sheet`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ brand_name: "Bold Co", character_brief: "A smiling coffee cup" }),
  });
  assert.equal(mascot.status, 200);
  assert.equal(getWorkspaceCredits(wsA).balance, 8);

  // 6) Revibe Shapes run costs 0 AI credits (stays 8, standardUsed -> 2), and shape re-roll costs 0.
  const r3 = await fetch(`${base}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input_text: SHORT_INPUT, template_ids: [revibeShapesTpl.id], variants_per_template: 1 }),
  });
  assert.equal(r3.status, 201);
  const { id: run3Id } = (await r3.json()) as { id: number };
  assert.equal((await waitRun(run3Id))?.status, "complete");
  assert.equal(getWorkspaceCredits(wsA).balance, 8);
  assert.equal(getWorkspaceCredits(wsA).standardUsed, 2);

  const vShapes = repo.listVariantsForRun(run3Id)[0]!;
  const rerollShape = await fetch(`${base}/variants/${vShapes.id}/slides/1/visual`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slot: "art", visual_brief: "rocket" }),
  });
  assert.equal(rerollShape.status, 200);
  assert.equal(getWorkspaceCredits(wsA).balance, 8, "Revibe Shapes vector re-roll is free");

  // 7) Transcript idea extraction is Free (0 AI credits, stays 8, recorded as `included` in ledger).
  const tr = await fetch(`${base}/transcripts`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input_text: SHORT_INPUT.repeat(14), template_ids: [paperTpl.id], variants: 1 }),
  });
  assert.equal(tr.status, 201);
  assert.equal(getWorkspaceCredits(wsA).balance, 8);
  assert.equal(getCreditSummary(wsA).recent[0]?.action, "extract_ideas");
  assert.equal(getCreditSummary(wsA).recent[0]?.kind, "included");

  // Workspace B is completely untouched.
  assert.equal(getWorkspaceCredits(wsB).balance, 18);
  assert.equal(getWorkspaceCredits(wsB).standardUsed, 0);
});

test("monthly standard limit enforces 15 on Free, restores on refund, and unlocks on Solo plan", () => {
  const beforeBal = getWorkspaceCredits(wsB).balance;

  // Refunding a paid spend is idempotent.
  const charge = chargeCredits(wsB, { amount: 12, action: "premium_carousel", note: "Test spend" });
  assert.equal(getWorkspaceCredits(wsB).balance, beforeBal - 12);
  assert.equal(refundCharge(wsB, charge.ledgerId, "Auto-refund: failed"), true);
  assert.equal(getWorkspaceCredits(wsB).balance, beforeBal);
  assert.equal(refundCharge(wsB, charge.ledgerId, "Duplicate refund"), false);

  // Fill all 15 standard carousels on Free plan.
  let lastStdId = 0;
  for (let i = 0; i < 15; i++) {
    lastStdId = chargeCredits(wsB, { amount: 0, action: "standard_carousel", note: `Std #${i + 1}` }).ledgerId;
  }
  assert.equal(getWorkspaceCredits(wsB).standardUsed, 15);
  assert.throws(
    () => chargeCredits(wsB, { amount: 0, action: "standard_carousel", note: "Std #16" }),
    (err: unknown) => err instanceof StandardLimitError && err.code === "standard_limit_reached",
  );

  // Refunding a failed standard carousel restores the allowance (15 -> 14).
  assert.equal(refundCharge(wsB, lastStdId, "Auto-refund: failed standard"), true);
  assert.equal(getWorkspaceCredits(wsB).standardUsed, 14);
  chargeCredits(wsB, { amount: 0, action: "standard_carousel", note: "Std #15 retry" });
  assert.equal(getWorkspaceCredits(wsB).standardUsed, 15);

  // Upgrading to Solo unlocks unlimited* standard carousels (fair use 300/mo).
  setWorkspacePlan(wsB, "solo");
  assert.equal(getWorkspaceCredits(wsB).standardUnlimited, true);
  assert.equal(getWorkspaceCredits(wsB).standardLimit, 300);
  chargeCredits(wsB, { amount: 0, action: "standard_carousel", note: "Std #16 on Solo" });
  assert.equal(getWorkspaceCredits(wsB).standardUsed, 16);

  // Granting top-up credits writes cleanly to the ledger.
  const afterGrant = grantCredits(wsB, 60, "topup", "Top-up pack");
  assert.equal(afterGrant, beforeBal + 60);
  const summary = getCreditSummary(wsB);
  assert.equal(summary.recent[0]?.kind, "topup");
  assert.equal(summary.recent[0]?.delta, 60);
});
