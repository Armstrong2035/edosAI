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
| Archive | `src/directions/archive.ts` | Old photos from an album, each with a big label and captions in pills. Built from the list below. |
| Scrapbook | `src/directions/scrapbook.ts` | Taped photos, titles on torn paper strips and hand-written notes on a sheet of paper. Built from the list below. |
| Whiteboard | `src/directions/whiteboard.ts` | Titles in marker, AI marker sketches, charts drawn in code and sticky notes on a board. Built from the list below. |
| Swiss Design | `src/directions/swiss.ts` | A strict grid, big flush-left type, one colour, and bar charts that code draws from the numbers of the talk. Built from the list below. |

## New directions

All the directions on the list are built: Cinematic, Comic Strip, Riso Zine, Archive, Scrapbook,
Whiteboard and Swiss Design.
Archive was not in the first plan. It comes from reference slides of a carousel about a life at
every age. A theme names a design, not a kind of content. Thus the theme has the name Archive,
and the story year by year is the Timeline format (`archetypes/starters.json`).

| # | Direction | Art | New slide type | Credits | Status |
|---|---|---|---|---|---|
| 1 | Riso Zine | AI photos as a two-ink halftone (`photo` art mode) | Contact sheet, statement page | premium | Live |
| 2 | Scrapbook | AI photos as taped prints (`photo` art mode) | Notes page, checklist | premium | Live |
| 3 | Comic Strip | Comic ink cutouts (`comic_ink` art mode) | Three panels | premium | Live |
| 4 | Whiteboard | AI marker sketches (`marker_sketch` art mode) and charts drawn in code | Steps on the board, chart, T-chart | premium | Live |
| 5 | Cinematic | AI film stills (`film_still` art mode) | Scenes of one story | premium | Live |
| 6 | Swiss Design | Shapes and bar charts drawn by code (`chart` art mode) | Chart, stat | standard | Live |
| 7 | Archive | AI old photos (`archive_photo` art mode) | Photo with captions, two photos | premium | Live |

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

Status: live. The sample slides are in `public/themes/scrapbook/scrapbook/`.

- **Look:** a sheet of paper with grain, printed photos with washi tape, titles on strips of torn
  paper, hand-written notes with arrows, typed notes on lined paper, a sticky note with ticks, a
  rubber stamp with the slide number and a label from a label maker.
- **Art:** the `photo` art mode, shown as a taped print. The paper of the style gives the light
  of the photos (`visuals.look`). The plan also named 3D cutouts. A sticker edition with the 3D
  cutouts can come later.
- **Papers:** Kraft, Black Album, Grid Paper, Blush and Navy Card. A paper sets the ink of the
  hand notes and the colour of the strips.
- **Colours:** the first colour of the brand is the marker: the circles, the arrows, the ticks,
  the stamp and the label. It must reach 3:1 on the paper, because it draws only lines and big
  text. The second colour is the tape and the sticky note, with black or white text.
- **Strips:** each line of a title gets its own strip with torn edges. The strip is the
  background of an inline span (`box-decoration-break: clone`). A tall face, such as Anton,
  gets a larger line height and a smaller size, so each box keeps its height with every font.
- **Turned boxes:** auto-fit measures the text with `getBoundingClientRect`, which includes the
  turn of a box. Each turned box gets more height: its width times the sine of the turn.
- **Lined paper:** the lines are the background of the text box, in em, so they stay under the
  text when auto-fit shrinks it.
- **Slide types (8):** cover, collage (a list cover with a pile of taped photos), taped photo,
  notes page, quote on an index card, checklist, statement and back cover.
- **Fonts:** Archivo Black, Anton or DM Serif Display for the strips, Caveat for the hand notes and
  Special Elite for the typed notes. All are in `templates/_fonts/`.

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

### 4. Whiteboard

Status: live. The sample slides are in `public/themes/whiteboard/whiteboard/`. The plan named it
Whiteboard Lesson. A theme names a design, not a kind of content, so it has the name Whiteboard.

- **Look:** a board in a classroom: titles in marker with an underline, notes in a second marker,
  arrows, circled numbers, a circled claim and sticky notes.
- **Art:** the `marker_sketch` art mode. The image model draws a quick sketch with one black
  marker on a white ground. The template turns the white into the board and the black into the
  ink of the board with CSS blend modes, so one sketch fits a white board and a black
  lightboard. A sketch is a cutout at the cutout quality, so a carousel costs the same as the 3D
  Flyer.
- **Charts in code:** a chart with a line that climbs and a line that stays flat, and a T-chart
  with two columns. The writer gives the labels only, never numbers.
- **Boards:** White Board, Grid Board, Glass Board, Flip Chart and Lightboard. A board sets the
  ink of the writing and of the sketches. On the Lightboard, the marker glows.
