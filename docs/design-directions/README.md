# Design directions

A design direction is a theme. The app calls it a "Theme". Each direction is a compiler in
`src/directions/` that makes styles for a brand. Each style follows `TEMPLATE-CONTRACT.md`.

`mockups.html` in this folder shows a cover and one inner slide for each new direction. Open it
in a browser from this folder. The art in the mockups comes from the Revibe sample slides, so
the real art will look different. The mockups load Google Fonts, but a real template must use
local font files (rule 6 of the contract).

The God Protocol styles are the styles of one brand. They are not directions, and this list
does not include them.

## Live directions

| Direction | Code | Note |
|---|---|---|
| Revibe | `src/directions/revibe.ts` | Bright flyer slides with 3D, 2D, photo or shape art. The new directions must reach this level. |
| Editorial Paper | `src/directions/editorialPaper.ts` | Text only. |
| Dark Editorial | `src/directions/darkEditorial.ts` | Text only. |
| Quote Cards | `src/directions/quoteCards.ts` | Text only. |
| Cinematic | `src/directions/cinematic.ts` | Film stills between black bars, with subtitles. Built from the list below. |

## New directions

Cinematic is built. The order of the other five is not decided.

| # | Direction | Art | New slide type | Credits | Status |
|---|---|---|---|---|---|
| 1 | Riso Zine | AI photos as a two-ink halftone | none | premium | Mockup |
| 2 | Scrapbook | 3D cutouts or AI photos as taped prints | Notes page | premium | Mockup |
| 3 | Comic Strip | 2D art in a comic ink style | Three panels | premium | Mockup |
| 4 | Whiteboard Lesson | Marker sketches and simple charts | Steps on the board | premium | Mockup |
| 5 | Cinematic | AI film stills (`film_still` art mode) | Scenes of one story | premium | Live |
| 6 | Swiss Design | Shapes and charts drawn by code | Chart | standard | Mockup |

### 1. Riso Zine

- **Look:** two bright inks print over each other on off-white paper. Where the inks cross, a
  third colour shows. The photos become a halftone. Condensed capitals and mono labels.
- **Art:** the `photo` art mode. CSS turns each photo into the two inks.
- **New work:** the brand picks two inks, not a palette of grounds. The contrast check must
  test each ink on the paper.
- **Fonts to add:** Anton (OFL), Space Mono (OFL).

### 2. Scrapbook

- **Look:** kraft paper, torn white paper strips, tape, printed photos and hand notes. A marker
  circle points at a key word.
- **Art:** the `3d_object` or `photo` art mode, shown as a taped print.
- **New work:** a "notes page" slide type on lined paper.
- **Fonts to add:** Caveat (OFL), Special Elite (Apache 2.0). Archivo Black is already in
  `templates/_fonts/`.

### 3. Comic Strip

- **Look:** thick black ink lines, halftone dots, caption boxes, speech bubbles, bursts and
  speed lines.
- **Art:** 2D art with a new comic ink style. The style is a prompt in
  `src/behaviour/prompts/visuals.ts`.
- **New work:** a "three panels" slide type. Each panel has a caption and a speech bubble, and
  the three panels show one change in three steps.
- **Fonts to add:** Bangers (OFL). The body text can use a font that is already in
  `templates/_fonts/`.

### 4. Whiteboard Lesson

- **Look:** a white board with a metal rim, marker writing, red underlines, arrows, circled
  numbers and a sticky note.
- **Art:** marker sketches from the image model, or simple charts drawn by code.
- **New work:** a "steps on the board" slide type with circled numbers and arrows.
- **Fonts to add:** Permanent Marker (Apache 2.0), Caveat (OFL).

### 5. Cinematic

Status: live. The sample slides are in `public/themes/cinematic/cinematic/`.

- **Look:** each slide is a film still between two black bars. A subtitle tells the story, and
  a serif title sits in the lower bar. Scene numbers, film grain and a soft vignette.
- **Art:** the `film_still` art mode. The image model makes square stills, so that each crop
  works: the wide frame, the full slide, the split screen and the film strip. A still costs the
  same as a photo.
- **Film looks:** Golden Hour, Teal & Amber, Noir, Neon Night and Cold Morning. A look sets the
  colour grade of every still (`visuals.look` in the schema) and the colours of the bars. The
  brand's own two colours change only the subtitles and the accent.
- **One story:** the writer names the lead in the same words in each brief, so that the stills
  show one person. Each brief starts with a shot kind: `scene` (a wide shot), `portrait` (a
  close-up) or `symbol` (an insert shot of one object).
- **Slide types (8):** opening shot, film strip (a list cover), scene, close-up with dialogue,
  split screen, three takes, title card and end credits.
- **Fonts:** DM Serif Display, Cinzel or EB Garamond for the titles, and Inter for the
  subtitles. All are OFL and are in `templates/_fonts/`.

### 6. Swiss Design

- **Look:** a strict six-column grid, flush-left sans type, black and white with one red. Big
  plain shapes and small text in columns.
- **Art:** shapes and charts drawn by code, so the direction needs no image model.
- **New work:** a "chart" slide type. The writer gives the numbers, and code draws the bars,
  because a template cannot run a script. `src/templates/shapes.ts` draws the Revibe Shapes art
  in the same way.
- **Fonts to add:** Inter (OFL), or Geist, which is already in `templates/_fonts/`.
