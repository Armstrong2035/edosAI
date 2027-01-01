# Carousel Generator

Paste one block of text, get multiple carousel image sets across pre-built design templates.

The core principle is that **design is fixed and hardcoded**. Templates are HTML/CSS files in
this repo, added by developers. The LLM only ever produces content that drops into named slots —
it never produces layout, spacing, or type choices. That is what makes the output trustworthy
without a human reviewing every image.

```
input text + templates + variant count
        │
        ▼  for each (template × variant) — one queue job
        │
        ├─▶ content call (text + slot schema + slide-count bounds) → JSON
        ├─▶ inject into template HTML (server-side string replace)
        ├─▶ Playwright renders each slide
        │     1. load HTML with injected content
        │     2. in-page auto-fit: shrink font-size until content fits, down to a floor
        │     3. DOM overflow check (content height vs box height)
        │     4. screenshot at the template's fixed dimensions
        ├─▶ still overflowing past the floor → rewrite that slot once, re-render
        │     └─ still overflowing → mark failed_validation, keep the rest of the batch
        ├─▶ (sampled) vision check for orphans, crowding, imbalance
        └─▶ zip the PNGs → variant deliverable
```

---

## Quick start

```bash
npm install
npx playwright install chromium     # once
cp .env.example .env                # optional — runs without it

npm start                           # the app on http://localhost:3000/app
npm run site                        # the landing page on http://localhost:3001 (optional)
```

With no `DEEPSEEK_API_KEY` the app runs in **mock mode**: content is derived from your input
text locally, so render / auto-fit / overflow / retry / zip are all exercisable offline. Add a
key to `.env` and it switches to DeepSeek automatically — nothing else changes.

Sign in with email and password (or Google when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
are set in `.env`). Each account gets its own workspace. To move pre-existing data and the
built-in repo templates into your account after signing up, run `npm run claim`.

### Without the dashboard

```bash
npm run generate -- --text "your source text here" --variants 3
npm run generate -- --file notes.md --templates bold-quote-v1,dark-gradient-v1
npm run generate -- --list          # the templates and the archetype keys
npm run generate -- --file notes.md --templates god-protocol-editorial-v1 --archetype quote_spotlight
npm run new-template -- --image design.png --slug my-brand-v1
npm run preview -- my-brand-v1      # check box placement, no LLM call
npm run check                       # check every template against the contract
npm run verify                      # prove the validation layers still fire
npm test                            # check the rules of src/behaviour/ and of the tools
npm run eval -- --drafts            # score the arc finder against the reference arcs (calls DeepSeek)
npm run eval:review                 # check the reference arcs in evals/ and write their review pages
npm run study -- --queries "faith"  # scan TikTok, Instagram & YouTube carousels and write a study
npm run research -- --handles "instagram:@cci_global" --find "sermon recaps"  # find the carousels of an account that match a request
npm run import-html -- <folder> <slug>   # import designed HTML slides as a typed template
npm run match -- <slug>             # compare an imported template with its original design
npm run thumbs                      # re-render template thumbnails and style previews
npm run claim                       # move unowned data and built-in templates into your account
```

---

## Adding a template

A template is a directory under `templates/<slug>/`. There are two kinds, and the registry
picks the kind from the files it finds.

| Kind | Files | Use it when |
|---|---|---|
| `image` | `background.png` + `schema.json` | Your design already exists in Figma, Canva, or Illustrator. |
| `html` | `template.html` + `schema.json` | You want full control of the layout in CSS. |

Both kinds end up as the same HTML before rendering, so auto-fit, the overflow check, the
retry, the zip and the vision pass behave identically. An image template is a generator, not a
second render path.

Templates load from disk at every start, so a new directory needs only a restart. One broken
template logs an error and the others still load.

---

### New style

In the dashboard, a new style always starts on the **New style** screen. Open Design →
Styles, and click "Add a style", or "New style" at the top. Then answer the question "What do
you have to start from?":

| Answer | What you need | What happens |
|---|---|---|
| I don't have a design | Nothing | The theme form makes styles from your details, with colours that pass the WCAG contrast check. |
| I have a design | 1 to 3 images, with or without text | Edos looks for text on the images. See the two cases below. |

When you pick "I have a design", the text on the images decides the next step:

- **The images have text.** Edos rebuilds the design. See the next section.
- **One image has no text.** It is a blank design, such as a background from a designer. Edos
  goes on to the blank design step with that image. You give the style a name, and Edos makes
  a starter style. The box editor opens on it, and you place the text boxes. The address of
  this step is `#/design/new-style/background`.

Two or three images with no text do not make a style. Each image needs at least one text box.
For a blank design, add one image.

The code calls a theme a design direction (`src/directions/`).

The theme form shows a sample carousel of the theme, one for each style that it makes. The
samples come from the real theme code, so they show what the styles will look like. To make
the samples again after a change to the layout of a theme, run this:

```bash
npm run theme-previews
```

The script reads `scripts/fixtures/theme-previews/<theme>/sample.json`: a sample brand and the
copy of each slide, from a talk on audience growth. It compiles the theme with the sample brand
and writes small WebP images to `public/themes/<theme>/<style>/`. A slide with text that does
not fit stops the script. The art of the 3D and 2D styles is in the `art/` folder beside
`sample.json`. To make a missing art file with OpenAI, add `-- --make-art`. Each slide has an
`art_brief` for this, and the script uses the art mode of the style.

Revibe makes two styles: the 3D Flyer and the 2D Flyer. They have the same 8 slide types. The
3D Flyer gets 3D objects or your 3D mascot. The 2D Flyer gets flat 2D
illustrations, with the same cut-out steps.

For now the app shows no brands. A brand stays in the data, because a later workspaces build
brings brands back. Each answer puts the new style into the main brand of the workspace: the
first brand with styles. In a workspace with no brand, a theme makes the brand from the name
that you give it, and a design makes a style with no brand. The address keeps the brand and
the step, for example `#/design/new-style/4/screenshots`.

The screen does not import HTML slides. That stays a terminal tool for the team:
`npm run import-html` and `npm run match`, in "Importing a design" below.

### A template from images of a finished design

Use this when you have images of a design with its text still on them, such as exported
slides from Canva. Edos rebuilds the design as an image template.

1. Open the New style screen, and pick "I have a design".
2. Add one to three images of the same size. For a set, add the cover, a middle slide and the
   last slide.
3. Set what each image is for: every slide, the cover, every slide after the cover, the middle
   slides or the last slide. The images must cover each slide once.
4. Check the blocks of text that Edos found. Each block shows its size, its line count, its
   alignment and its colour. Change a text box name if necessary. Clear "Changes per slide"
   for text that stays the same on every slide, such as a brand name. That text stays in the
   image.
5. Pick the heading font and the body font. Edos cannot read a font from an image.
6. Give the style a name and a short name (the slug), and click "Create the style".

Edos then shows each original image next to a render with sample text in the new boxes. "Make
carousels with it" selects the style on My Carousels. "Adjust in the box editor" opens the box editor
on the new style.

How it works:

- The work runs in the browser, in `public/recreate.js`. It needs no network and no model.
- It finds text as pixels that differ clearly from the background around them, joins them into
  lines, and joins lines of the same size into blocks. It measures the font size from the
  x-height of each line, or from the cap height for text in capitals.
- It removes the text of each slot block. It fills the area with colours from just outside the
  block, so a flat or smoothly shaded background continues through.
