/**
 * Fills in the {names} of a prompt template from src/behaviour/prompts/.
 *
 * A name is lower case letters and underscores, so the JSON examples in a
 * prompt ({"ideas": ...} or { "slide_index": 1 }) stay as they are. The fill
 * is one pass: a value that holds a {name}, such as a transcript, stays as it is.
 */

const NAME = /\{([a-z_]+)\}/g;

/** Throws when the template needs a value that is not given, or a value is not used. */
export function fillPrompt(template: string, values: Record<string, string | number>): string {
  const used = new Set<string>();
  const filled = template.replace(NAME, (_match, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`the prompt needs a value for {${name}}`);
    used.add(name);
    return String(value);
  });
  const unused = Object.keys(values).filter((name) => !used.has(name));
  if (unused.length) throw new Error(`the prompt has no place for ${unused.map((n) => `{${n}}`).join(", ")}`);
  return filled;
}
