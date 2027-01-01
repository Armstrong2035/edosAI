/**
 * The prompts of the carousel intelligence module.
 *
 * - `analyze_carousel` reads the slide images (OpenAI vision) or caption/meta
 *   (DeepSeek fallback) of one outlier post and deconstructs its hook, slide
 *   progression, visual design and CTA.
 * - `write_carousel_study` (DeepSeek) synthesizes a cohort of ranked posts and
 *   deconstructed outliers into a study and proposes Edos narrative archetypes.
 * - `match_post` (OpenAI vision, or DeepSeek on the caption only) decides if one
 *   post is what a research request looks for, such as "sermon recaps".
 */

export const ANALYZE_CAROUSEL_VISION_PROMPT = `You analyze one high-performing social media post and its slide images in order.

Post context:
- Platform: {platform} ({kind})
- Creator: {author}
- Outlier performance: {outlier_reason}
- Metrics: {metrics}
- Title / caption: {caption}
- Total slides in post: {total_slides} (showing {shown_slides} image(s) in slide order)

Examine every shown image carefully. Read the actual words on each slide, observe how much text sits on each frame, how the design guides the eye, how slide 1 stops the scroll, how the middle slides sustain momentum, and how the final slide earns saves, shares or comments.`;

export const ANALYZE_CAROUSEL_SCHEMA_NAME = "carousel_deconstruction";

export const ANALYZE_CAROUSEL_SCHEMA = {
  type: "object",
  properties: {
    hook_text: {
      type: "string",
      description: "Exact headline or opening text read from slide 1 (or video cover).",
    },
    hook_mechanism: {
      type: "string",
      description: "Named hook pattern and why it stops the scroll (e.g. contrarian reframe, tension question, numbered promise, myth vs truth).",
    },
    narrative_arc: {
      type: "string",
      description: "One or two sentences explaining how the post moves from the opening tension to the closing takeaway.",
    },
    visual_style: {
      type: "string",
      description: "Palette, typography hierarchy, text alignment, whitespace and background contrast observed in the slides.",
    },
    cta_mechanism: {
      type: "string",
      description: "How the closing slide or caption prompts saves, shares, comments or follows.",
    },
    why_it_performed: {
      type: "string",
      description: "Concrete explanation tying the copy, pacing and visual choices to its outlier engagement.",
    },
    slides: {
      type: "array",
      items: {
        type: "object",
        properties: {
          slide_index: { type: "integer" },
          role: {
            type: "string",
            description: "Functional job of this slide: hook, setup, scripture, point, proof, contrast, quote, reflection, or cta.",
          },
          extracted_text: {
            type: "string",
            description: "Words visible on this slide, condensed only if very long.",
          },
          word_count: { type: "integer" },
        },
        required: ["slide_index", "role", "extracted_text", "word_count"],
        additionalProperties: false,
      },
    },
  },
  required: [
    "hook_text",
    "hook_mechanism",
    "narrative_arc",
    "visual_style",
    "cta_mechanism",
    "why_it_performed",
    "slides",
  ],
  additionalProperties: false,
} as const;

export const ANALYZE_CAROUSEL_TEXT_SYSTEM_PROMPT = `You are a social media carousel analyst. When slide images cannot be inspected directly, you deconstruct an outlier post from its platform metadata, slide count, title, caption and engagement metrics. Never invent visual facts you cannot know; mark visual_style clearly as inferred from format metadata. Return valid JSON only.`;

export const ANALYZE_CAROUSEL_TEXT_PROMPT = `Deconstruct this high-performing social post:

- Platform: {platform} ({kind})
- Creator: {author}
- Outlier performance: {outlier_reason}
- Metrics: {metrics}
- Slide count: {total_slides}
- Title / caption:
{caption}

Return JSON in this exact shape:
{
  "hook_text": "opening hook line from the title or first line of caption",
  "hook_mechanism": "named hook pattern and why it earns attention",
  "narrative_arc": "how the post frames and resolves its central claim",
  "visual_style": "format note (caption-only analysis; no slide image inspection)",
  "cta_mechanism": "how the post prompts saves, shares or replies",
  "why_it_performed": "why this post outperformed its baseline",
  "slides": [
    { "slide_index": 1, "role": "hook", "extracted_text": "...", "word_count": 10 }
  ]
}`;

export const CAROUSEL_STUDY_SYSTEM_PROMPT = `You are the lead content strategist for Edos, a fixed-template carousel publishing system. You write rigorous, evidence-backed studies of outlier social carousels across TikTok, Instagram and YouTube.

Rules:
- Ground every claim in the provided post data, metrics and slide deconstructions. Cite real creator handles and post metrics from the input; never invent accounts or numbers.
- Separate signal from noise: focus on what outperformed each creator's baseline (saves, shares, outlier multipliers) rather than raw follower size alone.
- Translate observations into concrete rules an editor can apply immediately: hook formulas, slide-count bounds, word-density pacing, visual contrast lessons, and cross-platform topic signals.
- Propose 2 to 4 Narrative Archetypes that drop straight into Edos. Each archetype instruction must describe the narrative job of each slide part in plain words (without hardcoding CSS or visual design) so any Edos template style can use it.
- Return valid JSON only. No text outside the JSON object.`;

