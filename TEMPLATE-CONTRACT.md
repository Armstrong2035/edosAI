# Template contract

Paste this whole file into Claude when you design a carousel template. The output then drops
straight into `templates/<slug>/` and works without an edit.

---

## What you are designing

One HTML file that renders **one slide**. The same file renders every slide in the set. The
slide's position changes which block is visible, and nothing else.

Design freely. The only fixed parts are the six rules below.

---

## Rule 1 — the canvas is a fixed pixel size

Set the same width and height on `body` and on the outer wrapper. Use pixels, never percentages
or viewport units. 1080x1350 is portrait. 1080x1080 is square.

```css
body { width: 1080px; height: 1350px; overflow: hidden; margin: 0; }
```

## Rule 2 — the slide role and the slide type sit on the body

```html
<body data-role="{{slide_role}}" data-type="{{slide_type}}">
```

The renderer replaces `{{slide_role}}` with `first`, `middle` or `last`. It replaces
`{{slide_type}}` with the type of the slide, such as `cover`. A template without slide types
gets an empty value, so `data-type` is optional there. A typed template must have it.

## Rule 3 — one block per slot, shown by role or by type

An older template shows a block by role:

```css
.block { display: none; }
[data-role="first"]  .block--hook { display: block; }
[data-role="middle"] .block--body { display: block; }
[data-role="last"]   .block--cta  { display: block; }
```

A block that appears on every slide, such as a page number, needs no rule. Give it
`display: block` directly.

A typed template shows one layout per slide type. Each layout holds the boxes of its type:

```css
.layout { display: none; }
[data-type="cover"]     .layout--cover     { display: flex; }
[data-type="scripture"] .layout--scripture { display: flex; }
```

Two layouts can use the same slot name, for example `headline`. Only one layout shows, so
only one box is measured.

## Rule 4 — every text region is an auto-fit box

This is the rule that makes the output safe. Text is written by a model, so its length varies.
The renderer shrinks the type until it fits, then rejects the slide if it still overflows.

An auto-fit box must have all five properties:

```html
<div class="fit" data-autofit data-slot="hook" data-fit-min="52">
  <h1>{{hook}}</h1>
</div>
```

```css
.fit { height: 100%; overflow: hidden; display: flex; flex-direction: column; justify-content: center; }
.fit > * { margin: 0; font-size: 1em; }
.block--hook .fit { font-size: 104px; line-height: 1.05; }
```

1. `data-autofit` marks it.
2. `data-slot` names it. It must match the slot name in `schema.json`.
3. `data-fit-min` is the smallest font size in pixels that you accept.
4. The box has a **fixed height** and `overflow: hidden` (or `overflow: clip`, see below).
5. The box holds **exactly one child**, and that child uses `font-size: 1em`.

Set the font size on the **box**, not on the child. The renderer changes the box's font size,
and the child follows.

Two options are for text with a tight line height, such as 0.9 or 1.06. `npm run import-html`
sets both on every box:

- `data-fit-measure="lines"` measures the height of the line boxes. Without it, auto-fit uses
  `scrollHeight`, which also counts the full ascent and descent of the font. Then text with a
  tight line height never fits a box of its own height.
- `overflow: clip; overflow-clip-margin: 20px;` clips like `overflow: hidden`, but lets glyphs
  that overhang the line box still show. Use it in place of `overflow: hidden`.

## Rule 5 — line height must be unitless

```css
line-height: 1.05;    /* correct — it scales with the font size */
line-height: 110px;   /* wrong  — the spacing stays while the type shrinks */
```

A pixel line height breaks auto-fit. The text gets smaller and the gaps do not.

## Rule 6 — the file must be self-contained

No web fonts, no CDN links, no remote images, no scripts. The renderer loads the file with no
network. Use a system font stack, or declare the font files in `schema.json` (see "Fonts").
The renderer then embeds them as base64 `@font-face` rules. Put all CSS in one
`<style>` block in the head.

---

## Placeholders

| Placeholder | Filled by | Notes |
|---|---|---|
| `{{slide_role}}` | the system | on `<body data-role>` |
| `{{slide_type}}` | the system | on `<body data-type>`; empty in a template without slide types |
| `{{slide_palette}}` | the system | 0-based index into `schema.palette`, for rotating per-slide grounds (`data-palette="{{slide_palette}}"`) |
| `{{slide_number}}` | the system | the current slide, from 1 |
| `{{slide_count}}` | the system | the total in the set |
| `{{hook}}` `{{body}}` `{{cta}}` | the model | one per slot you declare (`image` slots resolve to offline `data:image/...` URIs) |

Slot names are yours to choose. `hook`, `body` and `cta` are only a common set.

---

## The second file: schema.json

This tells the model what to write. It never describes design.

```json
{
  "template_id": "my-brand-v1",
  "name": "My Brand",
  "width": 1080,
  "height": 1350,
  "min_slides": 3,
  "max_slides": 8,
  "slots": {
    "hook": {
      "type": "short_text",
      "soft_char_limit": 60,
      "applies_to": "slide_1_only",
      "guidance": "One sharp claim that stops the scroll. Name the cost or the thing that breaks. No question, no colon. Six to nine words."
    },
    "body": {
      "type": "paragraph",
      "soft_char_limit": 220,
      "applies_to": "middle_slides",
      "guidance": "One idea per slide in two or three short sentences. Lead with the point. Do not repeat the hook."
    },
    "cta": {
      "type": "short_text",
      "soft_char_limit": 40,
      "applies_to": "last_slide_only",
      "guidance": "One imperative line naming the next action. Three to five words."
    },
    "slide_number": { "type": "auto", "applies_to": "all_slides" }
  }
}
```

