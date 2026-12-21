import { slideWriter } from "../config.js";
import { chat as deepseekChat, chatJson as deepseekChatJson, type ChatMessage, type ChatOptions } from "./deepseek.js";
import { openaiChat, openaiChatJson } from "./openai.js";

/**
 * Provider router for slide copywriting (`write_slides`, `rewrite_slot` and `write_cover_options`).
 *
 * Uses OpenAI (SLIDE_WRITER_MODEL in src/behaviour/models.ts) when configured/available for sharper,
 * more natural short-form writing, and falls back seamlessly to DeepSeek when
 * only `DEEPSEEK_API_KEY` is present or `SLIDE_WRITER_PROVIDER=deepseek`.
 */

export async function writeChatJson<T>(
  messages: ChatMessage[],
  validate: (raw: unknown) => T,
  options: ChatOptions,
): Promise<T> {
  if (slideWriter.provider === "openai") {
    return openaiChatJson(messages, validate, options, slideWriter.model);
  }
  return deepseekChatJson(messages, validate, options);
}

export async function writeChat(messages: ChatMessage[], options: ChatOptions): Promise<string> {
  if (slideWriter.provider === "openai") {
    return openaiChat(messages, options, slideWriter.model);
  }
  return deepseekChat(messages, options);
}
