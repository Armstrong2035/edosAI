/**
 * The behaviour manifest stays the one place for what shapes how the AI behaves.
 *
 * src/behaviour/ holds the models, the limits, the switches and every prompt,
 * one file for each part. These tests fail when:
 *
 * - a name is in two files of the manifest,
 * - a module outside the manifest declares a name of the manifest, which makes a copy,
 * - a long prompt text appears in the model code outside the manifest,
 * - a file of the manifest imports from the app, which would make imports go in a circle.
 *
 * The check for a long text is a safety net, not a proof: a text under
 * LONG_TEXT characters can slip past it. Every prompt today is longer, or it
 * is a part that a longer prompt uses.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ROOT, SRC, importsOf, longTexts, relative, topLevelNames, tsFiles } from "./source.js";

const MANIFEST = path.join(SRC, "behaviour");

// The code that calls a model, and the MCP server, which an outside model reads.
// A prompt text there belongs in the manifest.
const COVERED = [path.join(SRC, "llm"), path.join(SRC, "tools"), path.join(SRC, "mcp")];

// A text this long is a prompt.
const LONG_TEXT = 200;

/** Each name of the manifest, and the files that declare it. */
function homes(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of tsFiles(MANIFEST)) {
    for (const { name } of topLevelNames(file)) found.set(name, [...(found.get(name) ?? []), relative(file)]);
  }
  return found;
}

test("each name is in one file of the manifest", () => {
  const found = homes();
  assert.ok(found.size > 30, `the manifest has only ${found.size} names`);
  const twice = [...found].filter(([, files]) => files.length > 1);
  assert.deepEqual(twice, []);
});

test("no module outside the manifest declares a name of the manifest", () => {
  const names = homes();
  const copies: string[] = [];
  for (const file of [...tsFiles(SRC), ...tsFiles(path.join(ROOT, "scripts"))]) {
    if (file.startsWith(MANIFEST + path.sep)) continue;
    for (const { name } of topLevelNames(file)) {
      if (names.has(name)) copies.push(`${relative(file)} declares ${name}. Import it from ${names.get(name)![0]}.`);
    }
  }
  assert.deepEqual(copies, []);
});

test("no prompt text outside the manifest", () => {
  const found: string[] = [];
  for (const dir of COVERED) {
    for (const file of tsFiles(dir)) {
      for (const t of longTexts(file, LONG_TEXT)) found.push(`${relative(file)}:${t.line} "${t.start}…"`);
    }
  }
  assert.deepEqual(found, [], "move each text to a file in src/behaviour/prompts/");
});

test("the check finds a prompt in code, and not a comment", () => {
  const sample = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "edos-behaviour-")), "sample.ts");
  const words = "word ".repeat(50);
  fs.writeFileSync(sample, `/** ${words} */\nexport const PROMPT = \`${words}\${1}\`;\n// ${words}\n`);
  try {
    assert.deepEqual(longTexts(sample, LONG_TEXT).map((t) => t.line), [2]);
  } finally {
    fs.rmSync(path.dirname(sample), { recursive: true });
  }
});

test("the manifest imports nothing from the app", () => {
  // Every part of the app can import the manifest, so the manifest must import none of them.
  for (const file of tsFiles(MANIFEST)) {
    const outside = importsOf(file).filter((target) => !target.startsWith(MANIFEST + path.sep));
    assert.deepEqual(outside, [], `${relative(file)} imports from outside src/behaviour/`);
  }
});
