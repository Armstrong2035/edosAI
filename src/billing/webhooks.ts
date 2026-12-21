import { config } from "../config.js";
import type { CreditPlanId } from "../credits/rates.js";
import { ensureWorkspaceCredits, grantCredits, setWorkspacePlan } from "../credits/store.js";
import { db } from "../db/index.js";
import { verifyBachsSignature } from "./bachs.js";
import {
  billingItem,
  creditsOf,
  isLiveSubscription,
  itemForProducts,
  keepsPaidPlan,
  type BillingItem,
  type PaidPlanId,
} from "./plans.js";
import { parseBachsEvent, type BachsEvent } from "./webhookEvent.js";

/**
 * Applies the Bachs webhook events to the workspaces (https://docs.bachs.io/guides/webhooks/overview.md).
 *
 * - `collection.succeeded` gives the credits of a pack. `invoice.paid` gives the monthly credits of a
 *   plan, for the first month and for each renewal. Bachs sends both events for the first payment of a
 *   plan, so a plan collection gives no credits.
 * - The `customer.subscription.*` events set the plan and its status. When the plan ends, its unused
 *   credits expire, and a new plan gives them back for a time (see `setWorkspacePlan`).
 * - Bachs can send an event more than once, and in any order. Each event applies once
 *   (`billing_events`), each payment gives credits once (`billing_fulfillments`), and an event that is
 *   older than the plan state does not change the plan state.
 */

/** The event is for Edos, but Edos cannot apply it yet. The route answers 503, so Bachs sends it again. */
export class WebhookRetryError extends Error {}

export interface WebhookResult {
  eventId: string;
  eventType: string;
  duplicate: boolean;
  workspaceId: number | null;
  fulfilledCredits: number;
}

interface Target {
  workspaceId: number;
  item: BillingItem | null;
}

interface CheckoutRow {
  workspace_id: number;
  kind: string;
  item_id: string;
}

interface StateRow {
  plan: string;
  billing_subscription_id: string | null;
  billing_status: string;
  billing_state_at: string | null;
}

/** The statuses that a subscription event can set. */
interface PlanState {
  subscriptionId: string | null;
  plan: CreditPlanId | null;
  status: string;
  cancelAtPeriodEnd: boolean;
  periodEnd: string | null;
}

function workspaceWith(column: "billing_subscription_id" | "billing_customer_id", value: string | null): number | null {
  if (!value) return null;
  const row = db().prepare(`SELECT workspace_id FROM workspace_credits WHERE ${column} = ?`).get(value) as
    | { workspace_id: number }
    | undefined;
  return row?.workspace_id ?? null;
}

function existingWorkspace(raw: string | undefined): number | null {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  return db().prepare(`SELECT 1 FROM workspaces WHERE id = ?`).get(id) ? id : null;
}

/**
 * Finds the workspace and the item of an event. The checkout that Edos saved is the most reliable
 * link. The product comes before the saved item, because after a plan change in the portal the
 * checkout and the metadata still name the first plan.
 */
function resolveTarget(event: BachsEvent): Target | null {
  const checkout = event.checkoutId
    ? (db()
        .prepare(`SELECT workspace_id, kind, item_id FROM billing_checkouts WHERE checkout_id = ?`)
        .get(event.checkoutId) as CheckoutRow | undefined)
    : undefined;
  const workspaceId =
    checkout?.workspace_id ??
    workspaceWith("billing_subscription_id", event.subscriptionId) ??
    existingWorkspace(event.metadata.workspace_id) ??
    workspaceWith("billing_customer_id", event.customerId);
  if (workspaceId === null) return null;
  const item =
    itemForProducts(event.productIds) ??
    (checkout ? billingItem(checkout.kind, checkout.item_id) : null) ??
    billingItem(event.metadata.kind, event.metadata.item_id ?? event.metadata.plan_id);
  return { workspaceId, item };
}

function stateOf(workspaceId: number): StateRow {
  return db()
    .prepare(
      `SELECT plan, billing_subscription_id, billing_status, billing_state_at FROM workspace_credits WHERE workspace_id = ?`,
    )
    .get(workspaceId) as StateRow;
}

/** Links the customer. The newest customer wins, because the billing portal opens for it. */
function linkCustomer(workspaceId: number, customerId: string | null): void {
  if (!customerId) return;
  db()
    .prepare(`UPDATE workspace_credits SET billing_customer_id = ?, updated_at = datetime('now') WHERE workspace_id = ?`)
    .run(customerId, workspaceId);
}

