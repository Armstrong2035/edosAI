import type Database from "better-sqlite3";
import type express from "express";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { getWorkspace, workspaceForUser } from "../accounts/workspaces.js";
import { getWorkspaceCredits } from "../credits/store.js";
import { config, googleAuthEnabled } from "../config.js";
import { db } from "../db/index.js";

/**
 * Accounts and sessions (Better Auth on the shared SQLite database).
 *
 * - `/api/auth/*` serves Better Auth's sign-up, sign-in, sign-out and OAuth callbacks.
 * - `GET /api/me` tells the browser whether a session is active, which sign-in
 *   methods are available, and which workspace owns the session.
 * - `requireWorkspace` guards every other `/api/*` and `/storage/*` route,
 *   attaching `res.locals.workspaceId` so `workspaceOf(res)` succeeds.
 */

const LOCAL_DEV_SECRET = "edos-local-dev-secret-do-not-use-in-production";

function resolveAuthSecret(): string {
  if (config.auth.secret) return config.auth.secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("BETTER_AUTH_SECRET must be set in production.");
  }
  return LOCAL_DEV_SECRET;
}

function buildAuthOptions(handle: Database.Database): BetterAuthOptions {
  const explicitBaseUrl = config.auth.baseUrl;
  return {
    appName: "Edos",
    database: handle,
    secret: resolveAuthSecret(),
    baseURL: explicitBaseUrl || {
      allowedHosts: ["localhost:*", "localhost", "127.0.0.1:*", "127.0.0.1"],
      fallback: `http://localhost:${config.port}`,
      protocol: "http",
    },
    ...(explicitBaseUrl
      ? {}
      : {
          trustedOrigins: ["http://localhost:*", "http://127.0.0.1:*"],
        }),
    emailAndPassword: {
      enabled: true,
    },
    ...(googleAuthEnabled
      ? {
          socialProviders: {
            google: {
              clientId: config.auth.google.clientId,
              clientSecret: config.auth.google.clientSecret,
            },
          },
        }
      : {}),
  };
}

type AuthInstance = ReturnType<typeof betterAuth>;

let cachedHandle: Database.Database | null = null;
let readyPromise: Promise<AuthInstance> | null = null;

/**
 * Ensures Better Auth's tables (`user`, `session`, `account`, `verification`)
 * exist in the active SQLite database and returns the Better Auth instance.
 */
export function ensureAuth(): Promise<AuthInstance> {
  const handle = db();
  if (readyPromise && cachedHandle === handle) return readyPromise;

  cachedHandle = handle;
  readyPromise = (async () => {
    const options = buildAuthOptions(handle);
    const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(options);
    if (toBeCreated.length > 0 || toBeAdded.length > 0) {
      await runMigrations();
    }
    return betterAuth(options);
  })().catch((err) => {
    if (cachedHandle === handle) {
      cachedHandle = null;
      readyPromise = null;
    }
    throw err;
  });

  return readyPromise;
}

function providerFlags() {
  return {
    emailPassword: true,
    google: googleAuthEnabled,
  };
}

/** Handles every `/api/auth/*` request before `express.json()` consumes the body stream. */
export const authHandler: express.RequestHandler = async (req, res, next) => {
  try {
    const auth = await ensureAuth();
    await toNodeHandler(auth)(req, res);
  } catch (err) {
    next(err);
  }
};

/** Public session and provider discovery endpoint for the sign-in screen and top bar. */
export const sessionRoute: express.RequestHandler = async (req, res, next) => {
  try {
    const auth = await ensureAuth();
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) {
      res.json({
        signedIn: false,
        user: null,
        workspace: null,
        credits: null,
        providers: providerFlags(),
      });
      return;
    }

    const workspaceId = workspaceForUser({
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
    });
    const workspace = getWorkspace(workspaceId) ?? { id: workspaceId, name: session.user.name || session.user.email };

    res.json({
      signedIn: true,
      user: {
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
        image: session.user.image ?? null,
      },
      workspace,
      credits: getWorkspaceCredits(workspaceId),
      providers: providerFlags(),
    });
  } catch (err) {
    next(err);
  }
};

/** Rejects unauthenticated requests with 401 and attaches `res.locals.workspaceId`. */
export const requireWorkspace: express.RequestHandler = async (req, res, next) => {
  try {
    const auth = await ensureAuth();
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) {
      res.status(401).json({ error: "sign in to continue" });
      return;
    }

    res.locals.user = session.user;
    res.locals.workspaceId = workspaceForUser({
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
    });
    next();
  } catch (err) {
    next(err);
  }
};
