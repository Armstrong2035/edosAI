/**
 * The picture reader (read_picture_style, OpenAI vision). A person gives one picture, such as a
 * poster or a photo that they like, and the style form takes its look. The colours of the
 * picture are read in code, because a model names colours badly. The model chooses the rest
 * from the lists of the theme. It also reads the descriptions in PICTURE_STYLE_SCHEMA, so the
 * schema is a prompt too.
 *
 * History: added on 2026-12-21, after the masterclass of the Revibe creator, who starts a
 * design from a picture that has the look they want.
 */

export const PICTURE_STYLE_PROMPT = `You read the style of one picture, so that a carousel design can take its look.
The colours of the picture are read in code. You choose the rest, only from these lists.

Font pairings (id: what it looks like):
{font_lines}

Surface textures (id: what it looks like):
{texture_lines}

- Choose the font pairing that is closest to the mood of the picture: its era, its energy and how formal it is.
- Choose the texture that is closest to the surface of the picture: flat and digital, printed paper, or a grid.
- Choose rounded corners when the picture has soft, round forms. Choose square corners when it has hard edges or the look of print.
- Use only ids from the lists.`;

export const PICTURE_STYLE_SCHEMA_NAME = "picture_style";

export const PICTURE_STYLE_SCHEMA = {
  type: "object",
  properties: {
    font_pairing_id: {
      type: "string",
      description: "The id of the font pairing from the list that fits the picture best.",
    },
    surface_texture: {
      type: "string",
      description: "The id of the surface texture from the list that fits the picture best.",
    },
    rounded_corners: {
      type: "boolean",
      description: "true for soft, round forms. false for hard edges or the look of print.",
    },
    note: {
      type: "string",
      description:
        "One sentence for the person, at most 160 characters: what you saw in the picture, and why it gave these choices.",
    },
  },
  required: ["font_pairing_id", "surface_texture", "rounded_corners", "note"],
  additionalProperties: false,
} as const;
