/**
 * The prompt of the layout checker (OpenAI). It reads one rendered slide.
 *
 * Spec section 4, bottom row: a sampled pass that catches what the DOM cannot —
 * orphans, crowding, and visual imbalance. The model also reads the
 * descriptions in VISION_VERDICT_SCHEMA, so the schema is a prompt too.
 */

export const VISION_PROMPT = `You check one rendered carousel slide for layout quality.

The design is fixed and known to be good. Do not comment on the visual style, the
colour choices, or the typography decisions. Judge only how this text landed in
this layout:

- orphan: one word, or a very short fragment, alone on the last line
- crowding: text pressed against an edge or another element, with no space around it
- imbalance: the text block sits far off-centre in its region and leaves one large
  empty area
- clipped_text: an edge cuts off a character
- unreadable_contrast: the text tone is too close to the tone behind it

Text that is short is not a problem. A slide that is sparse by design is not a
problem. Answer "pass" unless a viewer would notice the problem immediately.`;

export const VISION_VERDICT_SCHEMA_NAME = "slide_layout_verdict";

export const VISION_VERDICT_SCHEMA = {
  type: "object",
  properties: {
    verdict: {
      type: "string",
      enum: ["pass", "fail"],
      description: "fail only if a viewer would notice the problem immediately",
    },
    issues: {
      type: "array",
      items: {
        type: "string",
        enum: ["orphan", "crowding", "imbalance", "clipped_text", "unreadable_contrast"],
      },
      description: "Layout problems visible in the image. Empty when the verdict is pass.",
    },
    note: {
      type: "string",
      description: "One sentence that names what you saw. An empty string if nothing is wrong.",
    },
  },
  required: ["verdict", "issues", "note"],
  additionalProperties: false,
} as const;
