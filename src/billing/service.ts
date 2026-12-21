import { config } from "../config.js";
import { CREDIT_PLANS, CREDIT_TOPUPS, type CreditPlanId, type CreditPlanInfo, type CreditTopupId } from "../credits/rates.js";
import { ensureWorkspaceCredits, getWorkspaceCredits } from "../credits/store.js";
import { db } from "../db/index.js";
import { bachsMode, cancelBachsSubscription, createBachsCheckoutSession, createBachsPortalSession } from "./bachs.js";
import { billingItem, creditsOf, isLiveSubscription, productIdFor } from "./plans.js";

/**
 * Workspace billing with Bachs (https://docs.bachs.io/): the billing state, the hosted checkout, the
 * customer portal and the cancel. `webhooks.ts` applies the payments.
 */

export class BillingInputError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface WorkspaceBillingSnapshot {
  configured: boolean;
  mode: "sandbox" | "live" | "off";
  webhookReady: boolean;
  subscription: {
    plan: CreditPlanId;
    planName: string;
    status: string;
    hasCustomer: boolean;
    hasSubscription: boolean;
    cancelAtPeriodEnd: boolean;
    currentPeriodEnd: string | null;
  };
  plans: Array<CreditPlanInfo & { checkoutReady: boolean }>;
  topups: Array<{
    id: CreditTopupId;
    name: string;
    credits: number;
    priceUsd: number;
    summary: string;
    checkoutReady: boolean;
  }>;
}

interface BillingRow {
  plan: string;
  balance: number;
  billing_customer_id: string | null;
  billing_subscription_id: string | null;
  billing_status: string;
  current_period_end: string | null;
  cancel_at_period_end: number;
}

function billingRow(workspaceId: number): BillingRow {
  const handle = db();
  ensureWorkspaceCredits(handle, workspaceId);
  return handle
    .prepare(
      `SELECT plan, balance, billing_customer_id, billing_subscription_id, billing_status,
              current_period_end, cancel_at_period_end
         FROM workspace_credits
        WHERE workspace_id = ?`,
    )
    .get(workspaceId) as BillingRow;
}

/** Returns billing configuration, available checkout items, and current workspace subscription state. */
export function getWorkspaceBilling(workspaceId: number): WorkspaceBillingSnapshot {
  const credits = getWorkspaceCredits(workspaceId);
  const row = billingRow(workspaceId);
  const configured = config.billing.apiKey !== "";
  const mode = bachsMode(config.billing.apiKey);

  return {
    configured,
    mode,
    webhookReady: config.billing.webhookSecret !== "",
    subscription: {
      plan: credits.plan,
      planName: credits.planName,
      status: row.billing_status || (credits.plan === "free" ? "free" : "active"),
      hasCustomer: Boolean(row.billing_customer_id),
      hasSubscription: isLiveSubscription(row.billing_subscription_id, row.billing_status),
      cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
      currentPeriodEnd: row.current_period_end ?? null,
    },
    plans: CREDIT_PLANS.map((p) => ({
      ...p,
      checkoutReady: configured && p.id !== "free" && Boolean(productIdFor({ kind: "plan", itemId: p.id })),
    })),
    topups: CREDIT_TOPUPS.map((t) => ({
      ...t,
      // Top-ups work with either a Bachs product_id or dynamic USD pricing.
      checkoutReady: configured,
    })),
  };
}

/**
 * The address that Bachs sends the customer back to. It comes from BETTER_AUTH_URL and never from
 * the request headers: a forged Host header would otherwise send a paying customer to another site.
 */
function returnBaseUrl(): string {
  if (config.auth.baseUrl) return config.auth.baseUrl.replace(/\/+$/, "");
  if (bachsMode(config.billing.apiKey) === "live") {
    console.error("[billing] BETTER_AUTH_URL is not set, so a live checkout has no return address.");
    throw new BillingInputError(503, "Payments are not set up on this server yet.");
  }
  return `http://localhost:${config.port}`;
}

