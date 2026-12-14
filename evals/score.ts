/**
 * The score of an arc finder against the reference arcs of a case.
 * evals/README.md gives the meaning of each number. scripts/eval.ts runs the
 * finder and prints the score.
 *
 * The score works on segment numbers only. It does not read titles or
 * summaries, so it measures where the finder cuts the transcript, not how
 * well it names an arc.
 */
import type { Ranges, Segment } from "../src/transcripts/parse.js";
import type { GoldArc, GoldCase } from "./gold.js";

/** A found arc must contain at least this part of the primary segments of the reference arc. */
export const MIN_COVERAGE = 0.5;
/**
 * At least this part of a found arc must be in the reference arc, primary or
 * context. So a found arc must be mostly one idea: a found arc that joins two
 * reference arcs of equal length matches neither of them.
 *
 * It was 0.5 first. Then a mock that cuts the text into equal parts of 8
 * segments got a recall of 0.76, more than the real idea finder, because a
 * part of the right size half on an arc counted. At 0.75 the precision of that
 * mock falls from 0.66 to 0.34, and the precision of the idea finder from 0.66
 * to 0.53. So the rule now rewards boundaries, not only size.
 */
export const MIN_PURITY = 0.75;

export interface FoundArc {
  title: string;
  ranges: Ranges;
}

export interface Fit {
  /** The part of the primary segments of the reference arc that the found arc contains. */
  coverage: number;
  /** The part of the found arc that is in the reference arc. */
  purity: number;
}

export interface Pair {
  /** The id of the reference arc. */
  arc: string;
  /** The index of the found arc. */
  found: number;
  fit: Fit;
}

export interface RunScore {
  /** The number of found arcs. */
  found: number;
  /** The number of found arcs that have a pair. */
  paired: number;
  /** The ids of the core arcs that have a pair. */
  coreFound: string[];
  /** For each third of the transcript: the core arcs that start in it, and the ones that have a pair. */
  byThird: Count[];
  pairs: Pair[];
}

export interface Count {
  found: number;
  total: number;
}

export interface CaseScore {
  core: number;
  runs: RunScore[];
  /** Recall for each run. */
  recalls: number[];
  /** The core arcs that each run found, and the core arcs that at least one run found. */
  everyRun: string[];
  anyRun: string[];
  /** How much the runs agree with each other, over every pair of runs. See agreementOf. */
  agreement: Count;
}

export interface Totals {
  recall: Count;
  precision: Count;
  byThird: Count[];
  /** found: core arcs that every run found. total: core arcs that at least one run found. */
  consistency: Count;
  agreement: Count;
}

export function segmentsIn(ranges: Ranges): Set<number> {
  const out = new Set<number>();
  for (const [a, b] of ranges) for (let i = a; i <= b; i++) out.add(i);
  return out;
}

export function fitOf(found: Set<number>, arc: GoldArc): Fit {
  const primary = segmentsIn(arc.primary);
  const inside = new Set([...primary, ...segmentsIn(arc.context)]);
  const shared = [...primary].filter((i) => found.has(i)).length;
  const kept = [...found].filter((i) => inside.has(i)).length;
  return { coverage: shared / primary.size, purity: found.size ? kept / found.size : 0 };
}

const fits = (fit: Fit) => fit.coverage >= MIN_COVERAGE && fit.purity >= MIN_PURITY;

/**
 * Pairs each reference arc with at most one found arc, and each found arc
 * with at most one reference arc. So a found arc that joins two reference
 * arcs counts once, and two found arcs on the same reference arc count once.
 *
 * It finds the largest number of pairs (augmenting paths). It pairs the core
 * arcs first. A later augmenting path can give a core arc a different found
 * arc, but it never takes the pair away, so the core arcs keep the most pairs.
 */
export function pairArcs(arcs: GoldArc[], found: FoundArc[]): Pair[] {
  const sets = found.map((f) => segmentsIn(f.ranges));
  const table = arcs.map((arc) => sets.map((set) => fitOf(set, arc)));
  const owner: Array<number | null> = found.map(() => null);

  const place = (i: number, tried: Set<number>): boolean => {
    for (let j = 0; j < found.length; j++) {
      if (tried.has(j) || !fits(table[i]![j]!)) continue;
      tried.add(j);
      const holder = owner[j] ?? null;
      if (holder === null || place(holder, tried)) {
        owner[j] = i;
        return true;
      }
    }
    return false;
  };

  const order = arcs.map((_, i) => i).sort((x, y) => rank(arcs[x]!) - rank(arcs[y]!));
  for (const i of order) place(i, new Set());

  return owner.flatMap((i, j) => (i === null ? [] : [{ arc: arcs[i]!.id, found: j, fit: table[i]![j]! }]));
}

const rank = (arc: GoldArc) => (arc.priority === "core" ? 0 : 1);