- Each slot box gets room to grow in the direction of its text, so longer copy fits before
  auto-fit shrinks it.
- The server writes `background.png`, one `background-<role>.png` for each slide role when
  the images differ, and the originals in `reference/`. A slot for the slides after the cover
  uses `"applies_to": "all_but_first"`.

Limits: text over a photo or a busy texture is harder to find, and the fill can leave a smudge
there. The box editor below moves and resizes the boxes by hand. It shows the main background
only.

### Image templates — from a clean background

**Remove every text layer** from your design and export the frame as a PNG at its true size.
Then use either the editor or the terminal. Both call the same code, so they cannot drift.

#### In the browser (easiest)

```bash
npm start          # then open http://localhost:3000/app#/design/new-style/background
```

1. Upload the export, give it a name and a short name (the slug), and click
   **Upload and add text boxes**. The box editor (`/editor.html?slug=<slug>`) opens on the new style.
2. **Drag the boxes** onto the artwork. Drag a corner to resize. Arrow keys nudge by 1px, and
   Shift with an arrow key nudges by 10px.
3. Switch between **Slide 1 / Middle / Last** to place each role's boxes.
4. Set the font size, colour, alignment and **Notes for Edos** (the `guidance`) on the right.
5. **Preview** draws the three roles with sample copy and flags any overflow.
6. **Save** writes `schema.json` and redraws the thumbnail.

The editor refuses to save a box that falls outside the canvas, and it validates before it
writes, so a rejected save never damages a working template.

#### In the terminal

```bash
npm run new-template -- --image "C:/exports/my-brand.png" --slug my-brand-v1
```

That reads the real pixel size of your image, samples the artwork to pick a text colour that
reads against it, writes a starter `schema.json` with a box for every slot, and copies the
image in. **You write no JSON to get started.**

**Check the placement** before you spend a run on it:

```bash
npm run preview -- my-brand-v1
```

That writes one image per slide role to `storage/_preview/<slug>/`. The `-boxes` version
outlines every box and prints its slot name over it. It makes no LLM call, so it is free and
fast. Move a box in `schema.json`, run it again, look again.

The starter boxes are a guess. To place them exactly, draw a rectangle in Figma where the text
belongs, read `x`, `y`, `w` and `h` from the inspector panel, and paste those four numbers into
the slot's `box`. Delete the rectangles before you export the background image.

```json
"hook": {
  "type": "short_text",
  "soft_char_limit": 58,
  "applies_to": "slide_1_only",
  "box": { "x": 90, "y": 430, "w": 900, "h": 460 },
  "style": {
    "size": 104, "minSize": 52, "weight": 800,
    "color": "#F5F7FB", "align": "left", "valign": "center",
    "lineHeight": 1.04, "letterSpacing": -0.03
  },
  "guidance": "One sharp claim that stops the scroll..."
}
```

`size` is the design size. Auto-fit only ever shrinks from it, down to `minSize`. Text that
still overflows at `minSize` fails validation, exactly as in an HTML template.

**Brand fonts.** Drop the font file in the template directory and declare it. It is embedded in
the render, so nothing is fetched over the network:

```json
"fonts": [{ "family": "Untitled Sans", "file": "UntitledSans-Bold.woff2", "weight": 800 }]
```

Then set `"family": "Untitled Sans"` in any slot style. Without a `family` the render uses a
system sans-serif stack.

The registry rejects a box that falls outside the canvas, a slot with no box, a `minSize`
above `size`, and a missing background image or font file. It checks all of this at startup, not
during a run.

`templates/demo-image-v1/` is a complete worked example.

---

### HTML templates

- **`template.html`** — one self-contained file that renders **one slide**. All design lives here.
- **`schema.json`** — the slot contract handed to the LLM. It describes content, never design.

**If you design with an AI, paste [TEMPLATE-CONTRACT.md](TEMPLATE-CONTRACT.md) into the chat.**
It states the six rules the HTML must follow, so the output drops straight into
`templates/<slug>/` with no edit. Then check it:

```bash
npm run check -- my-brand-v1     # or npm run check for every template
```

The registry already refuses a template whose schema declares a slot the HTML has no
placeholder for. `npm run check` goes further and renders the page to catch the faults that
fail **silently**:

| Fault | Why it matters |
|---|---|
| An auto-fit box with no fixed height | Overflow can never be detected, so bad slides ship |
| A box with more than one child | Auto-fit measures the wrong element |
| A `line-height` in pixels | Text shrinks but the line spacing does not |
| A request to the network | The renderer has no network, so the asset never appears |
| A slot with no auto-fit box | Model-written text with no length protection at all |

The last one is not hypothetical. It caught a real fault in `editorial-serif-v1`, where I had
styled the kicker to clip with an ellipsis. A long kicker would have been truncated silently,
which breaks the promise that no slide needs a human to look at it.

#### The template contract

| Placeholder | Filled by | Notes |
|---|---|---|
| `{{slide_role}}` | system | `first` / `middle` / `last` — goes on `<body data-role>` |
| `{{slide_number}}`, `{{slide_count}}` | system | `auto` slots; the LLM never sees them |
| `{{<slot>}}` | the LLM | one per non-auto slot in `schema.json` |

One HTML file renders every slide in the set. Which blocks appear is pure CSS, driven by the
slide's role:

```css
.block { display: none; }
[data-role="first"]  .block--hook { display: block; }
[data-role="middle"] .block--body { display: block; }
[data-role="last"]   .block--cta  { display: block; }
```

Any text region that should auto-fit is a fixed-height, `overflow: hidden` box marked
`data-autofit`, holding **exactly one child**, with a font-size floor:

```html
<div class="fit" data-autofit data-slot="body" data-fit-min="28"><p>{{body}}</p></div>
```

Two rules make the measurement reliable: the box must have a bounded height, and the template
must use **unitless line-heights** so line spacing scales with the font-size on its own.

`applies_to` in the schema stops the model putting a hook on slide 4. A slot that does not apply
to a slide is injected as an empty string, and its block is hidden anyway.

---

### Slot guidance — how you control the writing

`soft_char_limit` says how *long* a slot should be. `guidance` says what *job* the text does.
A hook and a caption are both short text, and they are not the same writing.

```json
"hook": {
  "type": "short_text",
  "soft_char_limit": 60,
  "applies_to": "slide_1_only",
  "guidance": "This slide carries the whole set. Make one flat, confident claim that a reader could disagree with. Name the cost or the thing that breaks. No question, no colon. Six to ten words."
}
```

The text reaches the model in the prompt, so **voice is a property of the template**. The three
shipped HTML templates deliberately sound different from each other for the same input:

| Template | Hook it produced |
|---|---|
| Bold Quote | `Your design review doesn't scale.` |
| Dark Gradient | `No visual choices. Just content.` |
| Editorial Serif | `Consistency is not a review problem, but a system one.` |

Tune it the same way each time: edit `guidance`, re-run one template with one variant, compare.

```bash
npm run generate -- --file notes.md --templates my-brand-v1 --variants 2
```

Be specific about what you do **not** want. A vague `guidance` produces a vague slot — an early
version of the Editorial CTA said "a short instruction or a final thought", and the model
answered with a fact instead of a call to action.

---

## Importing a design

Edos can import a slide set that was designed as HTML, for example in Claude Design. The
import reads the design. It does not redraw it, so nothing is placed by hand or copied by eye.
The God Protocol editorial set (`templates/god-protocol-editorial-v1`) was made this way.

### 1. The mapping file

