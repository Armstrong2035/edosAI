import { createMcpProtectedRequestHandler } from "@better-auth/mcp";
import { type AuthInfo, createMcpHandler } from "@modelcontextprotocol/server";
import { toNodeHandler } from "better-auth/node";
import { createDpopReplayStore } from "better-auth/oauth2";
import express from "express";
import { config } from "../config.js";
import { CONNECT_ALLOW_PATH, CONNECT_SIGN_IN_PATH, MCP_PATH, appLinks, mcpIssuer, mcpResource } from "../mcp/address.js";
import type { McpDeps } from "../mcp/context.js";
import { createEdosApi } from "../mcp/edosApi.js";
import { buildMcpServer } from "../mcp/server.js";
import { authHandler, ensureAuth } from "./auth.js";
import { internalCallHeaders } from "./internalAccess.js";

/**
 * The MCP server of Edos, for assistants such as Claude.
 *
 * - POST /mcp: the MCP route (stateless streamable HTTP). It needs an OAuth access token that
 *   Better Auth gave for this route. Without one, it answers 401 with the address of the
 *   discovery document, and the client starts the sign-in.
 * - The discovery documents at the root: Better Auth builds them (the mcp plugin of auth.ts).
 * - /connect/sign-in and /connect/allow: the pages where the person signs in and allows the client.
 *
 * Each tool calls the /api routes of this server for the user of the token (src/mcp/edosApi.ts).
 * Mount this router before express.json(), because the MCP handler reads the body itself.
 */

/** The discovery documents outside /api/auth. Better Auth answers the ones under /api/auth itself. */
const DISCOVERY_PATHS = [
  "/.well-known/oauth-protected-resource",
  `/.well-known/oauth-protected-resource${MCP_PATH}`,
  "/.well-known/oauth-authorization-server/api/auth",
];

/** What the MCP route puts in the auth info of each request, for the factory of the server. */
interface McpCaller {
  userId: string;
  /** The address of this server on this computer, for the calls of the tools. */
  apiBase: string;
}

function isMcpCaller(value: unknown): value is McpCaller {
  const caller = value as Partial<McpCaller> | undefined;
  return typeof caller?.userId === "string" && typeof caller.apiBase === "string";
}

/** The dependencies of the tools for the user of one request. */
function depsOf(authInfo: AuthInfo | undefined): McpDeps {
  const caller = authInfo?.extra?.caller;
  // The MCP route checks the token before the server exists, so a request with no caller is a bug.
  if (!isMcpCaller(caller)) throw new Error("The MCP request has no user. The token check did not run before the MCP server.");
  return {
    api: createEdosApi({ baseUrl: caller.apiBase, headers: internalCallHeaders(caller.userId) }),
    links: appLinks(),
  };
}

type TokenClaims = Parameters<Parameters<typeof createMcpProtectedRequestHandler>[1]>[1];

function authInfoOf(request: Request, claims: TokenClaims, caller: McpCaller): AuthInfo {
  return {
    token: request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "",
    clientId: typeof claims.azp === "string" ? claims.azp : "",
    scopes: typeof claims.scope === "string" ? claims.scope.split(" ").filter(Boolean) : [],
    expiresAt: claims.exp,
    extra: { caller },
  };
}

/** The answer to a token that names no user, such as a token that a client got for itself. */
function noUserAnswer(): Response {
  return Response.json({ error: "invalid_token", error_description: "The token names no Edos user." }, { status: 403 });
}

export function createMcpRouter(): express.Router {
  const router = express.Router();
  const mcpHandler = createMcpHandler((ctx) => buildMcpServer(depsOf(ctx.authInfo)), {
    onerror: (err) => console.error("[mcp]", err),
  });

  router.get(DISCOVERY_PATHS, authHandler);

  router.get([CONNECT_SIGN_IN_PATH, CONNECT_ALLOW_PATH], (_req, res) => {
    res.sendFile("connect.html", { root: config.publicDir });
  });

  router.all(MCP_PATH, async (req, res, next) => {
    try {
      const auth = await ensureAuth();
      const apiBase = `http://127.0.0.1:${req.socket.localPort}`;
      // requireMcpAuth needs a fixed base URL, and a local run has none. So the check gets the
      // issuer and the audience explicitly, and reads the signing keys from this server.
      const guarded = createMcpProtectedRequestHandler(
        {
          issuer: mcpIssuer(),
          audience: mcpResource(),
          jwksUrl: `${apiBase}/api/auth/jwks`,
          jwtVerifyOptions: { requiredClaims: ["azp"] },
          dpop: { replayStore: createDpopReplayStore(await auth.$context) },
        },
        (request, claims) => {
          if (typeof claims.sub !== "string" || !claims.sub) return noUserAnswer();
          return mcpHandler.fetch(request, { authInfo: authInfoOf(request, claims, { userId: claims.sub, apiBase }) });
        },
      );
      await toNodeHandler(guarded)(req, res);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
