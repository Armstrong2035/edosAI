/**
 * Prompts for 3D visual generation (`generate_slide_art`).
 *
 * Every slide visual shares one locked 3D studio art direction so an entire
 * carousel (and every future run for that brand) looks like it came from the
 * same creative studio, with isolated cutouts that sit cleanly on flat vibrant
 * slide grounds.
 */

export const REVIBE_3D_STYLE_BLOCK = `Stylized 3D studio vinyl and matte clay illustration, tactile handcrafted materials with subtle micro-texture, soft three-point studio lighting with a warm key light and crisp neutral rim light, clean bold outer silhouette, no floor plane, no background gradient, no vignette, no ambient coloured bounce from the backdrop. Zero text, zero letters, zero numbers, zero watermarks, zero UI frames.`;

export const CHROMA_GREEN_BACKDROP_RULE = `Place the entire subject over a completely flat, solid, uniform pure chroma-green (#00FF00) studio screen with crisp silhouette separation and zero green light spill on the subject.`;

export const CHROMA_MAGENTA_BACKDROP_RULE = `Place the entire subject over a completely flat, solid, uniform pure chroma-magenta (#FF00FF) studio screen with crisp silhouette separation and zero magenta light spill on the subject.`;

export const CHARACTER_SHEET_PROMPT = `Create a full-body 3D brand mascot character reference pose for "{brand_name}".

Character brief:
{character_brief}

Visual style (follow strictly):
{style_block}

Backdrop:
{backdrop_rule}

Composition:
- Single full-body character standing in a confident, expressive three-quarter front pose, centred with generous margin around head, hands and feet so nothing touches the canvas border.
- Crisp iconic costume or silhouette details that stay recognisable at thumbnail size.
- Zero text or labels anywhere in the image.`;

export const SLIDE_ART_MASCOT_PROMPT = `Create one isolated 3D scene cutout featuring the recurring brand mascot acting out this slide's idea.

Character identity (keep face, proportions, colours and outfit consistent with the reference sheet and brief):
{character_brief}

Action and scene for this slide:
{visual_brief}

Visual style (follow strictly):
{style_block}

Backdrop:
{backdrop_rule}

Composition:
- Full subject cleanly framed inside the canvas with generous margin around all four borders so the outer backdrop connects continuously around the subject.
- Expressive posture and clear physical props that read in under one second while scrolling.
- Zero words, letters or numbers anywhere in the artwork.`;

export const SLIDE_ART_OBJECT_PROMPT = `Create one isolated 3D studio visual metaphor cutout for a bold social carousel slide.

Subject and visual metaphor for this slide:
{visual_brief}

Visual style (follow strictly):
{style_block}

Backdrop:
{backdrop_rule}

Composition:
- One unmistakable hero object or physical metaphor at bold editorial scale, centred with generous margin around all four borders so the outer backdrop connects continuously around the silhouette.
- Rich studio form that reads immediately at thumbnail size.
- Zero words, letters or numbers anywhere in the artwork.`;
