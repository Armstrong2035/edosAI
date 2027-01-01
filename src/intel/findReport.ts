import type { IntelTargetAccount } from "../types.js";
import type { CheckedPost, FindResult } from "./finder.js";

/**
 * The Markdown report of a research find. A sure match goes in "Matches". A
 * match with low confidence, or a post that the model could not check, goes
 * in "Check by hand", so that a person decides.
 */

export interface FindReportInput {
  request: string;
  targets: IntelTargetAccount[];
  newerThan: string;
  createdAt: Date;
  result: FindResult;
}

export interface SortedFind {
  matches: CheckedPost[];
  checkByHand: CheckedPost[];
}

export function sortFind(checked: CheckedPost[]): SortedFind {
  return {
    matches: checked.filter((c) => c.verdict?.match && c.verdict.confidence !== "low"),
    checkByHand: checked.filter((c) => c.error !== null || (c.verdict?.match && c.verdict.confidence === "low")),
  };
}

/** One table cell: one line, no "|", and at most `max` characters. */
function cell(text: string, max: number): string {
  const line = text.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

const count = (n: number | null) => (n === null ? "–" : n.toLocaleString("en-US"));

function rows(list: CheckedPost[], showAccount: boolean): string[] {
  const head = ["Date", ...(showAccount ? ["Account"] : []), "Post", "Slide 1", "Slides", "Likes", "Comments", "Sure", "Why"];
  const lines = [`| ${head.join(" | ")} |`, `|${head.map(() => " --- ").join("|")}|`];
  for (const { post, verdict, error } of list) {
    const values = [
      post.publishedAt?.slice(0, 10) ?? "–",
      ...(showAccount ? [`@${post.authorHandle}`] : []),
      `[open](${post.url})`,
      cell(verdict?.coverText || post.title, 80),
      String(post.slideUrls.length),
      count(post.metrics.likes),
      count(post.metrics.comments),
      verdict ? verdict.confidence : "not checked",
      cell(verdict ? verdict.reason : (error ?? ""), 160),
    ];
    lines.push(`| ${values.join(" | ")} |`);
  }
  return lines;
}

export function renderFindMarkdown(input: FindReportInput): string {
  const { result } = input;
  const { matches, checkByHand } = sortFind(result.checked);
  const showAccount = input.targets.length > 1;
  const slidesRead = result.checked.filter((c) => c.verdict?.slidesRead).length;
  const accounts = input.targets.map((t) => `@${t.handle} (${t.platform})`).join(", ");

  const out = [
    `# Research: ${input.request}`,
    "",
    `- Accounts: ${accounts}`,
    `- Time range: ${input.newerThan} to ${input.createdAt.toISOString().slice(0, 10)}`,
    `- Posts read: ${result.postsRead}. Carousels checked: ${result.checked.length}.`,
    `- Matches: ${matches.length}. Check by hand: ${checkByHand.length}.`,
    `- The model read the slides of ${slidesRead} carousels. It read only the caption of the others.`,
  ];
  if (result.mocked) out.push("- Offline sample data: this report does not show real posts.");

  out.push("", `## Matches (${matches.length})`, "");
  out.push(...(matches.length ? rows(matches, showAccount) : ["No carousel in the time range is a sure match."]));

  if (checkByHand.length) {
    out.push("", `## Check by hand (${checkByHand.length})`, "", "The model was not sure of these posts, or it could not check them.", "");
    out.push(...rows(checkByHand, showAccount));
  }

  if (result.warnings.length) {
    out.push("", "## Warnings", "", ...result.warnings.map((w) => `- ${w}`));
  }
  return `${out.join("\n")}\n`;
}
