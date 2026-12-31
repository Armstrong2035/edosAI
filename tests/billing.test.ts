/**
 * Bachs billing: the webhook signature, the hosted checkout, and the webhook events in the shapes of
 * https://docs.bachs.io/guides/webhooks/events/. The test covers repeated and late events, renewals,
 * plan changes, credit packs, the portal, the cancel, and the isolation of workspaces.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import express from "express";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-billing-"));
process.env.DB_PATH = path.join(tmpDir, "test.db");
process.env.STORAGE_DIR = path.join(tmpDir, "storage");
process.env.BETTER_AUTH_URL = "https://edos.example";
// The public address above makes this a deployed server. Without this line, the test accounts go to the live Better Auth dashboard.
process.env.BETTER_AUTH_API_KEY = "";
process.env.BACHS_API_KEY = "sk_sandbox_test_key";
process.env.BACHS_WEBHOOK_SECRET = "whsec_test_secret_123";
process.env.BACHS_PRODUCT_SOLO = "prod_solo_test";
process.env.BACHS_PRODUCT_CREATOR = "prod_creator_test";
process.env.BACHS_PRODUCT_PRO = "prod_pro_test";

const { closeDb, db } = await import("../src/db/index.js");
const { createWorkspace } = await import("../src/accounts/workspaces.js");
const { getCreditSummary, getWorkspaceCredits } = await import("../src/credits/store.js");
const { BachsWebhookSignatureError, verifyBachsSignature } = await import("../src/billing/bachs.js");
const { parseBachsEvent } = await import("../src/billing/webhookEvent.js");
const { billingApi, billingWebhook } = await import("../src/server/billingRoutes.js");
const { withWorkspace } = await import("../src/server/workspace.js");

const ws1 = createWorkspace("Billing WS 1", null);
const ws2 = createWorkspace("Billing WS 2", null);
const originalFetch = globalThis.fetch;

after(() => {
  globalThis.fetch = originalFetch;
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function signV2(rawBody: string, secret: string, ts = Math.floor(Date.now() / 1000)): string {
  const sig = crypto.createHmac("sha256", secret).update(`${ts}.${rawBody}`, "utf8").digest("hex");
  return `t=${ts},v1=${sig}`;
}

/** A webhook body in the envelope of the Bachs docs. `minute` sets created_at, so a test can send events out of order. */
function bachsEvent(id: string, type: string, data: Record<string, unknown>, minute = 0): Record<string, unknown> {
  return {
    id,
    type,
    created_at: new Date(Date.UTC(2026, 11, 1, 12, minute)).toISOString(),
    organization_id: "org_test",
    data,
  };
}

test("verifyBachsSignature validates V2 (including rotation) and legacy headers, and rejects tampering or stale timestamps", () => {
  const body = JSON.stringify({ id: "evt_1", type: "collection.succeeded" });
  const secret = "whsec_unit_test";
  const now = 1_750_000_000;
  const sig = crypto.createHmac("sha256", secret).update(`${now}.${body}`, "utf8").digest("hex");

  // Valid V2 with an extra rotated signature before the active one.
  verifyBachsSignature(body, { "x-bachs-signature-v2": `t=${now},v1=deadbeef,v1=${sig}` }, secret, { nowSeconds: now });

  // Valid legacy header pair.
  verifyBachsSignature(body, { "x-bachs-timestamp": String(now), "x-bachs-signature": sig }, secret, { nowSeconds: now });

  // Tampered body fails.
  assert.throws(
    () => verifyBachsSignature(body + " ", { "x-bachs-signature-v2": `t=${now},v1=${sig}` }, secret, { nowSeconds: now }),
    BachsWebhookSignatureError,
  );

  // Stale timestamp (> 5 min) fails.
  assert.throws(
    () => verifyBachsSignature(body, { "x-bachs-signature-v2": `t=${now},v1=${sig}` }, secret, { nowSeconds: now + 600 }),
    BachsWebhookSignatureError,
  );
});

