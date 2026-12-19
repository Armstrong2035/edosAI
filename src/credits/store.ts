import type Database from "better-sqlite3";
import { db } from "../db/index.js";
import {
  CREDIT_PLANS,
  CREDIT_RATES,
  planInfoFor,
  STARTER_CREDITS,
  type CreditAction,
  type CreditPlanId,
} from "./rates.js";

/**
 * Atomic per-workspace credit & usage ledger.
 *
 * Every AI art credit spend, included standard action, and auto-refund runs
 * inside a SQLite transaction so concurrent requests cannot overspend a
 * workspace balance or exceed its monthly standard allowance. Every action
 * writes a transparent ledger row (delta = 0 for included/free actions,
 * negative for AI credit spends, positive for grants/top-ups/refunds).
 */

export class InsufficientCreditsError extends Error {
  readonly code = "insufficient_credits" as const;
  readonly needed: number;
  readonly balance: number;
  readonly action: CreditAction;

  constructor(needed: number, balance: number, action: CreditAction) {
    super(
      `Not enough AI art credits: this needs ${needed} ${needed === 1 ? "credit" : "credits"}, and you have ${balance}.`,
    );
    this.needed = needed;
    this.balance = balance;
    this.action = action;
  }
}

export class StandardLimitError extends Error {
  readonly code = "standard_limit_reached" as const;
  readonly used: number;
  readonly limit: number;
  readonly plan: CreditPlanId;

  constructor(used: number, limit: number, plan: CreditPlanId) {
    const label = planInfoFor(plan).name;
    super(
      `Monthly standard carousel limit reached (${used}/${limit} on ${label}). Upgrade your plan for unlimited standard carousels.`,
    );
    this.used = used;
    this.limit = limit;
    this.plan = plan;
  }
}

export interface CreditLedgerEntry {
  id: number;
  delta: number;
  balance_after: number;
  kind: "starter_grant" | "spend" | "included" | "refund" | "topup" | "plan_grant";
  action: CreditAction;
  note: string;
  ref_type: string | null;
  ref_id: number | null;
  created_at: string;
}

export interface CreditCharge {
  ledgerId: number;
  charged: number;
  balanceAfter: number;
}

export interface ChargeRequest {
  amount: number;
  action: CreditAction;
  note: string;
  refType?: string | null;
  refId?: number | null;
}

/**
 * Ensures a workspace has a credit account and its one-time starter grant.
 * Idempotent: safe to call inside `createWorkspace` and during startup migration.
 */
export function ensureWorkspaceCredits(handle: Database.Database, workspaceId: number): void {
  const existing = handle
    .prepare(`SELECT workspace_id FROM workspace_credits WHERE workspace_id = ?`)
    .get(workspaceId) as { workspace_id: number } | undefined;
  if (existing) return;

  handle
    .prepare(`INSERT INTO workspace_credits (workspace_id, plan, balance) VALUES (?, 'free', ?)`)
    .run(workspaceId, STARTER_CREDITS);
  handle
    .prepare(
      `INSERT INTO credit_ledger (workspace_id, delta, balance_after, kind, action, note)
       VALUES (?, ?, ?, 'starter_grant', 'starter', 'Starter AI art credits')`,
    )
    .run(workspaceId, STARTER_CREDITS, STARTER_CREDITS);
}

/** Net standard carousels generated in the current UTC calendar month (excluding refunded failures). */
function standardUsedThisMonth(handle: Database.Database, workspaceId: number): number {
  const row = handle
    .prepare(
      `SELECT
         SUM(CASE WHEN kind = 'included' AND action = 'standard_carousel' THEN 1 ELSE 0 END) AS used,
         SUM(CASE WHEN kind = 'refund'   AND action = 'standard_carousel' THEN 1 ELSE 0 END) AS refunded
       FROM credit_ledger
       WHERE workspace_id = ?
         AND created_at >= strftime('%Y-%m-01 00:00:00', 'now')`,
    )
    .get(workspaceId) as { used: number | null; refunded: number | null };
  return Math.max(0, (row.used ?? 0) - (row.refunded ?? 0));
}

