/**
 * Prompts for slide art generation (`generate_slide_art`): 3D objects, a 3D mascot, flat 2D
 * illustrations, comic ink drawings, marker sketches, photos, film stills or old photos.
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

/**
 * Added after the prompt of a slide image when the person gave the run a feel
 * (see SLIDES_FEEL_BLOCK). 2026-12-21: the goal steers the image, not camera words.
 */
export const ART_MOOD_BLOCK = `

Mood of the whole carousel (let it set the light, the colours and the expressions, inside the style rules above):
{mood}`;

/**
 * Revibe Photo (2026-12-21): full photographs, not cutouts. The Revibe creator's best
 * carousels used real-looking photos of people and places, with the text over a calm
 * part of the photo. These prompts make one opaque photo for each slide.
 */
export const PHOTO_STYLE_BLOCK = `Editorial documentary photograph with natural light and real textures, true-to-life colour, the look of a full-frame camera with a 35mm or 50mm lens and a gentle depth of field. No filters, no HDR look, no illustration, no 3D render, no collage, no frame, no border. Zero text, zero letters, zero numbers, zero signs, zero logos, zero watermarks.`;

export const PHOTO_COMPOSITION_RULE = `- Vertical 4:5 framing with the main subject in the middle band of the frame.
- The top fifth and the bottom third stay calm and simple (sky, wall, floor, water or soft shadow), because text sits over them.`;

export const SLIDE_PHOTO_PORTRAIT_PROMPT = `Create one photograph for a social carousel slide: a portrait of one person from the chest up.

Person and moment for this slide:
{visual_brief}

Photo style (follow strictly):
{style_block}

Composition:
{composition_rule}
- One person with a clear, natural expression, and one or two details of clothing or setting that say who they are.
- An invented person: never the likeness of a real, living person. A historical or biblical figure is an artistic depiction, not a copy of a known painting or photo.`;

export const SLIDE_PHOTO_SCENE_PROMPT = `Create one photograph for a social carousel slide: people in one clear moment, or a wide view of a place.

Moment or place for this slide:
{visual_brief}

Photo style (follow strictly):
{style_block}

Composition:
{composition_rule}
- One clear action or one clear view that reads in under one second.
- Invented people: never the likeness of a real, living person.`;

export const SLIDE_PHOTO_STILL_LIFE_PROMPT = `Create one photograph for a social carousel slide: a still life of one object that stands for the idea of the slide.

Object and idea for this slide:
{visual_brief}

Photo style (follow strictly):
{style_block}

Composition:
{composition_rule}
- One object on a real surface, in real light, with room around it.`;

/**
 * Cinematic (2026-12-22): film stills, not photos. The stills of one carousel tell one story, so
 * they must look like frames of one film: one lead, one colour grade, one film stock. The grade
 * comes from the film look of the style (FILM_STILL_LOOK_BLOCK), and the writer names the lead in
 * the same words in each brief. A wide shot, a close-up and an insert are the three shots.
 */
export const FILM_STILL_STYLE_BLOCK = `A frame from a feature film, not a stock photo and not an advert: real locations, light that comes from a window, a lamp, a screen or the sun, the shallow depth of field of a cinema lens, fine natural film grain, and people caught in the middle of an action who do not look at the camera. No letterbox bars, no black borders, no subtitles, no captions, no title, no text, no letters, no numbers, no signs, no logos, no watermarks.`;

export const FILM_STILL_COMPOSITION_RULE = `- Square frame. Keep the main subject in the middle of the frame, so that the frame can be cut to a wide shape or to a tall shape.
- Keep the lower fifth of the frame calm and dark (a floor, a table, a shadow), because a subtitle sits over it.`;

/** Added after the prompt of each film still, so that all the stills of a style share one grade. */
export const FILM_STILL_LOOK_BLOCK = `

Colour grade and film stock of the whole film (use the same look in every frame):
{look}`;

export const FILM_STILL_WIDE_PROMPT = `Create one still frame from a film: a wide or medium shot of one moment in the story.

The moment:
{visual_brief}

Film style (follow strictly):
{style_block}

Composition:
{composition_rule}
- One clear action that reads in under one second, with the people and the place both in view.
- Invented people: never the likeness of a real, living person.`;

export const FILM_STILL_CLOSE_UP_PROMPT = `Create one still frame from a film: a close-up of the face and shoulders of one character.

The character and the emotion:
{visual_brief}

Film style (follow strictly):
{style_block}

Composition:
{composition_rule}
- One face with one clear emotion, lit from one side, with a soft background that is out of focus.
- An invented person: never the likeness of a real, living person. A historical or biblical figure is an artistic depiction, not a copy of a known painting or photo.`;

export const FILM_STILL_INSERT_PROMPT = `Create one still frame from a film: an insert shot, a close-up of one object or one pair of hands that matters in the story.

The object and what it means:
{visual_brief}

Film style (follow strictly):
{style_block}

Composition:
{composition_rule}
- One object or one pair of hands, very close, on a real surface in the light of the scene.`;

/**
 * Comic Strip (2026-12-22): cutouts in the ink style of a printed comic book. The theme draws the
 * panels, the halftone dots, the speed lines, the speech bubbles and the captions in code, so a
 * drawing is one figure, one group or one object on a chroma screen, as in the 2D Flyer. The
 * drawings of one carousel tell one story with one lead. The colours and the print of the comic
 * come from the ink set of the style (COMIC_INK_LOOK_BLOCK).
 * The symbol kind uses SLIDE_ART_2D_OBJECT_PROMPT with this style block.
 */