/** Starts a hosted Bachs checkout session for a monthly plan or a one-time credit pack. */
export async function startWorkspaceCheckout(
  workspaceId: number,
  input: {
    kind: "plan" | "topup";
    itemId: string;
    customer?: { email?: string; name?: string };
  },
): Promise<{ checkout_id: string; checkout_url: string }> {
  if (!config.billing.apiKey) {
    console.error("[billing] BACHS_API_KEY is not set.");
    throw new BillingInputError(503, "Payments are not set up on this server yet.");
  }
  const item = billingItem(input.kind, input.itemId);
  if (!item) {
    throw new BillingInputError(
      400,
      input.kind === "plan" ? "Choose Solo, Creator, or Pro." : `There is no credit pack "${input.itemId}".`,
    );
  }
  const { name, credits, priceUsd } = creditsOf(item);

  const row = billingRow(workspaceId);
  // A second checkout would make a second subscription, and Bachs would bill both.
  if (item.kind === "plan" && isLiveSubscription(row.billing_subscription_id, row.billing_status)) {
    throw new BillingInputError(409, "This workspace has a plan already. Use Manage billing to change or cancel it.");
  }
  // There is no free plan, and with no plan no AI step works. So a pack adds to a plan and is useless alone.
  if (item.kind === "topup" && row.plan === "free") {
    throw new BillingInputError(409, "Credit packs add to a plan. Choose a plan first.");
  }

  const productId = productIdFor(item);
  if (item.kind === "plan" && !productId) {
    console.error(`[billing] BACHS_PRODUCT_${item.itemId.toUpperCase()} is not set.`);
    throw new BillingInputError(503, `The ${name} plan is not on sale yet.`);
  }
  const baseUrl = returnBaseUrl();
  const session = await createBachsCheckoutSession({
    ...(productId
      ? { productId }
      : {
          // A pack with no Bachs product uses a price that only this server sets.
          pricing: { amount: priceUsd.toFixed(2), currency: config.billing.currency, description: `Edos ${name}` },
        }),
    customer: input.customer,
    metadata: {
      workspace_id: String(workspaceId),
      kind: item.kind,
      item_id: item.itemId,
      ...(item.kind === "plan" ? { plan_id: item.itemId } : { credits: String(credits) }),
    },
    successUrl: `${baseUrl}/app#/credits?checkout=success`,
    cancelUrl: `${baseUrl}/app#/credits?checkout=cancel`,
  });

  db()
    .prepare(
      `INSERT OR REPLACE INTO billing_checkouts (checkout_id, workspace_id, kind, item_id, status)
       VALUES (?, ?, ?, ?, 'open')`,
    )
    .run(session.id, workspaceId, item.kind, item.itemId);

  return { checkout_id: session.id, checkout_url: session.checkout_url };
}

/** Creates a Bachs Customer Portal URL so the workspace can manage cards, invoices, or subscriptions. */
export async function openWorkspacePortal(workspaceId: number): Promise<{ url: string }> {
  const row = billingRow(workspaceId);
  if (!row.billing_customer_id) {
    throw new BillingInputError(400, "No billing profile yet. Subscribe or make a purchase first.");
  }
  return createBachsPortalSession(row.billing_customer_id);
}

/** Cancels the workspace's active Bachs subscription at the end of the current period. */
export async function cancelWorkspacePlan(workspaceId: number): Promise<WorkspaceBillingSnapshot> {
  const row = billingRow(workspaceId);
  if (!row.billing_subscription_id || !isLiveSubscription(row.billing_subscription_id, row.billing_status)) {
    throw new BillingInputError(400, "This workspace has no active subscription to cancel.");
  }
  await cancelBachsSubscription(row.billing_subscription_id, true);
  db()
    .prepare(`UPDATE workspace_credits SET cancel_at_period_end = 1, updated_at = datetime('now') WHERE workspace_id = ?`)
    .run(workspaceId);
  return getWorkspaceBilling(workspaceId);
}