function normalizePlan(raw: string): CreditPlanId {
  if (raw === "solo" || raw === "creator" || raw === "pro") return raw;
  return "free";
}

/** Current balance, plan, and monthly standard usage of one workspace. */
export function getWorkspaceCredits(workspaceId: number): {
  plan: CreditPlanId;
  planName: string;
  balance: number;
  standardUsed: number;
  standardLimit: number;
  standardUnlimited: boolean;
} {
  const handle = db();
  ensureWorkspaceCredits(handle, workspaceId);
  const row = handle
    .prepare(`SELECT plan, balance FROM workspace_credits WHERE workspace_id = ?`)
    .get(workspaceId) as { plan: string; balance: number };
  const plan = normalizePlan(row.plan);
  const info = planInfoFor(plan);
  return {
    plan,
    planName: info.name,
    balance: row.balance,
    standardUsed: standardUsedThisMonth(handle, workspaceId),
    standardLimit: info.standardMonthlyLimit,
    standardUnlimited: info.standardUnlimited,
  };
}

/** Updates a workspace's active plan (used by billing / admin / tests). */
export function setWorkspacePlan(workspaceId: number, plan: CreditPlanId): void {
  const handle = db();
  ensureWorkspaceCredits(handle, workspaceId);
  handle
    .prepare(`UPDATE workspace_credits SET plan = ?, updated_at = datetime('now') WHERE workspace_id = ?`)
    .run(plan, workspaceId);
}

/** Full credits & ledger view for the UI: balance, standard usage, plan, rates, plans catalog, and ledger rows. */
export function getCreditSummary(workspaceId: number, limit = 50) {
  const handle = db();
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit) || 50));
  const status = getWorkspaceCredits(workspaceId);
  const recent = handle
    .prepare(
      `SELECT id, delta, balance_after, kind, action, note, ref_type, ref_id, created_at
         FROM credit_ledger
        WHERE workspace_id = ?
        ORDER BY id DESC
        LIMIT ?`,
    )
    .all(workspaceId, safeLimit) as CreditLedgerEntry[];
  return {
    ...status,
    rates: CREDIT_RATES,
    plans: CREDIT_PLANS,
    recent,
  };
}

/**
 * Atomically records and charges one or more actions for a workspace.
 * - AI credit items (`amount > 0`) check balance and deduct atomically (`kind = 'spend'`).
 * - Standard carousel items (`action = 'standard_carousel'`, `amount = 0`) check the
 *   workspace's monthly standard allowance and record `kind = 'included'`.
 * - Free text actions (`extract_ideas`, `refine_idea`, `amount = 0`) record `kind = 'included'`
 *   so every action appears transparently in the ledger.
 */
