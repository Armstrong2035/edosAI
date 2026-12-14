/**
 * Scores an arc finder against the reference arcs in evals/cases/.
 * evals/README.md gives the meaning of each number.
 *
 *   npm run eval                     find_arcs on every reviewed case, 5 runs each
 *   npm run eval -- --drafts         the draft cases too. The score is provisional.
 *   npm run eval -- --tool find_ideas  the baseline: the idea finder of today
 *   npm run eval -- --case <slug>    one case
 *   npm run eval -- --runs <n>       a different number of runs
 *   npm run eval -- --max <n>        find_ideas only: ask for at most n ideas, not MAX_IDEAS
 *   npm run eval -- --mock           the offline mock, which cuts the text into equal parts. Use it
 *                                    to test this script, or as a floor that a finder must beat.
 *
 * It calls the model for real, so each run costs money. It writes the full
 * result, with every found arc and every model call, to evals/results/.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listCases, loadCase, type GoldCase } from "../evals/gold.js";
import { scoreCase, shareOf, totalsOf, type CaseScore, type Count, type FoundArc, MIN_COVERAGE, MIN_PURITY } from "../evals/score.js";
import { MAX_IDEAS } from "../src/behaviour/limits.js";
import { config, usingMockLLM } from "../src/config.js";
import { setModelCallRecorder, type ModelCallReport } from "../src/llm/gateway.js";
import { TOOLS } from "../src/tools/registry.js";
import type { Segment } from "../src/transcripts/parse.js";
import type { Archetype } from "../src/types.js";

const RESULTS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "evals", "results");
// The same prompt gave F1 0.44 in 3 runs and 0.53 in 5 runs. Fewer runs show noise, not a change.
const DEFAULT_RUNS = 5;

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? undefined : process.argv[at + 1];
}
const has = (name: string) => process.argv.includes(`--${name}`);

function whole(name: string, fallback: number): number {
  const raw = arg(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a whole number above 0, not "${raw}"`);
  return n;
}

type FindResult = { ok: true; arcs: FoundArc[] } | { ok: false; message: string };

interface Finder {
  model: string;
  temperature: number;
  /** The number of arcs that the eval asks for by default, or null for a finder that takes no number. */
  defaultMax: number | null;
  find: (segments: Segment[], max: number | null) => Promise<FindResult>;
}

// The archetypes are part of the prompt of find_ideas. The starters keep the
// prompt the same on every computer, whatever the archetypes table holds.
const starters = (
  JSON.parse(fs.readFileSync(path.join(config.root, "archetypes", "starters.json"), "utf8")) as { archetypes: Archetype[] }
).archetypes;

/** The arc finders that the eval can score, by tool name. */
const FINDERS: Record<string, Finder> = {
  // The candidate. The score pairs arcs by their primary segments only.
  find_arcs: {
    model: config.deepseek.model,
    temperature: config.temperatures.find_arcs,
    defaultMax: null,
    find: async (segments) => {
      const out = await TOOLS.find_arcs({ segments });
      if (!out.ok) return { ok: false, message: `${out.error.code}: ${out.error.message}` };
      return { ok: true, arcs: out.arcs.map((a) => ({ title: a.title, ranges: a.primary })) };
    },
  },
  // The baseline: the idea finder of today.
  find_ideas: {
    model: config.deepseek.model,
    temperature: config.temperatures.find_ideas,
    defaultMax: MAX_IDEAS,
    find: async (segments, max) => {
      const out = await TOOLS.find_ideas({ segments, maxIdeas: max ?? MAX_IDEAS, archetypes: starters });
      if (!out.ok) return { ok: false, message: `${out.error.code}: ${out.error.message}` };
      return { ok: true, arcs: out.ideas.map((i) => ({ title: i.title, ranges: i.ranges })) };
    },
  },
};

function gitState(): { commit: string | null; dirty: boolean } {
  try {
    const commit = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
    const dirty = execSync("git status --porcelain", { encoding: "utf8" }).trim() !== "";
    return { commit, dirty };
  } catch {
    return { commit: null, dirty: false };
  }
}

const share = (count: Count) => {
  const s = shareOf(count);
  return s === null ? "  -" : s.toFixed(2);
};
const pad = (text: string | number, width: number) => String(text).padEnd(width);
const padLeft = (text: string | number, width: number) => String(text).padStart(width);

function caseLine(c: GoldCase, score: CaseScore, failed: number): string {
  const runs = score.runs;
  const paired = runs.reduce((n, r) => n + r.paired, 0);
  const found = runs.reduce((n, r) => n + r.found, 0);
  const recall = `${Math.min(...score.recalls).toFixed(2)}–${Math.max(...score.recalls).toFixed(2)}`;
  const counts = runs.map((r) => r.found);
  return [
    pad(c.slug, 22),
    padLeft(score.core, 4),
    "  ",
    pad(share({ found: runs.reduce((n, r) => n + r.coreFound.length, 0), total: score.core * runs.length }), 7),
    pad(`(${recall})`, 13),
    pad(share({ found: paired, total: found }), 11),
    pad(`${score.everyRun.length}/${score.anyRun.length}`, 11),
    pad(share(score.agreement), 7),
    pad(`${Math.min(...counts)}–${Math.max(...counts)}`, 7),
    padLeft(failed, 6),
  ].join("");
}