/** True when the event is about a subscription other than the live subscription of the workspace. */
function isOtherSubscription(row: StateRow, subscriptionId: string | null): boolean {
  return (
    subscriptionId !== null &&
    row.billing_subscription_id !== null &&
    row.billing_subscription_id !== subscriptionId &&
    isLiveSubscription(row.billing_subscription_id, row.billing_status)
  );
}

/**
 * Links a subscription with no change to the plan state. It does not move the state time, because
 * Bachs makes the first events of a subscription at almost the same time, in any order.
 */
function linkSubscription(workspaceId: number, subscriptionId: string | null): void {
  if (!subscriptionId || isOtherSubscription(stateOf(workspaceId), subscriptionId)) return;
  db()
    .prepare(`UPDATE workspace_credits SET billing_subscription_id = ?, updated_at = datetime('now') WHERE workspace_id = ?`)
    .run(subscriptionId, workspaceId);
}

/**
 * Sets the plan state from an event. It does nothing when a newer event set the state already, or
 * when the event is about an old subscription and the workspace has a live one.
 */
function applyPlanState(workspaceId: number, event: BachsEvent, state: PlanState): void {
  const row = stateOf(workspaceId);
  const stateAt = row.billing_state_at ? Date.parse(row.billing_state_at) : NaN;
  if (event.createdAtMs !== null && Number.isFinite(stateAt) && event.createdAtMs < stateAt) {
    console.warn(`[billing] ${event.type} ${event.id} is older than the plan state of workspace ${workspaceId}. Skip it.`);
    return;
  }
  if (isOtherSubscription(row, state.subscriptionId)) {
    console.warn(`[billing] ${event.type} ${event.id} is about an old subscription of workspace ${workspaceId}. Skip it.`);
    return;
  }
  const at = event.createdAtMs !== null ? new Date(event.createdAtMs).toISOString() : row.billing_state_at;
  db()
    .prepare(
      `UPDATE workspace_credits
          SET billing_status = ?,
              billing_subscription_id = COALESCE(?, billing_subscription_id),
              cancel_at_period_end = ?,
              current_period_end = COALESCE(?, current_period_end),
              billing_state_at = ?,
              updated_at = datetime('now')
        WHERE workspace_id = ?`,
    )
    .run(state.status, state.subscriptionId, state.cancelAtPeriodEnd ? 1 : 0, state.periodEnd, at, workspaceId);
  // The store moves the plan credits when a paid plan ends or starts.
  if (state.plan) setWorkspacePlan(workspaceId, state.plan);
}

function markCheckoutCompleted(checkoutId: string | null): void {
  if (!checkoutId) return;
  db()
    .prepare(
      `UPDATE billing_checkouts SET status = 'completed', completed_at = COALESCE(completed_at, datetime('now'))
        WHERE checkout_id = ?`,
    )
    .run(checkoutId);
}

/** Gives the credits of one payment once. Returns the credits given: 0 when the payment gave credits already. */
function fulfillOnce(workspaceId: number, paymentKey: string, item: BillingItem): number {
  const info = creditsOf(item);
  const added = db()
    .prepare(
      `INSERT OR IGNORE INTO billing_fulfillments (payment_key, workspace_id, kind, item_id, credits) VALUES (?, ?, ?, ?, ?)`,
    )
    .run(paymentKey, workspaceId, item.kind, item.itemId, info.credits);
  if (added.changes === 0) return 0;
  if (item.kind === "plan") grantCredits(workspaceId, info.credits, "plan_grant", `${info.name} plan AI art credits`);
  else grantCredits(workspaceId, info.credits, "topup", `Top-up · ${info.name}`);
  return info.credits;
}

/** The plan that an invoice pays for: the product, the metadata, or the current paid plan of the workspace. */
function planOfInvoice(target: Target): PaidPlanId | null {
  if (target.item?.kind === "plan") return target.item.itemId;
  const current = billingItem("plan", stateOf(target.workspaceId).plan);
  return current?.kind === "plan" ? current.itemId : null;
}

