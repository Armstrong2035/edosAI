# Technical Proposal v2: Edos and the Interpretation Engine

21 November 2026 · Bezalel

Edos becomes the home of The God Protocol's carousel system. Its existing renderer stays. The Interpretation Engine is added in front of it, and three archives grow with every transcript. This version replaces v1 and adds a solution for importing external designs exactly.

## 1. Starting point: what Edos already does

Edos (folder `edosAI`, package `carousel-generator`) is about 2,700 lines of TypeScript. Its rule is the same as the brief's governing principle: design is fixed, and the model only fills named slots.

| Capability | Status |
| --- | --- |
| HTML templates and image templates, each with a slot schema | Built |
| DeepSeek fills the slots; mock mode works without an API key | Built |
| Playwright render with auto-fit, overflow check and one rewrite retry | Built |
| Sampled vision check (OpenAI) for orphans, crowding, contrast | Built, optional |
| Zip of PNGs per variant | Built |
| Dashboard, visual template editor, CLI, `npm run check` and `npm run verify` | Built |
| SQLite: templates, runs, variants, slides, vision checks | Built |
| Source, material and publication archives | Missing |
| Interpretation stages 1–6 and 8 | Missing |
| Typed slides (scripture, point, myth and truth…) | Missing: templates know only first, middle and last |
| Exact import of external designs | Missing: boxes are placed by hand, fonts can fall back silently |
| Review screens, publishing, metrics | Missing |
| Git history | None yet: the repo has no commits |

## 2. Target pipeline

![Target pipeline](pipeline.svg)

The highlighted steps are new. Rendering stays as it is today, and two human checkpoints sit on either side of it: one approves the words, the other approves the images.

1. **Transcript:** Meet records the study; Gemini saves the transcript, with speaker names, to Drive. Outside sermons come in as files or links.
2. **Intake:** Edos stores the source, splits it into segments with timestamps, and maps each speaker label to a real person.
3. **Interpretation (stages 1–7):** comprehension, opportunities, source-language extraction, angle, hooks, archetype, slide-by-slide blueprint. Each stage returns structured JSON.
4. **Validation (stage 8):** code checks every quote against the source; the model flags theology, unsupported claims and AI-added language.
5. **Editorial review:** a person approves material and the blueprint, and picks the headline.
6. **Render:** the existing Edos renderer fills the typed templates.
7. **Final review:** the carousel goes to Drive "To review"; approve by moving it to "Approved".
8. **Publish:** Instagram by API; TikTok by API after the audit, by hand until then. Metrics come back into the archive.

## 3. Decisions

| Item | Decision | Status |
| --- | --- | --- |
| Home of the system | Edos (`edosAI`) | New |
| Governing principle | The AI improves the presentation; it never silently becomes the author | New |
| Call and transcript | Google Meet on Workspace Business Standard; Gemini transcript with speaker names | From v1 |
| Model for slot filling | DeepSeek (already wired in Edos) | From v1 |
| Model for interpretation | DeepSeek first; test a stronger model on comprehension and validation against the evaluation set | Open |
| Database | SQLite now; sqlite-vec for search across sources later | New |
| Templates | One God Protocol template family with typed slides, built from the eight designed templates | New |
| Review | Two checkpoints: blueprint in the Edos dashboard, images in Drive folders | Updated |
| Platforms | Instagram by API; TikTok by API after the audit, by hand until then | From v1 |
| Short videos | Not in this phase | Deferred |
| Where Edos runs | Today on a Windows laptop; daily automation needs a server or a scheduled runner | Open |

## 4. Data model: the three archives

New tables sit beside the existing ones (`templates`, `generation_runs`, `carousel_variants`, `slides`, `vision_checks`). A blueprint links to a run, so every rendered slide traces back to its source.

| Archive | Table | Key fields |
| --- | --- | --- |
| Source Archive | `speakers` | name, role, permission to quote (yes / ask / no) |
| Source Archive | `sources` | title, type (study, sermon, podcast, article), date, subject, origin URL or Drive file, rights note |
| Source Archive | `segments` | source, speaker, start and end time, text |
| Material Bank | `material_items` | type (quotation, definition, argument, illustration, scripture use, idea), text, segment and character span, fidelity level, approval status, reviewer |
| Material Bank | `scripture_refs` | book, chapter, verses, translation, linked items |
| Material Bank | `themes` and `item_themes` | theme name; links between items and themes |
| Interpretation | `opportunities` | source, idea, angle, audience tension, status |
| Interpretation | `headlines` | opportunity, text, hook line, scores, selected |
| Interpretation | `blueprints` | opportunity, archetype, caption direction, CTA, validation result, approval status, run |
| Interpretation | `blueprint_slides` | blueprint, position, slide type, text, fidelity level, item used |
| Published Content Archive | `publications` | blueprint, platform, post URL, published at |
| Published Content Archive | `metrics` | publication, reach, likes, comments, shares, saves, follows, measured at |

