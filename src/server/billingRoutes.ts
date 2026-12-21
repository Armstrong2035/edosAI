import express from "express";
import { BachsError, BachsWebhookSignatureError } from "../billing/bachs.js";
import {
  BillingInputError,
  cancelWorkspacePlan,
  getWorkspaceBilling,
  openWorkspacePortal,
  startWorkspaceCheckout,
} from "../billing/service.js";
import { BachsEventError } from "../billing/webhookEvent.js";
import { processBachsWebhook, WebhookRetryError } from "../billing/webhooks.js";
import { config } from "../config.js";
import { workspaceOf } from "./workspace.js";

/**
 * Billing routes for Bachs (https://docs.bachs.io/). app.ts mounts `billingWebhook` before
 * `express.json()`, because the Bachs signature covers the exact bytes of the body.
 */

function sendBillingError(res: express.Response, err: unknown): void {
  if (err instanceof BillingInputError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof BachsError) {
    // The status of Bachs is about the server and its key, not about the browser. A 401 from Bachs
    // must not look like a signed-out session to the app.
    console.error(`[billing] Bachs answered ${err.status}: ${err.message}`);
    res.status(502).json({ error: "The payment service did not accept the request. Try again in a few minutes." });
    return;
  }
  console.error("[billing]", err);
  res.status(500).json({ error: "The billing request failed. Try again in a few minutes." });
}

/** The person who pays: the signed-in user, so that Bachs fills in the checkout form. */
function customerOf(res: express.Response): { email?: string; name?: string } | undefined {
  const user = res.locals.user as { email?: string; name?: string } | undefined;
  return user && (user.email || user.name) ? { email: user.email, name: user.name } : undefined;
}

/** Public webhook handler for Bachs events (`POST /api/billing/webhook`). */
function billingWebhookHandler(req: express.Request, res: express.Response): void {
  if (!config.billing.webhookSecret) {
    res.status(503).json({ error: "Bachs webhook secret is not configured on this server." });
    return;
  }
  const rawBody = Buffer.isBuffer(req.body)
    ? req.body.toString("utf8")
    : typeof req.body === "string"
      ? req.body
      : "";

  try {
    const result = processBachsWebhook(rawBody, req.headers);
    res.status(200).json({ received: true, ...result });
  } catch (err) {
    // Bachs does not send a 4xx event again: use it only when a new try cannot succeed.
    if (err instanceof BachsWebhookSignatureError || err instanceof BachsEventError) {
      console.warn(`[billing] Webhook refused: ${err.message}`);
      res.status(400).json({ error: err.message });
      return;
    }
    // Bachs sends a 5xx event again after about 1, 5, 15 and 60 minutes.
    if (err instanceof WebhookRetryError) {
      console.warn(`[billing] Webhook postponed: ${err.message}`);
      res.status(503).set("retry-after", "60").json({ error: err.message });
      return;
    }
    console.error("[billing] Webhook failed:", err);
    res.status(500).json({ error: "The webhook was not applied." });
  }
}

/**
 * The public webhook route: a raw body, then the handler. The parser reads any content type. With
 * another type the body would be empty, the signature check would fail, and Bachs does not send an
 * event again after a 400.
 */
export const billingWebhook: express.RequestHandler[] = [
  express.raw({ type: "*/*", limit: "2mb" }),
  billingWebhookHandler,
];

export const billingApi = express.Router();

/** Workspace billing state, available plans, top-up packs, and Bachs mode. */
billingApi.get("/", (_req, res) => {
  res.json(getWorkspaceBilling(workspaceOf(res)));
});

/** Creates a hosted Bachs checkout session for a subscription plan or one-time AI credit pack. */
billingApi.post("/checkout", async (req, res) => {
  try {
    const ws = workspaceOf(res);
    const body = (req.body ?? {}) as { kind?: unknown; item_id?: unknown };
    const kind = body.kind === "plan" || body.kind === "topup" ? body.kind : null;
    const itemId = typeof body.item_id === "string" ? body.item_id.trim() : "";
    if (!kind || !itemId) {
      res.status(400).json({ error: "Send kind ('plan' or 'topup') and item_id." });
      return;
    }
    const out = await startWorkspaceCheckout(ws, { kind, itemId, customer: customerOf(res) });
    res.status(201).json(out);
  } catch (err) {
    sendBillingError(res, err);
  }
});

/** Opens the hosted Bachs Customer Portal for managing cards, invoices, and subscriptions. */
billingApi.post("/portal", async (_req, res) => {
  try {
    res.json(await openWorkspacePortal(workspaceOf(res)));
  } catch (err) {
    sendBillingError(res, err);
  }
});

/** Cancels the workspace's active subscription at period end. */
billingApi.post("/cancel", async (_req, res) => {
  try {
    res.json(await cancelWorkspacePlan(workspaceOf(res)));
  } catch (err) {
    sendBillingError(res, err);
  }
});
