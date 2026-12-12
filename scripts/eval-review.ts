/**
 * Writes evals/cases/<slug>/review.md for each case. The page shows each arc
 * of arcs.json with the text at the start and the end of each range, the
 * links, the segments that no arc uses, and a map of all segments. A person
 * reads it to correct arcs.json.
 *
 *   npm run eval:review              every case
 *   npm run eval:review -- <slug>    one case
 *
 * It refuses a case with a problem in arcs.json and prints every problem.
 */
import fs from "node:fs";
import path from "node:path";
import { CASES_DIR, listCases, loadCase, type GoldArc, type GoldCase } from "../evals/gold.js";
import { formatTime, type Ranges, type Segment } from "../src/transcripts/parse.js";

/** The length of the text that the page shows at each end of a range. */
const EDGE_CHARS = 160;
/** The length of the text for each row of the segment map. */
const MAP_CHARS = 90;

const head = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max)}…`);
const tail = (text: string, max: number) => (text.length <= max ? text : `…${text.slice(-max)}`);
const cell = (text: string) => text.replace(/\|/g, "\\|");

function numbers([a, b]: [number, number]): string {
  return a === b ? `${a}` : `${a}–${b}`;
}

function times(segments: Segment[], [a, b]: [number, number]): string {
  const from = segments[a]!.start;
  return from === null ? "" : ` (${formatTime(from)}–${formatTime(segments[b]!.end)})`;
}

function rangeLines(segments: Segment[], ranges: Ranges): string[] {
  return ranges.flatMap((range) => {
    const [a, b] = range;
    const lines = [`- **${numbers(range)}**${times(segments, range)}`, `  > [${a}] ${head(segments[a]!.text, EDGE_CHARS)}`];
    if (b !== a) lines.push(`  >`, `  > [${b}] ${tail(segments[b]!.text, EDGE_CHARS)}`);
    return lines;
  });
}

function arcSection(c: GoldCase, arc: GoldArc): string[] {
  const titles = new Map(c.gold.arcs.map((a) => [a.id, a.title]));
  const links = c.gold.links
    .filter((l) => l.from === arc.id || l.to === arc.id)
    .map((l) => `- ${l.from} **${l.kind}** ${l.to} (${titles.get(l.from === arc.id ? l.to : l.from)}): ${l.reason}`);
  return [
    `## ${arc.id}. ${arc.title} (${arc.priority})`,
    "",
    `**Central idea:** ${arc.centralIdea}`,
    "",
    ...(arc.contextNote ? [`**Context note** (editorial, not the speaker's words): ${arc.contextNote}`, ""] : []),
    "**Primary segments:**",
    "",
    ...rangeLines(c.segments, arc.primary),
    "",
    ...(arc.context.length ? ["**Context segments:**", "", ...rangeLines(c.segments, arc.context), ""] : []),
    ...(links.length ? ["**Links:**", "", ...links, ""] : []),
  ];
}

/** The arcs that use each segment: "A" for a primary range, "(A)" for a context range. */
function usage(c: GoldCase): string[][] {
  const out: string[][] = c.segments.map(() => []);
  for (const arc of c.gold.arcs) {
    for (const [a, b] of arc.primary) for (let i = a; i <= b; i++) out[i]!.push(arc.id);
    for (const [a, b] of arc.context) for (let i = a; i <= b; i++) out[i]!.push(`(${arc.id})`);
  }
  return out;
}

/** Joins the numbers of the segments that no arc uses into ranges. */
function unused(used: string[][]): Ranges {
  const out: Ranges = [];
  used.forEach((ids, i) => {
    if (ids.length) return;
    const last = out[out.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else out.push([i, i]);
  });
  return out;
}

function render(c: GoldCase): string {
  const { gold, segments } = c;
  const used = usage(c);
  const core = gold.arcs.filter((a) => a.priority === "core").length;
  const last = segments[segments.length - 1]!;
  const gaps = unused(used);
  return [
    `# ${gold.title}: arcs for review`,
    "",
    `${gold.speaker} · ${segments.length} segments${last.end === null ? "" : ` · ${formatTime(last.end)}`} · ` +
      `${core} core arcs, ${gold.arcs.length - core} optional, ${gold.links.length} links · status: **${gold.status}**`,
    "",
    "This page is made from `arcs.json` by `npm run eval:review`. Make your corrections in `arcs.json`, " +
      "then run the command again. `evals/README.md` gives the rubric.",
    "",
    ...gold.arcs.flatMap((arc) => arcSection(c, arc)),
    "## Segments in no arc",
    "",
    "Check that each of these is outside the teaching: a prayer, a song, a greeting or a repeated clip.",
    "",
    ...(gaps.length ? gaps.map((r) => `- ${numbers(r)}${times(segments, r)}: ${head(segments[r[0]]!.text, MAP_CHARS)}`) : ["- (none)"]),
    "",
    "## Segment map",
    "",
    "| # | Time | Arcs | Start of the text |",
    "|---|---|---|---|",
    ...segments.map((s, i) => `| ${i} | ${formatTime(s.start)} | ${used[i]!.join(" ")} | ${cell(head(s.text, MAP_CHARS))} |`),
    "",
  ].join("\n");
}

const slugs = process.argv.slice(2).length ? process.argv.slice(2) : listCases();
if (!slugs.length) {
  console.error(`No cases in ${CASES_DIR}. A case is a folder with transcript.txt and arcs.json.`);
  process.exit(1);
}

let failed = 0;
for (const slug of slugs) {
  let c: GoldCase;
  try {
    c = loadCase(slug);
  } catch (err) {
    console.error(`✗ ${slug}\n${(err as Error).message}\n`);
    failed++;
    continue;
  }
  const out = path.join(CASES_DIR, slug, "review.md");
  fs.writeFileSync(out, render(c));
  console.log(`✓ ${slug}: ${path.relative(process.cwd(), out)}`);
}
process.exit(failed ? 1 : 0);