/** Applies one event to its workspace. Returns the credits that the event gave. */
function applyEvent(event: BachsEvent, target: Target): number {
  const { workspaceId } = target;
  switch (event.type) {
    case "checkout.completed":
      markCheckoutCompleted(event.checkoutId);
      linkSubscription(workspaceId, event.subscriptionId);
      return 0;

    case "collection.succeeded":
      markCheckoutCompleted(event.checkoutId);
      if (target.item?.kind !== "topup") return 0;
      return fulfillOnce(workspaceId, `collection:${event.chargeId ?? event.checkoutId ?? event.id}`, target.item);

    case "invoice.paid": {
      if (!event.subscriptionId) return 0;
      // The invoice links the subscription, but the subscription events set the plan state.
      linkSubscription(workspaceId, event.subscriptionId);
      const plan = planOfInvoice(target);
      if (!plan) {
        throw new WebhookRetryError(
          `the plan of subscription ${event.subscriptionId} is not known yet. Its subscription event comes first`,
        );
      }
      // An invoice of 0, for example in a trial or with a full discount, gives no credits.
      if (event.amountPaid !== null && event.amountPaid <= 0) return 0;
      return fulfillOnce(workspaceId, `invoice:${event.invoiceId ?? event.id}`, { kind: "plan", itemId: plan });
    }

    case "customer.subscription.created":
    case "customer.subscription.updated": {
      const status = event.status ?? "active";
      const plan = !keepsPaidPlan(status) ? "free" : target.item?.kind === "plan" ? target.item.itemId : null;
      applyPlanState(workspaceId, event, {
        subscriptionId: event.subscriptionId,
        plan,
        status,
        cancelAtPeriodEnd: event.cancelAtPeriodEnd,
        periodEnd: event.periodEnd,
      });
      return 0;
    }

    case "customer.subscription.deleted":
      applyPlanState(workspaceId, event, {
        subscriptionId: event.subscriptionId,
        plan: "free",
        status: "canceled",
        cancelAtPeriodEnd: false,
        periodEnd: event.periodEnd,
      });
      return 0;

    default:
      // collection.failed and invoice.payment_failed change nothing: the subscription events give the past_due status.
      return 0;
  }
}

/**
 * Decides what happens to an event with no workspace. A paid invoice of a subscription waits for the
 * events that link the subscription, so it throws WebhookRetryError. Any other event is recorded.
 */
function handleUnmatched(event: BachsEvent): void {
  if (event.type === "invoice.paid" && event.subscriptionId) {
    throw new WebhookRetryError(`no workspace has subscription ${event.subscriptionId} yet`);
  }
  if (event.type === "collection.succeeded" && event.metadata.workspace_id) {
    // The payment names a workspace that does not exist. A person must look at it.
    console.error(
      `[billing] ACTION NEEDED: payment event ${event.id} names workspace ${event.metadata.workspace_id}, which does not exist. No credits were given.`,
    );
    return;
  }
  console.warn(`[billing] ${event.type} ${event.id} matches no workspace. It is recorded with no change.`);
}

/**
 * Verifies a Bachs webhook request and applies the event in one SQLite transaction.
 * Throws BachsWebhookSignatureError, BachsEventError or WebhookRetryError.
 */
export function processBachsWebhook(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  options: { nowSeconds?: number } = {},
): WebhookResult {
  verifyBachsSignature(rawBody, headers, config.billing.webhookSecret, options);
  const event = parseBachsEvent(rawBody);

  const handle = db();
  return handle.transaction((): WebhookResult => {
    const result = { eventId: event.id, eventType: event.type, duplicate: false, fulfilledCredits: 0 };
    if (handle.prepare(`SELECT 1 FROM billing_events WHERE event_id = ?`).get(event.id)) {
      return { ...result, duplicate: true, workspaceId: null };
    }

    const target = resolveTarget(event);
    let fulfilledCredits = 0;
    if (target) {
      ensureWorkspaceCredits(handle, target.workspaceId);
      linkCustomer(target.workspaceId, event.customerId);
      fulfilledCredits = applyEvent(event, target);
    } else {
      handleUnmatched(event);
    }

    handle
      .prepare(`INSERT INTO billing_events (event_id, event_type, workspace_id, payload_json) VALUES (?, ?, ?, ?)`)
      .run(event.id, event.type, target?.workspaceId ?? null, rawBody);
    return { ...result, workspaceId: target?.workspaceId ?? null, fulfilledCredits };
  }).immediate();
}
