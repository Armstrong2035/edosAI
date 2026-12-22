/**
 * The .env loader. A byte order mark at the start of the file once hid
 * DEEPSEEK_API_KEY, so the app found ideas with the offline mock.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadEnvFile, parseEnvText } from "../src/envFile.js";

test("a byte order mark at the start does not change the first key", () => {
  const variables = parseEnvText("﻿DEEPSEEK_API_KEY=sk-test\nOPENAI_API_KEY=sk-other\n");
  assert.deepEqual(Object.keys(variables), ["DEEPSEEK_API_KEY", "OPENAI_API_KEY"]);
  assert.equal(variables.DEEPSEEK_API_KEY, "sk-test");
});

test("a file with no byte order mark reads the same", () => {
  assert.deepEqual(parseEnvText("A_KEY=one\n# a comment\nB_KEY=\"two words\"\n"), { A_KEY: "one", B_KEY: "two words" });
});

test("loadEnvFile keeps a variable that the shell already set", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edos-env-"));
  const file = path.join(dir, ".env");
  fs.writeFileSync(file, "﻿DEEPSEEK_API_KEY=from-file\nSHELL_KEY=from-file\n", "utf8");
  const env: NodeJS.ProcessEnv = { SHELL_KEY: "from-shell" };
  try {
    assert.equal(loadEnvFile(file, env), true);
    assert.equal(env.DEEPSEEK_API_KEY, "from-file");
    assert.equal(env.SHELL_KEY, "from-shell");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("loadEnvFile returns false when the file does not exist", () => {
  const env: NodeJS.ProcessEnv = {};
  assert.equal(loadEnvFile(path.join(os.tmpdir(), "edos-no-such-dir", ".env"), env), false);
  assert.deepEqual(env, {});
});
