import type { ToolAnnotations } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AppLinks } from "./address.js";
import type { EdosApi } from "./edosApi.js";

/** The input of an id: a talk, an idea, a style, a carousel or a version. */
export const idInput = () => z.number().int().positive();

/** What each MCP tool gets: the client of the routes, for the user of the token, and the app links. */
export interface McpDeps {
  api: EdosApi;
  links: AppLinks;
}

/**
 * The hints that tell an MCP client what a tool does, so that the client can ask the person
 * before a change. Each tool works on the Edos account only, except add_talk with a YouTube link.
 */
export const READS: ToolAnnotations = { readOnlyHint: true, openWorldHint: false };
/** Adds something, such as a talk or a carousel, or changes a state that the person can change back. */
export const ADDS: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
/** Writes over the text of an idea or a slide. */
export const REWRITES: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
