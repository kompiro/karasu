/* eslint-disable no-console -- CLI entry point; stdout/stderr reporting is the whole job */
// How often kompiro agreed with what Claude decided or recommended, per principle
// (Issue #3896, docs/process/decisions.md).
//
// `/pr-verify` records kompiro's answers on the PR in a comment that starts with
// `Decisions by kompiro (via /pr-verify) head=<sha>:`, and the implementing session
// the ones it was given, as `(in the implementing session)`. An answer to something a
// principle decided ends in the principle's id and `[agree]` or `[differ]`:
//
//   - <question> Answer: <answer> [change] [P1b] [differ]
//
// This reads those rows and looks at the last 10 of each principle: two or more
// `differ` take a delegated principle back to asking, and one or none lets a
// principle that asks be delegated. It only counts; kompiro moves a principle.
//
// Dependency-free, like tier.ts, so plain `node` runs it.

import { execFileSync } from "node:child_process";
import { PRINCIPLES, type Stage, hasUnreadPrinciple, splitPrinciple } from "./principles.ts";
import { TRUSTED_AUTHORS } from "./tier.ts";

const REPO = "kompiro/karasu";
/** No row has an id before the principles existed (#3896). */
const FIRST_DAY = "2026-12-13T00:00:00Z";
/** How many of a principle's newest records count, and the `differ` that take it back to asking. */
const WINDOW = 10;
const BACK_TO_ASKING = 2;

export interface Comment {
  pr: number;
  author: string;
  createdAt: string;
  body: string;
}

export interface Decision {
  pr: number;
  createdAt: string;
  question: string;
  answer: string;
  /** Null for an answer to a question no principle covers. */
  id: string | null;
  verdict: "agree" | "differ";
}

export interface Reading {
  decisions: Decision[];
  /** Rows that carry an id or a verdict but cannot be counted, with why. */
  unreadable: string[];
}

const HEADER =
  /^Decisions by kompiro \((?:via \/pr-verify|in the implementing session)\) head=[0-9a-f]{7,40}:?\s*$/;
const MARK = /\[(change|keep|agree|differ|P\d+[a-z]?)\]\.?$/;
/** A mark left where {@link MARK} does not take it: mid-row, or combined as `[P1b, differ]`. */
const STRAY_MARK = /\[(?:agree|differ|P\d)[^\]]*\]/;

/** The comment's list items, nested and numbered ones too, each with the lines that continue it. */
function items(body: string): string[] {
  const out: string[] = [];
  let open = false;
  for (const line of body.split(/\r?\n/).slice(1)) {
    const item = /^\s*(?:[-*]|\d+[.)]) (.*)$/.exec(line);
    if (item !== null) {
      out.push(item[1].trim());
      open = true;
    } else if (line.trim() === "") {
      open = false;
    } else if (open) {
      out[out.length - 1] += ` ${line.trim()}`;
    } else {
      // Not an item. Kept, so a mark on it is reported instead of lost.
      out.push(line.trim());
    }
  }
  return out;
}

