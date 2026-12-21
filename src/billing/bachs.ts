import crypto from "node:crypto";
import { config } from "../config.js";

/**
 * Bachs API client & webhook signature verifier (https://docs.bachs.io/).
 *
 * Uses native `fetch` and `node:crypto` so there are zero runtime SDK
 * dependencies and every call is cleanly mockable in unit tests.
 */

export class BachsError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export class BachsWebhookSignatureError extends Error {}

export function bachsMode(apiKey = config.billing.apiKey): "sandbox" | "live" | "off" {
  const clean = apiKey.trim();
  if (!clean) return "off";
  if (clean.startsWith("sk_sandbox_")) return "sandbox";
  return "live";
}

export function bachsBaseUrl(apiKey = config.billing.apiKey, override = config.billing.baseUrl): string {
  if (override.trim()) return override.trim().replace(/\/+$/, "");
  return bachsMode(apiKey) === "sandbox" ? "https://sandbox-api.bachs.io" : "https://api.bachs.io";
}

export interface CreateCheckoutInput {
  productId?: string;
  pricing?: { amount: string; currency: string; description?: string };
  customer?: { email?: string; name?: string };
  metadata: Record<string, string>;
  successUrl: string;
  cancelUrl: string;
}

export interface BachsCheckoutSession {
  id: string;
  checkout_url: string;
  status: string;
}

async function bachsRequest<T>(
  method: "GET" | "POST" | "DELETE",
  endpoint: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const apiKey = config.billing.apiKey;
  if (!apiKey) {
    throw new BachsError(503, "Bachs billing is not configured on this server (missing BACHS_API_KEY).");
  }
  const url = `${bachsBaseUrl(apiKey)}${endpoint}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${apiKey}`,
        accept: "application/json",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    // A timeout or a network failure. The routes answer 502 for every BachsError.
    throw new BachsError(504, `Bachs did not answer ${method} ${endpoint}: ${(err as Error).message}`);
  }

  const text = await res.text().catch(() => "");
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (!res.ok) {
    const errObj = parsed.error as { message?: string } | string | undefined;
    const msg =
      (typeof errObj === "string" ? errObj : errObj?.message) ||
      (typeof parsed.message === "string" ? parsed.message : "") ||
      `Bachs API returned ${res.status} ${res.statusText}`;
    throw new BachsError(res.status, msg);
  }

  return parsed as T;
}

/** Creates a hosted Bachs checkout session and returns its redirect URL. */
export async function createBachsCheckoutSession(input: CreateCheckoutInput): Promise<BachsCheckoutSession> {
  const payload: Record<string, unknown> = {
    metadata: input.metadata,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
  };
  if (input.productId) {
    payload.product_cart = [{ product_id: input.productId, quantity: 1 }];
  } else if (input.pricing) {
    payload.pricing = {
      amount: input.pricing.amount,
      currency: input.pricing.currency,
      ...(input.pricing.description ? { description: input.pricing.description } : {}),
    };
  } else {
    throw new BachsError(400, "Checkout requires either a product_id or explicit pricing.");
  }
  if (input.customer && (input.customer.email || input.customer.name)) {
    payload.customer = {
      ...(input.customer.email ? { email: input.customer.email } : {}),
      ...(input.customer.name ? { name: input.customer.name } : {}),
    };
  }

  const raw = await bachsRequest<Record<string, unknown>>("POST", "/v1/checkout-sessions", payload);
  const data = (raw.data && typeof raw.data === "object" ? raw.data : raw) as Record<string, unknown>;
  const id =
    typeof data.checkout_id === "string"
      ? data.checkout_id
      : typeof data.id === "string"
        ? data.id
        : typeof data.checkout_session_id === "string"
          ? data.checkout_session_id
          : "";
  const checkoutUrl =
    typeof data.checkout_url === "string" ? data.checkout_url : typeof data.url === "string" ? data.url : "";
  if (!id || !checkoutUrl) {
    throw new BachsError(502, "Bachs did not return a checkout session id and checkout_url.");
  }
  return {
    id,
    checkout_url: checkoutUrl,
    status: typeof data.status === "string" ? data.status : "open",
  };
}

/** Mints a hosted Bachs Customer Portal URL for an existing customer. */
export async function createBachsPortalSession(customerId: string): Promise<{ url: string }> {
  const raw = await bachsRequest<Record<string, unknown>>(
    "POST",
    `/v1/customers/${encodeURIComponent(customerId)}/portal-sessions`,
    {},
  );
  const data = (raw.data && typeof raw.data === "object" ? raw.data : raw) as Record<string, unknown>;
  const url =
    typeof data.url === "string"
      ? data.url
      : typeof data.portal_url === "string"
        ? data.portal_url
        : "";
  if (!url) throw new BachsError(502, "Bachs did not return a customer portal URL.");
  return { url };
}

/** Cancels a Bachs subscription (at period end by default). */
export async function cancelBachsSubscription(subscriptionId: string, cancelAtPeriodEnd = true): Promise<void> {
  await bachsRequest("DELETE", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    cancel_at_period_end: cancelAtPeriodEnd,
  });
}

function readHeader(headers: Record<string, string | string[] | undefined>, name: string): string {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() !== lower) continue;
    if (Array.isArray(v)) return (v[0] ?? "").trim();
    return (v ?? "").trim();
  }
  return "";
}

function safeHexEqual(aHex: string, bHex: string): boolean {
  const a = aHex.trim().toLowerCase();
  const b = bHex.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(a) || !/^[0-9a-f]+$/.test(b) || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/**
 * Verifies a Bachs webhook request using HMAC-SHA256 on `${timestamp}.${rawBody}`.
 * Supports both `X-Bachs-Signature-V2` (`t=...,v1=...,v1=...`) and legacy
 * `X-Bachs-Signature` + `X-Bachs-Timestamp`, with replay-window validation.
 */
export function verifyBachsSignature(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  secret: string,
  options: { toleranceSeconds?: number; nowSeconds?: number } = {},
): void {
  if (!secret.trim()) {
    throw new BachsWebhookSignatureError("Webhook signing secret is not configured.");
  }
  const tolerance = options.toleranceSeconds ?? 300;
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);

  let timestamp = "";
  const candidates: string[] = [];

  const v2 = readHeader(headers, "x-bachs-signature-v2");
  if (v2) {
    for (const part of v2.split(",")) {
      const idx = part.indexOf("=");
      if (idx < 0) continue;
      const k = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if (k === "t") timestamp = val;
      else if (k === "v1" && val) candidates.push(val);
    }
  } else {
    timestamp = readHeader(headers, "x-bachs-timestamp");
    const v1 = readHeader(headers, "x-bachs-signature");
    if (v1) candidates.push(v1.replace(/^sha256=/i, ""));
  }

  const tsNum = Number(timestamp);
  if (!timestamp || !Number.isFinite(tsNum) || candidates.length === 0) {
    throw new BachsWebhookSignatureError("Missing Bachs webhook signature or timestamp header.");
  }
  if (Math.abs(now - tsNum) > tolerance) {
    throw new BachsWebhookSignatureError("Bachs webhook timestamp is outside the allowed tolerance window.");
  }

  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
  const matched = candidates.some((sig) => safeHexEqual(sig, expected));
  if (!matched) {
    throw new BachsWebhookSignatureError("Invalid Bachs webhook signature.");
  }
}
