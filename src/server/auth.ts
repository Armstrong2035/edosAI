import type Database from "better-sqlite3";
import type express from "express";
import { dash } from "@better-auth/infra";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { getWorkspace, workspaceForUser } from "../accounts/workspaces.js";
import { getWorkspaceCredits } from "../credits/store.js";
import { config, googleAuthEnabled } from "../config.js";
import { immediateSqliteDialect } from "../db/immediateDialect.js";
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

// The repo is public, so this secret is public too. A deployed server must never use it.
const LOCAL_DEV_SECRET = "edos-local-dev-secret-do-not-use-in-production";

/**
 * The header with the address of the visitor. Render puts Cloudflare in front of
 * the app, and Cloudflare sets this header to one address. Render also sends
 * X-Forwarded-For, but with more than one address.
 */
export const VISITOR_IP_HEADER = "cf-connecting-ip";

/**
 * Where Better Auth finds the address of the visitor for its sign-in limits. Better
 * Auth refuses an X-Forwarded-For with more than one address. Without the Cloudflare
 * header, all visitors on Render share one limit, and a busy hour blocks real people.
 */
export const AUTH_IP_ADDRESS = { ipAddressHeaders: [VISITOR_IP_HEADER, "x-forwarded-for"] };

/** The hosts of this computer. A BETTER_AUTH_URL with a different host means a deployed server. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

function namesPublicHost(baseUrl: string): boolean {
  if (baseUrl === "") return false;
  try {
    return !LOCAL_HOSTS.has(new URL(baseUrl).hostname);
  } catch {
    // An address that does not parse is not a local address. The check treats it as public and stays strict.
    return true;
  }
}

/**
 * The server counts as deployed when NODE_ENV is "production" or when BETTER_AUTH_URL names a public host.
 * Some hosts do not set NODE_ENV, so the check also looks at BETTER_AUTH_URL.
 */
export function isDeployed(baseUrl: string, nodeEnv: string | undefined): boolean {
  return nodeEnv === "production" || namesPublicHost(baseUrl);
}

/**
 * Returns the secret that signs the session cookies.
 * A deployed server (isDeployed) with no BETTER_AUTH_SECRET does not start.
 */
export function resolveAuthSecret(auth: { secret: string; baseUrl: string }, nodeEnv: string | undefined): string {
  if (auth.secret) return auth.secret;
  if (isDeployed(auth.baseUrl, nodeEnv)) {
    throw new Error("BETTER_AUTH_SECRET must be set on a deployed server. Make one with: openssl rand -base64 32");
  }
  return LOCAL_DEV_SECRET;
}

/**
 * The Better Auth dashboard runs only on a deployed server (isDeployed) with BETTER_AUTH_API_KEY.
 * A local run and the tests read the same .env, and their accounts must not go to the live dashboard.
 */
export function dashboardEnabled(auth: { dashboardApiKey: string; baseUrl: string }, nodeEnv: string | undefined): boolean {
  return auth.dashboardApiKey !== "" && isDeployed(auth.baseUrl, nodeEnv);
}

function buildAuthOptions(handle: Database.Database): BetterAuthOptions {
  const explicitBaseUrl = config.auth.baseUrl;
  return {
    appName: "Edos",
    database: { dialect: immediateSqliteDialect(handle), type: "sqlite", transaction: true },
    secret: resolveAuthSecret(config.auth, process.env.NODE_ENV),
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
    advanced: { ipAddress: AUTH_IP_ADDRESS },
    ...(dashboardEnabled(config.auth, process.env.NODE_ENV)
      ? { plugins: [dash({ apiKey: config.auth.dashboardApiKey })] }
      : {}),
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