/** The rows of `comments` that record agreement, the newest record of each question only. */
export function readDecisions(comments: readonly Comment[]): Reading {
  const newest = new Map<string, Decision>();
  const unreadable: string[] = [];
  const ordered = [...comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const c of ordered) {
    // Anyone can comment on a public repository.
    if (!TRUSTED_AUTHORS.has(c.author)) continue;
    const first = c.body.split(/\r?\n/)[0];
    if (!HEADER.test(first)) {
      if (first.startsWith("Decisions by kompiro") && STRAY_MARK.test(c.body)) {
        unreadable.push(`#${c.pr}: the first line is not the record's: ${first}`);
      }
      continue;
    }
    for (const item of items(c.body)) {
      let text = item;
      const marks: string[] = [];
      for (let m = MARK.exec(text); m !== null; m = MARK.exec(text)) {
        marks.push(m[1]);
        text = text.slice(0, m.index).trimEnd();
      }
      const ids = marks.filter((m) => /^P\d/.test(m));
      const verdicts = marks.filter((m) => m === "agree" || m === "differ");
      const refuse = (why: string) => unreadable.push(`#${c.pr}: ${why}: ${item}`);
      const at = text.indexOf(" Answer: ");
      const marked = ids.length > 0 || verdicts.length > 0;
      // The question is the finding as written, which may talk about marks itself, and
      // so may a code span anywhere.
      const own = (marked && at >= 0 ? text.slice(at) : text).replace(/`[^`]*`/g, "");
      if (STRAY_MARK.test(own)) {
        refuse("marks go at the end, one per bracket");
        continue;
      }
      if (!marked) continue;
      // `(P1f)`, as the disposition column writes it, or `[p1f]`.
      if (ids.length === 0 && (hasUnreadPrinciple(text) || splitPrinciple(text).id !== null)) {
        refuse("write the principle as [P1a]");
        continue;
      }
      if (ids.length > 1) refuse("more than one principle");
      else if (ids.length === 1 && !PRINCIPLES.has(ids[0])) refuse(`no principle ${ids[0]}`);
      else if (verdicts.length !== 1) refuse("needs one of [agree] and [differ]");
      else if (at < 0) refuse('needs "<question> Answer: <answer>"');
      else {
        const decision: Decision = {
          pr: c.pr,
          createdAt: c.createdAt,
          question: text.slice(0, at).replace(/\s+/g, " ").trim(),
          answer: text.slice(at + " Answer: ".length).trim(),
          id: ids[0] ?? null,
          verdict: verdicts[0] as Decision["verdict"],
        };
        // One decision is one PR, principle and question: a rerun of /pr-verify replaces it.
        newest.set(JSON.stringify([c.pr, decision.id, decision.question]), decision);
      }
    }
  }
  const decisions = [...newest.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { decisions, unreadable };
}

export interface Tally {
  id: string;
  stage: Stage;
  /** Every record of the principle. */
  total: number;
  /** The newest {@link WINDOW} of them, and how many differ. */
  recent: number;
  differ: number;
  /** What the thresholds call for; kompiro decides. */
  call: "ask again" | "can be delegated" | "keep";
}

export function tally(decisions: readonly Decision[]): Tally[] {
  return [...PRINCIPLES].map(([id, { stage }]) => {
    const all = decisions.filter((d) => d.id === id);
    const recent = all.slice(-WINDOW);
    const differ = recent.filter((d) => d.verdict === "differ").length;
    const call =
      stage === "delegated" && differ >= BACK_TO_ASKING
        ? "ask again"
        : stage === "ask" && recent.length === WINDOW && differ < BACK_TO_ASKING
          ? "can be delegated"
          : "keep";
    return { id, stage, total: all.length, recent: recent.length, differ, call };
  });
}

export function report(reading: Reading): string {
  const lines = [
    `| Principle | Stage | Records | Differ in the last ${WINDOW} | Thresholds call for |`,
    "| --- | --- | --- | --- | --- |",
    ...tally(reading.decisions).map(
      (t) => `| ${t.id} | ${t.stage} | ${t.total} | ${t.differ} of ${t.recent} | ${t.call} |`,
    ),
  ];
  // The monthly review rewrites a principle from these, or proposes one for the rows without an id.
  const differ = reading.decisions.filter((d) => d.verdict === "differ");
  if (differ.length > 0) {
    lines.push(
      "",
      "Answers that differ, oldest first:",
      "",
      ...differ.map(
        (d) =>
          `- #${d.pr} ${d.createdAt.slice(0, 10)} ${d.id ?? "no principle"}: ${d.question} Answer: ${d.answer}`,
      ),
    );
  }
  return lines.join("\n");
}

const USAGE = `usage: decision-agreement.ts [--since <ISO time>]
  exit 0 counted, 1 a row with an id or a verdict could not be read`;

function main(argv: string[]): number {
  const from = Date.parse(argv[1] ?? FIRST_DAY);
  if ((argv.length !== 0 && !(argv.length === 2 && argv[0] === "--since")) || Number.isNaN(from)) {
    console.error(USAGE);
    return 2;
  }
  const since = new Date(from).toISOString();
  const out = execFileSync(
    "gh",
    [
      "api",
      "--paginate",
      `repos/${REPO}/issues/comments?since=${since}&per_page=100`,
      "--jq",
      '.[] | select(.body | startswith("Decisions by kompiro")) | ' +
        '{pr: (.issue_url | split("/") | last | tonumber), author: .user.login, ' +
        "createdAt: .created_at, body} | tojson",
    ],
    { encoding: "utf-8", maxBuffer: 256 * 1024 * 1024 },
  );
  const comments = out
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Comment);
  const reading = readDecisions(comments);
  console.log(report(reading));
  for (const row of reading.unreadable) console.error(`Not counted, ${row}`);
  return reading.unreadable.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
