import type { FontFace, PaletteSwatch, SlideContent, SlotSchema } from "../types.js";

export type DirectionEditionKey =
  | "3d_flyer"
  | "2d_flyer"
  | "shapes_flyer"
  | "photo_flyer"
  | "paper_editorial"
  | "dark_editorial"
  | "quote_cards"
  | "cinematic"
  | "comic_strip"
  | "riso_zine"
  | "archive"
  | "scrapbook"
  | "whiteboard"
  | "swiss";

export interface FontPairingOption {
  id: string;
  label: string;
  note: string;
  displayFamily: string;
  displayWeight: number;
  bodyFamily: string;
  bodyWeight: number;
  bodyBoldWeight: number;
  fonts: FontFace[];
}

export interface PalettePreset {
  id: string;
  label: string;
  note: string;
  grounds: readonly string[];
}

export type ThemeTier = "standard" | "premium";

export type SurfaceTextureId = "none" | "paper_grain" | "dot_grid" | "editorial_grid";

export interface DirectionEditionMeta {
  key: DirectionEditionKey;
  label: string;
  suffix: string;
  summary: string;
  /** Whether generating carousels in this style consumes extra tokens (e.g. per-slide image generation). */
  tokenTier?: ThemeTier;
  /** The AI art credits of one carousel in this style. Missing means 0. */
  credits?: number;
}

export interface DesignDirectionMeta {
  id: string;
  name: string;
  tagline: string;
  description: string;
  /** Standard text-only themes vs. premium image-generating themes that consume more tokens. */
  tier?: ThemeTier;
  /** Plain-language token-usage note shown in the theme form when the theme uses more tokens. */
  usageNote?: string;
  /** False when the theme is pure typography and needs no image model or mascot controls. */
  usesImages?: boolean;
  /** True when the theme offers a 3D mascot, so the form shows the "3D objects / 3D mascot" choice. */
  mascotOption?: boolean;
  /**
   * False when the theme draws its own surface, such as the black bars and the film grain of
   * Cinematic. The form then hides the texture and the corner options.
   */
  surfaceOptions?: boolean;
  /** Short hint for Step 2 (Colours and fonts) in the theme form. */
  colorHint?: string;
  /** Default surface texture for this theme. */
  defaultTexture?: SurfaceTextureId;
  fontPairings: FontPairingOption[];
  palettePresets: PalettePreset[];
  editions: DirectionEditionMeta[];
}

export interface UpcomingDirectionMeta {
  id: string;
  name: string;
  tagline: string;
  description: string;
  /** Visual placeholder token rendered as a mini card preview in the theme picker. */
  previewKind: "dark_editorial" | "quote_cards";
}

export interface BrandDirectionInput {
  directionId: string;
  brandName: string;
  brandBrief: string;
  handle: string;
  website: string;
  colors: string[];
  palettePresetId?: string;
  fontPairingId?: string;
  roundedCorners: boolean;
  /** Subtle surface texture overlay (paper grain, dot grid, print grid, or clean). */
  surfaceTexture: SurfaceTextureId;
  logoDataUri?: string | null;
  /** Optional speaker / founder photo (data URI) used on covers and post-card avatars. */
  coverPhotoDataUri?: string | null;
  /** The art of the 3D Flyer. The 2D Flyer always gets flat 2D illustrations. */
  visualMode: "3d_mascot" | "3d_object";
  characterBrief?: string;
  /** Optional base64 PNG for an approved 3D character sheet. */
  characterSheetBase64?: string | null;
  editions: DirectionEditionKey[];
  /** Optional explicit slug prefix; defaults to a slugified brandName. */
  slugPrefix?: string;
}

export interface CompiledTemplateBundle {
  slug: string;
  edition: DirectionEditionKey;
  schema: SlotSchema;
  html: string;
  palette: PaletteSwatch[];
  originalCopy: {
    slide_count: number;
    slides: SlideContent[];
  };
  characterSheetBuffer?: Buffer | null;
}

export class DirectionInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DirectionInputError";
  }
}