Put the exported `.dc.html` files in one folder. Then write `slots.map.json` in the same
folder. It tells the import which element becomes which slot, and which slide type each
file is. An element is named by its exact text:

```json
{
  "name": "The God Protocol — Editorial",
  "min_slides": 3,
  "max_slides": 10,
  "slide_number_pad": 2,
  "fonts": [{ "family": "Cinzel", "file": "../_fonts/cinzel-latin-600-normal.woff2", "weight": 600 }],
  "slides": [
    {
      "file": "02-Verse.dc.html",
      "type": "scripture",
      "reference": "reference/02-Verse.png",
      "slots": {
        "label": "SCRIPTURE",
        "verse": { "text": "“The first man Adam was made a living soul; …”", "kind": "paragraph" },
        "reference": "1 CORINTHIANS 15:45 · KJV"
      },
      "auto": { "02 / 08": "{{slide_number}} / {{slide_count}}" }
    }
  ]
}
```

- Exactly one element must have the text of each slot. The import stops if none or two match.
  Use `{ "selector": "..." }` when text cannot name the element.
- Text that no slot names stays fixed design, for example a wordmark or a handle.
- `auto` replaces exact text with system placeholders, such as the slide counter.
- Font paths are relative to `templates/<slug>/`. Shared fonts are in `templates/_fonts/`.
- `reference` is the image of the slide, rendered from the design with the correct fonts.
  The match test compares with it.

The mapping for the editorial set is `design-sources/god-protocol/editorial/slots.map.json`.

### 2. The import

```bash
npm run import-html -- design-sources/god-protocol/editorial god-protocol-editorial-v1
```

The import:

1. removes the editor code: `<x-dc>`, `<helmet>`, the Google Fonts link, `support.js` and
   the `data-dc-script` block;
2. loads each slide in Playwright with the embedded fonts, and measures each mapped element:
   box, font size, line height, letter spacing, colour and font;
3. wraps each element in an auto-fit box of the measured height, and puts `{{slot}}` in place
   of the words. Every other inline style stays exactly as exported;
4. writes `templates/<slug>/`: `template.html` (one layout per slide type), `schema.json`,
   and `fixtures/` with the original words, the reference images and the measurements.

The `guidance` values in `schema.json` start as `TODO(Bezalel)`. Write them before the first
real run. A new import keeps any guidance that is not a TODO. Do not edit `template.html` by
hand. Change the design or the mapping, then import again.

To try a mapping without a change to `templates/`, import some types to another folder:

```bash
npm run import-html -- <folder> <slug> --only cover,scripture --out storage/_import-trial
```

### 3. The match test

```bash
npm run match -- god-protocol-editorial-v1
npm run match -- god-protocol-editorial-v1 --type scripture
```

The match test renders each slide type with the original words, and compares the render with
the reference image. It reports an SSIM score (structural similarity, 1 means identical) for
the whole slide and for each slot box. It writes a render, a heat map and a side-by-side
image to `storage/_match/<slug>/`.

A type fails when the whole slide is below `match.threshold` (0.97), when a slot box is below
`match.slotThreshold` (0.95), or when auto-fit shrank the original words. Both thresholds are
in `src/app.config.ts`. The command exits with code 1 on a failure.

Current scores for the editorial set:

| Type | Slide SSIM | Lowest slot |
|---|---|---|
| cover | 0.9965 | series 0.9690 |
| scripture | 0.9993 | reference 0.9959 |
| point | 0.9992 | support 0.9960 |
| teaching | 0.9993 | body_2 0.9964 |
| myth_truth | 0.9987 | truth 0.9907 |
| quote | 0.9989 | attribution 0.9947 |
| reflection | 0.9990 | scripture 0.9966 |
| close | 0.9963 | footer 0.9678 |

### 4. The font guard

A missing font does not cause an error in a browser. The text silently renders in a fallback
font. The font guard finds this:

- `npm run check` loads each face that `schema.json` declares, and requires
  `document.fonts.check()` to be true for it.
- It reads the computed font of each auto-fit box. The first family in the stack must be
  loaded. An italic that the browser synthesizes from an upright face also fails.
- A system font that is not installed is a warning, because it depends on the machine.
- The renderer refuses a slide when a declared font did not load, so a run cannot ship one.

The message names the template, the slot and the font:

```
error  cover/headline: font guard: typed-test-v1, slot "cover/headline": "Cinzel" (700 normal) — the font is declared in schema.json, but no face was embedded (font file missing?)
```

---

## Narrative archetypes

An archetype tells the model how to tell the story. The app calls an archetype a format.
Archetypes are shared: every style can use every archetype. The style gives the look and the slide types, and the archetype gives
the narrative.

An archetype has these fields:

- **Name** and **description**. The run form shows them. The model does not see the
  description.
- **Instruction**. The model gets this text in the prompt. Describe the job of each part, for
  example "a slide that gives the strongest line". Each style maps the job to its own slide types.
- **Slide range**, optional. A run uses the part of this range that is inside the style's
  range.
- **Locked order**, optional. A list of slide types with a repeat range for each. Validation
  rejects a reply that does not follow the order. Only a style with each of those slide types
  can use a locked archetype.

The archetypes live in the `archetypes` table of the database. The default archetypes are the
starters in `archetypes/starters.json`:

- Myth buster, Quote card, Full set and Timeline. They have no locked order, so every style
  can use them. Timeline tells a story in order of time, such as a life at every age.
- Quote spotlight. It locks an order of the editorial slide types, such as `quote` and
  `reflection`. Only a style with those types can use it.

The server adds each starter to the database once. The `archetype_seeds` table records the
starters that the database got. Thus a deleted starter does not come back, and a starter that
a later version adds reaches an old database at the next start.

### Editing formats in the dashboard

1. Open Design, then the Formats tab.
2. Select a format, or click "New format".
3. Change the name, the description, the instructions for Edos, the slide range or the locked
   order ("Lock the order of slide types").
4. Click "Save".

The summary shows the slide range and which styles can use the format. The server checks
each save. It refuses a format that no style can use.

The key of a new format comes from its name, for example `short_story`. A new name does not
change the key, so past runs keep their link to the format. A deleted format does not change
past runs. They show it as "(deleted)".

### Picking a format

For a single text, click "Options" under the text on My Carousels. The "Format" list
shows every format. A format that the selected style cannot use is disabled. The default is
"Let Edos pick". For a talk, the list is not in "Options", because each idea gets its own
format in the "Format" menu of the review. In the
terminal, use `--archetype <key>`. It applies to every selected template, and the run does not
start when a template cannot use the format. `npm run generate -- --list` shows the keys.

## The dashboard

The dashboard has three sections in the top bar, and a "New carousel" button:

- **New carousel** (`#/create`). The button opens Create from every screen. Create has one
  box: paste a transcript, a YouTube link or a short text, then pick the styles. The example
  buttons show only until you make your first carousel. On a screen narrower than 1,100
  pixels, the button shows only its "+".
- **My Carousels** (`#/carousels`). The first screen after sign-in. It has two views:
  - **List.** Each transcript and each single-text run, newest first. The row of a
    transcript shows the covers of its carousels and a count for each place on the board,
    for example "5 ready · 1 failed". Filter by state (to review, in progress, done or failed).
  - **Board.** Four columns: To review, Making, Ready to post and Posted. Each carousel card
    shows its talk as a label in the colour of the talk. A click on the label shows only the
    cards of that talk. The chip above the columns removes the filter. Each column shows its
    5 newest cards, and "Show more" shows 10 more. On a screen narrower than 1,024 pixels,
    the board shows one column at a time, with tabs.

  The page of a carousel links back to its talk, with the number of its idea. A
  count on the tab shows how many ideas wait for review. The old `#/library` link opens this
  page. A YouTube link from the landing page opens Create.
