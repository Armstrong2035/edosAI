/** Reads the JSON in a model reply. */

/** A reply that does not have the shape that the step asked for. A model step tries again once. */
export class SchemaViolation extends Error {}

/** Pulls the first JSON object out of a response that may be fenced or prefixed. */
export function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // fall through to brace extraction
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      // fall through
    }
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch (err) {
      // Broken JSON is a bad reply, so the step tries again. An example is a
      // reply in two JSON objects, which the arc finder once gave.
      throw new SchemaViolation(`the reply is not valid JSON: ${(err as Error).message}`);
    }
  }

  throw new SchemaViolation("no JSON object found in response");
}
