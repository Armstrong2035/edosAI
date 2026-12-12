# The test set for arcs

This folder holds the reference arcs that a human editor expects for a set of transcripts. We use it to score the arc finder: `find_ideas` today as the baseline, and `find_arcs` after it. A change to a prompt, a model or a limit must not lower the score.

## Files

- `gold.ts`: the format of a case and its checks.
- `cases/<slug>/transcript.txt`: the source text. Git ignores `cases/`, because the texts belong to their speakers.
- `cases/<slug>/arcs.json`: the reference arcs and links for that transcript.
- `cases/<slug>/review.md`: a page for review. `npm run eval:review` makes it from `arcs.json`.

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

`npm run eval` is the next step, and it is not built yet. The plan:

- A found arc matches a reference arc when most of their primary segments are the same.
- **Recall:** the part of the core arcs that the finder found.
- **Precision:** the part of the found arcs that match a reference arc, core or optional.
- **Recall by position:** recall for the first, the middle and the last third of each transcript. A drop in the middle shows that the transcript is too long for one call.
- **Consistency:** each transcript runs three times. The score shows how similar the arcs are from run to run.

Only a case with the status `reviewed` counts in a score.