- **Design.** Your details and your styles, and the formats. "New style" adds a style from a
  theme, from your existing slides, or from a background image.
- **Research.** Track TikTok, Instagram and YouTube creators, or search keywords and
  hashtags. Edos ranks the carousels that do better than the usual posts of their creator. It
  studies the top posts and writes a report. One click saves a suggested format, and another
  loads the slides of a top post into the New style screen. The report also gives the writing
  style of the top posts. "Save as my writing rules" makes it your extra writing rules. The code calls this
  section Intelligence (`src/intel/`). Research is locked by default, because each scan uses
  Apify credits. Set `ENABLE_RESEARCH=1` on the server to open it.

The research bot is a terminal command for the team: `npm run research`. It reads the posts of
some accounts in a time range (12 months by default) and finds the carousels that match a
request in plain words, for example "sermon recaps". For each carousel, `match_post` reads the
first three slides and the caption. `MATCH_POST_VISION` picks the model that reads the slides:
`deepseek` (the default, `DEEPSEEK_VISION_MODEL`) or `openai` (`VISION_MODEL`). With no key for
that model, it reads only the caption. The
report lists the sure matches with a link to each post, and a "Check by hand" list for the
posts that the model was not sure of. It needs `APIFY_TOKEN`, and Apify charges for each post
that it reads, so `--max` sets the most posts for each account. The report and `results.json`
go to `storage/intel/finds/<time>/`. `npm run research -- --help` shows all the options.

The owner workspace sees the status chips in the top bar. They show the live services:
writing, 3D images and the design check. When Research is open, a chip also shows the
research service. For the owner, the gear button at the right of the top bar shows the same
services, the keys that turn them on, and the number of carousels that Edos makes at once.
`npm run claim` makes a workspace the owner. Other users see no chips. When the writing
service is off, they see a note under the top bar, because their slides get sample text.

For each user, the gear button sets the appearance: light, dark or the system setting.

A new workspace has no styles. Its My Carousels page shows two steps in place of the form: make
the first style from a theme, then paste a talk.

### Brands

A brand holds its styles. A style is in a brand when its `schema.json` names the brand as
`group`. The template files stay the one record of which style is in which brand. The `brands`
table keeps the details that a template does not keep: the handle, the website, the brief, the
colours, the logo, the mascot sheet and the choices of the last theme.

For now the app shows no brands. A later workspaces build brings them back, so the data and the
API keep them. Until then, the app shows the details of one brand, the main brand: the brand
in view, else the first brand with styles, else the first brand. Every place that lists styles
shows all the styles of the workspace, with no brand names. A style name drops the name of its
brand, so "The God Protocol — Revibe 3D" shows as "Revibe 3D".

- **Design → Styles** shows your details first: the name, the handle, the palette, the type,
  the mascot sheet, the photos and the writing tone. "Edit details" changes them. All the
  styles of the workspace follow. The screen has no "New brand", no "Delete brand" and no way
  to move a style to another brand. In a workspace with more than one brand, "Edit details"
  changes only the main brand. The styles of the other brands keep the details of their own
  brand.
- **Add a style** opens the New style screen for the main brand. A theme gets its details.
- **Edit layout** on an image style opens the box editor on that style.
- **My Carousels** shows every style as a picture. One run can use styles from more than one
  brand.
- A rename writes the new name into the `schema.json` of each style of the brand. A delete
  takes the `group` out of each style. The styles stay.
- A style group with no brand record gets one when the server starts, for example the group of
  a template folder from another install.
- **Fixed text** comes from the brand. A style can show the link, the footer or the series name
  of its brand, for example `{brand.handle|Link in bio}` (the `fixed` field in
  `schema.json`, see `TEMPLATE-CONTRACT.md`). Edos does not write that text. A run keeps the
  text with each slide, so a later change of the brand does not change a finished carousel. A
  brand with no handle shows the text after `|`.
- **Writing style.** Your details have extra writing rules: a short list of rules and word
  counts. Edos writes the slides of the brand in this style. "Save as my writing rules" on a
  Research report fills them, and the details show the report that they started from. You can
  change the text and click "Save extra rules". An empty text removes the rules.

### The writing style of a report

Each Research report looks for the writing style of its top posts: how the first slide stops
the scroll, how the story moves, how the slides are worded, and how the last slide ends.

- Edos keeps a rule only when the posts of two or more creators show it. Each rule shows its
  number of posts and creators.
- Edos removes a rule that copies six or more words in a row from a post. A rule describes a
  pattern. It does not repeat the words of a creator.
- The word counts come only from the posts whose slide images Edos read. A report that read
  no slides has rules but no counts.
- A report with fewer than 3 top posts, or with posts from only one creator, gets no writing
  style. The report says why.

## From a transcript to carousels

The main input is a transcript. Edos finds the ideas in it, and you review each idea before
Edos makes its carousels. Edos makes nothing until you approve an idea.

An idea is one complete story or teaching with a main point. It has the size of one carousel:
usually 2 to 6 minutes of speech. The model first maps the transcript into sections, and then
it finds the ideas. An idea can have context: earlier parts that set it up.

The code calls an idea of this kind an arc (`kind: "arc"`). Transcripts from before the arcs
keep their older ideas (`kind: "idea"`). You can still read, edit and approve them. Edos does
not change them into arcs. The app calls both kinds an idea.

### 1. Paste the text

1. Click "New carousel" in the top bar.
2. Paste the text, or paste a YouTube link. Edos gets the transcript of a pasted link and puts
   it in the field.
3. Read the line under the text. A text of 1,500 characters or more is a talk, so Edos finds
   the ideas in it. A shorter text makes one run. The button on that line changes the choice.
4. Under the text, tick the pictures of the styles. Each approved idea
   makes one carousel for each style and each version.
5. Optional: click "Options" to set the versions, the writing tone and, for one run, the format.
6. Click "Find ideas", or "Make a carousel" for one run.

A transcript with no YouTube title takes the title of its first idea.

A transcript needs at least 200 characters. The review opens when the ideas are ready.

### 2. Read the ideas

The review shows the ideas first:

- The approval count, and a timeline with a block for each idea. A block is solid when the
  idea is approved, and hatched when it is skipped.
- A list of the ideas on the left, with their state.
- One idea at a time on the right: its title, its main point, its part of the transcript with
  the timestamps, its context, the planned slides and the styles of the idea.

An idea starts with "Let Edos pick" as its format, because the idea finder does not suggest one.
To set a format, open the "Format" menu of the idea. The menu lists only the formats that each
style of the idea can use. A rewrite can also suggest one.

The run uses only the text of the idea. It does not use the context. "Context" under the text
opens the context and its timestamps, so that you can see the setting of the idea.

Edos reads these timestamp forms:

- SRT and WebVTT cues, such as `00:01:02,500 --> 00:01:05,000`.
- A timestamp at the start of a line, such as `[12:30] text`, or alone on its line, as in a
  YouTube copy.
- A speaker line that ends with a timestamp, such as `Pastor James  1:02`.

A form counts only when two or more lines use it and the times go up. Thus a Bible reference
such as "John 3:16" is not a timestamp. A transcript without timestamps is cut into parts of
the text, and the ideas show part numbers instead of times.

