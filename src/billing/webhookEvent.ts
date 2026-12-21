/**
 * Reads a Bachs webhook body into the fields that Edos uses (https://docs.bachs.io/guides/webhooks/overview.md).
 *
 * The events do not all use the same shape. For example, a collection gives `customer.id`, an invoice
 * gives `customer.customer_id`, and an invoice puts the subscription in `subscription.subscription_id`.
 * This module reads each form, so that the code that applies an event reads one shape only.
 */

/** A Bachs webhook event in the shape that the billing code uses. */
export interface BachsEvent {
  /** The `evt_...` id of the delivery. Bachs can send the same event more than once. */
  id: string;
  type: string;
  /** When Bachs made the event, in milliseconds. Null when the body has no time. Bachs does not send events in order. */
  createdAtMs: number | null;
  checkoutId: string | null;
  chargeId: string | null;
  invoiceId: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  /** Each product id in the event: `product_id`, the product cart, and the subscription items. */
  productIds: string[];
  /** The status of the subscription or the invoice, in lower case. */
  status: string | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /** The amount that the customer paid, in major units, or null when the event does not say. */
  amountPaid: number | null;
  metadata: Record<string, string>;
}

/** The body is not a Bachs event. */
export class BachsEventError extends Error {}

type Fields = Record<string, unknown>;

function asFields(raw: unknown): Fields {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Fields) : {};
}

function text(obj: Fields, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/** The id in a field that holds an id string or an object with the id. */
function idOf(obj: Fields, key: string, ...idKeys: string[]): string | null {
  const value = obj[key];
  if (typeof value === "string" && value.trim()) return value.trim();
  return text(asFields(value), ...idKeys);
}

function productIdsOf(data: Fields): string[] {
  const ids = new Set<string>();
  const direct = text(data, "product_id") ?? idOf(data, "product", "id", "product_id");
  if (direct) ids.add(direct);
  for (const key of ["product_cart", "items"]) {
    const list = data[key];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const id = text(asFields(item), "product_id") ?? idOf(asFields(item), "product", "id", "product_id");
      if (id) ids.add(id);
    }
  }
  return [...ids];
}

function amountOf(data: Fields): number | null {
  const raw = data.amount_paid ?? data.amount;
  const value = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : NaN;
  return Number.isFinite(value) ? value : null;
}

function metadataOf(data: Fields): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(asFields(data.metadata))) {
    if (typeof value === "string") out[key] = value.trim();
    else if (typeof value === "number" && Number.isFinite(value)) out[key] = String(value);
  }
  return out;
}

function timeOf(raw: string | null): number | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

/** Parses the raw body of a webhook. Throws BachsEventError when the body is not a Bachs event. */
export function parseBachsEvent(rawBody: string): BachsEvent {
  let body: Fields;
  try {
    body = asFields(JSON.parse(rawBody));
  } catch {
    throw new BachsEventError("the webhook body is not valid JSON");
  }
  const id = text(body, "id", "event_id");
  const type = text(body, "type", "event_type");
  if (!id || !type) throw new BachsEventError("the webhook body has no event id or event type");

  const data = asFields(body.data);
  const isSubscriptionEvent = type.startsWith("customer.subscription.");
  const isCollectionEvent = type.startsWith("collection.");
  return {
    id,
    type,
    createdAtMs: timeOf(text(body, "created_at")),
    checkoutId: text(data, "checkout_id", "checkout_session_id"),
    // The docs name `charge_id`. Some payloads keep the charge in an object, or give the collection its own `id`.
    chargeId:
      text(data, "charge_id") ?? idOf(data, "charge", "id", "charge_id") ?? (isCollectionEvent ? text(data, "id") : null),
    invoiceId: text(data, "invoice_id"),
    customerId: text(data, "customer_id") ?? idOf(data, "customer", "id", "customer_id"),
    subscriptionId:
      text(data, "subscription_id") ??
      idOf(data, "subscription", "subscription_id", "id") ??
      (isSubscriptionEvent ? text(data, "id") : null),
    productIds: productIdsOf(data),
    status: text(data, "status")?.toLowerCase() ?? null,
    periodEnd: text(data, "current_period_end", "period_end"),
    cancelAtPeriodEnd: data.cancel_at_period_end === true || data.cancel_at_period_end === 1,
    amountPaid: amountOf(data),
    metadata: metadataOf(data),
  };
}
