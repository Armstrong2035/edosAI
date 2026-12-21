/**
 * The Revibe art mix: the writer starts each art brief with a kind (mascot, symbol, diagram,
 * portrait or scene), and generate_slide_art draws each kind with its own prompt.
 * The tool runs offline here, so each test reads the prompt that the tool returns.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBrandDirectionInput } from "../src/directions/registry.js";
import { compileRevibeDirection } from "../src/directions/revibe.js";
import { PNG } from "pngjs";
import { TOOLS } from "../src/tools/registry.js";
import type { ArtMode } from "../src/types.js";

const MASCOT = "A loaf of bread with a baker's hat";

async function promptFor(mode: ArtMode, visualBrief: string, characterBrief?: string, mood?: string): Promise<string> {
  const out = await TOOLS.generate_slide_art({ kind: "slide_art", mode, visualBrief, characterBrief, mood, mock: true });
  assert.ok(out.ok, JSON.stringify(out.ok ? "" : out.error));
  return out.prompt;
}

test("each art kind gets its own prompt in the 3D or the flat 2D style, with the label removed", async () => {
  const diagram = await promptFor("3d_object", "diagram: three blocks that climb like stairs, with an arrow up");
  assert.match(diagram, /isolated 3D studio diagram/);
  assert.match(diagram, /Stylized 3D studio vinyl/);
  assert.match(diagram, /\nthree blocks that climb like stairs/);
  assert.doesNotMatch(diagram, /diagram: three/);

  const portrait = await promptFor("2d_object", "Portrait: a tired farmer at dawn with a hoe on one shoulder");
  assert.match(portrait, /isolated flat 2D head-and-shoulders portrait/);
  assert.match(portrait, /Flat 2D editorial spot illustration/);
  assert.match(portrait, /never the likeness of a real, living person/);
  assert.doesNotMatch(portrait, /3D studio/);

  const scene = await promptFor("3d_object", "scene: two friends share one umbrella in the rain");
  assert.match(scene, /isolated 3D studio scene cutout/);

  const symbol = await promptFor("2d_object", "symbol: a white paper plane flying upward");
  assert.match(symbol, /isolated flat 2D illustration of a visual metaphor/);
});

test("a mascot style draws the mascot only on a mascot slide", async () => {
  const mascot = await promptFor("3d_mascot", "mascot: the loaf kneads its own dough", MASCOT);
  assert.match(mascot, /recurring brand mascot/);
  assert.match(mascot, /A loaf of bread with a baker's hat/);

  const diagram = await promptFor("3d_mascot", "diagram: a scale with one heavy side", MASCOT);
  assert.match(diagram, /isolated 3D studio diagram/);
  assert.doesNotMatch(diagram, /mascot/);
});

test("a brief with no kind keeps the old art: the mascot in a mascot style, else a symbol", async () => {
  assert.match(await promptFor("3d_mascot", "The loaf waves from an oven door", MASCOT), /recurring brand mascot/);
  assert.match(await promptFor("3d_object", "A golden key in a lock"), /3D studio visual metaphor cutout/);
});

test("the feel of the run reaches each slide image as its mood", async () => {
  const withMood = await promptFor("3d_object", "symbol: a lit candle", undefined, "calm and hopeful");
  assert.match(withMood, /Mood of the whole carousel[^\n]*:\ncalm and hopeful$/);
  assert.doesNotMatch(await promptFor("3d_object", "symbol: a lit candle"), /Mood of the whole carousel/);
});

test("the photo mode makes a photograph of each kind, and turns a diagram or a mascot into a still life", async () => {
  const portrait = await promptFor("photo", "portrait: a tired farmer at dawn with a hoe on one shoulder");
  assert.match(portrait, /a portrait of one person from the chest up/);
  assert.match(portrait, /Editorial documentary photograph/);
  assert.match(portrait, /The top fifth and the bottom third stay calm/);
  assert.match(portrait, /\na tired farmer at dawn/);
  assert.doesNotMatch(portrait, /Stylized 3D studio vinyl|Flat 2D editorial spot illustration|backdrop/i);

  assert.match(await promptFor("photo", "scene: two friends share one umbrella in the rain"), /people in one clear moment/);
  for (const brief of ["diagram: three blocks that climb like stairs", "mascot: a loaf waves", "a golden key in a lock"]) {
    assert.match(await promptFor("photo", brief), /a still life of one object/, brief);
  }

  const withMood = await promptFor("photo", "symbol: a lit candle", undefined, "calm and hopeful");
  assert.match(withMood, /Mood of the whole carousel[^\n]*:\ncalm and hopeful$/);
});

test("the photo mode returns an opaque photo, and the other modes a cutout", async () => {
  const photo = await TOOLS.generate_slide_art({ kind: "slide_art", mode: "photo", visualBrief: "scene: a market", mock: true });
  const cutout = await TOOLS.generate_slide_art({ kind: "slide_art", mode: "2d_object", visualBrief: "symbol: a key", mock: true });
  assert.ok(photo.ok && cutout.ok);
  const alphaOf = (bytes: Buffer) => {
    const png = PNG.sync.read(bytes);
    return png.data[3];
  };
  assert.equal(alphaOf(photo.imageBuffer), 255, "the corner of a photo is not see-through");
  assert.equal(alphaOf(cutout.imageBuffer), 0, "the corner of a cutout is see-through");
});

test("a mascot label in a style with no mascot draws a symbol", async () => {
  const prompt = await promptFor("2d_object", "mascot: a cheerful loaf waves hello");
  assert.match(prompt, /isolated flat 2D illustration of a visual metaphor/);
  assert.match(prompt, /\na cheerful loaf waves hello/);
});

test("the Revibe writer rules list the art kinds, and the mascot only in the style with a mascot", () => {
  const input = parseBrandDirectionInput({
    direction_id: "revibe",
    brand_name: "Crumb House",
    visual_mode: "3d_mascot",
    character_brief: MASCOT,
    editions: ["3d_flyer", "2d_flyer"],
  });
  const [flyer3d, flyer2d] = compileRevibeDirection(input, (_edition, suffix) => `crumb-house-${suffix}`);
  assert.ok(flyer3d && flyer2d);

  const rules3d = flyer3d.schema.slots.art?.guidance ?? "";
  for (const kind of ["mascot (", "symbol (", "diagram (", "portrait (", "scene ("]) assert.ok(rules3d.includes(kind), kind);
  assert.match(rules3d, /Use mascot on slide 1/);
  assert.match(rules3d, /never the same kind on two slides in a row/);
  // The variety rule: the setting and the people change from slide to slide.
  assert.match(rules3d, /Change the setting, the light and the main colour/);
  assert.match(rules3d, /range of skin tones, ages and genders/);
  assert.match(flyer3d.schema.slide_types?.purple_cow?.guidance ?? "", /The art is the mascot\./);

  const rules2d = flyer2d.schema.slots.art?.guidance ?? "";
  assert.match(rules2d, /flat 2D illustration/);
  assert.doesNotMatch(rules2d, /mascot/);
  assert.doesNotMatch(flyer2d.schema.slide_types?.purple_cow?.guidance ?? "", /mascot/);

  const sampleArt = flyer3d.originalCopy.slides.map((slide) => String(slide.art ?? "").split(":")[0]);
  assert.deepEqual(sampleArt.slice(0, 5), ["mascot", "scene", "diagram", "portrait", "symbol"]);
});
