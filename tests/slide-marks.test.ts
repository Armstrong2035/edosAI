/**
 * The fixed brand text and the marks of additions.
 *
 * A fixed slot takes its text from the brand, and the writer never writes it.
 * The writer may add things that the speaker did not say. The writer lists
 * each addition, and a check in code marks a reference, a quotation or a
 * figure that is not in the input text.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { validateSchema } from "../src/templates/registry.js";
import {
  injectSlide,
  resolveFixedText,
  slotsForSlide,
  usableGuidance,
  withFixedText,
} from "../src/templates/inject.js";
import { checkAgainstInput, markAdditions, readAdditions } from "../src/llm/additions.js";
import { buildSlidesPrompt } from "../src/llm/slidePrompt.js";
import type { LLMSlideResponse, SlotSchema } from "../src/types.js";

const schema = (): SlotSchema =>
  validateSchema(
    "marks-test",
    {
      template_id: "marks-test",
      width: 1080,
      height: 1350,
      min_slides: 3,
      max_slides: 6,
      slots: {
        headline: { type: "short_text", applies_to: "all_slides", soft_char_limit: 80 },
        verse: { type: "paragraph", applies_to: "middle_slides", quote: true },
        body: { type: "paragraph", applies_to: "middle_slides", guidance: "TODO(Bezalel): describe this box." },
        footer: { type: "short_text", applies_to: "all_slides", fixed: "{brand.name}" },
        link: { type: "short_text", applies_to: "last_slide_only", fixed: "{brand.handle|Link in bio}" },
      },
    },
    "html",
  );

const brand = { name: "Morning Bread", handle: "@morningbread", website: "" };

const INPUT =
  "Jesus said you can read the sky but you cannot read the times. " +
  "Look at Matthew 16, where he warns the crowd. The spirit reminds you of all things.";

const reply = (slides: LLMSlideResponse["slides"]): LLMSlideResponse => ({ slide_count: slides.length, slides });

// ------------------------------------------------------------ fixed text --

test("fixed text takes the brand value, or the fallback when the brand has none", () => {
  assert.equal(resolveFixedText("{brand.name}", brand), "Morning Bread");
  assert.equal(resolveFixedText("{brand.handle|Link in bio}", brand), "@morningbread");
  assert.equal(resolveFixedText("{brand.website|Link in bio}", brand), "Link in bio");
  assert.equal(resolveFixedText("Follow {brand.handle}", null), "Follow");
  assert.equal(resolveFixedText("{brand.handle|Link in bio}"), "Link in bio");
});

test("the writer does not write a fixed slot, and a run stores the fixed text of each slide", () => {
  const s = schema();
  assert.deepEqual(slotsForSlide(s, 1, 3), ["headline"]);
  assert.deepEqual(slotsForSlide(s, 2, 3), ["headline", "verse", "body"]);

  const slides = withFixedText(
    [
      { slide_index: 1, headline: "One" },
      { slide_index: 2, headline: "Two", verse: "v", body: "b" },
      { slide_index: 3, headline: "Three" },
    ],
    s,
    brand,
  );
  assert.equal(slides[0]!.footer, "Morning Bread");
  assert.equal(slides[0]!.link, undefined, "the link renders on the last slide only");
  assert.equal(slides[2]!.link, "@morningbread");
});

test("a slide shows its stored fixed text, and a preview with no brand shows the fallback", () => {
  const s = schema();
  const html = "<p>{{headline}}</p><a>{{link}}</a><footer>{{footer}}</footer>";
  const stored = injectSlide(html, s, { slide_index: 3, headline: "End", link: "@morningbread", footer: "Morning Bread" }, 3);
  assert.equal(stored, "<p>End</p><a>@morningbread</a><footer>Morning Bread</footer>");
  const preview = injectSlide(html, s, { slide_index: 3, headline: "End" }, 3);
  assert.equal(preview, "<p>End</p><a>Link in bio</a><footer></footer>");
  const middle = injectSlide(html, s, { slide_index: 2, headline: "Mid", link: "@morningbread" }, 3);
  assert.equal(middle, "<p>Mid</p><a></a><footer></footer>", "a fixed slot shows only on its own slides");
});

test("the prompt leaves out the fixed slots and the placeholder guidance", () => {
  const prompt = buildSlidesPrompt(INPUT, schema(), 0);
  assert.doesNotMatch(prompt, /"footer"|"link"/);
  assert.doesNotMatch(prompt, /TODO\(Bezalel\)/);
  assert.match(prompt, /"verse"/);
  assert.equal(usableGuidance("TODO(Bezalel): fill me"), "");
  assert.equal(usableGuidance(" Name the verse. "), "Name the verse.");
});

test("the prompt gives the writing style of the brand only when the brand has one", () => {
  const style = "- Story: Give each middle slide one point.";
  assert.match(buildSlidesPrompt(INPUT, schema(), 0, undefined, { writingStyle: style }), /WRITING STYLE:[\s\S]*Give each middle slide one point\./);
  assert.doesNotMatch(buildSlidesPrompt(INPUT, schema(), 0, undefined, { writingStyle: "  " }), /WRITING STYLE:/);
});

test("the prompt gives the feel of the run only when the run has one", () => {
  assert.match(
    buildSlidesPrompt(INPUT, schema(), 0, undefined, { feel: "calm and hopeful" }),
    /FEEL:\nThe person wants this carousel to feel like this: calm and hopeful\n/,
  );
  assert.doesNotMatch(buildSlidesPrompt(INPUT, schema(), 0, undefined, { feel: " " }), /FEEL:/);
  assert.doesNotMatch(buildSlidesPrompt(INPUT, schema(), 0), /FEEL:/);
});

test("the schema check refuses bad fixed text and a bad quote flag", () => {
  const withSlot = (slot: Record<string, unknown>) => () =>
    validateSchema(
      "bad",
      { template_id: "bad", width: 10, height: 10, min_slides: 1, max_slides: 2, slots: { x: { applies_to: "all_slides", ...slot } } },
      "html",
    );
  assert.throws(withSlot({ type: "short_text", fixed: "" }), /fixed value that is not a text/);
  assert.throws(withSlot({ type: "short_text", fixed: "{brand.email}" }), /brand/);
  assert.throws(withSlot({ type: "image", fixed: "{brand.name}" }), /short_text or paragraph/);
  assert.throws(withSlot({ type: "short_text", fixed: "{brand.name}", guidance: "Write it." }), /guidance has no effect/);
  assert.throws(withSlot({ type: "short_text", quote: "yes" }), /not true or false/);
  assert.throws(withSlot({ type: "image", quote: true }), /short_text or paragraph/);
  assert.throws(withSlot({ type: "short_text", quote: true, fixed: "{brand.name}" }), /cannot be a quote/);
  assert.throws(withSlot({ type: "short_text", figures: "yes" }), /figures value that is not true or false/);
  assert.throws(withSlot({ type: "auto", figures: true }), /holds no figures/);
  assert.throws(withSlot({ type: "short_text", figures: true, fixed: "{brand.name}" }), /cannot hold figures/);
  assert.doesNotThrow(withSlot({ type: "image", figures: true }));
  assert.doesNotThrow(withSlot({ type: "short_text", fixed: "Join the study" }));
});

// ------------------------------------------------------------- additions --

test("the writer's list keeps only real slots with a note, once each", () => {
  const content = reply([
    { slide_index: 1, headline: "Read the times" },
    { slide_index: 2, headline: "Two", verse: "v", body: "b" },
    { slide_index: 3, headline: "End" },
  ]);
  const listed = readAdditions(
    {
      additions: [
        { slide_index: 2, slot: "body", note: "  Edos added the example of a weather app.  " },
        { slide_index: 2, slot: "body", note: "A second note for the same box." },
        { slide_index: 1, slot: "footer", note: "A fixed slot is not the writer's." },
        { slide_index: 9, slot: "headline", note: "No such slide." },
        { slide_index: 3, slot: "headline", note: "" },
        "not an object",
      ],
    },
    content,
    schema(),
  );
  assert.deepEqual(listed, [{ slide_index: 2, slot: "body", note: "Edos added the example of a weather app.", by: "writer" }]);
  assert.deepEqual(readAdditions({}, content, schema()), []);
});

test("the check marks a verse, a reference and a quotation that the speaker did not give", () => {
  const content = reply([
    { slide_index: 1, headline: "You can read the sky" },
    { slide_index: 2, headline: "Matthew 16:3", verse: "Ye can discern the face of the sky; but can ye not discern the signs of the times?", body: "b" },
    { slide_index: 3, headline: "As Paul wrote in Romans 8:28" },
    { slide_index: 4, headline: 'He said "the spirit reminds you of all things"' },
    { slide_index: 5, headline: 'He said "God works in every season of life"' },
  ]);
  const marks = checkAgainstInput(content, schema(), INPUT);
  const at = (slide: number, slot: string) => marks.find((m) => m.slide_index === slide && m.slot === slot);

  assert.equal(at(1, "headline"), undefined, "a headline with no quotation marks is free text");
  assert.match(at(2, "headline")!.note, /Matthew 16 but not verse 3/);
  assert.equal(at(2, "verse")!.note, "These words are not in the transcript.");
  assert.match(at(3, "headline")!.note, /Romans 8:28 is not in the transcript/);
  assert.equal(at(4, "headline"), undefined, "the quotation is the speaker's own words");
  assert.equal(at(5, "headline")!.note, "The quoted words are not in the transcript.");
  assert.ok(marks.every((m) => m.by === "check"));
});

test("the check marks a figure that is not in the input text, in digits or in words", () => {
  const figures = validateSchema(
    "figures-test",
    {
      template_id: "figures-test",
      width: 1080,
      height: 1350,
      min_slides: 3,
      max_slides: 6,
      visuals: { mode: "chart" },
      slots: {
        headline: { type: "short_text", applies_to: "all_slides" },
        figure: { type: "short_text", applies_to: "middle_slides", figures: true },
        chart: { type: "image", applies_to: "middle_slides", figures: true },
      },
    },
    "html",
  );
  const input =
    "On Monday one post reached a thousand people, on Tuesday seven hundred and twenty, and by Wednesday 420. " +
    "Twenty five percent of them came back. We spent $4,500 on it.";
  const content = reply([
    { slide_index: 1, headline: "Week 1 of 52" },
    { slide_index: 2, headline: "h", figure: "25%", chart: "Mon = 1,000 | Tue = 720 | Wed = 420*" },
    { slide_index: 3, headline: "h", figure: "$4.5k", chart: "Week 1 = 12 | Week 2 = 19" },
    { slide_index: 4, headline: "h", figure: "3x", chart: "Mon = 1,000 | Tue = 650" },
    { slide_index: 5, headline: "End" },
  ]);
  const marks = checkAgainstInput(content, figures, input);
  const at = (slide: number, slot: string) => marks.find((m) => m.slide_index === slide && m.slot === slot);

  assert.equal(at(1, "headline"), undefined, "a slot without the figures flag is free text");
  assert.equal(at(2, "figure"), undefined, "twenty five in words is 25");
  assert.equal(at(2, "chart"), undefined, "a thousand and seven hundred and twenty are 1,000 and 720");
  assert.equal(at(3, "figure"), undefined, "4.5k is 4,500");
  // The numbers of the labels, such as the 1 of "Week 1", are not figures. Only the values count.
  assert.equal(at(3, "chart")!.note, "These numbers are not in the transcript: 12, 19. Check them.");
  assert.equal(at(4, "figure")!.note, "These numbers are not in the transcript: 3. Check them.");
  assert.equal(at(4, "chart")!.note, "These numbers are not in the transcript: 650. Check them.");
});

test("a verse that the speaker read is not marked", () => {
  const content = reply([
    { slide_index: 1, headline: "Start" },
    { slide_index: 2, headline: "Two", verse: "You can read the sky but you cannot read the times.", body: "b" },
    { slide_index: 3, headline: "End" },
  ]);
  assert.deepEqual(checkAgainstInput(content, schema(), INPUT), []);
});

test("the writer's note wins over a mark of the check on the same slot", () => {
  const content = reply([
    { slide_index: 1, headline: "Start" },
    { slide_index: 2, headline: "Two", verse: "Every good gift is from above.", body: "b" },
    { slide_index: 3, headline: "End" },
  ]);
  const marks = markAdditions(
    { additions: [{ slide_index: 2, slot: "verse", note: "Edos quoted James 1:17 from memory." }] },
    content,
    schema(),
    INPUT,
  );
  assert.deepEqual(marks, [{ slide_index: 2, slot: "verse", note: "Edos quoted James 1:17 from memory.", by: "writer" }]);
});