- `type` is `short_text`, `paragraph`, `image` or `auto`. The system fills `auto` slots. For an `image` slot, the writer produces a concise visual brief, the art tool generates or keys a cutout PNG, and the renderer injects a local `data:image/...` URI into `<img data-image-slot="<name>" src="{{<name>}}">`.
- `applies_to` is `slide_1_only`, `middle_slides`, `last_slide_only` or `all_slides`.
- `soft_char_limit` guides the model. Auto-fit is the real check.
- `guidance` controls the writing. A limit says how long. Guidance says what job the text does.
- `fixed` is optional. It is the text of a slot that Edos does not write, such as a link, a
  footer or a series name. The text can name a field of the brand: `{brand.name}`,
  `{brand.handle}` or `{brand.website}`. The text after `|` shows when the brand has no value,
  as in `{brand.handle|Link in bio}`. A run stores the text with each slide, so a later change
  of the brand does not change a finished carousel. A preview has no brand, so it shows the
  text after `|`. A fixed slot is `short_text` or `paragraph`, and it has no `guidance`.
- `quote` is optional. Set it to `true` on a slot that holds a quotation, such as a verse.
  When most of its words are not in the transcript, the dashboard marks the slot "Added by
  Edos". The writer does not see this flag. A slot cannot be both `quote` and `fixed`.
- `group` is optional. It is the name of the brand of the style. The Brands screen and the
  style lists use it. A style without a group has no brand. The Brands screen writes this
  field when a person moves a style, or renames or deletes a brand. A group with no brand
  record gets one when the server starts.
- `description` is optional. It is one line about the look, for the style cards on the Brands
  screen. The model never sees it.
- `slide_number_pad` is optional. A value of 2 prints the counter as `01 / 08`.
- `fonts` is optional. See "Fonts" below.

### Typed slides

A template family can declare slide types. The model then picks a type for each slide and
fills only the slots of that type.

```json
{
  "slide_types": {
    "cover":     { "slots": ["kicker", "headline", "subline"], "soft_char_limits": { "headline": 32 } },
    "scripture": { "slots": ["label", "verse", "reference"], "guidance": "One verse, quoted exactly." },
    "close":     { "slots": ["headline", "line"] }
  },
  "slots": {
    "kicker":   { "type": "short_text", "soft_char_limit": 20, "guidance": "..." },
    "headline": { "type": "short_text", "soft_char_limit": 50, "guidance": "..." }
  }
}
```

- Each type lists the slots it uses. Every slot of the type that Edos writes is required on a
  slide of that type. A `fixed` slot is not in the reply, because code fills it.
- Each slot in a type must exist in `slots`, and must not be `auto`.
- Every model slot must belong to at least one type.
- `soft_char_limits` sets a limit for one slot in one type. It replaces the slot's own limit.
- `guidance` on a type tells the model what a slide of that type is for.
- `applies_to` has no effect in a typed template, so you can leave it out.
- The order of the types is their usual order in a set.
- `"first_only": true` on a type makes it a type for slide 1 only, such as a second kind of
  cover. Validation rejects it on a later slide.
- An `image` slot with `"collage": true` is a card of a cover that shows the art of a later
  slide. Edos fills the cards from the middle out, and the model never writes them. An empty
  card gets a 1x1 GIF, so hide its frame with `:has(img[src^="data:image/gif"])`.

The model returns an ordered list of slides. Each slide has a `type` and its slots:

```json
{ "slide_count": 3, "slides": [
  { "slide_index": 1, "type": "cover", "kicker": "...", "headline": "...", "subline": "..." },
  { "slide_index": 2, "type": "scripture", "label": "...", "verse": "...", "reference": "..." },
  { "slide_index": 3, "type": "close", "headline": "...", "line": "..." }
] }
```

Validation rejects the whole reply when a slide has an unknown type, a slot that does not
belong to its type, or a missing slot of its type.

### Archetypes

Archetypes are not part of a template. They are shared narrative instructions, and every
template can use them. See "Narrative archetypes" in `README.md`. Do not put an `archetypes`
block in `schema.json` or in `slots.map.json`. The registry ignores it and prints a warning.

A template affects archetypes in two ways:

- A run uses the part of the archetype's slide range that is inside `min_slides` to
  `max_slides`. When the two ranges do not overlap, the template cannot use the archetype.
- An archetype with a locked order names slide types. Only a typed template with each of
  those types can use it. Give a slide type a name that says its job, such as `scripture` or
  `close`, so that an author can find it.

### Fonts

An html template or an image template can embed brand fonts. List each face in `schema.json`:

```json
"fonts": [
  { "family": "Cinzel", "file": "../_fonts/cinzel-latin-600-normal.woff2", "weight": 600 },
  { "family": "EB Garamond", "file": "../_fonts/eb-garamond-latin-400-italic.woff2", "weight": 400, "style": "italic" }
]
```

The path is relative to the template directory. The renderer embeds each file as a data URI,
so no font loads from the network. Use the family name in your CSS as usual. Shared fonts are
in `templates/_fonts/`.

---

## Before you hand it over

- Every non-auto slot in `schema.json` has a matching `{{slot}}` in the HTML.
- A typed template has `data-type="{{slide_type}}"` on the body, and each type shows only its
  own boxes.
- Every `{{slot}}` sits inside a `data-autofit` box with one child.
- Every `line-height` is unitless.
- Nothing loads from the network.

Then run `npm run check -- <slug>`. It renders the template and reports any rule you missed.

## Imported templates

A template that `npm run import-html` made follows this contract too. Do not edit its
`template.html` by hand. Change the design or `slots.map.json`, then import again. See
"Importing a design" in `README.md`.
