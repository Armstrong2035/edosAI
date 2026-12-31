/**
 * The Better Auth dashboard plugin runs only on a deployed server with a key. A local run and the
 * tests read the same .env as the person who develops the app, so a key there must not send their
 * test accounts to the live dashboard.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { dashboardEnabled } from "../src/server/auth.js";

const KEY = "ba_test_key";

test("a deployed server with a key runs the dashboard plugin", () => {
  assert.equal(dashboardEnabled({ dashboardApiKey: KEY, baseUrl: "" }, "production"), true);
  // Render fills BETTER_AUTH_URL with its public address.
  assert.equal(dashboardEnabled({ dashboardApiKey: KEY, baseUrl: "https://edosai.onrender.com" }, undefined), true);
});

test("a local run with a key does not run the dashboard plugin", () => {
  assert.equal(dashboardEnabled({ dashboardApiKey: KEY, baseUrl: "" }, undefined), false);
  assert.equal(dashboardEnabled({ dashboardApiKey: KEY, baseUrl: "http://localhost:3000" }, "development"), false);
});

test("a server with no key does not run the dashboard plugin", () => {
  assert.equal(dashboardEnabled({ dashboardApiKey: "", baseUrl: "https://edosai.onrender.com" }, "production"), false);
});
