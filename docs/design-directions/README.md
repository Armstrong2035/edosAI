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
| Comic Strip | `src/directions/comicStrip.ts` | Comic pages with panels, captions, speech bubbles and comic ink drawings. Built from the list below. |
| Riso Zine | `src/directions/risoZine.ts` | Zine pages in two inks, with AI photos printed as a two-ink halftone. Built from the list below. |

## New directions

Cinematic, Comic Strip and Riso Zine are built. The order of the other three is not decided.

| # | Direction | Art | New slide type | Credits | Status |
|---|---|---|---|---|---|
| 1 | Riso Zine | AI photos as a two-ink halftone (`photo` art mode) | Contact sheet, statement page | premium | Live |
| 2 | Scrapbook | 3D cutouts or AI photos as taped prints | Notes page | premium | Mockup |
| 3 | Comic Strip | Comic ink cutouts (`comic_ink` art mode) | Three panels | premium | Live |
| 4 | Whiteboard Lesson | Marker sketches and simple charts | Steps on the board | premium | Mockup |
| 5 | Cinematic | AI film stills (`film_still` art mode) | Scenes of one story | premium | Live |
| 6 | Swiss Design | Shapes and charts drawn by code | Chart | standard | Mockup |

### 1. Riso Zine

Status: live. The sample slides are in `public/themes/riso_zine/riso_zine/`.

- **Look:** two bright inks print over each other on off-white paper. Where the inks cross, they
  multiply, so a third colour shows. Each title prints a second time in the spot ink, a few
  pixels off, as on a real print. Paper grain, dashed cut lines and a registration mark.
- **Art:** the `photo` art mode. The template prints each photo as a two-ink halftone in CSS:
  each ink gets a grey copy of the photo under a screen of dots, and a high contrast turns the
  two into dots of ink. The key ink prints the shadows, and the spot ink prints the mid-tones
  and a pale tint. The look of the style (`visuals.look`) asks the image model for bright,
  plain photos, because a dark or a busy photo prints as a blot. A carousel costs the same as
  Revibe Photo.
- **Ink pairs:** Blue + Fluorescent Pink, Teal + Orange, Federal Blue + Yellow, Black + Bright
  Red and Purple + Mint. The first colour is the key ink. It prints all the text, so Edos
  darkens it until it reads on the paper. The second colour is the spot ink. It never carries
  text alone, so it can be any colour.
- **Slide types (7):** cover, contact sheet (a list cover), photo page, pull quote, three steps,
  statement page and back cover with a cut-out coupon.
- **Fonts:** Anton, Archivo Black or DM Serif Display for the titles, and Space Mono for the
  notes. All are in `templates/_fonts/`.

### 2. Scrapbook

- **Look:** kraft paper, torn white paper strips, tape, printed photos and hand notes. A marker
  circle points at a key word.
- **Art:** the `3d_object` or `photo` art mode, shown as a taped print.
- **New work:** a "notes page" slide type on lined paper.
- **Fonts to add:** Caveat (OFL), Special Elite (Apache 2.0). Archivo Black is already in
  `templates/_fonts/`.

### 3. Comic Strip

Status: live. The sample slides are in `public/themes/comic_strip/comic_strip/`.

- **Look:** each slide is a comic page: thick ink panels on a page of halftone dots, caption
  boxes, speech bubbles, bursts and speed lines. Big white titles have an ink outline.
- **Art:** the `comic_ink` art mode. The image model draws a cutout in comic ink on a chroma
  screen, as for the 2D Flyer, and the drawing stands in a panel. The template draws the panels,
  the dots, the bubbles and the bursts in code, so the text never sits on a busy picture. A
  drawing costs the same as a 3D or a 2D picture.
- **Ink sets:** Sunday Funnies, Pop Art, Noir Ink, Manga and Retro Newsprint. A set gives the
  colours of the page, the panels, the captions and the bursts, and the colours of every
  drawing (`visuals.look` in the schema). The brand's own two colours change the page and the
  bursts.
- **One story:** the writer names the lead in the same words in each brief, as in Cinematic.
  `src/directions/story.ts` holds this rule for both themes.
- **Slide types (7):** cover, panel grid (a list cover), panel with a caption and a speech
  bubble, big speech bubble, three panels, sound effect and last page.
- **Fonts:** Bangers, Luckiest Guy or Archivo Black for the titles, and Comic Neue for the
  lettering. All are in `templates/_fonts/`.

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
