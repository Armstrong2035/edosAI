import fs from "node:fs";
import { imagesEnabled } from "../../config.js";
import {
  ART_MEDIUM_2D,
  ART_MEDIUM_3D,
  CHARACTER_SHEET_PROMPT,
  CHROMA_GREEN_BACKDROP_RULE,
  CHROMA_MAGENTA_BACKDROP_RULE,
  REVIBE_2D_STYLE_BLOCK,
  REVIBE_3D_STYLE_BLOCK,
  SLIDE_ART_2D_OBJECT_PROMPT,
  SLIDE_ART_DIAGRAM_PROMPT,
  SLIDE_ART_MASCOT_PROMPT,
  SLIDE_ART_OBJECT_PROMPT,
  SLIDE_ART_PORTRAIT_PROMPT,
  SLIDE_ART_SCENE_PROMPT,
} from "../../behaviour/prompts/visuals.js";
import { fillPrompt } from "../../llm/fill.js";
import type { ArtMode } from "../../types.js";
import { generateTransparentImage } from "../../llm/openai.js";
import { failure, messageOf, type Failure } from "../contract.js";
import { readArtBrief, type ArtBrief } from "./brief.js";
import { generateMockArtPng } from "./mock.js";

/**
 * generate_slide_art: renders one transparent cutout PNG for a slide's
 * `"image"` slot, or a 3D brand character sheet during brand setup.
 * The kind label at the start of the slide's brief (see `readArtBrief`) picks
 * the prompt: the mascot, a symbol, a diagram, a portrait or a scene, drawn
 * in the 3D or the flat 2D style of the template.
 *
 * When OPENAI_API_KEY is present, it calls OpenAI GPT Image with native alpha
 * transparency (and passes the brand's character sheet PNG when available so
 * recurring mascots stay consistent across slides). Without a key, it paints a
 * clean deterministic 3D-shaded cutout PNG locally.
 */

export interface Input {
  kind: "slide_art" | "character_sheet";
  mode: ArtMode;
  /** Scene brief for a slide, or character description for a character sheet. */
  visualBrief: string;
  brandName?: string;
  characterBrief?: string;
  /** Optional absolute path to the brand's saved 3D character sheet PNG. */
  characterSheetPath?: string | null;
  mock?: boolean;
}

export type Output =
  | {
      ok: true;
      pngBuffer: Buffer;
      prompt: string;
      mocked: boolean;
    }
  | Failure<"refused" | "failed">;

function chooseBackdropRule(input: Input): string {
  const combined = `${input.visualBrief} ${input.characterBrief ?? ""}`;
  return /\b(green|leaf|leaves|plant|lime|mint|emerald|pepper|chilli|chili|herb|tree|forest|grass)\b/i.test(combined)
    ? CHROMA_MAGENTA_BACKDROP_RULE
    : CHROMA_GREEN_BACKDROP_RULE;
}

/** The prompt for each kind that has one prompt for 3D and 2D. */
const PROMPT_FOR_KIND = {
  diagram: SLIDE_ART_DIAGRAM_PROMPT,
  portrait: SLIDE_ART_PORTRAIT_PROMPT,
  scene: SLIDE_ART_SCENE_PROMPT,
} as const;

function buildSlideArtPrompt(input: Input, brief: ArtBrief, backdropRule: string): string {
  const flat = input.mode === "2d_object";
  const styleBlock = flat ? REVIBE_2D_STYLE_BLOCK : REVIBE_3D_STYLE_BLOCK;

  switch (brief.kind) {
    case "mascot":
      return fillPrompt(SLIDE_ART_MASCOT_PROMPT, {
        character_brief: (input.characterBrief ?? "").trim(),
        visual_brief: brief.subject,
        style_block: REVIBE_3D_STYLE_BLOCK,
        backdrop_rule: backdropRule,
      });
    case "symbol":
      return fillPrompt(flat ? SLIDE_ART_2D_OBJECT_PROMPT : SLIDE_ART_OBJECT_PROMPT, {
        visual_brief: brief.subject,
        style_block: styleBlock,
        backdrop_rule: backdropRule,
      });
    default:
      return fillPrompt(PROMPT_FOR_KIND[brief.kind], {
        medium: flat ? ART_MEDIUM_2D : ART_MEDIUM_3D,
        visual_brief: brief.subject,
        style_block: styleBlock,
        backdrop_rule: backdropRule,
      });
  }
}

export function buildArtPrompt(input: Input, brief: ArtBrief): string {
  const backdropRule = chooseBackdropRule(input);
  if (input.kind === "character_sheet") {
    return fillPrompt(CHARACTER_SHEET_PROMPT, {
      brand_name: (input.brandName ?? "Brand").trim() || "Brand",
      character_brief: (input.characterBrief ?? input.visualBrief).trim(),
      style_block: REVIBE_3D_STYLE_BLOCK,
      backdrop_rule: backdropRule,
    });
  }
  return buildSlideArtPrompt(input, brief, backdropRule);
}

export async function run(input: Input): Promise<Output> {
  const brief = readArtBrief(input.visualBrief, input.mode, input.characterBrief);
  const prompt = buildArtPrompt(input, brief);
  const isMascot = input.kind === "character_sheet" || brief.kind === "mascot";

  if (input.mock || !imagesEnabled) {
    return {
      ok: true,
      pngBuffer: generateMockArtPng(`${input.brandName ?? ""}:${input.visualBrief}`, isMascot),
      prompt,
      mocked: true,
    };
  }

  try {
    let referencePng: Buffer | null = null;
    // Only a mascot slide sends the sheet. A diagram or a portrait must not copy the mascot.
    if (
      input.kind === "slide_art" &&
      brief.kind === "mascot" &&
      input.characterSheetPath &&
      fs.existsSync(input.characterSheetPath)
    ) {
      referencePng = fs.readFileSync(input.characterSheetPath);
    }

    const call = (reference: Buffer | null) =>
      generateTransparentImage({ tool: "generate_slide_art", prompt, referencePng: reference, size: "1024x1024" });
    let res = await call(referencePng);
    // OpenAI refuses many calls whose reference picture shows a face, also a cartoon mascot's face.
    // The prompt still describes the mascot, so a call without the sheet keeps the slide close to it.
    if (!res.ok && res.code === "refused" && referencePng) res = await call(null);

    if (!res.ok) {
      return failure(res.code === "refused" ? "refused" : "failed", res.message);
    }
    return { ok: true, pngBuffer: res.pngBuffer, prompt, mocked: false };
  } catch (err) {
    return failure("failed", messageOf(err));
  }
}