async function main(): Promise<void> {
  const tool = arg("tool") ?? "find_arcs";
  const finder = FINDERS[tool];
  if (!finder) throw new Error(`no finder named "${tool}". Choose one of: ${Object.keys(FINDERS).join(", ")}`);
  const runs = whole("runs", DEFAULT_RUNS);
  if (finder.defaultMax === null && has("max")) throw new Error(`${tool} takes no number of arcs, so --max does not apply`);
  const maxArcs = finder.defaultMax === null ? null : whole("max", finder.defaultMax);
  const withDrafts = has("drafts");
  const only = arg("case");

  if (usingMockLLM && !has("mock")) {
    throw new Error(
      "DEEPSEEK_API_KEY is not set, so the tools use the offline mock, which cuts the text into equal parts. " +
        "Set the key, or add --mock to score the mock.",
    );
  }

  const slugs = listCases().filter((s) => !only || s === only);
  if (!slugs.length) throw new Error(only ? `no case named "${only}" in evals/cases/` : "evals/cases/ has no case");
  const cases = slugs.map(loadCase).filter((c) => withDrafts || c.gold.status === "reviewed");
  if (!cases.length) {
    throw new Error("no case has the status \"reviewed\". Review a case (evals/README.md), or add --drafts for a provisional score.");
  }
  const provisional = cases.some((c) => c.gold.status !== "reviewed");

  const calls: ModelCallReport[] = [];
  setModelCallRecorder((call) => calls.push(call));

  console.log(`${tool} against ${cases.length} case(s), ${runs} run(s) each, ${maxArcs === null ? "no number of arcs" : `at most ${maxArcs} arcs`}.`);
  console.log(`model ${usingMockLLM ? "MOCK" : finder.model}, temperature ${finder.temperature}`);
  if (provisional) console.log("PROVISIONAL: a person has not reviewed every case, so the reference arcs can be wrong.");
  console.log("");

  const started = Date.now();
  const results = [];
  for (const c of cases) {
    const before = calls.length;
    // The runs of one case go in parallel. The cases go one after the other, so that each case keeps its own calls.
    const outs = await Promise.all(Array.from({ length: runs }, () => finder.find(c.segments, maxArcs)));
    const found = outs.map((o) => (o.ok ? o.arcs : []));
    const score = scoreCase(c, found);
    results.push({ c, score, outs, calls: calls.slice(before) });
    process.stdout.write(`  ${c.slug} done\n`);
  }

  console.log("");
  console.log(`${pad("case", 22)}core  ${pad("recall", 7)}${pad("(min–max)", 13)}${pad("precision", 11)}${pad("every/any", 11)}${pad("agree", 7)}${pad("arcs", 7)}failed`);
  for (const r of results) {
    console.log(caseLine(r.c, r.score, r.outs.filter((o) => !o.ok).length));
    if (maxArcs !== null && r.score.core > maxArcs) {
      console.log(`  note: ${r.score.core} core arcs, but the finder returns at most ${maxArcs}.`);
    }
    const missed = r.c.gold.arcs.filter((a) => a.priority === "core" && !r.score.anyRun.includes(a.id));
    if (missed.length) console.log(`  missed by every run: ${missed.map((a) => `${a.id} (${a.title})`).join("; ")}`);
    for (const o of r.outs) if (!o.ok) console.log(`  failed run: ${o.message}`);
  }

  const totals = totalsOf(results.map((r) => r.score));
  console.log("");
  console.log(`recall     ${share(totals.recall)}  (${totals.recall.found} of ${totals.recall.total} core arcs over all runs)`);
  console.log(`precision  ${share(totals.precision)}  (${totals.precision.found} of ${totals.precision.total} found arcs pair with a reference arc)`);
  console.log(
    `by third   first ${share(totals.byThird[0]!)}, middle ${share(totals.byThird[1]!)}, last ${share(totals.byThird[2]!)}` +
      `  (core arcs: ${totals.byThird.map((t) => t.total / runs).join(", ")})`,
  );
  const recall = shareOf(totals.recall) ?? 0;
  const precision = shareOf(totals.precision) ?? 0;
  console.log(`F1         ${recall + precision ? ((2 * recall * precision) / (recall + precision)).toFixed(2) : "0.00"}`);
  console.log(`agreement  ${share(totals.agreement)}  (how much the runs agree with each other, with no reference arcs)`);
  console.log(`consistent ${share(totals.consistency)}  (${totals.consistency.found} of ${totals.consistency.total} core arcs that a run found, every run found)`);

  const cost = calls.reduce((sum, c) => sum + (c.costUsd ?? 0), 0);
  const tokensIn = calls.reduce((sum, c) => sum + (c.inputTokens ?? 0), 0);
  const tokensOut = calls.reduce((sum, c) => sum + (c.outputTokens ?? 0), 0);
  console.log(
    `calls      ${calls.length}, ${tokensIn} tokens in, ${tokensOut} out, about $${cost.toFixed(4)}, ` +
      `${Math.round((Date.now() - started) / 1000)} s`,
  );

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const file = path.join(RESULTS_DIR, `${new Date().toISOString().replace(/[:.]/g, "-")}-${tool}.json`);
  const record = {
    tool,
    date: new Date().toISOString(),
    provisional,
    git: gitState(),
    settings: {
      model: usingMockLLM ? "mock" : finder.model,
      temperature: finder.temperature,
      maxArcs,
      runs,
      minCoverage: MIN_COVERAGE,
      minPurity: MIN_PURITY,
    },
    totals,
    cases: results.map((r) => ({
      slug: r.c.slug,
      status: r.c.gold.status,
      fingerprint: r.c.gold.segments.fingerprint,
      score: r.score,
      runs: r.outs,
      calls: r.calls,
    })),
  };
  fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`result     ${path.relative(process.cwd(), file)}`);
}

main().catch((err: unknown) => {
  console.error(`eval: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
