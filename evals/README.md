# The test set for arcs

This folder holds the reference arcs that a human editor expects for a set of transcripts. We use it to score the arc finder `find_arcs`, and the idea finder `find_ideas` as the baseline. A change to a prompt, a model or a limit must not lower the score.

## Files

- `gold.ts`: the format of a case and its checks.
- `score.ts`: the score of a finder against a case.
- `cases/<slug>/transcript.txt`: the source text. Git ignores `cases/`, because the texts belong to their speakers.
- `cases/<slug>/arcs.json`: the reference arcs and links for that transcript.
- `cases/<slug>/review.md`: a page for review. `npm run eval:review` makes it from `arcs.json`.
- `results/`: one JSON file for each run of `npm run eval`. Git ignores it, because it holds text from the transcripts.

An arc names its segments by number. The parser in `src/transcripts/parse.ts` makes the segments. So `arcs.json` keeps a fingerprint of the segments. When the parser cuts a transcript in a different way, the check fails, and you must check every range again.

## The rubric: what a good arc is

1. **One central idea.** The idea is a claim, not a topic. You can write it as one sentence that a person could disagree with. "Forgiveness" is a topic. "Forgiveness is not reconciliation" is a claim.
2. **It stands alone.** A reader who did not hear the sermon understands the arc from its segments and its context note.
3. **It is faithful.** The central idea says what the speaker said, and it is not stronger than the source.
4. **It has substance.** The speaker develops the idea with an explanation, an example, a story or a Bible text. A passing remark or a repeated line is not an arc.
5. **It is complete.** It includes the setup and the payoff. It can use passages that are far apart, when the speaker comes back to the same idea.
6. **It is teaching.** Greetings, opening prayers, songs, altar calls, prophecies over people and repeated clips are not arcs.

Two arcs can share segments. A long arc can contain a smaller optional arc.

## The fields of an arc

- `priority`:
  - `core`: an editor would be unhappy if the finder missed this arc.
  - `optional`: a good arc, but a finder that misses it is still correct. A smaller arc inside a core arc is usually optional.
- `primary`: the segments that carry the arc.
- `context`: segments that give the setting, but are not the arc itself. An example is a clip of the same story at the start of the service.
- `contextNote`: facts that the speaker does not say, such as a Bible reference, a name or a correction of a slip. It is never the speaker's words, and it is never a summary.

## The kinds of link

- `supports`: gives evidence or an example for the other arc.
- `explains`: says why or how the other arc is true.
- `qualifies`: limits the other arc or adds a condition to it.
- `extends`: takes the other arc one step further.
- `applies`: turns the other arc into a practical step.
- `answers`: gives the response to a problem or a question that the other arc raises.

## How to review a draft

A model writes the drafts. Do not keep an arc only because it is in the draft.

1. Run `npm run eval:review`.
2. Open `cases/<slug>/review.md`.
3. Check each arc against the rubric.
4. Correct the title, the central idea, the priority or the ranges in `arcs.json`.
5. Delete each arc that fails the rubric.
6. Read "Segments in no arc" on the review page, and add each arc that is missing.
7. Check the links.
8. Set `"status"` to `"reviewed"`.
9. Run `npm run eval:review` again. It must show no problems.

## The score

`npm run eval` runs the finder on each case and compares the found arcs with the reference arcs. It uses the segment numbers only, so it does not score the titles.

Only a case with the status `reviewed` counts. Until a person reviews the cases, add `--drafts`. Then the script marks the score as provisional.

**Caution:** the script calls DeepSeek for real. Five runs of the three cases cost about $0.02 to $0.04.

1. Run `npm run eval -- --drafts`.
2. Read the table and the totals.
3. Open the file in `results/` to see each found arc and its pair.

### When a found arc matches a reference arc

A found arc and a reference arc are a pair when both of these are true:

- The found arc contains at least half of the primary segments of the reference arc.
- At least three quarters of the found arc is in the reference arc. The context segments of the reference arc count as "in".

So a found arc must be mostly one idea. A found arc that is half one arc and half the next pairs with neither. `score.ts` says why the rule is this strict.

Each arc can have one pair only. So two found arcs on one reference arc count once. The core arcs get their pairs first.

### The numbers

- **Recall:** the part of the core arcs that have a pair.
- **Precision:** the part of the found arcs that have a pair, with a core or an optional arc.
- **F1:** one number for recall and precision together (their harmonic mean). F1 is high only when both of them are high.
- **Recall by position:** recall for the core arcs that start in the first, the middle and the last third of the transcript. The thirds count characters, not segments.
- **Agreement:** how much the runs agree with each other, with no reference arcs. Two arcs from two runs are the same arc when they share at least half of the segments that either of them has. For each pair of runs, the score pairs their arcs one to one. A share of 1 means that every run gave the same arcs.
- **Consistency:** each case runs five times. Of the core arcs that at least one run found, this is the part that every run found. It uses the reference arcs, so an arc that moves a little can count in one run and not in the next. Read it with the agreement.

The totals add the counts of all cases, so a long case weighs more than a short one. A run that fails counts as a run that found nothing.

### Options

- `--tool find_ideas`: score the baseline. The default is `find_arcs`.
- `--case <slug>`: one case only.
- `--runs <n>`: a different number of runs.
- `--max <n>`: `find_ideas` only. Ask for at most n ideas. The default is `MAX_IDEAS`. `find_arcs` takes no number.
- `--mock`: score the offline mock. The mock cuts the text into equal parts, so its score is a floor that a real finder must beat.
