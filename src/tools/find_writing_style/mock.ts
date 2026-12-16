/**
 * Offline stand-in for the reply of find_writing_style. It gives four general
 * rules, and each rule names every post. The tool then checks this reply as it
 * checks a real one: it counts the creators and adds the word counts.
 */
export function writingStyleMockReply(postCount: number): { rules: Array<{ kind: string; rule: string; posts: number[] }> } {
  const every = Array.from({ length: postCount }, (_, i) => i + 1);
  return {
    rules: [
      { kind: "hook", rule: "Open with one short claim that goes against what the reader expects.", posts: every },
      { kind: "story", rule: "Give each middle slide one point, and move from the problem to the answer.", posts: every },
      { kind: "words", rule: "Write short, plain sentences that speak to the reader as you.", posts: every },
      { kind: "ending", rule: "End with one line that asks the reader to save the post or answer a question.", posts: every },
    ],
  };
}