export function chargeCreditsBatch(workspaceId: number, items: readonly ChargeRequest[]): CreditCharge[] {
  if (!items.length) return [];
  const totalCredits = items.reduce((sum, item) => sum + Math.max(0, item.amount), 0);
  const standardCount = items.filter((item) => item.action === "standard_carousel" && item.amount === 0).length;

  const handle = db();
  return handle.transaction(() => {
    ensureWorkspaceCredits(handle, workspaceId);
    const row = handle
      .prepare(`SELECT plan, balance FROM workspace_credits WHERE workspace_id = ?`)
      .get(workspaceId) as { plan: string; balance: number };
    const plan = normalizePlan(row.plan);
    const planInfo = planInfoFor(plan);

    if (totalCredits > 0 && row.balance < totalCredits) {
      const firstPaid = items.find((i) => i.amount > 0) ?? items[0]!;
      throw new InsufficientCreditsError(totalCredits, row.balance, firstPaid.action);
    }

    if (standardCount > 0) {
      const used = standardUsedThisMonth(handle, workspaceId);
      if (used + standardCount > planInfo.standardMonthlyLimit) {
        throw new StandardLimitError(used, planInfo.standardMonthlyLimit, plan);
      }
    }

    let running = row.balance;
    const out: CreditCharge[] = [];
    const insert = handle.prepare(
      `INSERT INTO credit_ledger (workspace_id, delta, balance_after, kind, action, note, ref_type, ref_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const item of items) {
      const amount = Math.max(0, item.amount);
      const kind = amount > 0 ? "spend" : "included";
      running -= amount;
      const info = insert.run(
        workspaceId,
        amount > 0 ? -amount : 0,
        running,
        kind,
        item.action,
        item.note,
        item.refType ?? null,
        item.refId ?? null,
      );
      out.push({
        ledgerId: Number(info.lastInsertRowid),
        charged: amount,
        balanceAfter: running,
      });
    }

    if (totalCredits > 0) {
      handle
        .prepare(`UPDATE workspace_credits SET balance = ?, updated_at = datetime('now') WHERE workspace_id = ?`)
        .run(running, workspaceId);
    }

    return out;
  }).immediate();
}

/** Atomically records/charges a single action for a workspace. */
export function chargeCredits(workspaceId: number, item: ChargeRequest): CreditCharge {
  const [res] = chargeCreditsBatch(workspaceId, [item]);
  return res ?? { ledgerId: 0, charged: 0, balanceAfter: getWorkspaceCredits(workspaceId).balance };
}

/**
 * Idempotently refunds a previous spend or included standard-carousel entry.
 * Calling it twice for the same `chargeLedgerId` is a safe no-op.
 */
export function refundCharge(workspaceId: number, chargeLedgerId: number, note: string): boolean {
  if (!chargeLedgerId) return false;
  const handle = db();
  return handle.transaction(() => {
    ensureWorkspaceCredits(handle, workspaceId);
    const orig = handle
      .prepare(
        `SELECT id, delta, kind, action FROM credit_ledger
          WHERE id = ? AND workspace_id = ? AND kind IN ('spend', 'included')`,
      )
      .get(chargeLedgerId, workspaceId) as
      | { id: number; delta: number; kind: string; action: CreditAction }
      | undefined;
    if (!orig) return false;
    if (orig.kind === "spend" && orig.delta >= 0) return false;
    if (orig.kind === "included" && orig.action !== "standard_carousel") return false;

    const already = handle
      .prepare(
        `SELECT 1 FROM credit_ledger
          WHERE workspace_id = ? AND kind = 'refund' AND ref_type = 'charge' AND ref_id = ?`,
      )
      .get(workspaceId, chargeLedgerId);
    if (already) return false;

    const amount = orig.kind === "spend" ? Math.abs(orig.delta) : 0;
    const row = handle
      .prepare(`SELECT balance FROM workspace_credits WHERE workspace_id = ?`)
      .get(workspaceId) as { balance: number };
    const nextBalance = row.balance + amount;

    if (amount > 0) {
      handle
        .prepare(`UPDATE workspace_credits SET balance = ?, updated_at = datetime('now') WHERE workspace_id = ?`)
        .run(nextBalance, workspaceId);
    }
    handle
      .prepare(
        `INSERT INTO credit_ledger (workspace_id, delta, balance_after, kind, action, note, ref_type, ref_id)
         VALUES (?, ?, ?, 'refund', ?, ?, 'charge', ?)`,
      )
      .run(workspaceId, amount, nextBalance, orig.action, note, chargeLedgerId);

    return true;
  }).immediate();
}

/** Grants AI art credits to a workspace (for top-ups, plan grants, or support adjustments). */
export function grantCredits(
  workspaceId: number,
  amount: number,
  kind: "topup" | "plan_grant",
  note: string,
): number {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error("grant amount must be a positive integer");
  }
  const handle = db();
  return handle.transaction(() => {
    ensureWorkspaceCredits(handle, workspaceId);
    const row = handle
      .prepare(`SELECT balance FROM workspace_credits WHERE workspace_id = ?`)
      .get(workspaceId) as { balance: number };
    const nextBalance = row.balance + amount;
    handle
      .prepare(`UPDATE workspace_credits SET balance = ?, updated_at = datetime('now') WHERE workspace_id = ?`)
      .run(nextBalance, workspaceId);
    handle
      .prepare(
        `INSERT INTO credit_ledger (workspace_id, delta, balance_after, kind, action, note)
         VALUES (?, ?, ?, ?, 'adjustment', ?)`,
      )
      .run(workspaceId, amount, nextBalance, kind, note);
    return nextBalance;
  }).immediate();
}
