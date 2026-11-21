# Brief for Claude Code: typed slides and exact design import

**Project:** Edos (`edosAI`, package `carousel-generator`)
**Owner:** Bezalel
**Phase:** 0 and 1 of `docs/proposals/technical-proposal-v2.md`

---

## 1. Context

Edos turns text into carousel image sets. Design is fixed in HTML templates, and the model only fills named slots. Read these before you start:

1. `README.md`: how Edos works today
2. `TEMPLATE-CONTRACT.md`: the six rules every HTML template follows
3. `docs/proposals/technical-proposal-v2.md`: sections 6 and 7 explain this work

Edos will become the carousel system for **The God Protocol**, a Bible study ministry. Its brand templates were designed as HTML in Claude Design. They are in `design-sources/god-protocol/`.

## 2. The problem

Edos cannot bring in an external design exactly today:

- Text boxes are placed by hand, and text styles are copied by eye.
- Templates know only three slide roles: `first`, `middle`, `last`. The God Protocol needs eight slide types.
- The renderer waits for `document.fonts.ready`, but nothing checks that a declared font actually loaded. A missing font silently falls back to the system font.
- Nothing compares an imported template with the original design.

## 3. The goal

1. Templates support **typed slides**.
2. An **HTML import** turns a designed HTML slide into an Edos template without hand placement.
3. A **match test** proves that the imported template looks like the original.
4. A **font guard** fails the check when a font falls back.
5. The **eight God Protocol editorial templates** are imported as one template family and pass the match test.

## 4. Ground rules

- Do not break existing templates. `bold-quote-v1`, `dark-gradient-v1`, `editorial-serif-v1` and `demo-image-v1` must still load and render.
- `npm run typecheck`, `npm run verify` and `npm run check` must pass after every task.
- The renderer has no network. Fonts and assets are embedded, never fetched.
- Keep the core principle: design is fixed, and the model only fills slots.
- Make one commit per task, with a clear message.
- Never commit `.env` or `storage/`. They are already in `.gitignore`.
- If a schema change would break an existing template, stop and ask first.
- When a slot mapping is unclear, propose one and ask. Do not guess silently.

## 5. Inputs

| Path | What it is |
| --- | --- |
| `design-sources/god-protocol/editorial/*.dc.html` | The eight editorial slides, as exported from Claude Design. Each file is one 1080 × 1350 slide. |
| `design-sources/god-protocol/editorial/reference/*.png` | How each slide must look, rendered from the same HTML with the correct fonts. These are the match-test references. |
| `design-sources/god-protocol/classical/` | A second, classical set. **Out of scope now**; import it with the same tool after the editorial set passes. |

The `.dc.html` files contain editor code that Edos must remove: the `<x-dc>` wrapper, the `<helmet>` block, the `support.js` script, the `data-dc-script` block, and a Google Fonts `<link>`. The design itself is the inline-styled `<div>` inside `<x-dc>`.

The eight slide types, in order:

| File | Slide type | Text that becomes slots |
| --- | --- | --- |
| `Main.dc.html` | `cover` | kicker (`THE NEW ADAM`), headline, subline, series label |
| `02-Verse.dc.html` | `scripture` | label, verse, reference |
| `03-Point.dc.html` | `point` | numeral, headline, support line |
| `04-Teaching.dc.html` | `teaching` | label, heading, two body lines |
| `05-MythTruth.dc.html` | `myth_truth` | myth text, truth text, reference |
| `06-Quote.dc.html` | `quote` | quote, attribution |
| `07-Reflect.dc.html` | `reflection` | label, question, scripture line |
| `08-Close.dc.html` | `close` | headline, line, join label, link text, footer line |

The header wordmark (`THE GOD PROTOCOL`), the handle (`@thegodprotocol1`) and the rules are fixed design, not slots. The slide counter (`01 / 08`) maps to the existing `auto` slots `slide_number` and `slide_count`.

## 6. Tasks

### Task 0: First commit

- Make the first Git commit of Edos as it is today. The repository has no commits yet.
- Note: the folder is inside OneDrive. If Git lock files cause trouble, report it rather than working around it.

**Done when:** `git log` shows one commit, and the working tree is clean apart from untracked new work.

