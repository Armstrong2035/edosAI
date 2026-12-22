import fs from "node:fs";
import { parseEnv } from "node:util";

/**
 * Loads a .env file into the environment, as process.loadEnvFile does. A
 * variable that the shell already set keeps its value.
 *
 * Why not process.loadEnvFile: it keeps a UTF-8 byte order mark (BOM) at the
 * start of the file. The first key then starts with "﻿", and the app
 * does not find it. Notepad and PowerShell 5.1 can write that mark. On
 * 2026-12-21 the mark hid DEEPSEEK_API_KEY, so the app ran with the offline
 * mock, and each idea got the first words of its part as its title.
 */

const BYTE_ORDER_MARK = /^﻿/;

/** The variables of a .env text. A byte order mark at the start is not part of the first key. */
export function parseEnvText(text: string): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const [key, value] of Object.entries(parseEnv(text.replace(BYTE_ORDER_MARK, "")))) {
    if (value !== undefined) variables[key] = value;
  }
  return variables;
}

/**
 * Copies the variables of the file into env, but not over a variable that
 * env already has. Returns false when the file does not exist.
 */
export function loadEnvFile(file: string, env: NodeJS.ProcessEnv = process.env): boolean {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw new Error(`The environment file ${file} could not be read: ${(err as Error).message}`);
  }
  for (const [key, value] of Object.entries(parseEnvText(text))) {
    if (env[key] === undefined) env[key] = value;
  }
  return true;
}
