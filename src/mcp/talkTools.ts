import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { MCP_LIST_ITEMS } from "../behaviour/limits.js";
import { MCP_INPUT_TEXTS, MCP_TOOL_TEXTS } from "../behaviour/prompts/mcp.js";
import type { TranscriptResponse } from "../server/routes.js";
import type { YoutubeTranscript } from "../tools/fetch_youtube_transcript/tool.js";
import { answered, errorAnswer, jsonAnswer } from "./answers.js";
import { ADDS, type McpDeps, READS, idInput } from "./context.js";
import { talkView } from "./views.js";

/** The tools of the talks: add one, list them, and read one with its ideas. */
export function registerTalkTools(server: McpServer, { api, links }: McpDeps): void {
  const readTalk = async (talkId: number) =>
    jsonAnswer(talkView(await api.get<TranscriptResponse>(`/api/transcripts/${talkId}`), links));

  server.registerTool(
    "add_talk",
    {
      ...MCP_TOOL_TEXTS.add_talk,
      // A YouTube link makes Edos read a page outside the account.
      annotations: { ...ADDS, openWorldHint: true },
      inputSchema: z.object({
        youtube_url: z.string().optional().describe(MCP_INPUT_TEXTS.youtube_url),
        text: z.string().optional().describe(MCP_INPUT_TEXTS.talk_text),
        title: z.string().optional().describe(MCP_INPUT_TEXTS.title),
        style_ids: z.array(idInput()).optional().describe(MCP_INPUT_TEXTS.style_ids),
        versions: z.number().int().positive().optional().describe(MCP_INPUT_TEXTS.versions),
        feel: z.string().optional().describe(MCP_INPUT_TEXTS.feel),
      }),
    },
    (input) =>
      answered(links, async () => {
        const link = input.youtube_url?.trim() ?? "";
        const given = input.text?.trim() ?? "";
        if (Boolean(link) === Boolean(given)) return errorAnswer("Send youtube_url or text, not both and not neither.");

        let text = given;
        let title = input.title;
        if (link) {
          const video = await api.post<YoutubeTranscript>("/api/youtube/transcript", { url: link });
          text = video.text;
          title ??= video.title;
        }
        const created = await api.post<{ id: number }>("/api/transcripts", {
          input_text: text,
          title,
          template_ids: input.style_ids,
          variants: input.versions,
          feel: input.feel,
        });
        return readTalk(created.id);
      }),
  );

  server.registerTool("list_talks", { ...MCP_TOOL_TEXTS.list_talks, annotations: READS }, () =>
    answered(links, async () => {
      const talks = await api.get<TranscriptResponse[]>("/api/transcripts");
      return jsonAnswer({ total: talks.length, talks: talks.slice(0, MCP_LIST_ITEMS).map((talk) => talkView(talk, links)) });
    }),
  );

  server.registerTool(
    "get_talk",
    {
      ...MCP_TOOL_TEXTS.get_talk,
      annotations: READS,
      inputSchema: z.object({ talk_id: idInput().describe(MCP_INPUT_TEXTS.talk_id) }),
    },
    ({ talk_id }) => answered(links, () => readTalk(talk_id)),
  );
}
