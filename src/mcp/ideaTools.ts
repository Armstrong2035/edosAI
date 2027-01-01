import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { MCP_INPUT_TEXTS, MCP_TOOL_TEXTS } from "../behaviour/prompts/mcp.js";
import type { IdeaResponse } from "../server/routes.js";
import { answered, errorAnswer, jsonAnswer } from "./answers.js";
import { ADDS, type McpDeps, REWRITES, idInput } from "./context.js";
import { ideaView } from "./views.js";

/** The change of an idea, in the fields of PUT /api/ideas/:id. */
interface IdeaChange {
  title?: string;
  summary?: string;
  text?: string;
  archetype?: string | null;
  template_ids?: number[] | null;
}

/** The tools of one idea: edit, rewrite, skip and approve. The routes refuse a change to an approved idea. */
export function registerIdeaTools(server: McpServer, { api, links }: McpDeps): void {
  const ideaPath = (ideaId: number) => `/api/ideas/${ideaId}`;
  const answer = (idea: IdeaResponse) => jsonAnswer(ideaView(idea, links));

  server.registerTool(
    "edit_idea",
    {
      ...MCP_TOOL_TEXTS.edit_idea,
      annotations: REWRITES,
      inputSchema: z.object({
        idea_id: idInput().describe(MCP_INPUT_TEXTS.idea_id),
        title: z.string().optional().describe(MCP_INPUT_TEXTS.title),
        main_point: z.string().optional().describe(MCP_INPUT_TEXTS.main_point),
        text: z.string().optional().describe(MCP_INPUT_TEXTS.idea_text),
        format: z.string().optional().describe(MCP_INPUT_TEXTS.format),
        style_ids: z.array(idInput()).optional().describe(MCP_INPUT_TEXTS.idea_style_ids),
      }),
    },
    (input) =>
      answered(links, async () => {
        const change: IdeaChange = {};
        if (input.title !== undefined) change.title = input.title;
        if (input.main_point !== undefined) change.summary = input.main_point;
        if (input.text !== undefined) change.text = input.text;
        // An empty format lets Edos choose, and an empty style list gives back the styles of the talk.
        if (input.format !== undefined) change.archetype = input.format.trim() || null;
        if (input.style_ids !== undefined) change.template_ids = input.style_ids.length ? input.style_ids : null;
        if (!Object.keys(change).length) return errorAnswer("Send at least one change: title, main_point, text, format or style_ids.");
        return answer(await api.put<IdeaResponse>(ideaPath(input.idea_id), change));
      }),
  );

  server.registerTool(
    "rewrite_idea",
    {
      ...MCP_TOOL_TEXTS.rewrite_idea,
      annotations: REWRITES,
      inputSchema: z.object({
        idea_id: idInput().describe(MCP_INPUT_TEXTS.idea_id),
        note: z.string().describe(MCP_INPUT_TEXTS.note),
      }),
    },
    ({ idea_id, note }) =>
      answered(links, async () => answer(await api.post<IdeaResponse>(`${ideaPath(idea_id)}/refine`, { note }))),
  );

  server.registerTool(
    "skip_idea",
    {
      ...MCP_TOOL_TEXTS.skip_idea,
      annotations: { ...ADDS, idempotentHint: true },
      inputSchema: z.object({
        idea_id: idInput().describe(MCP_INPUT_TEXTS.idea_id),
        skip: z.boolean().describe(MCP_INPUT_TEXTS.skip),
      }),
    },
    ({ idea_id, skip }) =>
      answered(links, async () =>
        answer(await api.post<IdeaResponse>(`${ideaPath(idea_id)}/status`, { status: skip ? "rejected" : "draft" })),
      ),
  );

  server.registerTool(
    "approve_idea",
    {
      ...MCP_TOOL_TEXTS.approve_idea,
      annotations: ADDS,
      inputSchema: z.object({
        idea_id: idInput().describe(MCP_INPUT_TEXTS.idea_id),
        style_ids: z.array(idInput()).optional().describe(MCP_INPUT_TEXTS.approve_style_ids),
      }),
    },
    ({ idea_id, style_ids }) =>
      answered(links, async () => {
        if (style_ids?.length) await api.put<IdeaResponse>(ideaPath(idea_id), { template_ids: style_ids } satisfies IdeaChange);
        return answer(await api.post<IdeaResponse>(`${ideaPath(idea_id)}/approve`));
      }),
  );
}
