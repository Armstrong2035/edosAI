import type { BrandDirectionInput } from "../directions/types.js";

/** The choices of the direction form, so that the next style of a brand starts from them. */
export interface BrandDirectionSettings {
  palette_preset_id?: string;
  font_pairing_id?: string;
  rounded_corners?: boolean;
  visual_mode?: BrandDirectionInput["visualMode"];
  character_brief?: string;
}

/**
 * A brand. Its styles are the templates whose schema.json names the brand as
 * `group`, so the template files stay the one record of which style is in
 * which brand. This record keeps the details that the templates do not keep.
 */
export interface BrandRecord {
  id: number;
  name: string;
  handle: string;
  website: string;
  brief: string;
  colors: string[];
  /** A data URI, or null. */
  logo: string | null;
  /** The direction of the last style that a direction made for this brand. */
  direction_id: string | null;
  direction_settings: BrandDirectionSettings;
  /** The rules that the slide writer follows for the styles of this brand, or "". */
  writing_style: string;
  /** Where the writing style came from, such as a Research report, or "". */
  writing_style_source: string;
  created_at: string;
  updated_at: string;
}

/** The fields that a person sets on the Brands screen. */
export interface BrandInput {
  name: string;
  handle: string;
  website: string;
  brief: string;
  colors: string[];
}

/** A brand with its styles and the facts that the Brands screen shows. */
export interface BrandView extends BrandRecord {
  style_ids: number[];
  /** The brand colours, or the grounds of its palette preset when it has no colours. */
  palette: string[];
  direction_name: string | null;
  font_label: string | null;
  mascot_url: string | null;
}

export type BrandErrorCode = "invalid" | "not_found" | "conflict";

export class BrandError extends Error {
  constructor(
    readonly code: BrandErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BrandError";
  }
}
