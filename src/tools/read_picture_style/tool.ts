import { config } from "../../config.js";
import { PICTURE_NOTE_CHARS } from "../../behaviour/limits.js";
import { PICTURE_STYLE_PROMPT, PICTURE_STYLE_SCHEMA, PICTURE_STYLE_SCHEMA_NAME } from "../../behaviour/prompts/pictureStyle.js";
import { fillPrompt } from "../../llm/fill.js";
import { visionJson } from "../../llm/openai.js";
import { cleanText } from "../../llm/text.js";
import { failure, messageOf, type Failure } from "../contract.js";
import { readPictureColors, type PictureColors } from "./colors.js";
import { mockPictureStyle } from "./mock.js";

/**
 * read_picture_style: the look of one picture, for the style form.
 *
 * The code reads the colours of the picture. The vision model (OpenAI) chooses
 * a font pairing, a surface texture and the corners from the lists of the
 * theme, and writes one note for the person. A choice that is not in a list
 * becomes the first item of that list. Without an OPENAI_API_KEY, the offline
 * mock chooses from the colours.
 */

/** One choice of a list of the theme: its id, and the words that tell the model what it looks like. */
export interface Choice {
  id: string;
  label: string;
  note: string;
}

export interface Input {
  /** The picture, as a PNG that the browser made small. */
  png: Buffer;
  /** The font pairings of the theme. The first one is the fallback. */
  fontPairings: Choice[];
  /** The surface textures. The first one is the fallback. */
  textures: Choice[];
}

export type Output =
  | {
      ok: true;
      colors: PictureColors;
      fontPairingId: string;
      surfaceTexture: string;
      roundedCorners: boolean;
      note: string;
      /** True when the offline mock chose, with no image key. */
      mocked: boolean;
    }
  /**
   * bad_picture: the bytes are not a PNG with opaque pixels. refused: the model declined. too_long:
   * the reply hit the token limit. empty: the reply had no content. failed: the call failed.
   */
  | Failure<"bad_picture" | "refused" | "too_long" | "empty" | "failed">;

interface RawStyle {
  font_pairing_id: string;
  surface_texture: string;
  rounded_corners: boolean;
  note: string;
}

export async function run(input: Input): Promise<Output> {
  if (!input.fontPairings.length || !input.textures.length) {
    return failure("failed", "the theme has no font pairings or no textures to choose from");
  }
  let colors: PictureColors;
  try {
    colors = readPictureColors(input.png);
  } catch (err) {
    return failure("bad_picture", `the picture was not read. ${messageOf(err)}`);
  }

  if (!config.vision.apiKey) return { ok: true, colors, ...mockPictureStyle(input, colors), mocked: true };

  const reply = await visionJson<RawStyle>({
    tool: "read_picture_style",
    imageBase64: input.png.toString("base64"),
    detail: config.vision.detail,
    prompt: fillPrompt(PICTURE_STYLE_PROMPT, {
      font_lines: linesOf(input.fontPairings),
      texture_lines: linesOf(input.textures),
    }),
    schemaName: PICTURE_STYLE_SCHEMA_NAME,
    schema: PICTURE_STYLE_SCHEMA,
    maxOutputTokens: config.vision.maxOutputTokens,
    temperature: config.temperatures.read_picture_style,
  });
  if (!reply.ok) return failure(reply.code, reply.message);

  return {
    ok: true,
    colors,
    fontPairingId: choiceOf(input.fontPairings, reply.data.font_pairing_id),
    surfaceTexture: choiceOf(input.textures, reply.data.surface_texture),
    roundedCorners: reply.data.rounded_corners === true,
    note: cleanText(reply.data.note, PICTURE_NOTE_CHARS),
    mocked: false,
  };
}

function linesOf(choices: Choice[]): string {
  return choices.map((c) => `- ${c.id}: ${c.label}. ${c.note}`).join("\n");
}

/** The id of the reply when the list has it, else the first id of the list. */
function choiceOf(choices: Choice[], id: unknown): string {
  return choices.find((c) => c.id === id)?.id ?? choices[0]!.id;
}
