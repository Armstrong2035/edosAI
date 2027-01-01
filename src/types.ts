/** Which slides a slot applies to. Stops DeepSeek putting a hook on slide 4. */
export type AppliesTo = "slide_1_only" | "middle_slides" | "last_slide_only" | "all_slides" | "all_but_first";

export type SlotType = "short_text" | "paragraph" | "image" | "auto";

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

  /**
   * The text of a slot that Edos does not write, such as a link or a footer.
   * It can name a field of the brand: {brand.name}, {brand.handle} or
   * {brand.website}. The text after "|" is used when the brand has no value,
   * as in "{brand.handle|Link in bio}". src/templates/inject.ts fills it in.
   */
  fixed?: string;

  /**
   * The slot holds a quotation, such as a Bible verse or the speaker's words.
   * When its words are not in the input text, the run marks the slot, so that
   * a person checks it before the post goes out.
   */
  quote?: boolean;

  /**
   * The slot holds numbers from the input text, such as the figure of a stat
   * or the values of a chart. When a number is not in the input text, the run
   * marks the slot, so that a person checks it before the post goes out.
   */
  figures?: boolean;

  /**
   * An image slot of a cover that shows the art of a later slide, such as a
   * card on a list cover. Edos fills it in from the other slides of the
   * carousel (src/templates/collage.ts). The writer never writes it, and an
   * empty one renders as nothing.
   */
  collage?: boolean;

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
  /** A type for slide 1 only, such as a cover. The writer must not use it on a later slide. */
  first_only?: boolean;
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

/** One pre-verified flat ground and high-contrast ink pair for rotating slide palettes. */
export interface PaletteSwatch {
  ground: string;
  ink: string;
  card_bg: string;
  card_ink: string;
  accent: string;
}

/**
 * How an image slot gets its art: OpenAI raster art (3D, 2D, comic ink, a marker sketch, a photo,
 * a film still or an old photo from an archive), or art that code draws: the flat shapes of Revibe
 * Shapes and the bar charts of Swiss Design. A template may declare only these modes in
 * `visuals.mode`.
 */
export const ART_MODES = [
  "3d_mascot",
  "3d_object",
  "2d_object",
  "comic_ink",
  "marker_sketch",
  "shape_object",
  "chart",
  "photo",
  "film_still",
  "archive_photo",
] as const;
export type ArtMode = (typeof ART_MODES)[number];

/**
 * The art modes that make a full, opaque photograph: the photos of Revibe Photo, Riso Zine and
 * Scrapbook, the film stills of Cinematic and the old photos of Archive. Such a picture has no
 * chroma screen to cut out, and it costs a photo.
 */
export const PHOTO_ART_MODES: readonly ArtMode[] = ["photo", "film_still", "archive_photo"];

/** True for an art mode of PHOTO_ART_MODES. */
export function isPhotoArtMode(mode: ArtMode | undefined): boolean {
  return mode !== undefined && PHOTO_ART_MODES.includes(mode);
}

/**
 * The art modes that code draws from the brief of the slot, with no image model: the flat shapes
 * of Revibe Shapes and the bar charts of Swiss Design. Their art is free, and src/templates/codeArt.ts
 * draws it at each render.
 */
export const CODE_ART_MODES = ["shape_object", "chart"] as const satisfies readonly ArtMode[];
export type CodeArtMode = (typeof CODE_ART_MODES)[number];

/** True for an art mode of CODE_ART_MODES. */
export function isCodeArtMode(mode: ArtMode | undefined): mode is CodeArtMode {
  return mode !== undefined && (CODE_ART_MODES as readonly ArtMode[]).includes(mode);
}

/**
 * What the art of one slide shows. The writer starts each art brief with a kind and a colon,
 * for example "diagram: three blocks that climb like stairs". A carousel mixes the kinds.
 * Only a style with a mascot can use "mascot".
 */
export const ART_KINDS = ["mascot", "symbol", "diagram", "portrait", "scene"] as const;
export type ArtKind = (typeof ART_KINDS)[number];

