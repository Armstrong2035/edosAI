import { config } from "../config.js";

/**
 * The addresses of the MCP server. An MCP client connects to MCP_PATH. When the client has no
 * token, Better Auth sends the person to the two connect pages (public/connect.html): the first
 * signs the person in, and the second asks the person to allow the client.
 */

export const MCP_PATH = "/mcp";
export const CONNECT_SIGN_IN_PATH = "/connect/sign-in";
export const CONNECT_ALLOW_PATH = "/connect/allow";

/**
 * The address of the app: BETTER_AUTH_URL on a deployed server, or this computer on a local run.
 * The OAuth tokens name one address, so a local client must use localhost, not 127.0.0.1.
 */
export function appOrigin(): string {
  return config.auth.baseUrl ? config.auth.baseUrl.replace(/\/+$/, "") : `http://localhost:${config.port}`;
}

/** The MCP server as an OAuth resource. Each token that Better Auth gives an MCP client names it. */
export function mcpResource(): string {
  return `${appOrigin()}${MCP_PATH}`;
}

/**
 * The OAuth issuer: the routes of Better Auth, under its default base path /api/auth. A local run
 * has no fixed address, so Better Auth gets this issuer explicitly, and each token names it.
 */
export function mcpIssuer(): string {
  return `${appOrigin()}/api/auth`;
}

/** Links to the pages of the app, for the answers of the MCP tools. */
export interface AppLinks {
  talk(id: number): string;
  carousel(id: number): string;
  credits(): string;
}

export function appLinks(origin: string = appOrigin()): AppLinks {
  return {
    talk: (id) => `${origin}/app#/t/${id}`,
    carousel: (id) => `${origin}/app#/runs/${id}`,
    credits: () => `${origin}/app#/credits`,
  };
}