**Rule from the brief:** the archive gives context, but a quote may only come from the source it cites. The schema enforces this, because every quote in `blueprint_slides` must point to a `material_items` row, and that row must point to a segment.

## 5. Source fidelity: how the check works

The model proposes a fidelity level for every line it writes. Code then checks that claim against the source, so the label does not depend on the model's honesty.

1. **Normalise** the slide text and the cited segment: lower case, straight quotes, single spaces, no filler words such as "um".
2. **Compare** with a token-level similarity score.
3. **Assign the level:**

| Check result | Level | Review |
| --- | --- | --- |
| Exact match after normalising | Verbatim | Automatic |
| Very high similarity, same word order | Lightly edited | Automatic, shown to the reviewer |
| Shorter, same meaning, cites one segment | Condensed | Reviewer approves |
| Cites more than one segment | Synthesised | Reviewer approves |
| No segment cited, or low similarity | AI-added | Reviewer approves, and the line is highlighted |

4. **Never upgrade:** if the model says "verbatim" and the check disagrees, the stricter level wins, and the dashboard shows the mismatch.
5. **Scripture:** every verse is checked against a stored copy of the translation, the KJV for a start, which is in the public domain.

The thresholds are set with the evaluation set, not guessed.

## 6. Design import: replicating external designs exactly

### Why imports drift today

The Edos code shows four causes:

- **Boxes are placed by hand.** `new-template` guesses starter boxes, and a person drags them into place.
- **Text styles are estimated:** size, weight, tracking and line height are typed in from the design by eye.
- **Fonts can fall back silently.** The renderer waits for `document.fonts.ready`, but nothing checks that the declared font actually loaded. A missing or misnamed font renders in the system font and nobody is told.
- **Nothing compares the result with the original.** "Looks right" is the only test.

### The fix: read the design, don't redraw it

Each route takes positions and styles from the source file itself, so there is nothing to estimate.

