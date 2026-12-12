/**
 * The reference set for the arc finder. Each case is a folder in evals/cases/
 * with the transcript and the arcs and links that a human editor expects
 * (arcs.json). evals/README.md gives the rubric.
 *
 * The arcs name segments by number, so the file keeps a fingerprint of the
 * segments. When the parser cuts the transcript in a different way, the
 * fingerprint changes and loadCase refuses the case, because the numbers in
 * arcs.json then point at the wrong text.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanRanges, parseTranscript, type Ranges, type Segment } from "../src/transcripts/parse.js";

export const CASES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "cases");

export const LINK_KINDS = ["supports", "explains", "qualifies", "extends", "applies", "answers"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** A core arc must be found. An optional arc can be found or not, with no effect on the score. */
export const PRIORITIES = ["core", "optional"] as const;
export type Priority = (typeof PRIORITIES)[number];

/** A draft is not yet checked by a person. Only a reviewed case counts in a score. */
export const STATUSES = ["draft", "reviewed"] as const;
export type GoldStatus = (typeof STATUSES)[number];

export interface GoldArc {
  id: string;
  title: string;
  /** One sentence: the claim of the arc, not its topic. */
  centralIdea: string;
  priority: Priority;
  /** The segments that carry the arc. */
  primary: Ranges;
  /** Segments that a reader needs for the setting, but that are not the arc itself. */
  context: Ranges;
  /** Editorial facts that the speaker does not say, such as a Bible reference or a correction. */
  contextNote: string;
}

export interface GoldLink {
  from: string;
  to: string;
  kind: LinkKind;
  reason: string;
}

export interface GoldFile {
  title: string;
  speaker: string;
  status: GoldStatus;
  segments: { count: number; fingerprint: string };
  arcs: GoldArc[];
  links: GoldLink[];
}

export interface GoldCase {
  slug: string;
  segments: Segment[];
  gold: GoldFile;
}

export function fingerprint(segments: Segment[]): string {
  return createHash("sha256").update(JSON.stringify(segments)).digest("hex").slice(0, 16);
}

export function listCases(): string[] {
  if (!fs.existsSync(CASES_DIR)) return [];
  return fs
    .readdirSync(CASES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(CASES_DIR, d.name, "transcript.txt")))
    .map((d) => d.name)
    .sort();
}

export function readSegments(slug: string): Segment[] {
  return parseTranscript(fs.readFileSync(path.join(CASES_DIR, slug, "transcript.txt"), "utf8")).segments;
}

/** Reads a case. It throws with every problem in arcs.json, so that one run shows them all. */
export function loadCase(slug: string): GoldCase {
  const segments = readSegments(slug);
  const file = path.join(CASES_DIR, slug, "arcs.json");
  const gold: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  const problems = problemsOf(gold, segments);
  if (problems.length) throw new Error(`${file} has ${problems.length} problem(s):\n- ${problems.join("\n- ")}`);
  return { slug, segments, gold: gold as GoldFile };
}

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => list.includes(v as T);

function rangeProblems(raw: unknown, count: number, where: string, required: boolean): string[] {
  if (!required && Array.isArray(raw) && raw.length === 0) return [];
  try {
    cleanRanges(raw, count);
    return [];
  } catch (err) {
    return [`${where}: ${(err as Error).message}`];
  }
}

function arcProblems(arc: unknown, at: number, count: number): string[] {
  if (!isObject(arc)) return [`arcs[${at}] is not an object`];
  const where = `arc ${isText(arc.id) ? arc.id : `#${at}`}`;
  const out: string[] = [];
  if (!isText(arc.id)) out.push(`${where}: "id" is empty`);
  if (!isText(arc.title)) out.push(`${where}: "title" is empty`);
  if (!isText(arc.centralIdea)) out.push(`${where}: "centralIdea" is empty`);
  if (!isOneOf(PRIORITIES, arc.priority)) out.push(`${where}: "priority" must be one of ${PRIORITIES.join(", ")}`);
  if (typeof arc.contextNote !== "string") out.push(`${where}: "contextNote" must be a text, or ""`);
  out.push(...rangeProblems(arc.primary, count, `${where} primary`, true));
  out.push(...rangeProblems(arc.context, count, `${where} context`, false));
  return out;
}

function linkProblems(link: unknown, at: number, ids: Set<string>): string[] {
  if (!isObject(link)) return [`links[${at}] is not an object`];
  const where = `link ${String(link.from)} → ${String(link.to)}`;
  const out: string[] = [];
  if (!isText(link.from) || !ids.has(link.from)) out.push(`${where}: "from" is not an arc id`);
  if (!isText(link.to) || !ids.has(link.to)) out.push(`${where}: "to" is not an arc id`);
  if (link.from === link.to) out.push(`${where}: an arc cannot link to itself`);
  if (!isOneOf(LINK_KINDS, link.kind)) out.push(`${where}: "kind" must be one of ${LINK_KINDS.join(", ")}`);
  if (!isText(link.reason)) out.push(`${where}: "reason" is empty`);
  return out;
}

export function problemsOf(gold: unknown, segments: Segment[]): string[] {
  if (!isObject(gold)) return ["the file is not a JSON object"];
  const out: string[] = [];
  if (!isText(gold.title)) out.push(`"title" is empty`);
  if (!isText(gold.speaker)) out.push(`"speaker" is empty`);
  if (!isOneOf(STATUSES, gold.status)) out.push(`"status" must be one of ${STATUSES.join(", ")}`);

  const seg = isObject(gold.segments) ? gold.segments : {};
  const actual = fingerprint(segments);
  if (seg.count !== segments.length || seg.fingerprint !== actual) {
    out.push(
      `the segments changed: the file has ${String(seg.count)} with fingerprint ${String(seg.fingerprint)}, ` +
        `the parser now gives ${segments.length} with fingerprint ${actual}. Check every range before you update them.`,
    );
  }

  const arcs = Array.isArray(gold.arcs) ? gold.arcs : [];
  if (!arcs.length) out.push(`"arcs" is empty`);
  arcs.forEach((arc, i) => out.push(...arcProblems(arc, i, segments.length)));

  const ids = arcs.filter(isObject).map((a) => a.id).filter(isText);
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) out.push(`the arc id ${id} is used twice`);
    seen.add(id);
  }

  const links = Array.isArray(gold.links) ? gold.links : [];
  links.forEach((link, i) => out.push(...linkProblems(link, i, seen)));
  return out;
}
