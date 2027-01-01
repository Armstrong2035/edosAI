import type { McpServer } from "@modelcontextprotocol/server";
import { MCP_TOOL_TEXTS } from "../behaviour/prompts/mcp.js";
import type { FormatResponse, StyleResponse } from "../server/routes.js";
import { answered, jsonAnswer } from "./answers.js";
import { type McpDeps, READS } from "./context.js";
import { type CreditsResponse, accountView, formatView, styleView } from "./views.js";

/** The tools that read the account: the credits, the styles and the formats. */
export function registerAccountTools(server: McpServer, { api, links }: McpDeps): void {
  server.registerTool("get_account", { ...MCP_TOOL_TEXTS.get_account, annotations: READS }, () =>
    answered(links, async () => jsonAnswer(accountView(await api.get<CreditsResponse>("/api/credits"), links))),
  );

  server.registerTool("list_styles", { ...MCP_TOOL_TEXTS.list_styles, annotations: READS }, () =>
    answered(links, async () => jsonAnswer((await api.get<StyleResponse[]>("/api/templates")).map(styleView))),
  );

  server.registerTool("list_formats", { ...MCP_TOOL_TEXTS.list_formats, annotations: READS }, () =>
    answered(links, async () => jsonAnswer((await api.get<FormatResponse[]>("/api/archetypes")).map(formatView))),
  );
}
