/**
 * The secret that signs the session cookies. A deployed server must have its own secret,
 * also on a host that does not set NODE_ENV.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveAuthSecret } from "../src/server/auth.js";

const OWN_SECRET = "a-secret-for-this-test-with-at-least-32-chars";

test("a set BETTER_AUTH_SECRET always wins", () => {
  assert.equal(resolveAuthSecret({ secret: OWN_SECRET, baseUrl: "https://edos.example.com" }, "production"), OWN_SECRET);
  assert.equal(resolveAuthSecret({ secret: OWN_SECRET, baseUrl: "" }, undefined), OWN_SECRET);
});

test("a local run with no secret gets the local secret", () => {
  const local = resolveAuthSecret({ secret: "", baseUrl: "" }, undefined);
  assert.ok(local.length > 0);
  assert.equal(resolveAuthSecret({ secret: "", baseUrl: "http://localhost:3000" }, "development"), local);
  assert.equal(resolveAuthSecret({ secret: "", baseUrl: "http://127.0.0.1:3100" }, undefined), local);
});

test("a deployed server with no secret does not start", () => {
  const message = /BETTER_AUTH_SECRET must be set/;
  assert.throws(() => resolveAuthSecret({ secret: "", baseUrl: "" }, "production"), message);
  // Railway and Render do not set NODE_ENV by default. A public BETTER_AUTH_URL is enough.
  assert.throws(() => resolveAuthSecret({ secret: "", baseUrl: "https://edos.example.com" }, undefined), message);
  assert.throws(() => resolveAuthSecret({ secret: "", baseUrl: "not a url" }, undefined), message);
});
