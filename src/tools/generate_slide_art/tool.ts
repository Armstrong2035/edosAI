import fs from "node:fs";
import { imagesEnabled } from "../../config.js";
import {
  ARCHIVE_OBJECT_PROMPT,
  ARCHIVE_PHOTO_COMPOSITION_RULE,
  ARCHIVE_PHOTO_STYLE_BLOCK,
  ARCHIVE_PORTRAIT_PROMPT,
  ARCHIVE_SNAPSHOT_PROMPT,
  ART_MEDIUM_2D,
  ART_MEDIUM_COMIC,
  ART_MEDIUM_MARKER,
  ART_MOOD_BLOCK,
  ART_MEDIUM_3D,
  CHARACTER_SHEET_PROMPT,
  CHROMA_GREEN_BACKDROP_RULE,
  CHROMA_MAGENTA_BACKDROP_RULE,
  COMIC_INK_LOOK_BLOCK,
  COMIC_INK_STYLE_BLOCK,
  FILM_STILL_CLOSE_UP_PROMPT,
  FILM_STILL_COMPOSITION_RULE,
  FILM_STILL_INSERT_PROMPT,
  FILM_STILL_LOOK_BLOCK,
  FILM_STILL_STYLE_BLOCK,
  FILM_STILL_WIDE_PROMPT,
  MARKER_SKETCH_STYLE_BLOCK,
  PHOTO_COMPOSITION_RULE,
  PHOTO_LOOK_BLOCK,
  PHOTO_STYLE_BLOCK,
  REVIBE_2D_STYLE_BLOCK,
  REVIBE_3D_STYLE_BLOCK,
  SLIDE_ART_2D_OBJECT_PROMPT,
  SLIDE_ART_DIAGRAM_PROMPT,
  SLIDE_ART_MASCOT_PROMPT,
  SLIDE_ART_OBJECT_PROMPT,
  SLIDE_ART_PORTRAIT_PROMPT,
  SLIDE_ART_SCENE_PROMPT,
  SLIDE_PHOTO_PORTRAIT_PROMPT,
  SLIDE_PHOTO_SCENE_PROMPT,
  SLIDE_PHOTO_STILL_LIFE_PROMPT,
  WHITE_GROUND_BACKDROP_RULE,
} from "../../behaviour/prompts/visuals.js";
import { FILM_STILL_IMAGE_SIZE } from "../../behaviour/models.js";
import { fillPrompt } from "../../llm/fill.js";
import { isPhotoArtMode, type ArtMode } from "../../types.js";
import { generatePhotoImage, generateTransparentImage } from "../../llm/openai.js";
import { failure, messageOf, type Failure } from "../contract.js";
import { readArtBrief, type ArtBrief } from "./brief.js";
import { generateMockArtPng, generateMockPhotoPng } from "./mock.js";

/**
 * generate_slide_art: renders one transparent cutout PNG for a slide's
 * `"image"` slot, one full JPEG photo for a slide of Revibe Photo, one square
 * JPEG film still for a slide of Cinematic, one full JPEG old photo for a
 * slide of Archive, or a 3D brand character sheet during brand setup.
 * The kind label at the start of the slide's brief (see `readArtBrief`) picks
 * the prompt: the mascot, a symbol, a diagram, a portrait or a scene, drawn
 * in the 3D, the flat 2D, the comic ink or the marker sketch style of the
 * template. A film still reads a scene as a wide shot, a portrait as a
 * close-up and a symbol as an insert shot. A film still, a comic drawing, a
 * Riso Zine or Scrapbook photo and an old photo also get the look of the style.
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
  /** How the person wants the carousel to feel (the "feel" of the run), or "" for no wish. */
  mood?: string;
  /** The look of every picture of the style (`visuals.look`). A film still, a comic drawing and a photo or an old photo use it. */
  look?: string;
  mock?: boolean;
}