| Source | Route | What it reads |
| --- | --- | --- |
| HTML, including Claude Design canvases | `npm run import-html` | The page itself. It removes the editor code, keeps the styles, turns marked text into slots with auto-fit boxes, and embeds the fonts locally (the renderer has no network). Exact, because nothing is recreated. |
| Figma | `npm run import-figma -- <file> <frame>` | The Figma REST API gives every text layer's position, size, font, weight, letter spacing, line height, colour and alignment. It exports the background with text hidden. A layer named `slot:hook` becomes the `hook` slot. |
| Canva | Export as PDF, then `npm run import-pdf` | A Canva PDF usually keeps text as real text, with font names, sizes and positions that a PDF parser can read. The background comes from a PNG export with the text deleted. |
| Screenshot only | `npm run import-image` (today's flow, improved) | The OpenAI vision model already in Edos proposes boxes and styles; a person confirms the font. |

### The match test: one gate for every route

`npm run match -- <slug> --ref original.png` renders the template with the original design's own words and compares it with the original image:

- a **similarity score** (SSIM) for the whole slide and for each text box;
- a **difference heat map** and a side-by-side image;
- **pass or fail** against a threshold, about 0.97 to start, then tuned.

An optional **auto-tune** step nudges each box's position, size and letter spacing in small steps to raise the score, then writes the best values back to `schema.json`.

### Font guard

`npm run check` gains a font test: after rendering, it asks the browser whether each declared font really loaded (`document.fonts.check`). If any slot used a fallback, the check fails and names the font. Font files must be ones you are licensed to embed.

### Typed slides

The contract gains `{{slide_type}}` on `<body data-type>`, beside the existing role. A template family declares its slide types (cover, scripture, point, teaching, myth and truth, quote, reflection, close) and the slots each type uses. The blueprint picks a type for every slide, and first, middle and last keep working for older templates.

## 7. Phases and tasks

Phases 1 and 2 can run side by side. The v1 account tasks (domain, Workspace, Instagram, TikTok) still apply and can start now, because the approvals take time.

### Phase 0: Housekeeping

- [ ] Make the first Git commit of Edos as it works today
- [ ] Push it to a private GitHub repository
- [ ] Confirm `npm run verify` and `npm run check` pass
- [ ] Write a short ADR (decision record) for "Edos is the home"

### Phase 1: Template family and design import

- [ ] Add `{{slide_type}}` to the template contract and the renderer
- [ ] Let the schema declare slide types and the slots each one uses
- [ ] Update the content prompt so it fills a list of typed slides
- [ ] Build `npm run import-html` for Claude Design canvases
- [ ] Embed Cinzel and EB Garamond locally (from the `@fontsource` packages)
- [ ] Import the eight God Protocol templates (editorial set first)
- [ ] Add the font guard to `npm run check`
- [ ] Build `npm run match` with SSIM score, heat map and side-by-side
- [ ] Pass the match test for all eight templates
- [ ] Later: `import-figma`, `import-pdf`, auto-tune

### Phase 2: Archives and intake

- [ ] Write the migration for the new tables in section 4
- [ ] Build source intake from a file and from a Drive folder
- [ ] Parse Meet transcripts into segments with speaker and time
- [ ] Add a screen to map speaker labels to people
- [ ] Add speaker permission and source rights fields
- [ ] Store the KJV text for scripture checks

### Phase 3: Interpretation Engine MVP

- [ ] Write a JSON schema for the output of each stage
- [ ] Stage 1: comprehension (thesis, arguments, passages, conclusion)
- [ ] Stage 2: content opportunities, several per transcript
- [ ] Stage 3: source-language extraction with segment spans
- [ ] Stages 4 and 5: angle, then five or more headline and hook candidates
- [ ] Stage 6: archetype choice, with each archetype defined as a slide-type sequence
- [ ] Stage 7: blueprint, slide by slide, with a fidelity level per line
- [ ] Stage 8: verbatim check in code, model review for theology and unsupported claims
- [ ] Hand the approved blueprint to the existing render pipeline

### Phase 4: Editorial review

- [ ] Write the statement of belief that stage 8 checks against
- [ ] Name the theological reviewer
- [ ] Dashboard: approve, edit or reject material items
- [ ] Dashboard: choose a headline and approve the blueprint, with AI-added lines highlighted
- [ ] Show the source passage next to every quoted line

### Phase 5: Publishing (from v1)

- [ ] Save renders to Drive "To review" with `caption.txt`
- [ ] Choose public image storage for Instagram
- [ ] Post approved carousels to Instagram by API
- [ ] TikTok: drafts or by hand until the audit passes
- [ ] Move posted carousels to "Posted" and record each post in `publications`
- [ ] Decide where Edos runs every day (server or scheduled runner)

### Phase 6: Evaluation and feedback

- [ ] Pick 10 past transcripts as the evaluation set
- [ ] Write a scoring rubric: fidelity, theology, hook strength, clarity
- [ ] Score each engine change against the set before release
- [ ] Import post metrics weekly into `metrics`
- [ ] Report which archetypes and hooks earn saves and shares

### Phase 7: Cross-source intelligence (after about 50 transcripts)

- [ ] Add sqlite-vec embeddings for segments and material items
- [ ] Find related ideas across sources
- [ ] Suggest multi-part series
- [ ] Warn before an idea is published again
- [ ] Show which subjects are well covered and which are untouched

## 8. Open questions and risks

### Open questions

- **Rights:** whose sermons and podcasts may we quote, how do we credit them, and when do we need permission?
- **Theological authority:** who signs off, and what statement of belief does the engine check against?
- **Interpretation model:** is DeepSeek good enough for comprehension and validation, or do those two stages need a stronger model? The evaluation set decides.
- **Hosting:** where does Edos run every day? Today it runs on a laptop.
- **Domain name** for Workspace and the privacy pages (from v1).
- **TikTok audit:** apply anyway, but the app may not pass, because it serves one account (from v1).

### Risks

| Risk | Effect | Action |
| --- | --- | --- |
| A quote is credited to the wrong speaker | Loss of trust | Speaker mapping before extraction; quotes must cite a segment |
| AI-added language passes as the speaker's | Breaks the governing principle | Code-checked fidelity levels; AI-added lines need approval |
| A theological error is published | Loss of trust | Statement of belief, stage 8 flags, named human reviewer |
| An imported design drifts from the original | Off-brand posts | Match test and font guard as gates |
| Review becomes the bottleneck | Posting stalls | Verbatim and lightly edited lines auto-approve; a daily review slot |
| Scope grows faster than the build | Nothing ships | Ship phases 1 to 3 on one archetype first, then add the rest |
