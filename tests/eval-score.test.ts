/**
 * The score of an arc finder: when a found arc pairs with a reference arc,
 * how recall, precision, position and consistency count the pairs, and how
 * much two runs agree with each other.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { GoldArc, GoldCase } from "../evals/gold.js";
import { agreementOf, pairArcs, scoreCase, scoreRun, totalsOf, type FoundArc } from "../evals/score.js";
import type { Ranges } from "../src/transcripts/parse.js";

function arc(id: string, primary: Ranges, priority: GoldArc["priority"] = "core", context: Ranges = []): GoldArc {
  return { id, title: id, centralIdea: id, priority, primary, context, contextNote: "" };
}

/** A case of 30 segments of the same length, so each third holds 10 segments. */
function caseOf(arcs: GoldArc[]): GoldCase {
  const segments = Array.from({ length: 30 }, (_, i) => ({ start: null, end: null, text: `segment ${String(i).padStart(2, "0")}` }));
  return {
    slug: "test",
    segments,
    gold: { title: "test", speaker: "test", status: "reviewed", segments: { count: 30, fingerprint: "" }, arcs, links: [] },
  };
}

const found = (...ranges: Ranges[]): FoundArc[] => ranges.map((r, i) => ({ title: `found ${i}`, ranges: r }));

const A = arc("A", [[0, 9]]);
const B = arc("B", [[10, 19]]);
const C = arc("C", [[20, 29]]);
/** A smaller arc inside B. [12, 16] fits both: half of B, and four fifths of it in this arc. */
const inside = (priority: GoldArc["priority"]) => arc("inside", [[12, 15]], priority);

test("a found arc that contains most of a reference arc, and little else, is a pair", () => {
  const pairs = pairArcs([A, B, C], found([[0, 8]]));

  assert.deepEqual(pairs.map((p) => [p.arc, p.found]), [["A", 0]]);
  assert.equal(pairs[0]!.fit.coverage, 0.9);
  assert.equal(pairs[0]!.fit.purity, 1);
});

test("a found arc that joins three reference arcs pairs with none of them", () => {
  assert.deepEqual(pairArcs([A, B, C], found([[0, 29]])), []);
});

test("a found arc that is half one arc and half the next pairs with neither", () => {
  assert.deepEqual(pairArcs([A, B, C], found([[5, 14]])), []);
});

test("a found arc counts once, even when it fits two reference arcs", () => {
  const run = scoreRun(caseOf([A, B, inside("core")]), found([[12, 16]]));

  assert.equal(run.paired, 1);
  assert.equal(run.coreFound.length, 1);
});

test("two found arcs on one reference arc count once, so precision drops", () => {
  const run = scoreRun(caseOf([A, B, C]), found([[0, 9]], [[0, 8]]));

  assert.deepEqual(run.coreFound, ["A"]);
  assert.equal(run.found, 2);
  assert.equal(run.paired, 1);
});

test("the pairing moves a found arc to give the most pairs", () => {
  // The first found arc fits B and the arc inside B. The second fits B only. So B must take the second.
  const pairs = pairArcs([B, inside("core")], found([[12, 16]], [[10, 19]]));

  assert.deepEqual(pairs.map((p) => [p.arc, p.found]).sort(), [["B", 1], ["inside", 0]]);
});

test("a core arc gets its pair before an optional arc", () => {
  // [12, 16] fits B and the optional arc inside B. The optional arc is first in the list.
  const pairs = pairArcs([inside("optional"), B], found([[12, 16]]));

  assert.deepEqual(pairs.map((p) => p.arc), ["B"]);
});

test("a context segment of the reference arc does not lower the purity", () => {
  const late = arc("late", [[25, 29]], "core", [[20, 24]]);
  const bare = arc("late", [[25, 29]]);

  assert.equal(pairArcs([late], found([[19, 29]])).length, 1);
  assert.equal(pairArcs([bare], found([[19, 29]])).length, 0);
});

test("a found arc that pairs with an optional arc counts for precision, not for recall", () => {
  const inner = arc("inner", [[12, 14]], "optional");
  const run = scoreRun(caseOf([A, inner]), found([[12, 14]]));

  assert.equal(run.paired, 1);
  assert.deepEqual(run.coreFound, []);
});

test("recall by position counts each core arc in the third where it starts", () => {
  const run = scoreRun(caseOf([A, B, C]), found([[0, 9]], [[20, 29]]));

  assert.deepEqual(run.byThird, [
    { found: 1, total: 1 },
    { found: 0, total: 1 },
    { found: 1, total: 1 },
  ]);
});

test("consistency compares the core arcs of each run, and a failed run finds nothing", () => {
  const score = scoreCase(caseOf([A, B, C]), [found([[0, 9]], [[10, 19]]), found([[0, 9]]), []]);

  assert.deepEqual(score.recalls, [2 / 3, 1 / 3, 0]);
  assert.deepEqual(score.everyRun, []);
  assert.deepEqual(score.anyRun, ["A", "B"]);
  // The first two runs share A. The empty run agrees with neither.
  assert.deepEqual(score.agreement, { found: 2, total: 6 });
});

test("two runs with the same arcs agree fully, and two runs with no shared arc not at all", () => {
  assert.deepEqual(agreementOf(found([[0, 9]], [[10, 19]]), found([[0, 9]], [[10, 19]])), { found: 4, total: 4 });
  assert.deepEqual(agreementOf(found([[0, 9]]), found([[20, 29]])), { found: 0, total: 2 });
});

test("an arc that moves a little is the same arc, and only one half of an arc cut in two is", () => {
  // [1, 10] shares 9 of the 11 segments of the two arcs.
  assert.deepEqual(agreementOf(found([[0, 9]]), found([[1, 10]])), { found: 2, total: 2 });
  // [0, 3] shares 4 of 10 segments with [0, 9], and [4, 9] shares 6 of 10.
  assert.deepEqual(agreementOf(found([[0, 9]]), found([[0, 3]], [[4, 9]])), { found: 2, total: 3 });
});

test("the totals add the counts of every run of every case", () => {
  const first = scoreCase(caseOf([A, B, C]), [found([[0, 9]], [[10, 19]]), found([[0, 9]], [[0, 29]])]);
  const second = scoreCase(caseOf([A]), [found([[0, 9]]), found([[0, 9]])]);
  const totals = totalsOf([first, second]);

  assert.deepEqual(totals.recall, { found: 5, total: 8 });
  assert.deepEqual(totals.precision, { found: 5, total: 6 });
  assert.deepEqual(totals.consistency, { found: 2, total: 3 });
});
