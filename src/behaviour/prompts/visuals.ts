/**
 * Prompts for slide art generation (`generate_slide_art`): 3D objects, a 3D mascot, or flat 2D illustrations.
 *
 * Every slide visual shares one locked 3D studio art direction so an entire
 * carousel (and every future run for that brand) looks like it came from the
 * same creative studio, with isolated cutouts that sit cleanly on flat vibrant
 * slide grounds.
 *
 * 2026-12-17: added the flat 2D style for the Revibe 2D Flyer. It cuts out the same way, on the same chroma screens.
 * 2026-12-19: added the diagram, portrait and scene kinds, so that a carousel mixes its art.
 * The object prompts below are the "symbol" kind. Each new kind has one prompt for 3D and 2D:
 * `{medium}` takes ART_MEDIUM_3D or ART_MEDIUM_2D, and the style block does the rest.
 */

export const REVIBE_3D_STYLE_BLOCK = `Stylized 3D studio vinyl and matte clay illustration, tactile handcrafted materials with subtle micro-texture, soft three-point studio lighting with a warm key light and crisp neutral rim light, clean bold outer silhouette, no floor plane, no background gradient, no vignette, no ambient coloured bounce from the backdrop. Zero text, zero letters, zero numbers, zero watermarks, zero UI frames.`;

export const REVIBE_2D_STYLE_BLOCK = `Flat 2D editorial spot illustration in a bold poster style: simple confident shapes, thick even dark outlines, a limited palette of four or five flat colours, one hard-edged flat shadow shape inside the subject, a little hand-drawn wobble in the lines, no gradients, no 3D rendering, no glossy highlights, no photographic texture, no floor plane, no cast shadow on the backdrop, no background scene. Zero text, zero letters, zero numbers, zero watermarks, zero UI frames.`;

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

export const SLIDE_ART_2D_OBJECT_PROMPT = `Create one isolated flat 2D illustration of a visual metaphor for a bold social carousel slide.

Subject and visual metaphor for this slide:
{visual_brief}

Visual style (follow strictly):
{style_block}

Backdrop:
{backdrop_rule}

Composition:
- One unmistakable hero object or metaphor at bold editorial scale, centred with generous margin around all four borders so the outer backdrop connects continuously around the silhouette.
- Clear flat shapes that read immediately at thumbnail size.
- Zero words, letters or numbers anywhere in the artwork.`;

export const ART_MEDIUM_3D = "3D studio";

export const ART_MEDIUM_2D = "flat 2D";

export const SLIDE_ART_DIAGRAM_PROMPT = `Create one isolated {medium} diagram for a bold social carousel slide. The diagram shows an idea with shapes, arrows and simple objects, and it has no words.

Idea and structure for this slide:
{visual_brief}

Visual style (follow strictly):
{style_block}

Backdrop:
{backdrop_rule}

Composition:
- Three to five simple parts, such as blocks, steps, rings, arrows, scales or bars, arranged so that the order or the relation reads in under one second.
- The whole diagram centred with generous margin around all four borders so the outer backdrop connects continuously around the silhouette.
- Zero words, letters, numbers, labels, axis marks or legends anywhere in the artwork.`;

export const SLIDE_ART_PORTRAIT_PROMPT = `Create one isolated {medium} head-and-shoulders portrait for a bold social carousel slide.

Person and expression for this slide:
{visual_brief}

Visual style (follow strictly):
{style_block}

Backdrop:
{backdrop_rule}

Composition:
- One person from the chest up in a three-quarter view, with a clear expression and one or two details of clothing or props that say who they are.
- An invented, stylised face: never the likeness of a real, living person. A historical or biblical figure is an artistic depiction, not a copy of a known painting or photo.
- Head and shoulders inside the canvas with generous margin around all four borders so the outer backdrop connects continuously around the silhouette.
- Zero words, letters or numbers anywhere in the artwork.`;

export const SLIDE_ART_SCENE_PROMPT = `Create one isolated {medium} scene cutout for a bold social carousel slide: a small moment with one or two figures and the objects they use.

Moment for this slide:
{visual_brief}

Visual style (follow strictly):
{style_block}

Backdrop:
{backdrop_rule}

Composition:
- One or two figures caught in one clear action, with only the props that the action needs, grouped tightly so that the scene reads as one silhouette.
- Invented, stylised people: never the likeness of a real, living person.
- The whole group inside the canvas with generous margin around all four borders so the outer backdrop connects continuously around the silhouette.
- Zero words, letters or numbers anywhere in the artwork.`;