/** Art-direction metadata for templates that include `"image"` slots. */
export interface TemplateVisualConfig {
  mode: ArtMode;
  /** Brand-specific 3D mascot description when `mode === "3d_mascot"`. */
  character_brief?: string;
  /** Optional PNG relative to the template directory holding the approved 3D character sheet. */
  character_sheet?: string;
  /**
   * The look of every picture of the style, in words: the colour grade and the film stock of a
   * Cinematic style, the colours and the print of a Comic Strip style, the light that a Riso
   * Zine photo needs for its halftone, or the print and the period of an Archive photo. The art
   * tool adds it to the prompt of each picture, so that the pictures of one carousel match.
   */
  look?: string;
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
  /** Optional design direction slug that generated this style (for example "revibe"). */
  direction?: string;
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
  /** Optional rotating per-slide palette swatches, referenced via `data-palette="{{slide_palette}}"`. */
  palette?: PaletteSwatch[];
  /** Optional 3D visual configuration for templates that declare `"image"` slots. */
  visuals?: TemplateVisualConfig;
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
  /** The workspace that owns the style. Null before a claim, or for a folder that no workspace has. */
  workspace_id: number | null;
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
  /** The workspace that owns the run. Null for a run from before workspaces, until a claim. */
  workspace_id: number | null;
  input_text: string;
  /** The name of the idea, when the run came from a long text. Null otherwise. */
  title: string | null;
  /** The long text that the idea came from. Null for a run from one text. */
  source_id: number | null;
  selected_template_ids: number[];
  variants_per_template: number;
  /** Optional per-run writing tone override (`plain_simple` or `custom:<id>`). Null uses brand default. */
  tone_key: string | null;
  /** How the person wants the carousel to feel, such as "calm and hopeful". Null for no wish. */
  feel: string | null;
  status: RunStatus;
  /** When the person marked the carousel as posted. Null until then. Edos does not post. */
  posted_at: string | null;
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

/** A part of a transcript, in order. The arc finder maps the whole transcript into sections. */
export interface TranscriptSection {
  first: number;
  last: number;
  /** False for a greeting, a prayer, a song, an announcement, a clip and the like. */
  teaching: boolean;
  label: string;
}

/** One narrative arc that the arc finder found in a transcript. */
export interface Arc {
  title: string;
  /** The claim of the arc, in one sentence. */
  central_idea: string;
  /** The segments that carry the arc. Inclusive, 0-based ranges, such as [[3, 7], [40, 42]]. */
  primary: Array<[number, number]>;
  /** The segments that a reader needs for the setting, but that are not the arc itself. */
  context: Array<[number, number]>;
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
  /** The fit of each text slot at the last render. Null for a slide that was rendered before the fit was kept. */
  fit: SlotFit[] | null;
  /** The slots that a person changed by hand, in the touch-up. */
  edited: string[];
  /** The text of this slide that goes beyond the input text. A hand edit of a slot clears its marks. */
  additions: SlideAddition[];
}

/**
 * One slot of a slide that says something the input text does not, such as a
 * verse that the speaker named but did not read. The writer reports its own
 * additions. A check in code marks a quotation or a Bible reference that is not
 * in the input text and that the writer did not report.
 */
export interface SlideAddition {
  slot: string;
  note: string;
  by: "writer" | "check";
}

/** One other cover for slide 1 of a finished variant (src/pipeline/covers.ts). */
export interface CoverOptionRecord {
  id: number;
  slide_id: number;
  /** 0-based: the order of the angles of the writer. */
  option_index: number;
  /** The written slots of slide 1: the texts and the art briefs. */
  slots: Record<string, string>;
  additions: SlideAddition[];
  /** The preview: the option on the cover, with the art that the cover has now. */
  image_path: string;
}

/** How one text slot fits its box after auto-fit. */
export interface SlotFit {
  slot: string;
  startFontSize: number;
  finalFontSize: number;
  minFontSize: number;
  /** False when the text overflows its box even at the smallest font size. */
  fits: boolean;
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

/* --------------------------------------------------- carousel intelligence */

export type SocialPlatform = "tiktok" | "instagram" | "youtube";

/**
 * `carousel` covers TikTok Photo Mode, Instagram Sidecars, and YouTube
 * Community image posts. `video` covers YouTube Shorts and long-form videos
 * harvested for hook and topic signals.
 */
export type SocialPostKind = "carousel" | "video";

export interface SocialMetrics {
  views: number | null;
  likes: number;
  comments: number;
  shares: number | null;
  saves: number | null;
}

export interface ScrapedSocialPost {
  platform: SocialPlatform;
  kind: SocialPostKind;
  externalId: string;
  url: string;
  authorHandle: string;
  authorFollowers: number | null;
  title: string;
  caption: string;
  publishedAt: string | null;
  /** Ordered image URLs for carousels, or the thumbnail URL for a video. */
  slideUrls: string[];
  metrics: SocialMetrics;
}

/** How sure match_post is of its answer. */
export type MatchConfidence = "high" | "medium" | "low";

/** The answer of match_post: is one post what a research request looks for? */
export interface PostMatch {
  match: boolean;
  confidence: MatchConfidence;
  /** One short sentence: what the model saw or read. */
  reason: string;
  /** The words on slide 1, as the model read them. Empty when the model read only the caption. */
  coverText: string;
  /** True when the model read the slide images. False when it read only the caption. */
  slidesRead: boolean;
}

export interface RankedSocialPost extends ScrapedSocialPost {
  engagementValue: number;
  /** Performance ratio against the creator's median (or platform cohort median). */
  outlierMultiplier: number;
  /** Composite ranking score combining outlier ratio with log interaction volume. */
  outlierScore: number;
  outlierReason: string;
}

export interface SlideDeconstruction {
  slide_index: number;
  role: string;
  extracted_text: string;
  word_count: number;
}

export interface CarouselDeconstruction {
  visual_inspected: boolean;
  hook_text: string;
  hook_mechanism: string;
  narrative_arc: string;
  visual_style: string;
  cta_mechanism: string;
  why_it_performed: string;
  slides: SlideDeconstruction[];
}

export interface HookPattern {
  name: string;
  formula: string;
  why_it_works: string;
  examples: string[];
}

export interface ProposedArchetype {
  name: string;
  description: string;
  instruction: string;
  min_slides: number;
  max_slides: number;
  /** Filled in once the user clicks "Save to Archetypes" in the dashboard. */
  saved_key?: string | null;
}

export interface CarouselStudyReport {
  headline: string;
  executive_summary: string;
  hook_patterns: HookPattern[];
  pacing_and_structure: {
    ideal_slide_range: [number, number];
    density_rule: string;
    progression_patterns: string[];
    cta_patterns: string[];
  };
  visual_principles: string[];
  topic_and_angle_signals: string[];
  proposed_archetypes: ProposedArchetype[];
}

/** What one rule of a writing style is about. */
export type WritingStyleKind = "hook" | "story" | "words" | "ending";

/** One rule of a writing style, with the evidence for it. */
export interface WritingStyleRule {
  kind: WritingStyleKind;
  text: string;
  /** The number of studied top posts that show the rule. */
  posts: number;
  /** The number of different creators among those posts. */
  creators: number;
}

/** Counts from the words that the studied top posts show on their slides. */
export interface WritingStyleStats {
  /** The number of top posts whose slide images were read. */
  posts: number;
  /** The slide count: the lower quartile, the median and the upper quartile. */
  slides: [number, number, number];
  /** The median word count of the first slide. */
  first_slide_words: number;
  /** The word count of a middle slide: the lower quartile, the median and the upper quartile. */
  middle_slide_words: [number, number, number];
  /** The median word count of the last slide, from the posts whose every slide was read. Null when none was. */
  last_slide_words: number | null;
}

/**
 * How the top posts of a Research report write their slides. The rules come
 * from the model. Code counts the evidence of each rule and makes the stats.
 */
export interface WritingStyle {
  rules: WritingStyleRule[];
  stats: WritingStyleStats | null;
  post_count: number;
  creator_count: number;
}

export interface IntelWatchlistItem {
  id: number;
  platform: SocialPlatform;
  handle: string;
  label: string;
  active: boolean;
  created_at: string;
}

export interface IntelTargetAccount {
  platform: SocialPlatform;
  handle: string;
}

export interface IntelStudyConfig {
  platforms: SocialPlatform[];
  useWatchlist: boolean;
  targets: IntelTargetAccount[];
  queries: string[];
  maxPerTarget: number;
  topOutliers: number;
}

export type IntelStudyStatus = "pending" | "running" | "complete" | "failed";

export interface IntelStudyRecord {
  id: number;
  /** The workspace that owns the report. Null for one from before workspaces, until a claim. */
  workspace_id: number | null;
  title: string;
  status: IntelStudyStatus;
  step: string;
  config: IntelStudyConfig;
  summary: CarouselStudyReport | null;
  markdown: string | null;
  post_count: number;
  analyzed_count: number;
  error: string | null;
  /** The writing style of the top posts, or null. */
  writing_style: WritingStyle | null;
  /** Why the report has no writing style, or null. */
  writing_style_error: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface IntelPostRecord {
  id: number;
  study_id: number;
  platform: SocialPlatform;
  kind: SocialPostKind;
  external_id: string;
  url: string;
  author_handle: string;
  author_followers: number | null;
  title: string;
  caption: string;
  published_at: string | null;
  slide_urls: string[];
  local_slides: string[];
  metrics: SocialMetrics;
  engagement_value: number;
  outlier_multiplier: number;
  outlier_score: number;
  outlier_reason: string;
  analysis: CarouselDeconstruction | null;
}
