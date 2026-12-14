import type { FontFace, PaletteSwatch, SlideContent, SlotSchema } from "../types.js";

export type DirectionEditionKey = "3d_flyer" | "bold_type";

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

export interface DirectionEditionMeta {
  key: DirectionEditionKey;
  label: string;
  suffix: string;
  summary: string;
  uses3dVisuals: boolean;
}

export interface DesignDirectionMeta {
  id: string;
  name: string;
  tagline: string;
  description: string;
  rulesSummary: string[];
  fontPairings: FontPairingOption[];
  palettePresets: PalettePreset[];
  editions: DirectionEditionMeta[];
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
  logoDataUri?: string | null;
  visualMode: "3d_mascot" | "3d_object" | "type_only";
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