export const COMIC_INK_STYLE_BLOCK = `Comic-book ink drawing in the style of a printed comic: bold, confident black ink outlines with a thick-and-thin line, solid black spot shadows, flat colours with Ben-Day halftone dots in the mid-tones, expressive faces and strong poses that read at a glance, no gradients, no 3D rendering, no glossy highlights, no photographic texture, no floor plane, no cast shadow on the backdrop, no background scene, no panel border, no speech bubbles, no captions, no sound-effect words. Zero text, zero letters, zero numbers, zero watermarks, zero UI frames.`;

export const ART_MEDIUM_COMIC = "comic-book ink";

/** Added after the prompt of each comic drawing, so that all the drawings of a style share one set of inks. */
export const COMIC_INK_LOOK_BLOCK = `

Colours and print of the whole comic (use the same colours and the same inking in every drawing):
{look}`;

/**
 * Whiteboard (2026-12-23): quick sketches in one black marker, as a teacher draws on a board. The
 * template turns the white of a sketch into the board and its black into the ink of the board,
 * so one sketch fits a white board and a black lightboard. A sketch has no colour, because the
 * template draws the second marker (the arrows, the circles, the underlines) in code.
 * The symbol kind uses SLIDE_ART_2D_OBJECT_PROMPT with this style block.
 */
export const MARKER_SKETCH_STYLE_BLOCK = `A quick sketch on a whiteboard, drawn with one black dry-erase marker: simple, confident lines of one even width with round ends, the small wobble of a hand, simple shapes, stick figures with round heads, and a few hatched strokes for shade. Black lines only: no fill colours, no grey tones, no gradients, no 3D rendering, no photographic texture, no cast shadow, no frame, no board edge, no background scene. Zero text, zero letters, zero numbers, zero watermarks, zero UI frames.`;

export const ART_MEDIUM_MARKER = "whiteboard marker";

export const WHITE_GROUND_BACKDROP_RULE = `Draw the whole sketch on a completely flat, plain, pure white (#FFFFFF) ground: no board edge, no frame, no shadow, no texture, no grey tint and no eraser marks.`;

/**
 * Riso Zine (2026-12-22): the theme prints each photo in two inks as a coarse halftone, in code.
 * A halftone keeps only the light and the shadow of a photo, so a dark or a busy photo prints as
 * a blot. The look of a Riso Zine style asks for bright light, a plain background and one clear
 * subject. Revibe Photo has no look, so its photo prompts do not change.
 * Archive (2026-12-22) adds the archive look of its style with this block too, and Scrapbook
 * (2026-12-22) adds the light of its paper.
 */
export const PHOTO_LOOK_BLOCK = `

Light and print of every photo of the style (follow it in each photo):
{look}`;

/**
 * Archive (2026-12-22): old photos from a family album, a yearbook or an archive, not modern
 * photos. The modern look of PHOTO_STYLE_BLOCK ("true-to-life colour, no filters") fights an
 * old print, so the old photos have their own prompts. The archive look of the style
 * (PHOTO_LOOK_BLOCK) gives the print, and the writer starts each brief with the year. The
 * template draws a big label and captions over the lower third of each photo.
 */
export const ARCHIVE_PHOTO_STYLE_BLOCK = `A real photograph from an old family album, a school yearbook or an archive, scanned from the print: the grain, the soft focus, the faded tones and the dust of an old print, and the light of a camera of the period (a studio lamp, a flash or the sun). The clothes, the hair, the objects and the places belong to the year in the brief. Not a modern photo with a filter, not a film still, not an illustration. No frame, no border, no torn edges, no tape, no date stamp. Zero text, zero letters, zero numbers, zero signs, zero logos, zero watermarks.`;

export const ARCHIVE_PHOTO_COMPOSITION_RULE = `- Vertical 4:5 framing. Keep the face or the main subject in the upper half of the frame.
- The lower third shows the chest and the clothes of the person, a table or the ground, with no second face in it, because a big label and captions sit over it.`;

export const ARCHIVE_PORTRAIT_PROMPT = `Create one old photograph for a social carousel slide: a portrait of one person from the chest up, such as a school photo or a studio portrait of the period.

Person, age and year for this slide:
{visual_brief}

Photo style (follow strictly):
{style_block}

Composition:
{composition_rule}
- One person who looks into the camera or just past it, in front of a plain or mottled studio backdrop or a simple wall.
- An invented person: never the likeness of a real, living person. A historical figure is an artistic depiction, not a copy of a known photo.`;

export const ARCHIVE_SNAPSHOT_PROMPT = `Create one old photograph for a social carousel slide: a snapshot of one moment, with one or two people in a real place of the period.

Moment, people and year for this slide:
{visual_brief}

Photo style (follow strictly):
{style_block}

Composition:
{composition_rule}
- One clear moment that reads in under one second, as a friend or a relative took it, not a professional.
- Invented people: never the likeness of a real, living person.`;

export const ARCHIVE_OBJECT_PROMPT = `Create one old photograph for a social carousel slide: one object of the period that stands for the point of the slide.

Object, meaning and year for this slide:
{visual_brief}

Photo style (follow strictly):
{style_block}

Composition:
{composition_rule}
- One object on a real surface of the period (a kitchen table, a desk, a shelf), in plain light, with room around it.`;
