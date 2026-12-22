/**
 * Workspace credits & transparent ledger:
 * - There is no free plan: a new workspace has no plan, 0 AI art credits, and can use no AI step.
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

const { closeDb, db } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const repo = await import("../src/db/repo.js");
const {
  chargeCredits,
  ensureWorkspaceCredits,
  getCreditSummary,
  getWorkspaceCredits,
  grantCredits,
  PlanRequiredError,
  refundCharge,
  requireAiAccess,
  setWorkspacePlan,
  StandardLimitError,
} = await import("../src/credits/store.js");
const { parseBrandDirectionInput, writeDirectionTemplates } = await import("../src/directions/registry.js");
const { syncTemplates } = await import("../src/templates/registry.js");
const { shutdownBrowser } = await import("../src/render/browser.js");
const { api } = await import("../src/server/routes.js");
const { directionApi } = await import("../src/server/directionRoutes.js");
const { withWorkspace } = await import("../src/server/workspace.js");
const { failInterruptedVariants, INTERRUPTED_ERROR } = await import("../src/pipeline/runner.js");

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
const [photoBundle] = writeDirectionTemplates(
  parseBrandDirectionInput({ direction_id: "revibe", brand_name: "Photo Co", editions: ["photo_flyer"] }),
  { targetRootDir: templatesDir },
);
assert.ok(paperBundle && revibeBundles.length === 2 && photoBundle);
syncTemplates();
repo.assignUnownedTemplates(wsA);

const paperTpl = repo.getTemplateBySlug(paperBundle.slug)!;
const revibe3dTpl = repo.getTemplateBySlug(revibeBundles.find((b) => b.edition === "3d_flyer")!.slug)!;
const revibeShapesTpl = repo.getTemplateBySlug(revibeBundles.find((b) => b.edition === "shapes_flyer")!.slug)!;
const revibePhotoTpl = repo.getTemplateBySlug(photoBundle.slug)!;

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

test("a new workspace has no plan and no credits, can use no AI step, and templates report exact costs", async () => {
  const statusA = getWorkspaceCredits(wsA);
  assert.equal(statusA.plan, "free");
  assert.equal(statusA.access, "none");
  assert.equal(statusA.balance, 0);
  assert.equal(statusA.standardLimit, 0);
  assert.equal(getWorkspaceCredits(wsB).balance, 0);
  assert.equal(getCreditSummary(wsA).recent.length, 0, "there is no free trial grant");

  // Every AI step is refused, in the store and through the API, and writes nothing to the ledger.
  for (const action of ["standard_carousel", "extract_ideas", "refine_idea"] as const) {
    assert.throws(
      () => chargeCredits(wsA, { amount: 0, action, note: "No plan" }),
      (err: unknown) => err instanceof PlanRequiredError && err.code === "plan_required",
    );
  }
  assert.throws(() => requireAiAccess(wsA), PlanRequiredError);
  const refused = await fetch(`${base}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input_text: SHORT_INPUT, template_ids: [paperTpl.id], variants_per_template: 1 }),
  });
  assert.equal(refused.status, 402);
  assert.equal(((await refused.json()) as { code: string }).code, "plan_required");
  assert.equal(getCreditSummary(wsA).recent.length, 0);

  // The rest of this file uses the Solo plan and a pack of 18 credits in each workspace.
  setWorkspacePlan(wsA, "solo");
  setWorkspacePlan(wsB, "solo");
  assert.equal(getWorkspaceCredits(wsA).access, "plan");
  assert.doesNotThrow(() => requireAiAccess(wsA));
  grantCredits(wsA, 18, "topup", "Test pack");
  grantCredits(wsB, 18, "topup", "Test pack");

  const credRes = await fetch(`${base}/credits?limit=25`);
  assert.equal(credRes.status, 200);
  const summary = (await credRes.json()) as {
    plan: string;
    balance: number;
    standardLimit: number;
    plans: Array<{ id: string; priceMonthlyUsd: number; credits: number }>;
    recent: Array<{ kind: string; delta: number }>;
  };
  assert.equal(summary.plan, "solo");
  assert.equal(summary.balance, 18);
  assert.equal(summary.standardLimit, 300);
  assert.deepEqual(
    summary.plans.map((p) => [p.id, p.priceMonthlyUsd, p.credits]),
    [
      ["solo", 9, 60],
      ["creator", 19, 200],
      ["pro", 49, 650],
    ],
  );
  assert.equal(summary.recent[0]?.kind, "topup");
  assert.equal(summary.recent[0]?.delta, 18);

  const tplRes = await fetch(`${base}/templates`);
  const list = (await tplRes.json()) as Array<{
    id: number;
    credit_cost: number;
    is_premium: boolean;
    slide_image_cost: number;
    art_is_photo: boolean;
  }>;
  assert.equal(list.find((t) => t.id === paperTpl.id)?.credit_cost, 0);
  assert.equal(list.find((t) => t.id === paperTpl.id)?.is_premium, false);
  assert.equal(list.find((t) => t.id === revibeShapesTpl.id)?.credit_cost, 0);
  assert.equal(list.find((t) => t.id === revibeShapesTpl.id)?.is_premium, false);
  assert.equal(list.find((t) => t.id === revibe3dTpl.id)?.credit_cost, 6);
  assert.equal(list.find((t) => t.id === revibe3dTpl.id)?.is_premium, true);
  assert.equal(list.find((t) => t.id === revibePhotoTpl.id)?.credit_cost, 10);
  assert.equal(list.find((t) => t.id === revibePhotoTpl.id)?.is_premium, true);
  // The slide editor reads the price of one new picture and the kind of picture from the server.
  assert.equal(list.find((t) => t.id === revibe3dTpl.id)?.slide_image_cost, 2);
  assert.equal(list.find((t) => t.id === revibe3dTpl.id)?.art_is_photo, false);
  assert.equal(list.find((t) => t.id === revibePhotoTpl.id)?.slide_image_cost, 3);
  assert.equal(list.find((t) => t.id === revibePhotoTpl.id)?.art_is_photo, true);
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

test("a Revibe Photo carousel costs 10 AI credits, a new slide photo 3, and a restart gives the carousel charge back", async () => {
  grantCredits(wsA, 13, "topup", "Photo pack");
  const start = getWorkspaceCredits(wsA).balance;

  const res = await fetch(`${base}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input_text: SHORT_INPUT, template_ids: [revibePhotoTpl.id], variants_per_template: 1 }),
  });
  assert.equal(res.status, 201);
  const { id: runId } = (await res.json()) as { id: number };
  assert.equal((await waitRun(runId))?.status, "complete");
  assert.equal(getWorkspaceCredits(wsA).balance, start - 10);
  assert.equal(getCreditSummary(wsA).recent.find((r) => r.kind !== "included")?.action, "photo_carousel");

  const variant = repo.listVariantsForRun(runId)[0]!;
  const reroll = await fetch(`${base}/variants/${variant.id}/slides/1/visual`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ slot: "art", visual_brief: "scene: a baker opens a bakery door at dawn" }),
  });
  assert.equal(reroll.status, 200);
  assert.equal(getWorkspaceCredits(wsA).balance, start - 13);
  assert.equal(getCreditSummary(wsA).recent[0]?.action, "slide_photo");

  // A photo carousel that a restart cut off gets its charge back, as a 3D carousel does.
  const cut = repo.createRun(wsA, SHORT_INPUT, [revibePhotoTpl.id], 1);
  const cutVariant = repo.createVariant(cut.id, revibePhotoTpl.id, 0);
  repo.setRunStatus(cut.id, "running");
  grantCredits(wsA, 10, "topup", "Photo pack");
  chargeCredits(wsA, { amount: 10, action: "photo_carousel", note: "Cut off", refType: "variant", refId: cutVariant.id });
  const before = getWorkspaceCredits(wsA).balance;
  assert.equal(failInterruptedVariants(), 1);
  assert.equal(getWorkspaceCredits(wsA).balance, before + 10);
});

test("a plan's fair-use limit stops standard carousels, and a refund gives one back", () => {
  const beforeBal = getWorkspaceCredits(wsB).balance;

  // Refunding a paid spend is idempotent.
  const charge = chargeCredits(wsB, { amount: 12, action: "premium_carousel", note: "Test spend" });
  assert.equal(getWorkspaceCredits(wsB).balance, beforeBal - 12);
  assert.equal(refundCharge(wsB, charge.ledgerId, "Auto-refund: failed"), true);
  assert.equal(getWorkspaceCredits(wsB).balance, beforeBal);
  assert.equal(refundCharge(wsB, charge.ledgerId, "Duplicate refund"), false);

  // Fill the 300 standard carousels of the Solo fair-use limit.
  assert.equal(getWorkspaceCredits(wsB).standardUnlimited, true);
  assert.equal(getWorkspaceCredits(wsB).standardLimit, 300);
  let lastStdId = 0;
  for (let i = 0; i < 300; i++) {
    lastStdId = chargeCredits(wsB, { amount: 0, action: "standard_carousel", note: `Std #${i + 1}` }).ledgerId;
  }
  assert.equal(getWorkspaceCredits(wsB).standardUsed, 300);
  assert.throws(
    () => chargeCredits(wsB, { amount: 0, action: "standard_carousel", note: "Std #301" }),
    (err: unknown) => err instanceof StandardLimitError && err.code === "standard_limit_reached",
  );

  // Refunding a failed standard carousel restores the allowance (300 -> 299).
  assert.equal(refundCharge(wsB, lastStdId, "Auto-refund: failed standard"), true);
  assert.equal(getWorkspaceCredits(wsB).standardUsed, 299);
  chargeCredits(wsB, { amount: 0, action: "standard_carousel", note: "Std #300 retry" });
  assert.equal(getWorkspaceCredits(wsB).standardUsed, 300);

  // A bigger plan has a higher fair-use limit.
  setWorkspacePlan(wsB, "creator");
  assert.equal(getWorkspaceCredits(wsB).standardLimit, 1000);
  chargeCredits(wsB, { amount: 0, action: "standard_carousel", note: "Std #301 on Creator" });
  assert.equal(getWorkspaceCredits(wsB).standardUsed, 301);

  // Granting top-up credits writes cleanly to the ledger.
  const afterGrant = grantCredits(wsB, 60, "topup", "Top-up pack");
  assert.equal(afterGrant, beforeBal + 60);
  const summary = getCreditSummary(wsB);
  assert.equal(summary.recent[0]?.kind, "topup");
  assert.equal(summary.recent[0]?.delta, 60);
});

test("each carousel charge names its own variant, also when the request lists the styles in another order", async () => {
  // The variants come back in the order of the template ids. The request lists the 3D style first.
  const res = await fetch(`${base}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input_text: SHORT_INPUT, template_ids: [revibe3dTpl.id, paperTpl.id], variants_per_template: 1 }),
  });
  assert.equal(res.status, 201);
  const { id: runId } = (await res.json()) as { id: number };
  await waitRun(runId);

  const variants = repo.listVariantsForRun(runId);
  assert.equal(variants.length, 2);
  for (const variant of variants) {
    const actions = (
      db()
        .prepare(
          `SELECT action FROM credit_ledger WHERE ref_type = 'variant' AND ref_id = ? AND kind IN ('spend', 'included')`,
        )
        .all(variant.id) as Array<{ action: string }>
    ).map((row) => row.action);
    const expected = variant.template_id === revibe3dTpl.id ? "premium_carousel" : "standard_carousel";
    assert.deepEqual(actions, [expected], `variant ${variant.id} has its own charge`);
  }
});

test("a restart fails the versions that it cut off and gives back only their newest carousel charge", () => {
  const run = repo.createRun(wsB, SHORT_INPUT, [revibe3dTpl.id, paperTpl.id], 1);
  const rerun = repo.createVariant(run.id, revibe3dTpl.id, 0);
  const fresh = repo.createVariant(run.id, paperTpl.id, 0);
  repo.setRunStatus(run.id, "running");
  // The first attempt of `rerun` passed and keeps its charge. The rerun was at work when the server stopped.
  chargeCredits(wsB, { amount: 6, action: "premium_carousel", note: "First attempt", refType: "variant", refId: rerun.id });
  chargeCredits(wsB, { amount: 6, action: "premium_carousel", note: "Rerun", refType: "variant", refId: rerun.id });
  const usedBefore = getWorkspaceCredits(wsB).standardUsed;
  chargeCredits(wsB, { amount: 0, action: "standard_carousel", note: "Fresh", refType: "variant", refId: fresh.id });
  const balanceBefore = getWorkspaceCredits(wsB).balance;

  assert.equal(failInterruptedVariants(), 2);
  assert.equal(getWorkspaceCredits(wsB).balance, balanceBefore + 6, "only the charge of the rerun comes back");
  assert.equal(getWorkspaceCredits(wsB).standardUsed, usedBefore, "the standard carousel comes back");
  assert.equal(repo.getVariant(rerun.id)?.status, "failed_validation");
  assert.equal(repo.getVariant(rerun.id)?.error, INTERRUPTED_ERROR);
  assert.equal(repo.getRun(run.id)?.status, "failed");
  assert.equal(failInterruptedVariants(), 0);
});

test("a charge must be a whole number of credits, and a new workspace gets no free credits", () => {
  const before = getWorkspaceCredits(wsB).balance;
  for (const amount of [1.5, Number.NaN, -2]) {
    assert.throws(() => chargeCredits(wsB, { amount, action: "slide_image", note: "Bad amount" }), /whole number/);
  }
  assert.equal(getWorkspaceCredits(wsB).balance, before);

  // A second call changes nothing.
  ensureWorkspaceCredits(db(), wsB);
  assert.equal(getWorkspaceCredits(wsB).balance, before);

  const fresh = createWorkspace("New account", null);
  assert.equal(getWorkspaceCredits(fresh).balance, 0);
  assert.equal(getCreditSummary(fresh).recent.length, 0);
});

test("plan credits roll over while the plan lasts, expire when it ends, and come back with a new plan in time", () => {
  const ws = createWorkspace("Workspace Plan Credits", null);
  const credits = () => getWorkspaceCredits(ws);
  grantCredits(ws, 18, "topup", "Pack");

  // A plan grant that comes before the plan starts waits on hold. The start of the plan gives it back.
  grantCredits(ws, 60, "plan_grant", "Solo plan AI art credits");
  assert.deepEqual([credits().balance, credits().planCredits, credits().heldPlanCredits], [18, 0, 60]);
  setWorkspacePlan(ws, "solo");
  assert.deepEqual([credits().balance, credits().planCredits, credits().heldPlanCredits], [78, 60, 0]);

  // The next month's credits add to the unused ones.
  grantCredits(ws, 60, "plan_grant", "Solo plan AI art credits");
  assert.deepEqual([credits().balance, credits().planCredits], [138, 120]);

  // A spend takes the plan credits first. Its refund gives them back to the plan pool.
  const spend = chargeCredits(ws, { amount: 6, action: "premium_carousel", note: "Spend" });
  assert.deepEqual([credits().balance, credits().planCredits], [132, 114]);
  assert.equal(refundCharge(ws, spend.ledgerId, "Auto-refund"), true);
  assert.deepEqual([credits().balance, credits().planCredits], [138, 120]);

  // When the plan ends, the plan credits expire. The 18 pack credits stay.
  setWorkspacePlan(ws, "free");
  assert.deepEqual([credits().balance, credits().planCredits, credits().heldPlanCredits], [18, 0, 120]);
  assert.match(credits().heldUntil ?? "", /^\d{4}-\d{2}-\d{2} /);
  assert.equal(getCreditSummary(ws).recent[0]?.kind, "plan_expired");
  assert.equal(getCreditSummary(ws).recent[0]?.delta, -120);

  // A new plan within the comeback days gives them back.
  setWorkspacePlan(ws, "creator");
  assert.deepEqual([credits().balance, credits().planCredits, credits().heldPlanCredits], [138, 120, 0]);
  assert.equal(getCreditSummary(ws).recent[0]?.kind, "plan_restored");

  // A plan change keeps the plan credits.
  setWorkspacePlan(ws, "pro");
  assert.deepEqual([credits().balance, credits().planCredits], [138, 120]);

  // A spend larger than the plan credits takes the rest from the credits that never expire. If the plan
  // ends before the refund, the plan part of the refund goes on hold.
  const big = chargeCredits(ws, { amount: 126, action: "premium_carousel", note: "Big spend" });
  assert.deepEqual([credits().balance, credits().planCredits], [12, 0]);
  setWorkspacePlan(ws, "free");
  assert.equal(credits().heldPlanCredits, 0);
  assert.equal(refundCharge(ws, big.ledgerId, "Auto-refund"), true);
  assert.deepEqual([credits().balance, credits().planCredits, credits().heldPlanCredits], [18, 0, 120]);

  // After the last day, a new plan gives nothing back.
  db().prepare(`UPDATE workspace_credits SET held_until = datetime('now', '-1 day') WHERE workspace_id = ?`).run(ws);
  assert.equal(credits().heldPlanCredits, 0);
  setWorkspacePlan(ws, "solo");
  assert.deepEqual([credits().balance, credits().planCredits, credits().heldPlanCredits], [18, 0, 0]);

  // Pack credits never go into the plan pool.
  grantCredits(ws, 50, "topup", "Top-up");
  setWorkspacePlan(ws, "free");
  assert.deepEqual([credits().balance, credits().planCredits, credits().heldPlanCredits], [68, 0, 0]);
});