Edos cuts the transcript into numbered segments. The model names each section and each idea by
segment ranges and does not copy text. Thus the text and the timestamps of an idea come from
the transcript exactly.

### 3. Approve, skip or edit each idea

- **Approve** (key <kbd>A</kbd>) starts the run for this idea with the styles of the idea and
  the versions of the transcript. The review moves to the next idea.
- **Styles for this idea** shows a chip for each style of the workspace. A click on a
  chip adds the style to the idea, or removes it. The idea then has its own styles. "Use the
  defaults" gives the idea the styles of the transcript again. An idea keeps at least one
  style.
- **Skip** (key <kbd>S</kbd>) puts the idea aside. "Restore" brings it back.
- **Edit** (key <kbd>E</kbd>) opens the editor. Each change saves at once.
- The arrow keys, or <kbd>J</kbd> and <kbd>K</kbd>, move between the ideas.
- "Approve all N" approves every idea that waits for review, after a confirmation.

The editor changes these items:

- The title and the main point.
- The range, with "From" and "To". A new range gives new text and new timestamps.
- "Text Edos uses". "Reset to the transcript" removes a hand edit.
- "Ask Edos to rewrite". Write a note, such as "end before the story about the farmer", and
  click "Rewrite". Edos shows a new version. Click "Use this" to take it, or "Keep mine".

The editor does not change the context.

The settings line under the title, for example "… · 2 versions per idea", opens the styles and
the versions of the transcript. Each idea that has no styles of its own uses the styles of
the transcript. A new style list clears the format of an idea in review when the format does
not fit each style. Edos then picks the format. "More" holds Rename and Delete transcript.

### 4. See the carousels