export const CAROUSEL_STUDY_USER_PROMPT = `STUDY FOCUS: {study_title}

COHORT OVERVIEW:
{cohort_overview}

DECONSTRUCTED TOP OUTLIER CAROUSELS:
{deconstructed_outliers}

ADDITIONAL RANKED POSTS & YOUTUBE TOPIC SIGNALS:
{additional_signals}

Write a complete Carousel Intelligence Study and return JSON in this exact shape:
{
  "headline": "One sharp sentence naming the strongest pattern in this cohort",
  "executive_summary": "Two or three tight paragraphs synthesizing what won across platforms, citing specific creators and outlier multipliers.",
  "hook_patterns": [
    {
      "name": "Short pattern name (e.g. Contrarian Reframe)",
      "formula": "Fill-in-the-blank opening structure",
      "why_it_works": "Why readers stop and swipe slide 1",
      "examples": ["@creator — \"exact hook\" (4.2x median)"]
    }
  ],
  "pacing_and_structure": {
    "ideal_slide_range": [5, 8],
    "density_rule": "Concrete word-count rhythm from slide 1 through middle slides to the close",
    "progression_patterns": ["Step-by-step narrative flow observed in top outliers"],
    "cta_patterns": ["Closing mechanisms that earned saves, shares or comments"]
  },
  "visual_principles": [
    "Concrete typography, contrast, alignment or whitespace principle seen in the winning slides"
  ],
  "topic_and_angle_signals": [
    "High-performing themes or YouTube video/Short hooks that translate directly into carousels"
  ],
  "proposed_archetypes": [
    {
      "name": "Archetype name (max 50 chars)",
      "description": "One-sentence summary for the Edos run picker (max 180 chars)",
      "instruction": "Clear slide-by-slide narrative instruction for the Edos slide writer: how to open on slide 1, how to build the middle slides, and how to land the final slide.",
      "min_slides": 5,
      "max_slides": 8
    }
  ]
}`;

/**
 * find_writing_style: the writing rules that the top posts of a report share.
 *
 * Code does the parts that a model does badly. It counts the creators behind
 * each rule and drops a rule with too few, so that one creator's habit does
 * not become a rule. It drops a rule that copies the words of a post. It
 * counts the words on the slides. So the prompt asks for patterns and the
 * post numbers behind them, and not for numbers. The posts go in without
 * their creators' handles, so that no rule names a creator.
 */
export const WRITING_STYLE_SYSTEM_PROMPT = `You study the slide text of top social carousels and write the rules of their writing style. A slide writer will follow your rules for a different speaker and a different topic.

Rules:
- Each rule describes a pattern that several of the posts share. Name the posts that show it by their numbers.
- Write each rule as an instruction to a slide writer, in plain words, in at most two short sentences.
- Describe the pattern. Do not quote or copy the sentences of a post.
- Do not give word counts or slide counts. They are counted separately.
- Use only the posts below. Do not use what you know about other posts.
- A post marked "slides read: no" was studied from its caption only. Do not base a rule about the words on a slide on such a post alone.
- Return valid JSON only. No text outside the JSON object.`;

export const WRITING_STYLE_USER_PROMPT = `TOP POSTS ({post_count} posts from {creator_count} creators):

{posts}

Write between 3 and {max_rules} rules. Each rule has a kind:
- "hook": how the first slide stops the scroll.
- "story": how the slides move from the opening to the point.
- "words": the voice and the wording of a slide.
- "ending": how the last slide asks for a save, a share or a comment.

Return JSON in this exact shape:
{
  "rules": [
    { "kind": "hook", "rule": "Open with ...", "posts": [1, 4, 6] }
  ]
}`;

/**
 * match_post: the research finder asks it of each post of an account. The
 * request is the plain words of the researcher, such as "sermon recaps".
 *
 * A post that only names the topic must not count. Without this rule the
 * model counts the announcement of a service as a recap of that service.
 */
const MATCH_POST_RULES = `- "match" is true only when the post itself is what the researcher looks for. A post that only names the topic is not a match. For example, an announcement of an event is not a recap of that event, and one quote from a talk is not a summary of that talk.
- "confidence" is "high" when the post says it clearly, "medium" when the signs are strong but indirect, and "low" when you are not sure.
- "reason" is one short sentence that names what you saw or read.`;

export const MATCH_POST_VISION_PROMPT = `You decide if one social media post is what a researcher looks for.

The researcher looks for: {request}

The post:
- Account: {author}
- Slides in the post: {total_slides}. You see the first {shown_slides}, in order.
- Caption: {caption}

Read the words on the slides and the caption. Then decide.

Rules:
${MATCH_POST_RULES}
- Base the answer on what you see and read, not on the name of the account.
- "cover_text" is the words on slide 1, as you read them. Use "" when slide 1 has no words.

Return JSON in this exact shape:
{ "match": true, "confidence": "high", "reason": "One short sentence.", "cover_text": "The words on slide 1." }`;

export const MATCH_POST_SCHEMA_NAME = "post_match";

export const MATCH_POST_SCHEMA = {
  type: "object",
  properties: {
    match: { type: "boolean" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    reason: { type: "string" },
    cover_text: { type: "string" },
  },
  required: ["match", "confidence", "reason", "cover_text"],
  additionalProperties: false,
} as const;

export const MATCH_POST_TEXT_SYSTEM_PROMPT = `You decide if one social media post is what a researcher looks for. You read only the caption, because the slide images are not available. Return valid JSON only. No text outside the JSON object.`;

export const MATCH_POST_TEXT_PROMPT = `The researcher looks for: {request}

The post:
- Account: {author}
- Slides in the post: {total_slides} (you cannot see them)
- Caption:
{caption}

Rules:
${MATCH_POST_RULES}
- When the caption does not say what the slides show, the confidence is "low".

Return JSON in this exact shape:
{ "match": true, "confidence": "high", "reason": "One short sentence." }`;
