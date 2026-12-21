import type Database from "better-sqlite3";
import { isStaffWorkspace } from "../accounts/staff.js";
import { db } from "../db/index.js";
import {
  CREDIT_PLANS,
  CREDIT_RATES,
  CREDIT_TOPUPS,
  PLAN_CREDITS_COMEBACK_DAYS,
  planInfoFor,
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
 *
 * The balance has two pools. Plan credits (`plan_credits`) are usable only while the workspace has a paid
 * plan, and a spend takes them first. All other credits never expire. When the plan ends, the plan
 * credits move to `held_plan_credits`. A new plan within PLAN_CREDITS_COMEBACK_DAYS gives them back.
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

/** The workspace has no paid plan and no staff access, so it can use no AI step. */
export class PlanRequiredError extends Error {
  readonly code = "plan_required" as const;

  constructor() {
    super("Choose a plan to use Edos. Open Credits & billing to pick Solo, Creator or Pro.");
  }
}

export class StandardLimitError extends Error {
  readonly code = "standard_limit_reached" as const;
  readonly used: number;
  readonly limit: number;
  readonly plan: CreditPlanId;

  constructor(used: number, limit: number, plan: CreditPlanId) {
    const label = planInfoFor(plan).name;
    super(`Monthly standard carousel limit reached (${used}/${limit} on ${label}). It resets on the 1st of the month.`);
    this.used = used;
    this.limit = limit;
    this.plan = plan;
  }
}

export interface CreditLedgerEntry {
  id: number;
  delta: number;
  balance_after: number;
  /** `starter_grant` is only in old rows: accounts made before 2026-12-20 got free starter credits. */
  kind: "starter_grant" | "spend" | "included" | "refund" | "topup" | "plan_grant" | "plan_expired" | "plan_restored";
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
 * Ensures a workspace has a credit account, with a balance of 0. No account gets free AI art credits.
 * Idempotent: safe to call inside `createWorkspace` and during startup migration.
 */
export function ensureWorkspaceCredits(handle: Database.Database, workspaceId: number): void {
  // OR IGNORE: during a deploy handover, or with no outer transaction, a second writer can add the row first.
  handle.prepare(`INSERT OR IGNORE INTO workspace_credits (workspace_id, plan, balance) VALUES (?, 'free', 0)`).run(workspaceId);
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

/**
 * What a workspace can use: "plan" with a paid plan, "staff" for the owner and the team, "none" otherwise.
 * A paid plan comes first, so that a staff member who buys a plan sees the same charges as a customer.
 */
export type AiAccess = "plan" | "staff" | "none";

function accessOf(workspaceId: number, plan: CreditPlanId): AiAccess {
  if (plan !== "free") return "plan";
  return isStaffWorkspace(workspaceId) ? "staff" : "none";
}

/** Throws PlanRequiredError when the workspace can use no AI step. For AI steps that take no credits. */
export function requireAiAccess(workspaceId: number): void {
  const handle = db();
  ensureWorkspaceCredits(handle, workspaceId);
  if (accessOf(workspaceId, normalizePlan(poolsOf(handle, workspaceId).plan)) === "none") throw new PlanRequiredError();
}

interface PoolRow {
  plan: string;
  balance: number;
  plan_credits: number;
  held_plan_credits: number;
  /** null when the held credits are gone, or when their last day is past. */
  held_until: string | null;
}

function poolsOf(handle: Database.Database, workspaceId: number): PoolRow {
  return handle
    .prepare(
      `SELECT plan, balance, plan_credits, held_plan_credits,
              CASE WHEN held_until > datetime('now') THEN held_until END AS held_until
         FROM workspace_credits
        WHERE workspace_id = ?`,
    )
    .get(workspaceId) as PoolRow;
}

/**
 * Puts plan credits on hold. A new plan gives them back within PLAN_CREDITS_COMEBACK_DAYS from now.
 * Held credits whose last day is past are gone, so they do not add up with the new ones.
 */
function holdPlanCredits(handle: Database.Database, workspaceId: number, credits: number): string {
  handle
    .prepare(
      `UPDATE workspace_credits
          SET held_plan_credits = CASE WHEN held_until > datetime('now') THEN held_plan_credits ELSE 0 END + ?,
              held_until = datetime('now', ?),
              updated_at = datetime('now')
        WHERE workspace_id = ?`,
    )
    .run(credits, `+${PLAN_CREDITS_COMEBACK_DAYS} days`, workspaceId);
  return poolsOf(handle, workspaceId).held_until ?? "";
}

/** The day (YYYY-MM-DD, UTC) of a SQLite time, for a ledger note. */
function dayOf(sqliteTime: string): string {
  return sqliteTime.slice(0, 10);
}

/** Current balance, plan credits, plan, access, and monthly standard usage of one workspace. */
export function getWorkspaceCredits(workspaceId: number): {
  plan: CreditPlanId;
  planName: string;
  access: AiAccess;
  balance: number;
  /** The part of the balance that expires when the plan ends. */
  planCredits: number;
  /** Expired plan credits that a new plan gives back until heldUntil. */
  heldPlanCredits: number;
  heldUntil: string | null;
  standardUsed: number;
  standardLimit: number;
  standardUnlimited: boolean;
} {
  const handle = db();
  ensureWorkspaceCredits(handle, workspaceId);
  const row = poolsOf(handle, workspaceId);
  const plan = normalizePlan(row.plan);
  const info = planInfoFor(plan);
  return {
    plan,
    planName: info.name,
    access: accessOf(workspaceId, plan),
    balance: row.balance,
    planCredits: row.plan_credits,
    heldPlanCredits: row.held_until ? row.held_plan_credits : 0,
    heldUntil: row.held_until,
    standardUsed: standardUsedThisMonth(handle, workspaceId),
    standardLimit: info.standardMonthlyLimit,
    standardUnlimited: info.standardUnlimited,
  };
}

/**
 * Sets the plan of a workspace. This is the only place that changes the plan, because the plan credits
 * move with it: when a paid plan ends, its unused credits expire and go on hold. When a paid plan
 * starts, the held credits come back if their last day is not past.
 */
export function setWorkspacePlan(workspaceId: number, plan: CreditPlanId): void {
  const handle = db();
  handle.transaction(() => {
    ensureWorkspaceCredits(handle, workspaceId);
    const before = poolsOf(handle, workspaceId);
    const wasPaid = normalizePlan(before.plan) !== "free";
    handle
      .prepare(`UPDATE workspace_credits SET plan = ?, updated_at = datetime('now') WHERE workspace_id = ?`)
      .run(plan, workspaceId);
    if (wasPaid && plan === "free") expirePlanCredits(handle, workspaceId, before);
    if (!wasPaid && plan !== "free") restorePlanCredits(handle, workspaceId, before);
  }).immediate();
}

function expirePlanCredits(handle: Database.Database, workspaceId: number, before: PoolRow): void {
  const credits = before.plan_credits;
  if (credits <= 0) return;
  const nextBalance = before.balance - credits;
  handle
    .prepare(
      `UPDATE workspace_credits SET balance = ?, plan_credits = 0, updated_at = datetime('now') WHERE workspace_id = ?`,
    )
    .run(nextBalance, workspaceId);
  const until = holdPlanCredits(handle, workspaceId, credits);
  handle
    .prepare(
      `INSERT INTO credit_ledger (workspace_id, delta, balance_after, plan_delta, kind, action, note)
       VALUES (?, ?, ?, ?, 'plan_expired', 'adjustment', ?)`,
    )
    .run(
      workspaceId,
      -credits,
      nextBalance,
      -credits,
      `Unused plan credits expired when the plan ended. Start a plan by ${dayOf(until)} to get them back.`,
    );
}

function restorePlanCredits(handle: Database.Database, workspaceId: number, before: PoolRow): void {
  const credits = before.held_until ? before.held_plan_credits : 0;
  handle
    .prepare(
      `UPDATE workspace_credits SET held_plan_credits = 0, held_until = NULL, updated_at = datetime('now') WHERE workspace_id = ?`,
    )
    .run(workspaceId);
  if (credits <= 0) return;
  const nextBalance = before.balance + credits;
  handle
    .prepare(
      `UPDATE workspace_credits SET balance = ?, plan_credits = plan_credits + ?, updated_at = datetime('now') WHERE workspace_id = ?`,
    )
    .run(nextBalance, credits, workspaceId);
  handle
    .prepare(
      `INSERT INTO credit_ledger (workspace_id, delta, balance_after, plan_delta, kind, action, note)
       VALUES (?, ?, ?, ?, 'plan_restored', 'adjustment', 'Unused plan credits came back with the new plan')`,
    )
    .run(workspaceId, credits, nextBalance, credits);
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
    planCreditsComebackDays: PLAN_CREDITS_COMEBACK_DAYS,
    plans: CREDIT_PLANS,
    topups: CREDIT_TOPUPS,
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
 * - A workspace with no paid plan and no staff access gets PlanRequiredError. Staff actions go in the
 *   ledger as `included`, with no charge and no monthly limit.
 */
export function chargeCreditsBatch(workspaceId: number, requested: readonly ChargeRequest[]): CreditCharge[] {
  if (!requested.length) return [];
  // A fraction or NaN would skip the balance check and write a balance that is not a whole number.
  const bad = requested.find((item) => !Number.isInteger(item.amount) || item.amount < 0);
  if (bad) throw new Error(`a charge must be a whole number of credits, 0 or more (got ${bad.amount} for ${bad.action})`);

  const handle = db();
  return handle.transaction(() => {
    ensureWorkspaceCredits(handle, workspaceId);
    const row = poolsOf(handle, workspaceId);
    const plan = normalizePlan(row.plan);
    const planInfo = planInfoFor(plan);
    const access = accessOf(workspaceId, plan);
    if (access === "none") throw new PlanRequiredError();
    // Staff pay the model costs directly, so their actions cost no credits.
    const items = access === "staff" ? requested.map((item) => ({ ...item, amount: 0 })) : requested;
    const totalCredits = items.reduce((sum, item) => sum + item.amount, 0);
    const standardCount = items.filter((item) => item.action === "standard_carousel" && item.amount === 0).length;

    if (totalCredits > 0 && row.balance < totalCredits) {
      const firstPaid = items.find((i) => i.amount > 0) ?? items[0]!;
      throw new InsufficientCreditsError(totalCredits, row.balance, firstPaid.action);
    }

    if (access === "plan" && standardCount > 0) {
      const used = standardUsedThisMonth(handle, workspaceId);
      if (used + standardCount > planInfo.standardMonthlyLimit) {
        throw new StandardLimitError(used, planInfo.standardMonthlyLimit, plan);
      }
    }

    let running = row.balance;
    // A spend takes the plan credits first, because they can expire.
    let planLeft = row.plan_credits;
    const out: CreditCharge[] = [];
    const insert = handle.prepare(
      `INSERT INTO credit_ledger (workspace_id, delta, balance_after, plan_delta, kind, action, note, ref_type, ref_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const item of items) {
      const amount = item.amount;
      const kind = amount > 0 ? "spend" : "included";
      const fromPlan = Math.min(planLeft, amount);
      planLeft -= fromPlan;
      running -= amount;
      const info = insert.run(
        workspaceId,
        amount > 0 ? -amount : 0,
        running,
        -fromPlan,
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
        .prepare(
          `UPDATE workspace_credits SET balance = ?, plan_credits = ?, updated_at = datetime('now') WHERE workspace_id = ?`,
        )
        .run(running, planLeft, workspaceId);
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
        `SELECT id, delta, plan_delta, kind, action FROM credit_ledger
          WHERE id = ? AND workspace_id = ? AND kind IN ('spend', 'included')`,
      )
      .get(chargeLedgerId, workspaceId) as
      | { id: number; delta: number; plan_delta: number; kind: string; action: CreditAction }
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
    const row = poolsOf(handle, workspaceId);
    // The plan credits of the charge go back to the plan pool. If the plan ended after the charge, they
    // go on hold with the other expired plan credits.
    const fromPlan = -orig.plan_delta;
    const planLive = normalizePlan(row.plan) !== "free";
    const toHold = planLive ? 0 : fromPlan;
    const toPlan = planLive ? fromPlan : 0;
    const nextBalance = row.balance + amount - toHold;

    if (amount > 0) {
      handle
        .prepare(
          `UPDATE workspace_credits SET balance = ?, plan_credits = plan_credits + ?, updated_at = datetime('now') WHERE workspace_id = ?`,
        )
        .run(nextBalance, toPlan, workspaceId);
    }
    if (toHold > 0) holdPlanCredits(handle, workspaceId, toHold);
    handle
      .prepare(
        `INSERT INTO credit_ledger (workspace_id, delta, balance_after, plan_delta, kind, action, note, ref_type, ref_id)
         VALUES (?, ?, ?, ?, 'refund', ?, ?, 'charge', ?)`,
      )
      .run(workspaceId, amount - toHold, nextBalance, toPlan, orig.action, note, chargeLedgerId);

    return true;
  }).immediate();
}

/**
 * The newest charge for one of the actions with this reference, or null. The row can have a refund
 * already, and refundCharge then does nothing. The start-up recovery uses it to give back the charge
 * of a job that a restart stopped.
 */
export function latestChargeFor(
  workspaceId: number,
  ref: { type: string; id: number },
  actions: readonly CreditAction[],
): number | null {
  if (!actions.length) return null;
  const marks = actions.map(() => "?").join(", ");
  const row = db()
    .prepare(
      `SELECT id FROM credit_ledger
        WHERE workspace_id = ? AND ref_type = ? AND ref_id = ?
          AND kind IN ('spend', 'included') AND action IN (${marks})
        ORDER BY id DESC
        LIMIT 1`,
    )
    .get(workspaceId, ref.type, ref.id, ...actions) as { id: number } | undefined;
  return row?.id ?? null;
}

/**
 * Grants AI art credits to a workspace and returns the new balance. Top-up credits never expire.
 * Plan credits go into the plan pool. With no paid plan, for example when a paid invoice comes before
 * the event that starts the plan, they go on hold, and the start of the plan gives them back.
 */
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
    const row = poolsOf(handle, workspaceId);
    const toHold = kind === "plan_grant" && normalizePlan(row.plan) === "free" ? amount : 0;
    const toPlan = kind === "plan_grant" ? amount - toHold : 0;
    const nextBalance = row.balance + amount - toHold;
    handle
      .prepare(
        `UPDATE workspace_credits SET balance = ?, plan_credits = plan_credits + ?, updated_at = datetime('now') WHERE workspace_id = ?`,
      )
      .run(nextBalance, toPlan, workspaceId);
    const holdNote = toHold > 0 ? ` (on hold until ${dayOf(holdPlanCredits(handle, workspaceId, toHold))} for the plan to start)` : "";
    handle
      .prepare(
        `INSERT INTO credit_ledger (workspace_id, delta, balance_after, plan_delta, kind, action, note)
         VALUES (?, ?, ?, ?, ?, 'adjustment', ?)`,
      )
      .run(workspaceId, amount - toHold, nextBalance, toPlan, kind, `${note}${holdNote}`);
    return nextBalance;
  }).immediate();
}