### Task 1: Typed slides

- Add `data-type="{{slide_type}}"` to the template contract, beside `data-role`.
- Let `schema.json` declare slide types and the slots each type uses, for example `"slide_types": { "cover": { "slots": ["kicker", "headline", "subline"] } }`.
- The content call returns an ordered list of slides, each with a `type` and its slots.
- Validation rejects an unknown type, a slot that does not belong to its type, and a missing required slot.
- Templates without `slide_types` keep working exactly as today, by role.
- Update `TEMPLATE-CONTRACT.md` and add cases to `npm run verify`.

**Done when:** an existing template and a typed test template both render, and `verify` covers the new rules.

### Task 2: Embedded fonts for HTML templates

- Let an HTML template declare fonts in `schema.json` the same way image templates do today (`fonts: [{ family, file, weight, style }]`), embedded as data URIs.
- Add Cinzel (500, 600, 700) and EB Garamond (400, 500, 600 and italics 400, 500) as `.woff2` files. The `@fontsource/cinzel` and `@fontsource/eb-garamond` npm packages carry them under an open font licence.

**Done when:** a template using Cinzel renders in Cinzel with the network switched off.

### Task 3: Font guard

- In `npm run check`, after rendering, confirm each declared family loaded, with `document.fonts.check()`.
- Also read the computed `font-family` of each auto-fit box, and fail if the first family in its stack did not load.
- The failure message names the template, the slot and the missing font.

**Done when:** deleting a font file makes `check` fail with that message, and restoring it makes `check` pass.

### Task 4: HTML import

Build `npm run import-html`. It turns one or more designed HTML slides into an Edos template.

- **Input:** a folder of `.dc.html` files, a slug, and a mapping file `slots.map.json` that says which element becomes which slot and which slide type each file is. Write the mapping file for the editorial set as part of this task, and show it to Bezalel before the first full import.
- **Process:**
  1. Strip the editor code listed in section 5.
  2. Keep the inline styles exactly. Do not restyle anything.
  3. Load each slide in Playwright and **measure** every mapped element's real box (position, width, height, font size, line height, letter spacing, colour). Nothing is estimated.
  4. Wrap each mapped element in an auto-fit box that follows contract rule 4, with its height fixed at the measured value and `data-fit-min` set to about half the original font size.
  5. Replace the original words with `{{slot}}` placeholders.
  6. Combine the slides into one `template.html`. Each type's layout is shown by `[data-type="…"]` CSS.
  7. Write `schema.json`: slide types, slots, fonts, and a `soft_char_limit` for each slot based on the original text length. Leave `guidance` as a clear TODO for Bezalel to write.
  8. Save the original words of every slot to `templates/<slug>/fixtures/original-copy.json`, for the match test.
- **Output:** `templates/<slug>/` that loads with no hand edits.

**Done when:** `npm run import-html` produces `god-protocol-editorial-v1`, and `npm run check -- god-protocol-editorial-v1` passes.

### Task 5: Match test

Build `npm run match -- <slug> [--type <slide_type>]`.

- For each slide type, render the template with `fixtures/original-copy.json` and compare it with the matching reference PNG.
- Report a **similarity score** (SSIM) for the whole slide and for each slot box.
- Write a **difference heat map** and a **side-by-side** image to `storage/_match/<slug>/`.
- Pass or fail against a threshold set in `src/app.config.ts`, default 0.97. Exit with a non-zero code on failure.
- Suggested libraries: `ssim.js` for SSIM and `pixelmatch` for the heat map. Other choices are fine if you explain why.

**Done when:** all eight editorial slide types pass, and changing one box's position in `template.html` makes that type fail.

### Task 6: Documentation

- Add an "Importing a design" section to `README.md`: the mapping file, the import command, the match test and the font guard.
- Update `TEMPLATE-CONTRACT.md` for typed slides.

## 7. Out of scope

- Figma import, PDF (Canva) import and auto-tune: later phases.
- The classical template set: after the editorial set passes.
- The Interpretation Engine, the archives and publishing: later briefs.

## 8. Report back

When you finish, write a short report with:

- what changed, task by task;
- the match score for each of the eight slide types;
- anything you could not do, and why;
- questions for Bezalel.
