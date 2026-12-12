/**
 * The contract of a tool. A tool is one model step or one connector to an
 * outside service, in src/tools/<name>/tool.ts:
 *
 * - It defines its own `Input` and `Output` types and one function,
 *   `async function run(input: Input): Promise<Output>`.
 * - Its Output is `{ ok: true, ... }`, or a Failure with an error code and a
 *   message. It does not throw to the caller.
 * - It does not write to the database. The routes and the pipeline save what
 *   a tool returns.
 *
 * tests/tool-boundaries.test.ts checks the contract and the imports of each tool.
 */

export interface ToolError<Code extends string> {
  code: Code;
  message: string;
}

export interface Failure<Code extends string> {
  ok: false;
  error: ToolError<Code>;
}

export function failure<Code extends string>(code: Code, message: string): Failure<Code> {
  return { ok: false, error: { code, message } };
}

/** The message of an error that a tool caught, to put into its Failure. */
export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
