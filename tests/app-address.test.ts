/**
 * The app has one address. A page at the address that Render gives goes to the domain of the app,
 * because Better Auth accepts a sign-in only there. A webhook to the Render address keeps working.
 */
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { redirectToAppAddress, type AppAddressOptions } from "../src/server/appAddress.js";

const APP = "https://app.edos.example";
const RENDER = "https://edos-test.onrender.com";

type Answer = { status: number; location: string | undefined };

const servers: http.Server[] = [];

async function serve(options: AppAddressOptions): Promise<number> {
  const app = express();
  app.use(redirectToAppAddress(options));
  app.all("*", (_req, res) => res.status(200).send("served"));
  const server = app.listen(0);
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  return (server.address() as AddressInfo).port;
}

/** fetch() cannot set the Host header, so this sends the request with node:http. */
function request(port: number, method: string, host: string, path: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path, headers: { host } }, (res) => {
      res.resume();
      res.on("end", () => resolve({ status: res.statusCode ?? 0, location: res.headers.location }));
    });
    req.on("error", reject);
    req.end();
  });
}

let withDomain = 0;

before(async () => {
  withDomain = await serve({ appUrl: APP, renderUrl: RENDER });
});

after(() => {
  for (const server of servers) server.close();
});

test("a page at the Render address goes to the same path on the domain of the app, for good", async () => {
  const answer = await request(withDomain, "GET", "edos-test.onrender.com", "/app?try=abc");
  assert.equal(answer.status, 301);
  assert.equal(answer.location, `${APP}/app?try=abc`);

  const head = await request(withDomain, "HEAD", "EDOS-TEST.onrender.com", "/");
  assert.equal(head.status, 301);
  assert.equal(head.location, `${APP}/`);
});

test("a POST to the Render address stays, so a webhook that names it keeps working", async () => {
  const answer = await request(withDomain, "POST", "edos-test.onrender.com", "/api/billing/webhook");
  assert.equal(answer.status, 200);
});

test("a page at the domain of the app, or at a local address, stays", async () => {
  assert.equal((await request(withDomain, "GET", "app.edos.example", "/app")).status, 200);
  assert.equal((await request(withDomain, "GET", "localhost:3000", "/app")).status, 200);
});

test("a path that starts with two slashes still goes to the domain of the app, not to another host", async () => {
  const answer = await request(withDomain, "GET", "edos-test.onrender.com", "//other.example/page");
  assert.equal(answer.status, 301);
  assert.ok(answer.location?.startsWith(`${APP}/`), `the location was ${answer.location}`);
});

test("with no domain of its own, or off Render, the app moves no visitor", async () => {
  const noDomain = await serve({ appUrl: RENDER, renderUrl: RENDER });
  assert.equal((await request(noDomain, "GET", "edos-test.onrender.com", "/app")).status, 200);

  const offRender = await serve({ appUrl: "", renderUrl: "" });
  assert.equal((await request(offRender, "GET", "edos-test.onrender.com", "/app")).status, 200);
});
