# The behaviour manifest

This folder holds everything that shapes how the AI behaves. There is one file for each part:

- `models.ts`: which model does which job, and how it reads or writes.
- `limits.ts`: every number that bounds a model step or a reply.
- `switches.ts`: every setting that turns a model step on or off.
- `prompts/`: every instruction text that a model reads. There is one file for each reader:
  - `slides.ts`: the slide writer (DeepSeek). It writes the slides and rewrites a slot that overflows.
    It lists each addition that the transcript does not say, and it follows the writing style of
    the brand when the brand has one.
  - `covers.ts`: the cover options (the slide writer). After a carousel is done, the writer
    writes other covers for slide 1, each from its own angle.
  - `ideas.ts`: the idea finder and the refiner (DeepSeek). The refiner changes one arc or one
    idea. Only `npm run eval` uses the idea finder, as the baseline for the arc finder.
  - `arcs.ts`: the arc finder (DeepSeek). It maps a transcript and finds its narrative arcs.
    The app uses it for each new transcript. Its rules follow the rubric in `evals/README.md`.
  - `vision.ts`: the layout checker (OpenAI). It reads one rendered slide.
  - `pictureStyle.ts`: the picture reader (OpenAI). It reads a picture that a person likes and
    chooses the fonts, the texture and the corners of a style. The code reads the colours.
  - `intel.ts`: the carousel intelligence module (OpenAI vision + DeepSeek). It deconstructs outlier carousels and writes cross-platform studies.
    It also finds the writing style of the top posts, as rules that the slide writer can follow.
    It also decides if one post is what a research request looks for (`match_post`, for `npm run research`).
    `models.ts` picks the model that reads the slides (`MATCH_POST_VISION`).
  - `visuals.ts`: the slide-art generator (3D objects, a 3D mascot, flat 2D illustrations, the
    comic ink drawings of Comic Strip, the marker sketches of Whiteboard, the photographs of
    Revibe Photo, Riso Zine and Scrapbook, the film stills of Cinematic, or the old photos of
    Archive) and the character-sheet generator
    (OpenAI GPT Image). The feel of a run reaches each slide image as its mood. The film look of
    a Cinematic style reaches each of its stills as its colour grade, and the ink set of a Comic
    Strip style reaches each of its drawings. A Riso Zine photo gets the light that its two-ink
    halftone needs, a Scrapbook photo gets the light of its paper, and an Archive photo gets the
    print of its archive look.
  - `mcp.ts`: an outside assistant, such as Claude, that uses Edos through the MCP server
    (`src/mcp/`). It reads the instructions of the server and the description of each tool and
    each input. Edos does not choose this model.

To change how the AI behaves, change it here. Import each name from its own file, for example
`import { MAX_IDEAS } from "../behaviour/limits.js"`. Never copy a value or a text into a module.

A prompt is a template. Its `{names}` are filled in by the calling code with `fillPrompt` from
`src/llm/fill.ts`. The code that builds the data for a prompt (the transcript segments, the slot
schema, the archetype list) stays in its own module.

`src/config.ts` merges each default here with its environment variable. Each setting has the
name of its environment variable, for example `DEEPSEEK_MODEL`. The code reads the merged value
from `config`.

No file in this folder imports from the app. `tests/behaviour.test.ts` checks these rules.

## What is not here, and where it is

- The API keys and the provider address: `src/config.ts` and `src/app.config.ts`.
- The archetypes: the `archetypes` table, seeded from `archetypes/starters.json`. They are data
  that the slide prompt and the idea prompt use.
- The slot schema of each style: `templates/<slug>/schema.json`. It is data that the slide
  prompt uses, and the guidance of each slot comes from it. A slot with `fixed` text gets its
  text from the brand, and the writer never sees it.
- The writing style of each brand: the `writing_style` column of the `brands` table. A person
  saves it from a Research report or types it on the Brands screen. The slide prompt uses it.
- The settings that do not change the AI: the render, the pipeline, the match test and the
  YouTube connector, in `src/app.config.ts`.
