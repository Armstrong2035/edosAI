import { config } from "../config.js";
import { CREDIT_PLANS, planInfoFor, topupInfoFor, type CreditPlanId, type CreditTopupId } from "../credits/rates.js";

/** What a customer pays for: a monthly plan or a one-time credit pack. */
export type PaidPlanId = Exclude<CreditPlanId, "free">;
export type BillingItem = { kind: "plan"; itemId: PaidPlanId } | { kind: "topup"; itemId: CreditTopupId };

/** The Bachs product of each plan and pack. An empty string means that the product is not set. */
export function productIdFor(item: BillingItem): string {
  return config.billing.products[item.itemId];
}

/** The item with this kind and id, or null when the pair names no paid plan and no pack. */
export function billingItem(kind: string | null | undefined, itemId: string | null | undefined): BillingItem | null {
  if (kind === "plan") {
    const plan = CREDIT_PLANS.find((p) => p.id === itemId);
    return plan ? { kind: "plan", itemId: plan.id as PaidPlanId } : null;
  }
  if (kind === "topup") {
    const pack = itemId ? topupInfoFor(itemId) : null;
    return pack ? { kind: "topup", itemId: pack.id } : null;
  }
  return null;
}

/** The name, the credits and the price of an item. The price of a plan is the price of one month. */
export function creditsOf(item: BillingItem): { name: string; credits: number; priceUsd: number } {
  if (item.kind === "plan") {
    const plan = planInfoFor(item.itemId);
    return { name: plan.name, credits: plan.credits, priceUsd: plan.priceMonthlyUsd };
  }
  const pack = topupInfoFor(item.itemId);
  if (!pack) throw new Error(`there is no credit pack "${item.itemId}"`);
  return { name: pack.name, credits: pack.credits, priceUsd: pack.priceUsd };
}

const ITEMS: readonly BillingItem[] = [
  { kind: "plan", itemId: "solo" },
  { kind: "plan", itemId: "creator" },
  { kind: "plan", itemId: "pro" },
  { kind: "topup", itemId: "topup_50" },
  { kind: "topup", itemId: "topup_150" },
];

/** The first item whose Bachs product is in the list, or null. */
export function itemForProducts(productIds: readonly string[]): BillingItem | null {
  for (const productId of productIds) {
    const item = ITEMS.find((candidate) => productIdFor(candidate) === productId);
    if (item) return item;
  }
  return null;
}

/**
 * The subscription statuses that keep a paid plan. Past due keeps the plan while Bachs tries the card
 * again. Paused, unpaid and canceled do not.
 */
const PAID_STATUSES = new Set(["active", "trialing", "past_due"]);

export function keepsPaidPlan(status: string): boolean {
  return PAID_STATUSES.has(status);
}

/**
 * True when the subscription can still bill the customer. A workspace with such a subscription must not
 * start a second plan checkout, because Bachs would then bill two subscriptions.
 */
export function isLiveSubscription(subscriptionId: string | null, status: string): boolean {
  return Boolean(subscriptionId) && (PAID_STATUSES.has(status) || status === "paused");
}
