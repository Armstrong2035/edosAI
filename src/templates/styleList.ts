import { getTemplate } from "../db/repo.js";
import type { Archetype, TemplateRecord } from "../types.js";
import { fitProblem } from "./archetype.js";

/**
 * A list of styles for a run. The Create form, the transcript settings, an
 * arc and POST /runs all send one. One run shares one archetype across its
 * styles, so an archetype must fit each style of the list.
 */

/**
 * Reads a list of style ids from a request. Each style must belong to the
 * workspace. It returns the ids without repeats, or the message that says what
 * is wrong. A style of another workspace gets the same message as a style that
 * does not exist.
 */
export function readStyleIds(raw: unknown, workspaceId: number): number[] | string {
  if (!Array.isArray(raw) || raw.length === 0) return "select at least one template";
  const ids: number[] = [];
  for (const item of raw) {
    const id = Number(item);
    if (!Number.isInteger(id) || getTemplate(id)?.workspace_id !== workspaceId) return `unknown template id ${String(item)}`;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** The styles of a list that still exist. */
export function stylesOf(ids: number[]): TemplateRecord[] {
  return ids.map((id) => getTemplate(id)).filter((t): t is TemplateRecord => t !== null);
}

/** True when two lists have the same styles, in any order. */
export function sameStyles(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** True when the archetype fits each style of the list. */
export function fitsEveryStyle(archetype: Archetype, styles: TemplateRecord[]): boolean {
  return styles.every((s) => !fitProblem(s.slot_schema, s.name, archetype));
}
