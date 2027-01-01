import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { BoardCard, CarouselCard } from "../board/board.js";
import { MCP_IMAGE_BYTES, MCP_SLIDE_IMAGES } from "../behaviour/limits.js";
import { MCP_INPUT_TEXTS, MCP_TOOL_TEXTS } from "../behaviour/prompts/mcp.js";
import type { RunResponse } from "../server/routes.js";
import { answered, errorAnswer, jsonAnswer } from "./answers.js";
import { ADDS, type McpDeps, READS, REWRITES, idInput } from "./context.js";
import type { EdosApi } from "./edosApi.js";
import { type VersionResponse, boardView, carouselCardView, carouselView, versionView } from "./views.js";

/**
 * The images of the slides of one version, in the order of the slides, within MCP_SLIDE_IMAGES and
 * MCP_IMAGE_BYTES. It also gives the numbers of the slides that it leaves out.
 */
async function slideImages(api: EdosApi, version: VersionResponse) {
  const images: CallToolResult["content"] = [];
  const shown: number[] = [];
  const leftOut: number[] = [];
  let bytesLeft = MCP_IMAGE_BYTES;
  for (const slide of version.slides) {
    if (!slide.image_url || shown.length >= MCP_SLIDE_IMAGES) {
      leftOut.push(slide.slide_index);
      continue;
    }
    const file = await api.file(slide.image_url);
    if (file.bytes > bytesLeft) {
      leftOut.push(slide.slide_index);
      continue;
    }
    bytesLeft -= file.bytes;
    shown.push(slide.slide_index);
    images.push({ type: "text", text: `Slide ${slide.slide_index}` }, { type: "image", data: file.data, mimeType: file.mimeType });
  }
  return { images, shown, leftOut };
}

/** The tools of the carousels: make one, follow it on the board, look at it, change it and post it. */
export function registerCarouselTools(server: McpServer, { api, links }: McpDeps): void {
  const readCarousel = (carouselId: number) => api.get<RunResponse>(`/api/runs/${carouselId}`);

  server.registerTool(
    "make_carousel",
    {
      ...MCP_TOOL_TEXTS.make_carousel,
      annotations: ADDS,
      inputSchema: z.object({
        text: z.string().describe(MCP_INPUT_TEXTS.carousel_text),
        style_ids: z.array(idInput()).describe(MCP_INPUT_TEXTS.style_ids),
        versions: z.number().int().positive().default(1).describe(MCP_INPUT_TEXTS.versions),
        format: z.string().optional().describe(MCP_INPUT_TEXTS.format),
        title: z.string().optional().describe(MCP_INPUT_TEXTS.title),
        feel: z.string().optional().describe(MCP_INPUT_TEXTS.feel),
      }),
    },
    (input) =>
      answered(links, async () => {
        const created = await api.post<{ id: number }>("/api/runs", {
          input_text: input.text,
          template_ids: input.style_ids,
          variants_per_template: input.versions,
          archetype: input.format?.trim() || null,
          title: input.title,
          feel: input.feel,
        });
        return jsonAnswer(carouselView(await readCarousel(created.id), links));
      }),
  );

  server.registerTool("get_board", { ...MCP_TOOL_TEXTS.get_board, annotations: READS }, () =>
    answered(links, async () => jsonAnswer(boardView((await api.get<{ cards: BoardCard[] }>("/api/board")).cards, links))),
  );

  server.registerTool(
    "get_carousel",
    {
      ...MCP_TOOL_TEXTS.get_carousel,
      annotations: READS,
      inputSchema: z.object({ carousel_id: idInput().describe(MCP_INPUT_TEXTS.carousel_id) }),
    },
    ({ carousel_id }) => answered(links, async () => jsonAnswer(carouselView(await readCarousel(carousel_id), links))),
  );

  server.registerTool(
    "show_slides",
    {
      ...MCP_TOOL_TEXTS.show_slides,
      annotations: READS,
      inputSchema: z.object({
        carousel_id: idInput().describe(MCP_INPUT_TEXTS.carousel_id),
        version_id: idInput().describe(MCP_INPUT_TEXTS.version_id),
      }),
    },
    ({ carousel_id, version_id }) =>
      answered(links, async () => {
        const run = await readCarousel(carousel_id);
        const group = run.groups.find((g) => g.variants.some((v) => v.id === version_id));
        const version = group?.variants.find((v) => v.id === version_id);
        if (!group || !version) return errorAnswer(`Carousel ${carousel_id} has no version ${version_id}. get_carousel gives the ids of its versions.`);
        const { images, shown, leftOut } = await slideImages(api, version);
        const summary = {
          carousel_id,
          version_id,
          style: group.template_name,
          slides: version.slides.length,
          shown,
          // A slide with no image yet, or over the limit of one answer. The link shows every slide.
          left_out: leftOut,
          link: links.carousel(carousel_id),
        };
        return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }, ...images] };
      }),
  );

  server.registerTool(
    "mark_posted",
    {
      ...MCP_TOOL_TEXTS.mark_posted,
      annotations: { ...ADDS, idempotentHint: true },
      inputSchema: z.object({
        carousel_id: idInput().describe(MCP_INPUT_TEXTS.carousel_id),
        posted: z.boolean().default(true).describe(MCP_INPUT_TEXTS.posted),
      }),
    },
    ({ carousel_id, posted }) =>
      answered(links, async () =>
        jsonAnswer(carouselCardView(await api.post<CarouselCard>(`/api/board/runs/${carousel_id}/posted`, { posted }), links)),
      ),
  );

  server.registerTool(
    "edit_slide",
    {
      ...MCP_TOOL_TEXTS.edit_slide,
      annotations: REWRITES,
      inputSchema: z.object({
        version_id: idInput().describe(MCP_INPUT_TEXTS.version_id),
        slide: idInput().describe(MCP_INPUT_TEXTS.slide),
        texts: z.record(z.string(), z.string()).describe(MCP_INPUT_TEXTS.slide_texts),
      }),
    },
    ({ version_id, slide, texts }) =>
      answered(links, async () =>
        jsonAnswer(versionView(await api.post<VersionResponse>(`/api/variants/${version_id}/slides/${slide}/text`, { slots: texts }))),
      ),
  );

  server.registerTool(
    "redo_version",
    {
      ...MCP_TOOL_TEXTS.redo_version,
      annotations: REWRITES,
      inputSchema: z.object({ version_id: idInput().describe(MCP_INPUT_TEXTS.version_id) }),
    },
    ({ version_id }) =>
      answered(links, async () => {
        await api.post<{ ok: true }>(`/api/variants/${version_id}/rerun`);
        return jsonAnswer({ version_id, status: "making" });
      }),
  );
}