test("parseBachsEvent reads the customer, subscription and products in each shape of the docs", () => {
  const collection = parseBachsEvent(
    JSON.stringify(
      bachsEvent("evt_c", "collection.succeeded", {
        charge_id: "chg_1",
        checkout_id: "chk_1",
        amount: "9.00",
        customer: { id: "cust_1", email: "a@example.test" },
        product_cart: [{ product_id: "prod_solo_test", quantity: 1 }],
        metadata: { workspace_id: 7, kind: "plan" },
      }),
    ),
  );
  assert.equal(collection.chargeId, "chg_1");
  assert.equal(collection.customerId, "cust_1");
  assert.deepEqual(collection.productIds, ["prod_solo_test"]);
  assert.equal(collection.amountPaid, 9);
  assert.deepEqual(collection.metadata, { workspace_id: "7", kind: "plan" });

  const invoice = parseBachsEvent(
    JSON.stringify(
      bachsEvent("evt_i", "invoice.paid", {
        invoice_id: "inv_1",
        subscription: { subscription_id: "sub_1" },
        customer: { customer_id: "cust_1" },
        amount_paid: "0.00",
      }),
    ),
  );
  assert.equal(invoice.subscriptionId, "sub_1");
  assert.equal(invoice.customerId, "cust_1");
  assert.equal(invoice.invoiceId, "inv_1");
  assert.equal(invoice.amountPaid, 0);
});

