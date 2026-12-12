/**
 * The tools keep the rules that let one tool break without breaking the others.
 *
 * The contract is in src/tools/contract.ts:
 *
 * 1. A tool imports only the manifest (src/behaviour/), src/config.ts,
 *    src/types.ts, the model layer (src/llm/), the shared domain modules in
 *    SHARED, src/tools/contract.ts, and the files in its own folder. It never
 *    imports another tool.
 * 2. A tool does not write to the database. So it never imports src/db/, a
 *    store, the server, the pipeline, or the database package.
 * 3. Each tool folder has a tool.ts with its own Input and Output types and an
 *    async run(), and the registry lists that run() under the folder's name.
 *
 * The model layer keeps rule 2 too, because every tool can import it.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { SRC, importsOf, relative, topLevelNames, tsFiles } from "./source.js";

const TOOLS_DIR = path.join(SRC, "tools");
const LLM_DIR = path.join(SRC, "llm");

// Pure domain code with no database and no server: the transcript segments and
// the template and archetype rules.
const SHARED = ["transcripts/parse.ts", "templates/inject.ts", "templates/archetype.ts"].map((p) => path.join(SRC, p));

const ALLOWED_FILES = [path.join(SRC, "config.ts"), path.join(SRC, "types.ts"), path.join(TOOLS_DIR, "contract.ts"), ...SHARED];
const ALLOWED_DIRS = [path.join(SRC, "behaviour"), LLM_DIR];

// The raw database client. A module that holds it can write.
const FORBIDDEN_PACKAGES = ["better-sqlite3"];

// Model SDKs belong in src/llm/ so every live call passes through the gateway.
const MODEL_SDKS = ["openai"];

function toolFolders(): string[] {
  return fs
    .readdirSync(TOOLS_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(TOOLS_DIR, e.name))
    .sort();
}

/** True when a module in `ownDir` may not import `target` (an absolute .ts path or a package name). */
function breaksARule(target: string, ownDir: string): boolean {
  if (!path.isAbsolute(target)) {
    if (FORBIDDEN_PACKAGES.includes(target)) return true;
    return ownDir !== LLM_DIR && MODEL_SDKS.includes(target);
  }
  if (target.startsWith(ownDir + path.sep)) return false;
  if (ALLOWED_FILES.includes(target)) return false;
  return !ALLOWED_DIRS.some((dir) => target.startsWith(dir + path.sep));
}

test("each tool imports only what the rules allow", () => {
  const broken: string[] = [];
  for (const folder of toolFolders()) {
    for (const file of tsFiles(folder)) {
      for (const target of importsOf(file)) {
        if (breaksARule(target, folder)) broken.push(`${relative(file)} imports ${path.isAbsolute(target) ? relative(target) : target}`);
      }
    }
  }
  assert.deepEqual(broken, []);
});

test("the model layer imports only what a tool may import", () => {
  const broken: string[] = [];
  for (const file of tsFiles(LLM_DIR)) {
    for (const target of importsOf(file)) {
      if (breaksARule(target, LLM_DIR)) broken.push(`${relative(file)} imports ${path.isAbsolute(target) ? relative(target) : target}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("each tool folder follows the contract", async () => {
  const { TOOLS } = (await import(pathToFileURL(path.join(TOOLS_DIR, "registry.ts")).href)) as {
    TOOLS: Record<string, unknown>;
  };
  const folders = toolFolders();
  assert.ok(folders.length > 0);
  for (const folder of folders) {
    const name = path.basename(folder);
    const toolFile = path.join(folder, "tool.ts");
    assert.ok(fs.existsSync(toolFile), `${name} has no tool.ts`);

    // Its own types and its run(), declared in its tool.ts, not borrowed from elsewhere.
    const declared = topLevelNames(toolFile).filter((n) => n.exported);
    const has = (n: string, kind: string) => declared.some((d) => d.name === n && d.kind === kind);
    assert.ok(has("Input", "type"), `${name}/tool.ts declares no Input type`);
    assert.ok(has("Output", "type"), `${name}/tool.ts declares no Output type`);
    assert.ok(has("run", "async function"), `${name}/tool.ts declares no async run()`);

    const module = (await import(pathToFileURL(toolFile).href)) as { run: unknown };
    assert.equal(TOOLS[name], module.run, `the registry does not list ${name}`);
  }
  assert.deepEqual(Object.keys(TOOLS).sort(), folders.map((f) => path.basename(f)).sort(), "the registry lists a tool with no folder");
});

test("the check catches a broken rule", () => {
  const own = path.join(TOOLS_DIR, "find_ideas");
  const at = (p: string) => path.join(SRC, p);
  assert.ok(breaksARule(at("tools/refine_idea/tool.ts"), own), "another tool");
  assert.ok(breaksARule(at("tools/registry.ts"), own), "the registry");
  assert.ok(breaksARule(at("db/repo.ts"), own), "the database");
  assert.ok(breaksARule(at("transcripts/store.ts"), own), "a store");
  assert.ok(breaksARule(at("pipeline/runner.ts"), own), "the pipeline");
  assert.ok(breaksARule(at("server/routes.ts"), own), "the server");
  assert.ok(breaksARule("better-sqlite3", own), "the database package");
  assert.ok(breaksARule("openai", own), "a model SDK outside src/llm/");
  assert.ok(!breaksARule("openai", LLM_DIR), "a model SDK inside src/llm/");
  assert.ok(!breaksARule(at("tools/find_ideas/mock.ts"), own), "its own folder");
  assert.ok(!breaksARule(at("llm/ideaParts.ts"), own), "the model layer");
  assert.ok(!breaksARule(at("behaviour/limits.ts"), own), "the manifest");
  assert.ok(!breaksARule(at("transcripts/parse.ts"), own), "a shared domain module");
  assert.ok(!breaksARule("youtube-transcript", own), "an outside package");
});
