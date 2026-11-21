/** Which slides a slot applies to. Stops DeepSeek putting a hook on slide 4. */
export type AppliesTo = "slide_1_only" | "middle_slides" | "last_slide_only" | "all_slides";

export type SlotType = "short_text" | "paragraph" | "auto";

export interface SlotDef {
  type: SlotType;
  /** Guide for the LLM. The render-time auto-fit script is the real check. */
  soft_char_limit?: number;
  applies_to: AppliesTo;
  /**
   * What this slot is for, in the template author's words. It reaches the
   * model in the prompt, so it controls voice per template.
   *
   * A character limit says how long. This says what job the text does. A hook
   * and a caption are both short text, and they are not the same writing.
   */
  guidance?: string;
}

/**
 * Where a slot's text sits on the canvas, in design pixels from the top left.
 * Read these four numbers straight from the Figma or Canva inspector.
 */
export interface SlotBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How a slot's text looks. This is design, so only a template author sets it. */
export interface SlotStyle {
  /** A font family from the schema `fonts` list, or a system font. */
  family?: string;
  weight?: number;
  italic?: boolean;
  /** The design size in pixels. Auto-fit shrinks from here, never above it. */
  size: number;
  /** The auto-fit floor. Text that still overflows here fails validation. */
  minSize?: number;
  color?: string;
  align?: "left" | "center" | "right";
  valign?: "top" | "center" | "bottom";
  /** Unitless, so the line spacing scales with the font size. */
  lineHeight?: number;
  /** In em. Use a negative value to tighten a large headline. */
  letterSpacing?: number;
  transform?: "none" | "uppercase" | "lowercase";
  /** Raw CSS text-shadow. Useful over a busy background image. */
  shadow?: string;
}

/** A brand font shipped inside the template directory. */
export interface FontFace {
  family: string;
  /** A .woff2, .woff, .ttf or .otf file, relative to the template directory. */
  file: string;
  weight?: number;
  style?: "normal" | "italic";
}

export interface SlotDef {
  type: SlotType;
  /** Guide for the LLM. The render-time auto-fit script is the real check. */
  soft_char_limit?: number;
  applies_to: AppliesTo;
  /**
   * What this slot is for, in the template author's words. It reaches the
   * model in the prompt, so it controls voice per template.
   *
   * A character limit says how long. This says what job the text does. A hook
   * and a caption are both short text, and they are not the same writing.
   */
  guidance?: string;

  /** Image templates only. Required for every slot that renders. */
  box?: SlotBox;
  /** Image templates only. Required for every slot that renders. */
  style?: SlotStyle;
}

/**
 * How a template supplies its design.
 *
 * - `html`: a `template.html` file. Full control over the layout.
 * - `image`: a `background` image plus a box for each slot. The registry
 *   compiles it to the same HTML contract, so nothing downstream changes.
 */
export type TemplateKind = "html" | "image";

/** templates/<slug>/schema.json — tells the LLM what to fill. Never describes design. */
export interface SlotSchema {
  template_id: string;
  name?: string;
  /** Inferred from the files present when it is absent. */
  kind?: TemplateKind;
  /** Image templates only. A file in the template directory. */
  background?: string;
  /** Image templates only. Brand fonts to embed in the render. */
  fonts?: FontFace[];
  width: number;
  height: number;
  min_slides: number;
  max_slides: number;
  slots: Record<string, SlotDef>;
}

export interface TemplateRecord {
  id: number;
  slug: string;
  name: string;
  html_path: string;
  width: number;
  height: number;
  slot_schema: SlotSchema;
  thumbnail_path: string | null;
}

export type RunStatus = "pending" | "running" | "complete" | "failed";
export type VariantStatus =
  | "pending"
  | "content_ready"
  | "rendered"
  | "passed"
  | "failed_validation";

export interface GenerationRun {
  id: number;
  input_text: string;
  selected_template_ids: number[];
  variants_per_template: number;
  status: RunStatus;
  created_at: string;
}

export interface CarouselVariant {
  id: number;
  run_id: number;
  template_id: number;
  variant_index: number;
  slide_count: number | null;
  deepseek_raw_response: unknown | null;
  status: VariantStatus;
  zip_path: string | null;
  error: string | null;
}

export interface SlideRecord {
  id: number;
  variant_id: number;
  slide_index: number;
  content_json: SlideContent;
  image_path: string | null;
}

/** One slide's filled slots. slide_index is 1-based, matching the prompt contract. */
export interface SlideContent {
  slide_index: number;
  [slot: string]: string | number;
}

export interface LLMSlideResponse {
  slide_count: number;
  slides: SlideContent[];
}

/** Result of the DOM overflow check for a single rendered slide. */
export interface OverflowReport {
  slide_index: number;
  offenders: Array<{
    slot: string;
    scrollHeight: number;
    clientHeight: number;
    /** Font size the auto-fit script bottomed out at. */
    finalFontSize: number;
    /** How many characters we'd need to cut to plausibly fit. */
    suggestedCharTarget: number;
  }>;
}

export interface VisionVerdict {
  slide_index: number;
  verdict: "pass" | "fail";
  issues: string[];
  note: string;
}
