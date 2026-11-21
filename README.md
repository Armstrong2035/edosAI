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

npm start                           # dashboard on http://localhost:3000
```

With no `DEEPSEEK_API_KEY` the app runs in **mock mode**: content is derived from your input
text locally, so render / auto-fit / overflow / retry / zip are all exercisable offline. Add a
key to `.env` and it switches to DeepSeek automatically — nothing else changes.

### Without the dashboard

```bash
npm run generate -- --text "your source text here" --variants 3
npm run generate -- --file notes.md --templates bold-quote-v1,dark-gradient-v1
npm run generate -- --list          # available templates
npm run new-template -- --image design.png --slug my-brand-v1
npm run preview -- my-brand-v1      # check box placement, no LLM call
npm run check                       # check every template against the contract
npm run verify                      # prove the validation layers still fire
npm run thumbs                      # re-render template thumbnails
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

### Image templates — from Figma or Canva

**Remove every text layer** from your design and export the frame as a PNG at its true size.
Then use either the editor or the terminal. Both call the same code, so they cannot drift.

#### In the browser (easiest)

```bash
npm start          # then open http://localhost:3000/editor.html
```

1. Upload the export, give it a slug, click **Create template**.
2. **Drag the boxes** onto the artwork. Drag a corner to resize. Arrow keys nudge by 1px, and
   Shift with an arrow key nudges by 10px.
3. Switch between **Slide 1 / Middle / Last** to place each role's boxes.
4. Set the font size, colour, alignment and **guidance** on the right.
5. **Render preview** draws the three roles with sample copy and flags any overflow.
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

## Validation layers

| Layer | Catches | Cost |
|---|---|---|
| Soft char limits in the prompt | Reduces overflow frequency upfront | free |
| In-page auto-fit | Text sizing to fit its box, down to a floor | free, pre-screenshot |
| DOM overflow check | Hard spillover past the floor | free |
| Slot rewrite + re-render | Recovers a variant that would otherwise be lost | one small LLM call |
| Sampled vision check | Orphans, crowding, visual imbalance | % of slides only |

Model output is **HTML-escaped** on injection — it is text, never markup.

`npm run verify` asserts all of this still holds: that auto-fit shrinks oversized text, that
genuinely hopeless text is still reported at the floor, that the schema validator rejects a bad
`slide_count` / missing slot / count mismatch, and that a slot cannot leak onto a slide outside
its `applies_to`.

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
| Everything else | `src/app.config.ts` | **Yes**, on purpose. |

Behaviour settings belong in git. Git records each change, a reviewer sees it in a pull
request, and TypeScript checks it at build time. A temperature or a sample rate is a product
decision, so it should not hide in an untracked file on one machine.

`src/app.config.ts` holds the single default for every setting. `src/config.ts` merges those
defaults with the environment. An environment variable overrides any default for one run or
for one deployment:

```bash
VISION_SAMPLE_RATE=1 npm run generate -- --text "..."   # one run
ENABLE_RETRY=0 npm run generate -- --file notes.md      # one run
```

`.env.example` lists the two keys and the common overrides. Only the keys are required, and
the app runs without either one.

---

## Layout

```
templates/<slug>/          template.html + schema.json — the only design surface
src/
  app.config.ts            committed settings — every default lives here
  config.ts                merges the defaults with the environment
  llm/                     prompts, DeepSeek client, schema validation, mock generator
  templates/               registry (disk → DB) and slot injection
  render/                  browser pool, auto-fit source, slide renderer
  pipeline/                queue, per-variant job, run orchestration
  vision/                  sampled layout judgment
  storage/                 path helpers, zip
  server/                  express API + static dashboard
    templateRoutes.ts      create / edit / preview / delete templates
  templates/scaffold.ts    starter schema from an image (CLI and editor share it)
public/
  index.html + app.js      runs dashboard
  editor.html + editor.js  template editor: upload, drag boxes, save
scripts/
  verify-validation.ts     npm run verify
  preview-template.ts      npm run preview
  new-template.ts          npm run new-template
```

## API

| Route | Purpose |
|---|---|
| `GET /api/health` | Which content source and vision setting are live |
| `GET /api/templates` | Templates with slot schemas and thumbnails |
| `POST /api/runs` | `{ input_text, template_ids[], variants_per_template }` → `{ id }` |
| `GET /api/runs/:id` | Run status with variants grouped by template |
| `GET /api/variants/:id/zip` | Download a variant's slides |

Template editing:

| Route | Purpose |
|---|---|
| `POST /api/templates` | Create from a design export — `{ slug, name, filename, image_base64 }` |
| `GET /api/templates/:slug/edit` | Schema plus a background image URL, for the editor canvas |
| `GET /api/templates/:slug/background` | Streams the background image |
| `PUT /api/templates/:slug/schema` | Validate, write `schema.json`, reload, redraw thumbnail |
| `POST /api/templates/:slug/preview` | Render the three slide roles with sample copy |
| `DELETE /api/templates/:slug` | Remove the directory and retire the row |

Every slug is checked against `^[a-z0-9][a-z0-9-]{0,48}$` and resolved to a path that must sit
directly inside `templates/`, so no request can reach a file elsewhere on disk.

## Known limits

- Templates use system font stacks so rendering needs no network. Web fonts would need to be
  embedded or self-hosted to stay deterministic.
- The mock rewriter hard-trims text to length, so a recovered slide can end mid-sentence. The
  real retry prompt asks for a meaning-preserving rewrite.
- Runs are in-process: restarting the server drops queued work. That is the tradeoff for not
  running Redis, and the reason the queue interface is kept narrow.
