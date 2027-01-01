import { McpServer } from "@modelcontextprotocol/server";
import { MCP_SERVER_INSTRUCTIONS } from "../behaviour/prompts/mcp.js";
import { registerAccountTools } from "./accountTools.js";
import { registerCarouselTools } from "./carouselTools.js";
import type { McpDeps } from "./context.js";
import { registerIdeaTools } from "./ideaTools.js";
import { registerTalkTools } from "./talkTools.js";

/** The version of the tool set. Change it when a tool, an input or an answer changes. */
const MCP_SERVER_VERSION = "1.0.0";

/**
 * The MCP server of Edos for one request. The transport is stateless, so each request gets a new
 * server with the client of the user that its token names.
 */
export function buildMcpServer(deps: McpDeps): McpServer {
  const server = new McpServer({ name: "edos", version: MCP_SERVER_VERSION }, { instructions: MCP_SERVER_INSTRUCTIONS });
  registerAccountTools(server, deps);
  registerTalkTools(server, deps);
  registerIdeaTools(server, deps);
  registerCarouselTools(server, deps);
  return server;
}
