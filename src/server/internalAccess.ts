import { randomBytes, timingSafeEqual } from "node:crypto";
import type express from "express";

/**
 * Calls from this server to its own /api routes. The MCP server (src/mcp/) calls the same routes
 * as the browser, so that each rule of the app stays in the routes. After the MCP route checks the
 * OAuth token of a client, it calls the routes with these headers: a key that exists only in the
 * memory of this process, and the id of the user that the token names.
 *
 * The OAuth token itself works only at the MCP route. So a client can do only what the MCP tools
 * offer, not everything that the /api routes offer.
 */

const KEY_HEADER = "x-edos-internal-key";
const USER_HEADER = "x-edos-internal-user";

// A new key at each start. It never leaves the process, and no file or variable holds it.
const INTERNAL_KEY = Buffer.from(randomBytes(32).toString("base64url"));

const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** The headers of a call from this server to its own routes, for one user. */
export function internalCallHeaders(userId: string): Record<string, string> {
  return { [KEY_HEADER]: INTERNAL_KEY.toString(), [USER_HEADER]: userId };
}

function hasInternalKey(given: string | undefined): boolean {
  if (!given) return false;
  const bytes = Buffer.from(given);
  return bytes.length === INTERNAL_KEY.length && timingSafeEqual(bytes, INTERNAL_KEY);
}

/**
 * The user id of an internal call, or null for every other request. An internal call comes from
 * this computer and has the key of this process.
 */
export function internalCallUser(req: express.Request): string | null {
  if (!LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? "")) return null;
  if (!hasInternalKey(req.get(KEY_HEADER))) return null;
  return req.get(USER_HEADER) || null;
}