"See the carousels" shows the best version of each approved idea, with "Download .zip".
"Compare versions" opens the run. The run page shows each version with its slides, its text
and its checks, and a List and Compare switch. "Try again" makes new wording for one version,
for example after a failed validation. A click on a slide opens the slide editor ("Edit
slide").

Edos can add something that the speaker did not say, for example a verse that the speaker
named but did not read. Edos marks each addition:

- Edos lists the text boxes where it added something, with a short note.
- A check in code also marks a Bible reference or a quotation that is not in the transcript.
- The text box gets the mark "Added by Edos" and the note, in the slide editor and in "Show
  the text". The slide strip shows "Added by Edos" under the slide.
- The version shows the number of additions to check.
- When you edit a text box by hand, its mark goes away.

### 5. Edit one slide

The slide editor shows the slide, its fit and a field for each text box. The fit says how far
auto-fit made each text box smaller, for example "Fits · Hook shrunk to 96 px".

1. Change the text in a field. The count shows the length and the soft limit of the text box.
2. Click "Update slide", or push Enter in a one-line field.

Only that slide renders again, with auto-fit and the overflow check. The other slides stay the
same:

- When each text box fits, Edos keeps the new text and the new image. The changed text boxes
  get the mark "Edited", and the slide strip shows "Edited" under the slide.
- When a text box does not fit at its smallest font size, Edos keeps the old text and the old
  image. The message gives the number of characters that fit.
- After an edit, Edos checks each slide of the version again. A failed version whose last
  overflow is gone passes and gets a new zip.
- When the design check is on, it checks the new image.

An image box of a 3D or 2D style has its own controls: "Describe the image" with "Make a new
image", or "Upload PNG". They follow the same rules. "Try again" removes the hand edits, so it
asks first.

Without a DeepSeek key, the mock makes one section and cuts the segments into ideas of 8
segments. Its rewrite follows the words "shorter" and "longer".

## Use Edos from an assistant (MCP)

Edos has an MCP server at `/mcp`. An assistant such as Claude uses Edos through it, so you do
not have to open the app. The assistant can add a talk, review and approve the ideas, show the
slides, change a slide and mark a carousel as posted.

The address of the server is the address of the app with `/mcp`:

- Now: `https://edosai.onrender.com/mcp`.
- After the move to the domain: `https://app.edosapp.com/mcp`.
- A local run: `http://localhost:3000/mcp`. Use `localhost`, not `127.0.0.1`, because each
  token names one address.

### Connect Claude

In claude.ai, the Claude desktop app or the Claude phone app:

1. Open Settings, then Connectors.
2. Click "Add custom connector".
3. Type the name `Edos` and the address of the server. Click "Add".
4. Click "Connect". The sign-in page of Edos opens.
5. Sign in with the email and the password of your Edos account.
6. Click "Allow".

In Claude Code:

1. Run `claude mcp add --transport http edos https://edosai.onrender.com/mcp`.
2. In Claude Code, type `/mcp`, choose `edos`, and sign in on the page that opens.

The assistant stays connected for 30 days after its last use. Then it asks you to sign in again.

### The tools

| Tool | What it does | Credits |
|---|---|---|
| `get_account` | Shows the plan, the credits and the price of each action | No |
| `list_styles` | Lists the styles of the workspace, with their ids | No |
| `list_formats` | Lists the formats | No |
| `add_talk` | Adds a talk from a YouTube link or a text, and finds its ideas | Yes |
| `list_talks` | Lists the latest talks | No |
| `get_talk` | Shows a talk and its ideas | No |
| `edit_idea` | Changes the title, the main point, the text, the format or the styles of an idea | No |
| `rewrite_idea` | Rewrites an idea as a note says | Yes |
| `skip_idea` | Skips an idea, or brings it back | No |
| `approve_idea` | Approves an idea. Edos then makes its carousel | Yes |
| `make_carousel` | Makes a carousel from a short text, with no talk | Yes |
| `get_board` | Shows the board: to review, making, ready to post and posted | No |
| `get_carousel` | Shows a carousel, its versions and the text of each slide | No |
| `show_slides` | Shows the images of the slides of one version | No |
| `edit_slide` | Changes the text of one slide | No |
| `redo_version` | Writes new words for one version | Yes |
| `mark_posted` | Marks a carousel as posted, or not posted | No |

"Yes" means that the action uses credits at the rates of the plan (`src/credits/rates.ts`). Most
rates are 0 now. The rules of the app apply: the plan, the credits and the workspace of the
account. The server tells the assistant to ask you before an action that uses credits, when you
did not ask for that action.

Each answer has a link to the page of the talk or the carousel in the app. To download a zip,
open that link.

### How the MCP server works

- Better Auth is the OAuth server (the `mcp` plugin in `src/server/auth.ts`). An assistant
  registers itself, and you allow it on the connect pages (`/connect/sign-in`,
  `/connect/allow`).
- An access token works for one hour, and only at `/mcp`. A refresh token works for 30 days.
- Each tool calls the `/api` routes of the same server for the user of the token
  (`src/server/internalAccess.ts`). Thus each rule of the app applies to the tools too.
- `src/behaviour/prompts/mcp.ts` has the instructions of the server and the text of each tool.
- `tests/mcp.test.ts` tests the registration, the sign-in, the tools and the borders.

### Limits of the MCP server

- When the free app sleeps, Render answers the first request with a 503. Send the request again
  after about one minute.
- The connect page has only the sign-in with email and password.
- The app has no list of the connected assistants yet. To disconnect an assistant, remove its
  connector in the assistant.
- A token names the address of the app. After a change of `BETTER_AUTH_URL`, connect each
  assistant again.

## Validation layers

| Layer | Catches | Cost |
|---|---|---|
| Soft char limits in the prompt | Reduces overflow frequency upfront | free |
| In-page auto-fit | Text sizing to fit its box, down to a floor | free, pre-screenshot |
| DOM overflow check | Hard spillover past the floor | free |
| Slot rewrite + re-render | Recovers a variant that would otherwise be lost | one small LLM call |
| Sampled vision check | Orphans, crowding, visual imbalance | % of slides only |
| Touch-up re-render | The same auto-fit and overflow check for a hand edit of one slide | free, one slide |
| Marks of additions | A reference or a quotation that is not in the transcript | free |

Model output is **HTML-escaped** on injection — it is text, never markup.

`npm run verify` asserts all of this still holds: that auto-fit shrinks oversized text, that
genuinely hopeless text is still reported at the floor, that the schema validator rejects a bad
`slide_count` / missing slot / count mismatch, and that a slot cannot leak onto a slide outside
its `applies_to`. For typed templates, it asserts that validation rejects an unknown type, a
slot outside its type and a missing slot of the type. It also renders a typed template in
Cinzel with the network switched off, and asserts that the renderer refuses a slide whose
declared font did not load. It checks that the writer never sees a fixed slot, that the close
slide of the God Protocol style fits with the brand text, that the check of additions marks a
verse that the speaker did not read, and that each rule of the writing style mock has posts
from two or more creators.

---

## Deviations from the spec

Three substitutions, each isolated so it can be swapped back:

| Spec | Built | Why |
|---|---|---|
| BullMQ | In-process pool (`src/pipeline/queue.ts`) | Needs no Redis. Same unit of parallelism — one job per variant. The surface is `enqueue` / `onIdle` / `size`, so swapping in a broker touches one file. |
| S3-compatible storage | Local FS behind `src/storage/paths.ts` | Nothing to provision. Paths are stored storage-relative, so they work as both file lookups and URLs. |
| Database unspecified | SQLite | Zero-config; implements the spec's data model exactly. |

Two gaps in the spec I had to resolve:

- **The vision check cannot run on DeepSeek** — it has no vision model. That pass runs on OpenAI
  instead, and stays off unless you set both `OPENAI_API_KEY` and a non-zero
  `VISION_SAMPLE_RATE`. It advises only: a flagged slide appears in the dashboard but never
  fails a variant that rendered clean, because crowding is a judgment call and not a
  mechanical failure. Change that in `src/pipeline/variantJob.ts` if you want it to gate.
- **Mock content mode** is not in the spec. Without it there is no way to exercise the pipeline
  without a paid key, which makes the render and validation layers untestable.

---

## Configuration

Settings are split by what they are, not by what is convenient.

| Kind | Where it lives | Committed? |
|---|---|---|
| Secrets — the two API keys | `.env` | No. `.env` is in `.gitignore`. |
| What shapes the AI — models, limits, switches, prompts | `src/behaviour/` | **Yes**, on purpose. |
| Everything else | `src/app.config.ts` | **Yes**, on purpose. |

Behaviour settings belong in git. Git records each change, a reviewer sees it in a pull
request, and TypeScript checks it at build time. A temperature or a sample rate is a product
decision, so it should not hide in an untracked file on one machine.

`src/behaviour/` and `src/app.config.ts` hold the single default for every setting.
`src/behaviour/README.md` says what is in each file. `npm test` fails when a prompt or a
setting of the AI is outside `src/behaviour/`. `src/config.ts` merges the defaults with the
environment. An environment variable overrides a default for one run or for one deployment:

```bash
VISION_SAMPLE_RATE=1 npm run generate -- --text "..."   # one run
ENABLE_RETRY=0 npm run generate -- --file notes.md      # one run
```

`.env.example` lists the two keys and the common overrides. Only the keys are required, and
the app runs without either one.

---

## Deploy on Render with Supabase

Edos runs on a free Render web service. Render clears the disk of a free service each time the
service sleeps, after 15 minutes with no visitors. Thus the data lives in a private Supabase
Storage bucket:

- Litestream copies each change of the SQLite database to the bucket, about once a second.
- rclone copies the files to the bucket each minute, and a last time when the service stops. The
  files are the slide images, the brand files, the style previews and the styles that people make.
- Before the server starts, `scripts/render/start.sh` restores the database and the files from
  the bucket. If Supabase does not answer, the service does not start.
- On a deploy or a restart, Render starts the new instance before it stops the old one. Thus
  the new instance asks the old instance to stop, and waits for its last changes before it
  restores them. `scripts/render/handover.sh` describes the steps. During a handover, visitors
  see a "restarting" page for about a minute.

`render.yaml` describes the service. The scripts are in `scripts/render/`.

### Make the Supabase bucket

**Caution:** a Supabase S3 access key can read and change every bucket of the project. Keep the
key only in Render.

1. Make a project on supabase.com. Choose a region near the Render region (`frankfurt` in
   `render.yaml`).
2. In Storage, make a private bucket with the name `edos`.
3. In the S3 settings of Storage, copy the endpoint and the region.
4. Make an access key. Copy the access key ID and the secret access key. Supabase shows the
   secret only once.

### Make the Render service

1. In Render, select **New > Blueprint**, and connect the GitHub repo.
2. Render reads `render.yaml` and asks for each value with `sync: false`. Paste the Supabase
   endpoint, the region and the two keys, and your DeepSeek and OpenAI keys.
3. Deploy. The first build takes several minutes, because it downloads Chromium.

Render makes `BETTER_AUTH_SECRET`. `BETTER_AUTH_URL` is the address that Render gives the service,
until you set a domain (see "The domain" below).

In **Settings > Build Filters** of the service, add `site/**` to the ignored paths. Then a change
to the landing page does not deploy the app again. `render.yaml` has the same filter.

### The landing page on Cloudflare

The landing page is a separate static site in `site/`: an assets-only Cloudflare Worker with the
name `edos-site`. It does not sleep, so it opens at once. When it opens, it asks the app server to
start (`GET /api/wake`). `site/cloudflare.config.ts` has its settings, and the cf CLI deploys it.

The cf CLI needs Node.js 22.19 or later. Install it once, and sign in once:

```bash
npm install -g cf
cf auth login
cd site && npm install       # cloudflare.config.ts imports cf/config
```

To deploy:

1. At the root of the repo, build the page with the two addresses:
   `SITE_URL=https://edosapp.com APP_URL=<the address of the app> npm run site:build`
2. `cd site`
3. `cf deploy ../dist/site`

Run cf only in `site/`. In a folder with no `cloudflare.config.ts`, cf starts its automatic setup,
which installs packages and changes files.

### The domain

The landing page is at the root of the domain, and the app is on the `app` subdomain:
`edosapp.com` and `app.edosapp.com`. The domain `edosapp.com` is a zone in Cloudflare, and the
Worker `edos-site` has the custom domains `edosapp.com` and `www.edosapp.com`.

The zone has two more settings. The app allows the calls of the landing page only from `SITE_URL`
(`https://edosapp.com`), so the landing page must have one address:

- A Redirect Rule sends `www.edosapp.com` to `https://edosapp.com`, with the same path and query.
- **Always Use HTTPS** is on, so no visitor sees the page at `http://`.

1. At Namecheap, where the domain is registered, change the nameservers to the two that the
   Cloudflare zone shows. If DNSSEC is on at Namecheap, turn it off first.
2. Wait until Cloudflare shows the zone as active. Then `edosapp.com` shows the landing page.

**Caution:** add only `app.edosapp.com` to Render. If Render also has `edosapp.com` or
`www.edosapp.com`, Render shows the app at those addresses instead of the landing page.

3. In the Render service, add `app.edosapp.com` as a custom domain.
4. In the Cloudflare DNS, add a CNAME record: the name `app`, the target `edosai.onrender.com`,
   and the proxy status **DNS only**. Render must see the requests to verify the domain and make
   its certificate.
5. Wait until Render shows the domain as verified.

**Caution:** a sign-in belongs to one address. After the next step, people who signed in at the
old address must sign in again. Each assistant that uses the MCP server must connect again, with
the new address (see "Use Edos from an assistant (MCP)").

6. In the Render service, set `BETTER_AUTH_URL` to `https://app.edosapp.com` and `SITE_URL` to
   `https://edosapp.com`. Render deploys again.
7. Build the landing page again with `APP_URL=https://app.edosapp.com`, and deploy it with cf.
8. In the Cloudflare DNS, set the proxy status of the `app` record to **Proxied**. Render allows this
   after it shows the certificate as issued. The SSL/TLS mode of the zone must be **Full**.
9. Deploy the Worker in front of the app (see "The page while the app wakes up" below).
10. In the Better Auth dashboard, change the address of the app to `https://app.edosapp.com/api/auth`.
   If the Render log then shows `[Dash] API key hash mismatch`, put the new key in `BETTER_AUTH_API_KEY`.

After step 6, `/` on the app sends visitors to the landing page. A page at the old `onrender.com`
address goes to the same path on `app.edosapp.com` (`src/server/appAddress.ts`), because Better Auth
accepts a sign-in only at `BETTER_AUTH_URL`. A POST to the old address stays there, so a webhook
that names it keeps working.

### The page while the app wakes up

Render puts the free app to sleep after 15 minutes without visitors, and the app needs about a
minute to start again. While it starts, Render answers a page request with its own loading page.
The Worker `edos-wake` (`wake/`) shows the page of Edos instead. The page says why the visitor
waits, shows the time, and opens the app when the app answers.

The Worker has the route `app.edosapp.com/*`. It passes each request to Render unchanged. It
changes only one answer: a 503 with the header `x-render-routing: hibernate-...` to a page request.
`wake/handle.ts` has the rules, and `wake/wakePage.ts` has the page. The page looks like the
landing page. The app is asleep, so the Worker gets the two fonts from the landing page
(`/_wake/fonts/`, `wake/fonts.ts`).

The route works only when the `app` DNS record has the proxy on (step 8 of "The domain").

1. `cd wake && npm install` (once). cf uses Wrangler from this folder to build the Worker.
2. `cf deploy`
3. In the Cloudflare dashboard, set the route of `edos-wake` to **Fail open**. On the free plan, a
   Worker has 100,000 requests a day. With **Fail open**, requests go to Render without the Worker
   after that limit, so the app stays open.

### Limits of the free setup

- After a sleep, the first visitor of the app waits while the service starts and restores the
  data. The landing page does not sleep, and it starts the service when it opens.
- A normal stop sends every change. A crash can lose the changes of the last second and the files
  of the last minute. After a crash, the next instance waits up to 90 seconds before it starts,
  because the lease of the crashed instance must expire.
- Supabase pauses a free project after a week with little activity. Then the service does not
  start until you restore the project in the Supabase dashboard.
- The free bucket holds 1 GB.
- The free service has 512 MB of memory, so it runs one job and one Chromium page at a time.

---

## Layout

```
templates/<slug>/          template.html + schema.json — the only design surface
templates/_fonts/          shared embedded fonts (Cinzel, EB Garamond) and their licences
design-sources/            designs to import, with slots.map.json and reference images
src/
  app.config.ts            committed settings that do not shape the AI
  behaviour/               what shapes the AI: models, limits, switches, prompts
  config.ts                merges the defaults with the environment
  tools/                   one folder per model step or connector, each with
                           Input, Output and run(); registry.ts lists them
  llm/                     model gateway (DeepSeek and OpenAI), JSON reading, prompt
                           builders and schema validation that more than one tool uses
  templates/               registry (disk → DB) and slot injection
  render/                  browser pool, auto-fit source, slide renderer, font guard,
                           previews (one image per slide type for the style cards)
  import/                  npm run import-html: strip, measure, wrap, write
  intel/                   carousel intelligence: outlier ranking, slide cache, study runner,
                           research finder (npm run research) and its report
  match/                   npm run match: SSIM, heat map, side-by-side
  pipeline/                queue, per-variant job, run orchestration
  brands/                  brands: the field rules, the store and the operations that write
                           the group of each style
  trials/                  the tries of the landing page: the ideas that a visitor finds with
                           no account, and the claim that copies them into a workspace
  storage/                 path helpers, zip
  server/                  express API + static dashboard
    templateRoutes.ts      create / edit / preview / delete templates
    publicRoutes.ts        the public routes of the app: / (to the landing page), robots.txt, /api/wake
    siteOrigin.ts          lets the landing page call /api/wake and /api/try from its own address (CORS)
    appAddress.ts          sends a page at the Render address to the domain of the app (BETTER_AUTH_URL)
    tryRoutes.ts           the try of the landing page (/api/try) and its claim
    mcpRoutes.ts           the MCP route (/mcp), its OAuth discovery documents and the connect pages
    internalAccess.ts      the calls of the MCP tools to the /api routes of the same server
  mcp/                     the MCP server for assistants such as Claude: the tools, their answers
                           and the client of the /api routes
  templates/scaffold.ts    starter schema from an image (CLI and editor share it)
site/                      the landing page: a separate static site (a Cloudflare Worker)
  index.html               the landing page. The build fills in SITE_URL, APP_URL and the structured data
  try.js                   the try of the landing page: the ideas of a YouTube talk, with no account
  social-card.jpg          the picture that social sites show for a link to the landing page
  buildSite.ts             the build: the page, robots.txt, sitemap.xml and the files from public/
  build.ts                 npm run site:build: writes dist/site/ for the static host
  serve.ts                 npm run site: a preview on http://localhost:3001, with the app on :3000
  cloudflare.config.ts     the Cloudflare settings: the Worker name and the domains (cf deploy)
wake/                      the Worker in front of the app: the page of Edos while Render wakes the app
  handle.ts                passes each request to Render, and changes only the loading page of Render
  wakePage.ts              the page: why the visitor waits, the time, and the check that opens the app
  fonts.ts                 the two fonts of the page, which the Worker gets from the landing page
  cloudflare.config.ts     the Worker name and the route app.edosapp.com/* (cf deploy)
public/
  index.html + app.js      dashboard: Create, My Carousels, Design and Research (hash routes)
  board.js                 the board of My Carousels: columns, talk labels and filter, "Show more"
  youtubeLink.js           the YouTube link rule, for the landing page and the app
  landingHandoff.js        what the landing page gives to the app: the token of a try, or a link
  app.css                  dashboard styles, from the v2 design export
  brands.js                the Styles screen of Design, and the main brand and the short style names
  newStyle.js              the New style screen: a direction, images of slides, or a clean background
  fonts/                   Inter, Space Grotesk and JetBrains Mono for the dashboard UI, with their OFL licences
  themes/<theme>/<style>/  the sample slides of the theme form (npm run theme-previews)
  connect.html + connect.js the connect pages of the MCP server: sign in, and allow an assistant
  editor.html + editor.js  box editor: drag the text boxes of an image style, save (?slug= opens one)
  styles.css + editor.css  box editor styles (the old look, until stage 2+)
scripts/
  verify-validation.ts     npm run verify
  preview-template.ts      npm run preview
  new-template.ts          npm run new-template
  check-template.ts        npm run check
  import-html.ts           npm run import-html
  match-template.ts        npm run match
  eval.ts                  npm run eval
  eval-review.ts           npm run eval:review
  render-theme-previews.ts npm run theme-previews: the sample carousels of the theme form
  render-social-card.ts    npm run social-card: renders social-card.html to site/social-card.jpg
  fixtures/typed-test-v1/  the typed test template that verify uses
  fixtures/theme-previews/ the sample copy, brand and art of each theme
tests/                     npm test: the guards of src/behaviour/ and of the tools, the parser, the score
evals/                     the reference arcs and the score; evals/README.md has the rubric
```

## API

| Route | Purpose |
|---|---|
| `GET /api/health` | Which content source and vision setting are live |
| `GET /api/wake` | No account. 204. The landing page calls it when it opens, so that the server starts while the visitor reads. The landing page's address may call it (CORS) |
| `GET /api/templates` | Templates with slot schemas and thumbnails. `group` is the brand name |
| `GET /api/runs` | Past runs. Filters: `q`, `status`, `template`, `archetype` (a key or `auto`), `limit` |
| `GET /api/transcripts` | The transcripts, with their `kind` (`arc` or `idea`) and the count of draft, approved and rejected arcs or ideas |
| `POST /api/transcripts` | `{ input_text, template_ids?, variants? }`: find the arcs of a transcript as drafts → `{ id }` |
| `POST /api/try` | No account. The landing page's address (`SITE_URL`) may call it (CORS). `{ url }`: find the arcs of a YouTube talk → `{ token, title, ideas }`. 429 `try_limit` at the limit of one visitor. 503 `try_closed` when `ENABLE_TRY` is off or at the daily limit of model calls |
| `POST /api/try/:token/claim` | Copy a try into the workspace as a transcript with its arcs → `{ id }`. A second claim by the same workspace returns the same id. 409 when another workspace has it |
| `GET /api/transcripts/:id` | The transcript, its segments, its `kind`, its `sections` (the map, for arcs) and its arcs or ideas, with times and runs. An arc also has `context`, `context_text` and `context_time_text`. The `template_ids` of an arc are its own styles, or `null` for the styles of the transcript |
| `PUT /api/transcripts/:id` | Change `title`, `template_ids` or `variants`. The reply has the arcs, because a new style list can clear the archetype of an arc |
| `DELETE /api/transcripts/:id` | Delete a transcript and its arcs or ideas. The runs stay |
| `PUT /api/ideas/:id` | Change a draft arc or idea: `title`, `summary` (the central idea of an arc), `ranges`, `archetype`, `text` or `template_ids`. A `template_ids` of `null`, or the list of the transcript, gives the arc the styles of its transcript again |
| `POST /api/ideas/:id/refine` | `{ note, preview? }`: the model changes the arc or idea as the note says. With `preview: true`, the reply is a proposal and nothing is saved |
| `POST /api/ideas/:id/status` | `{ status: "rejected" \| "draft" }`: reject or restore an arc or idea |
| `POST /api/ideas/:id/approve` | Approve a draft arc or idea and start its run with the styles of the arc |
| `POST /api/runs` | `{ input_text, template_ids[], variants_per_template, archetype?, title?, source_id? }` → `{ id }` |
| `GET /api/runs/:id` | Run status with variants grouped by template. Each slide has `fit` (the fit of each text slot at its last render, or `null` from before the fit was kept), `edited` (the slots changed by hand) and `additions` (`{ slot, note, by }` for each slot where Edos added something, except the slots changed by hand. `by` is `writer` or `check`) |
| `GET /api/variants/:id/zip` | Download a variant's slides |
| `POST /api/variants/:id/rerun` | Run one finished variant again with new wording |
| `POST /api/variants/:id/slides/:n/text` | `{ slots: { name: text } }`: new text for slots of slide `n` of a finished variant. The slide renders again. A slot that overflows → 422 with `code: "overflow"`, and nothing changes |
| `POST /api/variants/:id/slides/:n/visual` | `{ slot, visual_brief?, image_base64? }`: a new 3D visual for an image slot of slide `n`, from the model or from an upload |
| `POST /mcp` | The MCP server (streamable HTTP, with no session). It needs an OAuth access token for `/mcp`. With no token → 401 with the address of `/.well-known/oauth-protected-resource/mcp` |

Archetypes:

| Route | Purpose |
|---|---|
| `GET /api/archetypes` | Every archetype, with the styles that can use it and the slide count in each |
| `POST /api/archetypes` | Create — `{ name, description, instruction, min_slides, max_slides, steps }` |
| `PUT /api/archetypes/:key` | Change an archetype. The key stays |
| `DELETE /api/archetypes/:key` | Delete an archetype. Past runs keep the key |

Brands:

| Route | Purpose |
|---|---|
| `GET /api/brands` | Every brand, with the ids of its styles, its palette, its font and its mascot sheet |
| `POST /api/brands` | Create — `{ name, handle?, website?, brief?, colors? }` |
| `PUT /api/brands/:id` | Change the details. A new name goes into the `schema.json` of each style of the brand |
| `DELETE /api/brands/:id` | Delete a brand. Its styles stay, with no brand |
| `PUT /api/brands/styles/:slug` | `{ brand_id }`: put a style in a brand, or `null` to take it out of its brand |
| `PUT /api/brands/:id/writing-style` | `{ writing_style }`: change the writing style of a brand. An empty text removes it. The source stays |
| `POST /api/intel/studies/:id/writing-style/save` | `{ brand_id }`: give the writing style of a report to a brand. It replaces the style that the brand has |
| `POST /api/directions/compile` | Make styles from a direction. `brand_id?` adds them to that brand. With no `brand_id`, a brand with the same name gets them, or the compile makes a new brand |

Template editing:

| Route | Purpose |
|---|---|
| `POST /api/templates` | Create from a design export — `{ slug, name, filename, image_base64, brand_id? }`. `brand_id` puts the new style in that brand. An unknown brand gets 404 before a file is written |
| `POST /api/templates/recreate` | Create from images of finished slides — `{ slug, name, width, height, images, slots, brand_id? }`. `brand_id` works as above |
| `GET /api/templates/:slug/edit` | Schema plus a background image URL, for the editor canvas |
| `GET /api/templates/:slug/background` | Streams the background image |
| `PUT /api/templates/:slug/schema` | Validate, write `schema.json`, reload, redraw thumbnail |
| `POST /api/templates/:slug/preview` | Render the three slide roles with sample copy |
| `DELETE /api/templates/:slug` | Remove the directory and retire the row |

Every slug is checked against `^[a-z0-9][a-z0-9-]{0,48}$` and resolved to a path that must sit
directly inside `templates/`, so no request can reach a file elsewhere on disk.

## Known limits

- Embedded fonts hold the Latin subset only. A character outside it falls back to another
  font, and the font guard does not detect a fallback for a single character.
- The import reads elements by their exact text. A design where two elements have the same
  text needs a `selector` in the mapping.
- The mock rewriter hard-trims text to length, so a recovered slide can end mid-sentence. The
  real retry prompt asks for a meaning-preserving rewrite.
- Runs are in-process: restarting the server drops queued work. That is the tradeoff for not
  running Redis, and the reason the queue interface is kept narrow.