/**
 * The third of the transcript (0, 1 or 2) where each segment starts. It
 * counts characters, not segments, because the position in the prompt is
 * what a long transcript can hide.
 */
export function thirdsOf(segments: Segment[]): number[] {
  const total = segments.reduce((sum, s) => sum + s.text.length, 0);
  let before = 0;
  return segments.map((s) => {
    const third = Math.min(2, Math.floor((3 * before) / total));
    before += s.text.length;
    return third;
  });
}

export function scoreRun(c: GoldCase, found: FoundArc[]): RunScore {
  const pairs = pairArcs(c.gold.arcs, found);
  const paired = new Set(pairs.map((p) => p.arc));
  const core = c.gold.arcs.filter((a) => a.priority === "core");
  const third = thirdsOf(c.segments);
  const byThird: Count[] = [0, 1, 2].map(() => ({ found: 0, total: 0 }));
  for (const arc of core) {
    // An arc belongs to the third where it starts.
    const count = byThird[third[arc.primary[0]![0]]!]!;
    count.total += 1;
    if (paired.has(arc.id)) count.found += 1;
  }
  return {
    found: found.length,
    paired: pairs.length,
    coreFound: core.filter((a) => paired.has(a.id)).map((a) => a.id),
    byThird,
    pairs,
  };
}

/**
 * Two found arcs from two runs are the same arc when they share at least this
 * part of the segments that either of them has.
 */
export const SAME_ARC_OVERLAP = 0.5;

function overlapOf(a: Set<number>, b: Set<number>): number {
  const shared = [...a].filter((i) => b.has(i)).length;
  return shared / (a.size + b.size - shared);
}

/**
 * How much two runs agree, with no reference arcs. It pairs their arcs one to
 * one, the largest overlap first. found is twice the pairs, and total is the
 * arcs of both runs, so the share is 1 when the runs give the same arcs.
 *
 * The consistency of a case uses the reference arcs, so an arc that moves a
 * little can count in one run and not in the next. This number shows if the
 * runs themselves differ.
 */
export function agreementOf(a: FoundArc[], b: FoundArc[]): Count {
  const setsA = a.map((f) => segmentsIn(f.ranges));
  const setsB = b.map((f) => segmentsIn(f.ranges));
  const candidates: Array<{ i: number; j: number; overlap: number }> = [];
  setsA.forEach((x, i) =>
    setsB.forEach((y, j) => {
      const overlap = overlapOf(x, y);
      if (overlap >= SAME_ARC_OVERLAP) candidates.push({ i, j, overlap });
    }),
  );
  candidates.sort((x, y) => y.overlap - x.overlap);
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  for (const { i, j } of candidates) {
    if (usedA.has(i) || usedB.has(j)) continue;
    usedA.add(i);
    usedB.add(j);
  }
  return { found: 2 * usedA.size, total: a.length + b.length };
}

/** A run that failed counts as a run that found nothing. */
export function scoreCase(c: GoldCase, runs: FoundArc[][]): CaseScore {
  const core = c.gold.arcs.filter((a) => a.priority === "core").map((a) => a.id);
  const scored = runs.map((found) => scoreRun(c, found));
  const foundBy = scored.map((r) => new Set(r.coreFound));
  const agreement: Count = { found: 0, total: 0 };
  for (let i = 0; i < runs.length; i++) {
    for (let j = i + 1; j < runs.length; j++) {
      const pair = agreementOf(runs[i]!, runs[j]!);
      agreement.found += pair.found;
      agreement.total += pair.total;
    }
  }
  return {
    core: core.length,
    runs: scored,
    recalls: scored.map((r) => r.coreFound.length / core.length),
    everyRun: core.filter((id) => foundBy.every((s) => s.has(id))),
    anyRun: core.filter((id) => foundBy.some((s) => s.has(id))),
    agreement,
  };
}

/** Adds the counts of all cases and all runs, so that a long case weighs more than a short one. */
export function totalsOf(cases: CaseScore[]): Totals {
  const add = (a: Count, b: Count): Count => ({ found: a.found + b.found, total: a.total + b.total });
  const zero = (): Count => ({ found: 0, total: 0 });
  const totals: Totals = {
    recall: zero(),
    precision: zero(),
    byThird: [zero(), zero(), zero()],
    consistency: zero(),
    agreement: zero(),
  };
  for (const c of cases) {
    for (const run of c.runs) {
      totals.recall = add(totals.recall, { found: run.coreFound.length, total: c.core });
      totals.precision = add(totals.precision, { found: run.paired, total: run.found });
      totals.byThird = totals.byThird.map((t, i) => add(t, run.byThird[i]!));
    }
    totals.consistency = add(totals.consistency, { found: c.everyRun.length, total: c.anyRun.length });
    totals.agreement = add(totals.agreement, c.agreement);
  }
  return totals;
}

/** A count as a share from 0 to 1, or null when there is nothing to count. */
export const shareOf = (count: Count): number | null => (count.total ? count.found / count.total : null);
