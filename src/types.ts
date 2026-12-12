/** Which slides a slot applies to. Stops DeepSeek putting a hook on slide 4. */
export type AppliesTo = "slide_1_only" | "middle_slides" | "last_slide_only" | "all_slides" | "all_but_first";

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

/**
 * One slide type in a typed template family, such as `cover` or `scripture`.
 *
 * Every slot in `slots` is required on a slide of this type, and no other
 * model-written slot is allowed on it.
 */
export interface SlideTypeDef {
  /** The slot names this type uses. Each one must exist in the schema `slots`. */
  slots: string[];
  /** What a slide of this type is for. It reaches the model in the prompt. */
  guidance?: string;
  /**
   * A per-type `soft_char_limit` for a slot. One slot name can appear in more
   * than one type with a box of a different size.
   */
  soft_char_limits?: Record<string, number>;
}

/** One locked step of an archetype: a slide type that repeats from `min` to `max` times. */
export interface ArchetypeStep {
  type: string;
  /** A value of 0 makes the step optional. */
  min: number;
  max: number;
}

/**
 * A narrative archetype. It is shared: every style can use it. The model
 * gets the instruction. The slide range and the locked steps are optional.
 * See src/templates/archetype.ts.
 */
export interface Archetype {
  /** Lowercase letters, digits and "_". Runs store it. It does not change. */
  key: string;
  name: string;
  /** For the run form. The model does not see it. */
  description: string;
  /** For the model: how to tell the story. */
  instruction: string;
  min_slides: number | null;
  max_slides: number | null;
  /** A locked order of slide types, or null to let the model choose the types. */
  steps: ArchetypeStep[] | null;
}

/** templates/<slug>/schema.json — tells the LLM what to fill. Never describes design. */
export interface SlotSchema {
  template_id: string;
  name?: string;
  /**
   * The heading this style sits under in the Style dropdown, such as a brand
   * or a collection. Styles without one sit under "General".
   */
  group?: string;
  /** One line about the look, for the Styles library. Never read by the model. */
  description?: string;
  /** Inferred from the files present when it is absent. */
  kind?: TemplateKind;
  /** Image templates only. A file in the template directory. */
  background?: string;
  /** Image templates only. A background for one slide role, over `background`. */
  backgrounds?: Partial<Record<"first" | "middle" | "last", string>>;
  /** Brand fonts to embed in the render, as data URIs. Html and image templates. */
  fonts?: FontFace[];
  width: number;
  height: number;
  min_slides: number;
  max_slides: number;
  slots: Record<string, SlotDef>;
  /**
   * Typed templates only. The slide types, in their usual order, and the slots
   * each type uses. When it is present, the model picks a type for each slide
   * and `applies_to` has no effect. When it is absent, slots apply by role.
   */
  slide_types?: Record<string, SlideTypeDef>;
  /**
   * Pads `{{slide_number}}` and `{{slide_count}}` with leading zeros to this
   * width. A value of 2 prints "01 / 08". The default prints "1 / 8".
   */
  slide_number_pad?: number;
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
  /** The name of the idea, when the run came from a long text. Null otherwise. */
  title: string | null;
  /** The long text that the idea came from. Null for a run from one text. */
  source_id: number | null;
  selected_template_ids: number[];
  variants_per_template: number;
  status: RunStatus;
  created_at: string;
}

/** One idea that the idea finder found in a transcript. */
export interface Idea {
  title: string;
  summary: string;
  /** Inclusive, 0-based segment ranges, such as [[3, 7]]. */
  ranges: Array<[number, number]>;
  /** The archetype that the model suggests, or null. */
  archetype: string | null;
  /** One sentence on why the archetype suits the idea. Empty without an archetype. */
  archetype_reason: string;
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
  /** The key of the archetype the run picked, or null for "Let the model choose". */
  archetype: string | null;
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
  /** Typed templates only. A key of the schema `slide_types`. */
  type?: string;
  [slot: string]: string | number | undefined;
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

/** One row of the `model_calls` table, recorded by the model gateway. */
export interface ModelCallRecord {
  id: number;
  tool: string;
  provider: "deepseek" | "openai";
  requested_model: string;
  response_model: string | null;
  system_fingerprint: string | null;
  temperature: number | null;
  prompt_fingerprint: string;
  attempt: number;
  duration_ms: number;
  input_tokens: number | null;
  cached_tokens: number | null;
  output_tokens: number | null;
  cost_usd: number | null;
  status: string;
  error: string | null;
  created_at: string;
}