export type Output =
  | {
      ok: true;
      /** A PNG cutout, or a JPEG photo in a mode of PHOTO_ART_MODES. src/llm/imageType.ts reads which. */
      imageBuffer: Buffer;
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

/** The kinds of a full photo. readArtBrief gives a photo, a film still or an old photo no mascot and no diagram. */
type FullPhotoKind = "portrait" | "scene" | "symbol";

/** The prompts of a mode that makes a full, opaque photo: one prompt for each kind, a style and a composition. */
interface FullPhotoPrompts {
  forKind: Record<FullPhotoKind, string>;
  styleBlock: string;
  compositionRule: string;
}

/** The prompts of each mode of PHOTO_ART_MODES. */
const FULL_PHOTO_PROMPTS: Partial<Record<ArtMode, FullPhotoPrompts>> = {
  photo: {
    forKind: { portrait: SLIDE_PHOTO_PORTRAIT_PROMPT, scene: SLIDE_PHOTO_SCENE_PROMPT, symbol: SLIDE_PHOTO_STILL_LIFE_PROMPT },
    styleBlock: PHOTO_STYLE_BLOCK,
    compositionRule: PHOTO_COMPOSITION_RULE,
  },
  film_still: {
    forKind: { portrait: FILM_STILL_CLOSE_UP_PROMPT, scene: FILM_STILL_WIDE_PROMPT, symbol: FILM_STILL_INSERT_PROMPT },
    styleBlock: FILM_STILL_STYLE_BLOCK,
    compositionRule: FILM_STILL_COMPOSITION_RULE,
  },
  archive_photo: {
    forKind: { portrait: ARCHIVE_PORTRAIT_PROMPT, scene: ARCHIVE_SNAPSHOT_PROMPT, symbol: ARCHIVE_OBJECT_PROMPT },
    styleBlock: ARCHIVE_PHOTO_STYLE_BLOCK,
    compositionRule: ARCHIVE_PHOTO_COMPOSITION_RULE,
  },
};

function buildFullPhotoPrompt(prompts: FullPhotoPrompts, brief: ArtBrief): string {
  const kind: FullPhotoKind = brief.kind === "portrait" || brief.kind === "scene" ? brief.kind : "symbol";
  return fillPrompt(prompts.forKind[kind], {
    visual_brief: brief.subject,
    style_block: prompts.styleBlock,
    composition_rule: prompts.compositionRule,
  });
}

/**
 * The style of a cutout mode. `flat` picks the flat prompt of a symbol. A mode with a
 * `backdropRule` draws on that ground in place of a chroma screen.
 */
interface CutoutStyle {
  styleBlock: string;
  medium: string;
  flat: boolean;
  backdropRule?: string;
}

const STUDIO_3D_STYLE: CutoutStyle = { styleBlock: REVIBE_3D_STYLE_BLOCK, medium: ART_MEDIUM_3D, flat: false };

/** The cutout modes with a style of their own. The other cutout modes draw in the 3D studio style. */
const CUTOUT_STYLES: Partial<Record<ArtMode, CutoutStyle>> = {
  "2d_object": { styleBlock: REVIBE_2D_STYLE_BLOCK, medium: ART_MEDIUM_2D, flat: true },
  comic_ink: { styleBlock: COMIC_INK_STYLE_BLOCK, medium: ART_MEDIUM_COMIC, flat: true },
  // A marker sketch is black lines on white, so it needs no chroma screen: Whiteboard turns the white into the board.
  marker_sketch: { styleBlock: MARKER_SKETCH_STYLE_BLOCK, medium: ART_MEDIUM_MARKER, flat: true, backdropRule: WHITE_GROUND_BACKDROP_RULE },
};

/** The block that adds the look of the style (`visuals.look`) to each picture, for each mode with a look. */
const LOOK_BLOCKS: Partial<Record<ArtMode, string>> = {
  photo: PHOTO_LOOK_BLOCK,
  film_still: FILM_STILL_LOOK_BLOCK,
  archive_photo: PHOTO_LOOK_BLOCK,
  comic_ink: COMIC_INK_LOOK_BLOCK,
};

function buildSlideArtPrompt(input: Input, brief: ArtBrief, backdropRule: string): string {
  const fullPhoto = FULL_PHOTO_PROMPTS[input.mode];
  if (fullPhoto) return buildFullPhotoPrompt(fullPhoto, brief);
  const { styleBlock, medium, flat } = CUTOUT_STYLES[input.mode] ?? STUDIO_3D_STYLE;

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
        medium,
        visual_brief: brief.subject,
        style_block: styleBlock,
        backdrop_rule: backdropRule,
      });
  }
}

export function buildArtPrompt(input: Input, brief: ArtBrief): string {
  const backdropRule = CUTOUT_STYLES[input.mode]?.backdropRule ?? chooseBackdropRule(input);
  if (input.kind === "character_sheet") {
    return fillPrompt(CHARACTER_SHEET_PROMPT, {
      brand_name: (input.brandName ?? "Brand").trim() || "Brand",
      character_brief: (input.characterBrief ?? input.visualBrief).trim(),
      style_block: REVIBE_3D_STYLE_BLOCK,
      backdrop_rule: backdropRule,
    });
  }
  const look = input.look?.trim() ?? "";
  const lookBlock = LOOK_BLOCKS[input.mode];
  const mood = input.mood?.trim() ?? "";
  let prompt = buildSlideArtPrompt(input, brief, backdropRule);
  if (look && lookBlock) prompt += fillPrompt(lookBlock, { look });
  return mood ? prompt + fillPrompt(ART_MOOD_BLOCK, { mood }) : prompt;
}

export async function run(input: Input): Promise<Output> {
  const brief = readArtBrief(input.visualBrief, input.mode, input.characterBrief);
  const prompt = buildArtPrompt(input, brief);
  const isMascot = input.kind === "character_sheet" || brief.kind === "mascot";

  const photo = input.kind === "slide_art" && isPhotoArtMode(input.mode);
  if (input.mock || !imagesEnabled) {
    const seed = `${input.brandName ?? ""}:${input.visualBrief}`;
    return {
      ok: true,
      imageBuffer: photo ? generateMockPhotoPng(seed) : generateMockArtPng(seed, isMascot),
      prompt,
      mocked: true,
    };
  }

  if (photo) {
    const size = input.mode === "film_still" ? FILM_STILL_IMAGE_SIZE : undefined;
    const res = await generatePhotoImage({ tool: "generate_slide_art", prompt, size });
    if (!res.ok) return failure(res.code === "refused" ? "refused" : "failed", res.message);
    return { ok: true, imageBuffer: res.imageBuffer, prompt, mocked: false };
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
    return { ok: true, imageBuffer: res.imageBuffer, prompt, mocked: false };
  } catch (err) {
    return failure("failed", messageOf(err));
  }
}