- **Colours:** the first colour of the brand is the second marker: the underlines, the circles,
  the arrows and the notes. It must reach 3:1 on the board, because it draws only lines and big
  text. The second colour is the sticky note, with black or white text.
- **Fonts:** Permanent Marker + Caveat, Kalam in two weights, or Gochi Hand + Patrick Hand. A
  hand that is wider than Caveat gets a smaller size, so that a line holds the same words with
  each pairing.
- **Slide types (8):** cover, sketch, steps (circled numbers with arrows), chart, versus (a
  T-chart), quote, statement (a circled claim) and back cover.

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

Status: live. The sample slides are in `public/themes/swiss/swiss/`.

- **Look:** a poster on a strict grid of six columns: big flush-left sans type, small text in
  columns, rules, and plain shapes in the ink and one colour. A row of facts runs along the top
  of each slide: the handle, the label of the slide and its number.
- **Art:** the `chart` art mode. The writer gives the numbers of a bar chart in the brief of the
  image slot, such as "Mon = 1,000 | Tue = 720". Code draws the bars as an SVG on the same six
  columns, because a template cannot run a script (`src/templates/chart.ts`). The SVG carries
  its own Inter, because an image cannot use the fonts of the page. The theme needs no image
  model, so a carousel costs no credits.
- **Honest numbers:** the run refuses chart data that code cannot draw honestly: fewer than 2 or
  more than 6 bars, a value below zero, or bars with different units, such as "4 h" against
  "20 min". The model then tries again. The chart slot and the figure of a stat have the
  `figures` flag, so the additions check marks each number that is not in the input text.
- **Colours:** Paper and Red, Black and Red, Paper and Blue, and Yellow and Black. The first
  colour of the brand is the ground, with black or white type. The second colour is the one
  colour. It must reach 3:1 on the ground, because it colours only shapes, bars and big type.
  The back cover is in the one colour.
- **Fonts:** Inter Bold, Inter Black, or Archivo Black for the big type, always over Inter, so
  that the small type matches the chart. A wider face gets a smaller size, so that a line holds
  the same words with each pairing.
- **Cover photo:** an optional photo of the speaker fills the big circle of the cover in black
  and white, printed into the one colour.
- **Slide types (8):** cover (a big circle), point (with the big number of the slide), stat,
  chart, steps, versus (the right column on a black block), quote and back cover.

### 7. Archive

Status: live. The sample slides are in `public/themes/archive/archive/`.

- **Look:** each slide is an old photo from a family album, a yearbook or an archive. A big label
  in a heavy face names the slide, such as "1998", "Age 18" or "Step 2". Under it, white pills
  hold two short captions, one pill for each line, and a line in italics with a soft shadow says
  what the slide means. A soft shade at the foot of the photo and film grain. The dark cards
  have specks of dust and a thin rule with a dot.
- **Art:** the `archive_photo` art mode. The image model makes an old print from a family album,
  a yearbook or an archive. The modern photo prompt asks for true colour and no filters, so old
  photos have their own prompts. Each brief starts with the year. A photo costs the same as a
  Revibe photo.
- **Archive looks:** Yearbook (black and white), Faded Colour, Sepia, Disposable Flash and
  Through the Years, where each photo has the print of its year. A look sets the print of every
  photo (`visuals.look` in the schema) and the colours of the labels and the pills. A CSS filter
  gives the print of the look to a photo that a person uploads, such as black and white.
- **Colours:** the first colour of the brand is the label. Edos makes it lighter when it does not
  read over a shaded photo. The second colour is the caption pills, with black or white text.
- **Design, not content:** the theme writes in the voice of the captions of an old album, but
  it does not tell a story. The format of a run gives the shape of the writing. The Timeline
  format tells a story year by year, and then the labels give the ages or the years. Any other
  theme can use the Timeline format too.
- **People:** when two or more photos show one person at different times, the writer describes
  the person in the same words in each brief (skin tone, face and hair colour) and gives the age
  in that year. `src/directions/photoBrief.ts` holds the photo rules. The AI photos show
  invented people. To show a real person, a person uploads their own photos in the slide editor.
- **The stack:** the label, the captions and the line in italics sit in one stack at the foot of
  the photo. Each box has a maximum height in place of a height, so that the label moves up when
  a caption needs two lines. Auto-fit still shrinks the text that passes the maximum.
- **Slide types (8):** cover, album (a list cover with a pile of old prints), captioned photo,
  two photos, quote, statement, three steps and back cover.
- **Fonts:** Inter Black, Archivo Black or DM Serif Display for the labels, and Inter for the
  captions. All are in `templates/_fonts/`.
