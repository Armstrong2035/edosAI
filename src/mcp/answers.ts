import type { CallToolResult } from "@modelcontextprotocol/server";
import type { AppLinks } from "./address.js";
import { EdosApiError } from "./edosApi.js";

/** The answers of the MCP tools: JSON text that the model reads, or an error text. */

export function jsonAnswer(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

export function errorAnswer(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

/** The status of a route that has no plan or too few credits. */
const PAYMENT_REQUIRED = 402;

/** The error text of a route, for the model. A credit error also gives the page of the plans. */
function explain(err: EdosApiError, links: AppLinks): string {
  if (err.status === PAYMENT_REQUIRED) return `${err.message} Plans and credits: ${links.credits()}`;
  return err.message;
}

/**
 * Runs the body of a tool. An error answer of a route becomes an error answer of the tool, so the
 * model reads what went wrong. Any other error goes to the MCP server, which reports it.
 */
export async function answered(links: AppLinks, body: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await body();
  } catch (err) {
    if (err instanceof EdosApiError) return errorAnswer(explain(err, links));
    throw err;
  }
}
