/**
 * The address of the visitor for the sign-in limits. On Render, X-Forwarded-For has
 * more than one address, and Cloudflare sets CF-Connecting-IP to one address. Each
 * visitor must get a separate limit, not one limit that all visitors share.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
// The helper that Better Auth itself uses to find the address for its limits.
import { getIP } from "@better-auth/core/utils/ip";
import { AUTH_IP_ADDRESS } from "../src/server/auth.js";

const options = { advanced: { ipAddress: AUTH_IP_ADDRESS } };

/** The headers that Render sends for a visitor at an address. */
const fromRender = (address: string) =>
  new Headers({ "x-forwarded-for": `${address}, 10.214.3.7, 172.70.1.9`, "cf-connecting-ip": address });

test("two visitors on Render get two different addresses, so they have separate sign-in limits", () => {
  assert.equal(getIP(fromRender("203.0.113.7"), options), "203.0.113.7");
  assert.equal(getIP(fromRender("198.51.100.20"), options), "198.51.100.20");
});

test("with no Cloudflare header, a single X-Forwarded-For address still counts", () => {
  assert.equal(getIP(new Headers({ "x-forwarded-for": "203.0.113.7" }), options), "203.0.113.7");
});