test("Bachs checkout, webhooks, renewals, plan changes, packs, portal and cancel work with the documented events", async () => {
  const outbound: Array<{ url: string; method: string; body: Record<string, unknown> }> = [];
  let nextCheckoutNum = 1;
  let refuseNextCheckout = false;

  const app = express();
  app.post("/api/billing/webhook", ...billingWebhook);
  app.use(express.json());
  app.use("/api/billing", withWorkspace(ws1), billingApi);
  const server = app.listen(0);
  const localBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = typeof input === "string" ? input : String((input as { url?: string }).url ?? input);
    if (url.startsWith(localBase)) {
      return originalFetch(input as Parameters<typeof fetch>[0], init);
    }
    const method = (init?.method || "GET").toUpperCase();
    const body = typeof init?.body === "string" && init.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    outbound.push({ url, method, body });

    if (url.endsWith("/v1/checkout-sessions")) {
      if (refuseNextCheckout) {
        refuseNextCheckout = false;
        return new Response(JSON.stringify({ error: { message: "Invalid API key" } }), { status: 401 });
      }
      const id = `chk_test_${nextCheckoutNum++}`;
      return new Response(
        JSON.stringify({ checkout_id: id, checkout_url: `https://checkout.bachs.io/c/${id}`, status: "open" }),
        { status: 201, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/portal-sessions")) {
      return new Response(JSON.stringify({ url: "https://portal.bachs.io/session/abc" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/v1/subscriptions/")) {
      return new Response(JSON.stringify({ ok: true, cancel_at_period_end: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("Not found", { status: 404 });
  }) as typeof fetch;

  const sendWebhook = async (payload: Record<string, unknown>, options: { sig?: string; contentType?: string } = {}) => {
    const raw = JSON.stringify(payload);
    return originalFetch(`${localBase}/api/billing/webhook`, {
      method: "POST",
      headers: {
        "content-type": options.contentType ?? "application/json",
        "x-bachs-signature-v2": options.sig ?? signV2(raw, process.env.BACHS_WEBHOOK_SECRET!),
      },
      body: raw,
    });
  };
  const checkout = (kind: string, itemId: string, headers: Record<string, string> = {}) =>
    originalFetch(`${localBase}/api/billing/checkout`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ kind, item_id: itemId }),
    });
  const balance = () => getWorkspaceCredits(ws1).balance;
  const soloMeta = { workspace_id: String(ws1), kind: "plan", item_id: "solo", plan_id: "solo" };
  const invoicePaid = (id: string, invoiceId: string, amount: string, minute: number) =>
    bachsEvent(
      id,
      "invoice.paid",
      {
        invoice_id: invoiceId,
        subscription: { subscription_id: "sub_ws1" },
        customer: { customer_id: "cust_ws1", email: "buyer@example.test" },
        charge: null,
        status: "paid",
        currency: "USD",
        total: amount,
        amount_paid: amount,
        metadata: {},
      },
      minute,
    );

  try {
    // 1) GET /api/billing reflects sandbox mode and checkout readiness.
    const statusRes = await originalFetch(`${localBase}/api/billing`);
    assert.equal(statusRes.status, 200);
    const snap = (await statusRes.json()) as {
      configured: boolean;
      mode: string;
      plans: Array<{ id: string; checkoutReady: boolean }>;
      topups: Array<{ id: string; checkoutReady: boolean }>;
    };
    assert.equal(snap.configured, true);
    assert.equal(snap.mode, "sandbox");
    assert.equal(snap.plans.find((p) => p.id === "solo")?.checkoutReady, true);
    assert.equal(snap.topups.find((t) => t.id === "topup_50")?.checkoutReady, true);
    assert.equal(snap.plans.some((p) => p.id === "free"), false, "there is no free plan to choose");

    // A credit pack adds to a plan. With no plan, no AI step could use it, so the server refuses it
    // before it calls Bachs.
    const lonePack = await checkout("topup", "topup_50");
    assert.equal(lonePack.status, 409);
    assert.equal(outbound.length, 0);

    // 2) A Solo checkout goes to the sandbox with the product and the workspace. A forged
    //    X-Forwarded-Host does not change the return address: it comes from BETTER_AUTH_URL.
    const chkRes = await checkout("plan", "solo", { "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" });
    assert.equal(chkRes.status, 201);
    const chk = (await chkRes.json()) as { checkout_id: string; checkout_url: string };
    assert.equal(chk.checkout_id, "chk_test_1");
    assert.equal(outbound[0]?.url, "https://sandbox-api.bachs.io/v1/checkout-sessions");
    assert.deepEqual(outbound[0]?.body.product_cart, [{ product_id: "prod_solo_test", quantity: 1 }]);
    assert.equal(outbound[0]?.body.success_url, "https://edos.example/app#/credits?checkout=success");
    assert.equal(outbound[0]?.body.cancel_url, "https://edos.example/app#/credits?checkout=cancel");

    // 3) A bad signature gets 400, which Bachs does not send again.
    const badWh = await sendWebhook(bachsEvent("evt_bad", "collection.succeeded", {}), { sig: "t=123,v1=00" });
    assert.equal(badWh.status, 400);
    assert.equal(balance(), 0);

    // 4) Bachs sends events in any order. The first invoice can come before the events that link its
    //    subscription. Then the webhook answers 503, so that Bachs sends it again, and records nothing.
    const firstInvoice = invoicePaid("evt_inv_1", "inv_1", "9.00", 3);
    const early = await sendWebhook(firstInvoice);
    assert.equal(early.status, 503);
    assert.equal(balance(), 0);

    // 5) checkout.completed links the customer object and the subscription object. It gives no credits.
    const doneWh = await sendWebhook(
      bachsEvent(
        "evt_chk_done",
        "checkout.completed",
        {
          checkout_id: "chk_test_1",
          status: "completed",
          mode: "subscription",
          payment_status: "paid",
          amount: "9.00",
          currency: "USD",
          customer: { id: "cust_ws1", email: "buyer@example.test", name: "Buyer" },
          subscription: { subscription_id: "sub_ws1" },
          metadata: soloMeta,
        },
        1,
      ),
    );
    assert.equal(doneWh.status, 200);
    assert.equal(balance(), 0);

    // 6) The collection of a plan gives no credits: the paid invoice gives them, once a month.
    const planCollection = await sendWebhook(
      bachsEvent(
        "evt_col_plan",
        "collection.succeeded",
        {
          charge_id: "chg_1",
          checkout_id: "chk_test_1",
          amount: "9.00",
          currency: "USD",
          status: "SUCCEEDED",
          product_cart: [{ product_id: "prod_solo_test", quantity: 1 }],
          customer: { id: "cust_ws1" },
          metadata: soloMeta,
        },
        2,
      ),
    );
    assert.equal(planCollection.status, 200);
    assert.equal(balance(), 0);

    // 7) customer.subscription.created sets the Solo plan.
    const created = await sendWebhook(
      bachsEvent(
        "evt_sub_created",
        "customer.subscription.created",
        {
          subscription_id: "sub_ws1",
          customer: { id: "cust_ws1" },
          product_id: "prod_solo_test",
          status: "active",
          current_period_end: "2027-01-01T12:00:00Z",
          cancel_at_period_end: false,
          metadata: soloMeta,
        },
        2,
      ),
    );
    assert.equal(created.status, 200);
    assert.equal(getWorkspaceCredits(ws1).plan, "solo");
    assert.equal(getWorkspaceCredits(ws1).standardUnlimited, true);

    // 8) The second delivery of the first invoice gives the 60 Solo credits (0 -> 60).
    assert.equal((await sendWebhook(firstInvoice)).status, 200);
    assert.equal(balance(), 60);

    // 9) The same event, or a new event for the same invoice, gives nothing more.
    assert.equal((await sendWebhook(firstInvoice)).status, 200);
    assert.equal((await sendWebhook(invoicePaid("evt_inv_1_again", "inv_1", "9.00", 4))).status, 200);
    assert.equal(balance(), 60);

    // 10) The renewal invoice of the next month gives 60 more (60 -> 120). The unused 60 roll over.
    assert.equal((await sendWebhook(invoicePaid("evt_inv_2", "inv_2", "9.00", 10))).status, 200);
    assert.equal(balance(), 120);
    assert.equal(getWorkspaceCredits(ws1).planCredits, 120);

    // 11) A second plan checkout would make a second subscription, so the server refuses it.
    const second = await checkout("plan", "pro");
    assert.equal(second.status, 409);
    assert.equal(outbound.filter((o) => o.url.endsWith("/v1/checkout-sessions")).length, 1);

    // 12) The portal opens for the customer that the events linked.
    const portalRes = await originalFetch(`${localBase}/api/billing/portal`, { method: "POST" });
    assert.equal(portalRes.status, 200);
    assert.equal(((await portalRes.json()) as { url: string }).url, "https://portal.bachs.io/session/abc");

    // 13) A plan change in the portal: the product of the event wins over the first metadata.
    const toPro = await sendWebhook(
      bachsEvent(
        "evt_sub_pro",
        "customer.subscription.updated",
        { subscription_id: "sub_ws1", product_id: "prod_pro_test", status: "active", metadata: soloMeta },
        20,
      ),
    );
    assert.equal(toPro.status, 200);
    assert.equal(getWorkspaceCredits(ws1).plan, "pro");

    // 14) A late event that is older than the plan state changes nothing.
    const late = await sendWebhook(
      bachsEvent(
        "evt_sub_late",
        "customer.subscription.updated",
        { subscription_id: "sub_ws1", product_id: "prod_solo_test", status: "past_due", metadata: soloMeta },
        15,
      ),
    );
    assert.equal(late.status, 200);
    assert.equal(getWorkspaceCredits(ws1).plan, "pro");
    const afterLate = (await (await originalFetch(`${localBase}/api/billing`)).json()) as {
      subscription: { status: string };
    };
    assert.equal(afterLate.subscription.status, "active");

    // 15) The next paid invoice gives the Pro credits (120 -> 770). An invoice of 0 gives nothing.
    assert.equal((await sendWebhook(invoicePaid("evt_inv_3", "inv_3", "49.00", 30))).status, 200);
    assert.equal(balance(), 770);
    assert.equal((await sendWebhook(invoicePaid("evt_inv_zero", "inv_zero", "0.00", 31))).status, 200);
    assert.equal(balance(), 770);

    // 16) A credit pack with a price from the server, then its collection (770 -> 820).
    const topupRes = await checkout("topup", "topup_50");
    assert.equal(topupRes.status, 201);
    const topupChk = (await topupRes.json()) as { checkout_id: string };
    assert.deepEqual(outbound.at(-1)?.body.pricing, { amount: "7.00", currency: "USD", description: "Edos 50 AI art credits" });
    const topupWh = await sendWebhook(
      bachsEvent(
        "evt_topup_1",
        "collection.succeeded",
        { charge_id: "chg_topup_1", checkout_id: topupChk.checkout_id, amount: "7.00", customer: { id: "cust_ws1" } },
        32,
      ),
    );
    assert.equal(topupWh.status, 200);
    assert.equal(balance(), 820);
    assert.equal(getCreditSummary(ws1).recent[0]?.kind, "topup");

    // 17) The webhook reads the body with any content type, so the signature still checks.
    const plain = await sendWebhook(bachsEvent("evt_plain", "collection.failed", { charge_id: "chg_x" }, 33), {
      contentType: "text/plain",
    });
    assert.equal(plain.status, 200);

    // 18) Cancel at the end of the period.
    const cancelRes = await originalFetch(`${localBase}/api/billing/cancel`, { method: "POST" });
    assert.equal(cancelRes.status, 200);
    assert.equal(
      ((await cancelRes.json()) as { subscription: { cancelAtPeriodEnd: boolean } }).subscription.cancelAtPeriodEnd,
      true,
    );

    // 19) The deletion of another, old subscription does not end the live plan.
    const oldDeleted = await sendWebhook(
      bachsEvent(
        "evt_old_del",
        "customer.subscription.deleted",
        { subscription_id: "sub_old", customer: { id: "cust_ws1" }, status: "canceled" },
        40,
      ),
    );
    assert.equal(oldDeleted.status, 200);
    assert.equal(getWorkspaceCredits(ws1).plan, "pro");

    // 20) The deletion of the live subscription moves the workspace to Free. The 770 unused plan credits
    //     expire and go on hold. The 50 pack credits stay (820 -> 50).
    const delWh = await sendWebhook(
      bachsEvent(
        "evt_sub_del",
        "customer.subscription.deleted",
        { subscription_id: "sub_ws1", customer: { id: "cust_ws1" }, status: "canceled" },
        41,
      ),
    );
    assert.equal(delWh.status, 200);
    assert.equal(getWorkspaceCredits(ws1).plan, "free");
    assert.equal(balance(), 50);
    assert.equal(getWorkspaceCredits(ws1).planCredits, 0);
    assert.equal(getWorkspaceCredits(ws1).heldPlanCredits, 770);

    // 21) With no live subscription, a new plan checkout can start again. When the new plan starts
    //     within the comeback days, the expired plan credits come back (50 -> 820).
    assert.equal((await checkout("plan", "creator")).status, 201);
    const restarted = await sendWebhook(
      bachsEvent(
        "evt_sub_created_2",
        "customer.subscription.created",
        {
          subscription_id: "sub_ws1_b",
          customer: { id: "cust_ws1" },
          product_id: "prod_creator_test",
          status: "active",
          current_period_end: "2027-02-01T12:00:00Z",
          cancel_at_period_end: false,
          metadata: { workspace_id: String(ws1), kind: "plan", item_id: "creator", plan_id: "creator" },
        },
        50,
      ),
    );
    assert.equal(restarted.status, 200);
    assert.equal(getWorkspaceCredits(ws1).plan, "creator");
    assert.equal(balance(), 820);
    assert.equal(getWorkspaceCredits(ws1).planCredits, 770);
    assert.equal(getWorkspaceCredits(ws1).heldPlanCredits, 0);

    // 22) A refusal from Bachs reaches the browser as 502 with no detail. A Bachs 401 must not look
    //     like a signed-out session.
    refuseNextCheckout = true;
    const refused = await checkout("topup", "topup_150");
    assert.equal(refused.status, 502);
    assert.doesNotMatch(((await refused.json()) as { error: string }).error, /API key/);

    // Each recorded event is in billing_events once. The postponed first delivery left no row.
    const rows = db().prepare(`SELECT COUNT(*) AS n FROM billing_events WHERE event_id = 'evt_inv_1'`).get() as { n: number };
    assert.equal(rows.n, 1);

    // Workspace 2 stayed isolated.
    assert.equal(getWorkspaceCredits(ws2).plan, "free");
    assert.equal(getWorkspaceCredits(ws2).balance, 0);
  } finally {
    server.close();
  }
});
