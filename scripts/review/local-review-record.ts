/* eslint-disable no-console -- CLI entry point; stdout/stderr reporting is the whole job */
// The local review record in a PR body (Issue #3286, docs/process/review.md "ローカルレビューの記録").
//
// Below High, a PR gets no CodeRabbit rounds, so what the local reviews found and
// what was done about each finding is written into the PR body, and the
// `Review tier` check verifies it. The check verifies form and freshness only:
// that the record covers the PR's current change, that every finding has a
// disposition, and that every "fixed" commit is part of what gets merged. It
// cannot tell whether a review really ran; the record is self-reported.
//
// The body, not a comment, holds the record: on a public repository anyone can
// comment, while only the author and maintainers can edit the body, and editing
// it re-runs the check on the head commit (`pull_request` `edited`).
//
// Writing and reading live in this one file so the format exists once.
//
// Dependency-free, like tier.ts: the workflow runs it with plain `node`.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { hasUnreadPrinciple, principleError, splitPrinciple } from "./principles.ts";

export type Severity = "critical" | "major" | "minor" | "trivial";

export interface Finding {
  reviewer: string;
  /** As the reviewer gave it; {@link severityOf} reads it. */
  sev: string;
  where: string;
  finding: string;
  disposition: string;
}

export interface LocalReviewRecord {
  base: string;
  head: string;
  /** The `Reviewers:` line. */
  reviewers: string;
  /** Reason from `Waived: <reason>`; the record then needs no reviews. */
  waived?: string;
  findings: Finding[];
  /** The `Verification:` line, if any. */
  verification?: string;
}

/** Why a body holds no usable record. */
export type ParseResult = { record: LocalReviewRecord } | { error: string };

const OPEN = /<!--\s*local-review:v1\s+base=([0-9a-f]{40})\s+head=([0-9a-f]{40})\s*-->/g;
const CLOSE = "<!-- /local-review -->";

/**
 * The reviewer's severity, normalized. Anything outside the four names counts as
 * Major (TPL-3286: an input no rule names falls to the stricter side), so a
 * missing or misspelled severity cannot make a finding look declinable on Low.
 */
export function severityOf(sev: string): Severity {
  const s = sev.trim().toLowerCase();
  return s === "critical" || s === "major" || s === "minor" || s === "trivial" ? s : "major";
}

const isHeavy = (sev: string): boolean => {
  const s = severityOf(sev);
  return s === "critical" || s === "major";
};

/**
 * CodeRabbit's own rows. On Design they record its one advisory review, which may
 * arrive after the check ran, so the check leaves them out there; on Low and
 * Medium no PR review runs, so such a row is checked like any other.
 */
const isCodeRabbitRow = (f: Finding): boolean => /^coderabbit$/i.test(f.reviewer.trim());

/**
 * A row of the Design Doc conformance check (Issue #3542): a subagent compared
 * the branch diff with the Design Doc that backs the PR. With no deviation it
 * leaves one row whose disposition is `no deviation`.
 */
export const isDesignRow = (f: Finding): boolean => /^design$/i.test(f.reviewer.trim());

/**
 * A problem Claude found by itself while working, not one a review reported
 * (Issue #4094). It is in the record so that kompiro sees whether it got an Issue,
 * and only a row that names a principle reaches `## Decided by Claude`. A spelling
 * near the name (`impl-4094`, the session's own) is held to the same.
 */
const isImplRow = (f: Finding): boolean => /^`?impl\b/i.test(f.reviewer.trim());

/**
 * Everything the author wrote sits inside the record's `<details>`, where a bare
 * tag would end the fold early (`</details>`), swallow the table (`<pre>`), or
 * look like the record's own markers to {@link parseRecord}. GitHub finds a tag
 * (HTML, comment or autolink) only where `<` is followed by a letter, `/`, `!` or
 * `?`, so a zero-width space after every `<` keeps any tag from forming, whatever
 * else (code spans, links, autolinks) the text holds, and the reader sees the
 * same characters. {@link unguard} removes one after every `<`, so the record
 * reads back the text it was given (Issue #3875). Line endings become spaces, so
 * each value stays on its line; JavaScript and GitHub also end a line at a lone
 * `\r`, U+2028 and U+2029.
 */
const ZWSP = "\u200b";
const LINE_END = /\r\n|[\r\n\u2028\u2029]/g;
const guard = (s: string): string => s.replace(LINE_END, " ").replace(/</g, `<${ZWSP}`);
const unguard = (s: string): string => s.replace(new RegExp(`<${ZWSP}`, "g"), "<");

/** Splits a markdown table row on pipes that are not escaped. */
function cells(row: string): string[] {
  const inner = row.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split(/(?<!\\)\|/).map((c) => unguard(c.trim().replace(/\\\|/g, "|")));
}

export function parseRecord(body: string): ParseResult {
  const opens = [...body.matchAll(OPEN)];
  if (opens.length === 0) {
    return { error: "the PR body has no local review record (<!-- local-review:v1 ... -->)" };
  }
  if (opens.length > 1) return { error: "the PR body has more than one local review record" };
  const open = opens[0];
  const start = (open.index ?? 0) + open[0].length;
  const end = body.indexOf(CLOSE, start);
  if (end < 0) return { error: `the local review record is not closed with ${CLOSE}` };
  const block = body.slice(start, end);

  const line = (name: string): string | undefined => {
    const v = new RegExp(`^${name}:[ \\t]*(.*)$`, "m").exec(block)?.[1];
    return v === undefined ? undefined : unguard(v.trim());
  };
  const reviewers = line("Reviewers") ?? "";
  const waived = line("Waived");
  const verification = line("Verification");

  const findings: Finding[] = [];
  const rows = block.split("\n").filter((l) => l.trim().startsWith("|"));
  for (const [i, row] of rows.entries()) {
    const c = cells(row);
    // The header row and the separator row.
    if (i === 0 && /^#$/.test(c[0] ?? "")) continue;
    if (c.every((x) => /^:?-+:?$/.test(x))) continue;
    if (c.length !== 6) {
      return { error: `a local review record row does not have 6 columns: ${row.trim()}` };
    }
    findings.push({
      reviewer: c[1],
      sev: c[2],
      where: c[3],
      finding: c[4],
      disposition: c[5],
    });
  }

  return {
    record: {
      base: open[1],
      head: open[2],
      reviewers,
      waived,
      findings,
      verification,
    },
  };
}

/** The git questions the check asks, answered from the checkout it runs in. */
export interface GitFacts {
  /** The PR's head commit. */
  headSha: string;
  /** Where `rev` left the PR's base branch. */
  mergeBase(rev: string): string;
  /** A full sha for `rev`, or null when it does not name a commit here. */
  resolve(rev: string): string | null;
  isAncestor(a: string, b: string): boolean;
  /** Every first-parent commit in `from..to` is a merge of the base branch. */
  onlyBaseMerges(from: string, to: string): boolean;
  /** `a` and `b` change the same thing against the base (`tier.ts` `diffFingerprint`). */
  sameChange(a: string, b: string): boolean;
}

const FIXED = /^fixed in ([0-9a-f]{7,40})$/;
const DECLINED = /^declined:\s*\S/;
/** A question kompiro has not answered yet (docs/process/decisions.md). */
const ASKED = /^declined:\s*asked in For Reviewers\b/i;
// A finding that belongs to another repository goes to an Issue there (P1c). Why it
// became an Issue may follow the number (#4094). When kompiro chose the Issue, the
// answer's comment stands where the principle would.
const ISSUE =
  /^(?:→|->)\s*(?:[\w.-]+\/[\w.-]+)?#\d+(?:: \S.*| \(asked: https:\/\/github\.com\/[^\s()]+\))?$/;
/** An answer kompiro gave, named by the comment that holds it. */
const ANSWERED = /\(asked: https:\/\/github\.com\/[^\s()]+\)$/;
const NO_DEVIATION = /^no deviation$/i;
const CLI_RAN = /coderabbit CLI(?! skipped)/i;
const CLI_SKIPPED = /coderabbit CLI skipped:\s*(\S.*)?$/i;

/** How a disposition answers its finding, without the principle id at its end (Issue #3896). */
function answerOf(disposition: string): "fixed" | "declined" | "deferred" | null {
  const { answer } = splitPrinciple(disposition);
  // A fix names a commit and no principle, so an id after it is not a fix.
  if (FIXED.test(disposition.trim())) return "fixed";
  if (DECLINED.test(answer)) return "declined";
  return ISSUE.test(answer) ? "deferred" : null;
}

/**
 * The errors that fail the check for a record on a PR of `tier` (Low, Design or
 * Medium; High does not read records). Empty when the record passes.
 */
export function verifyRecord(
  parsed: ParseResult,
  tier: "low" | "design" | "medium",
  git: GitFacts,
): string[] {
  if ("error" in parsed) {
    return [
      `${parsed.error}. A ${tier} PR needs one (docs/process/review.md "ローカルレビューの記録"; ` +
        `write it with node scripts/review/local-review-record.ts render).`,
    ];
  }
  const r = parsed.record;
  const errors: string[] = [];

  // Freshness: the record must describe the change that gets merged.
  const head = git.resolve(r.head);
  if (head === null) {
    errors.push(`the record's head ${r.head.slice(0, 7)} is not a commit of this PR`);
  } else if (head === git.headSha) {
    if (r.base !== git.mergeBase(git.headSha)) {
      errors.push(
        `the record's base ${r.base.slice(0, 7)} is not where the PR leaves its base branch ` +
          `(${git.mergeBase(git.headSha).slice(0, 7)}): the record reviewed a different diff`,
      );
    }
  } else if (
    !git.isAncestor(head, git.headSha) ||
    !git.onlyBaseMerges(head, git.headSha) ||
    !git.sameChange(head, git.headSha) ||
    r.base !== git.mergeBase(head)
  ) {
    errors.push(
      `the record's head ${r.head.slice(0, 7)} is not the PR head ${git.headSha.slice(0, 7)}, ` +
        `and what came after it is not only a merge of the base branch that left the change as it ` +
        `was. Review the new commits and update the record.`,
    );
  }

  if (r.waived !== undefined) {
    if (r.waived === "") errors.push("`Waived:` needs a reason");
    if (tier === "low") {
      errors.push(`a waived record does not pass on Low; raise the label to "risk: medium"`);
    }
    return errors;
  }

  const skipped = CLI_SKIPPED.exec(r.reviewers);
  if (skipped) {
    if (skipped[1] === undefined) errors.push("`coderabbit CLI skipped:` needs a reason");
    if (tier === "low") {
      errors.push(
        `a skipped CodeRabbit CLI run does not pass on Low; raise the label to "risk: medium"`,
      );
    }
  } else if (!CLI_RAN.test(r.reviewers)) {
    errors.push(
      "the `Reviewers:` line names no CodeRabbit CLI run (write `coderabbit CLI skipped: <reason>` if it could not run)",
    );
  }

  for (const [i, f] of r.findings.entries()) {
    if (tier === "design" && isCodeRabbitRow(f)) continue;
    const n = i + 1;
    const d = f.disposition.trim();
    const fixed = FIXED.exec(d);
    if (fixed) {
      const sha = git.resolve(fixed[1]);
      if (sha === null || head === null || !git.isAncestor(sha, head)) {
        errors.push(`finding ${n}: ${fixed[1]} is not a commit in the record's head`);
      } else if (git.isAncestor(sha, r.base)) {
        errors.push(
          `finding ${n}: ${fixed[1]} is already on the base branch, not a fix in this PR`,
        );
      }
    } else if (answerOf(d) === "declined") {
      if (tier === "low" && ASKED.test(d)) {
        errors.push(
          `finding ${n} waits for kompiro's answer, and Low merges without one; ` +
            `raise the label to "risk: medium"`,
        );
      } else if (tier === "low" && isHeavy(f.sev)) {
        errors.push(
          `finding ${n}: a ${severityOf(f.sev)} finding is declined, which Low does not pass; ` +
            `raise the label to "risk: medium" so a human reads it`,
        );
      }
    } else if (answerOf(d) !== "deferred" && !(isDesignRow(f) && NO_DEVIATION.test(d))) {
      errors.push(
        `finding ${n} has no disposition (fixed in <sha> / declined: <reason> / → #<issue>: <reason>, the ` +
          `last two with the principle applied, e.g. (P1a); or no deviation on a design row): ${d || "(empty)"}`,
      );
    }
  }
  return errors;
}

const escapeCell = (s: string) => guard(s).replace(/\|/g, "\\|");

const SUMMARY_KINDS = ["fixed", "declined", "deferred", "no deviation", "open"] as const;

/**
 * How the folded summary counts a row, by the same rules {@link verifyRecord}
 * applies: `no deviation` answers a design row only, and a row with no answer the
 * check accepts is `open`. The disposition is read as the table holds it
 * (line endings become spaces), so the count matches what {@link parseRecord} reads.
 * It counts the disposition as written and checks nothing else: a `fixed in <sha>`
 * whose commit is not in the head still counts as fixed, and Design's advisory
 * `coderabbit` rows are counted too. Those checks stay in {@link verifyRecord}.
 */
function summaryKind(f: Finding): (typeof SUMMARY_KINDS)[number] {
  const d = f.disposition.replace(LINE_END, " ").trim();
  const answer = answerOf(d);
  if (answer !== null) return answer;
  if (isDesignRow(f) && NO_DEVIATION.test(d)) return "no deviation";
  return "open";
}

/**
 * The line a reader sees with the record folded: the number of findings and how
 * each was answered. `open` rows show here too, so a High record (which the check
 * does not verify) cannot hide an unanswered finding behind the fold.
 */
export function recordSummary(r: LocalReviewRecord): string {
  if (r.waived !== undefined) return "Waived";
  const n = r.findings.length;
  if (n === 0) return "No findings";
  const kinds = r.findings.map(summaryKind);
  const parts = SUMMARY_KINDS.map((k) => [k, kinds.filter((x) => x === k).length] as const)
    .filter(([, count]) => count > 0)
    .map(([k, count]) => `${count} ${k}`);
  return `${n} finding${n === 1 ? "" : "s"}: ${parts.join(", ")}`;
}

/**
 * The record block, ready to put in a PR body. Everything under the heading is
 * folded into `<details>` (Issue #3875) so a long table does not push the rest of
 * the body down; {@link parseRecord} reads lines, so the fold does not change
 * what it sees.
 */
export function renderRecord(r: LocalReviewRecord): string {
  const lines = [
    `<!-- local-review:v1 base=${r.base} head=${r.head} -->`,
    "",
    "## Local review",
    "",
    `<details><summary>${recordSummary(r)}</summary>`,
    "",
    `Reviewers: ${guard(r.reviewers)}`,
  ];
  if (r.waived !== undefined) lines.push(`Waived: ${guard(r.waived)}`);
  lines.push("");
  if (r.findings.length === 0) {
    lines.push("No findings.");
  } else {
    lines.push("| # | Reviewer | Sev | Where | Finding | Disposition |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const [i, f] of r.findings.entries()) {
      lines.push(
        `| ${i + 1} | ${[f.reviewer, f.sev, f.where, f.finding, f.disposition].map(escapeCell).join(" | ")} |`,
      );
    }
  }
  if (r.verification !== undefined) {
    lines.push("", `Verification: ${guard(r.verification)}`);
  }
  // The blank line ends the HTML block `</details>` opens; without it, a heading
  // right after the closing marker would render as text.
  lines.push("", "</details>", "", CLOSE);
  return lines.join("\n");
}

const DECIDED_OPEN = "<!-- decided-by-claude:v1 -->";
const DECIDED_CLOSE = "<!-- /decided-by-claude -->";

/**
 * The `## Decided by Claude` section (Issue #3896, docs/process/decisions.md): the
 * findings the record leaves unfixed under a principle, so kompiro can check each
 * one without reading the whole record. Null when there is none.
 *
 * It is written from the record and nothing else, so the two cannot disagree and
 * the section covers HEAD whenever the record does (TPL-3286).
 */
export function renderDecisions(findings: readonly Finding[]): string | null {
  const rows = findings.flatMap((f, i) => {
    const { answer, id } = splitPrinciple(f.disposition.replace(LINE_END, " "));
    const kind = answerOf(f.disposition.replace(LINE_END, " "));
    if (id === null || (kind !== "declined" && kind !== "deferred")) return [];
    return [{ n: i + 1, id, kind, where: f.where, finding: f.finding, answer }];
  });
  if (rows.length === 0) return null;
  const count = (k: "declined" | "deferred") => rows.filter((r) => r.kind === k).length;
  const kinds = (["deferred", "declined"] as const)
    .filter((k) => count(k) > 0)
    .map((k) => `${count(k)} ${k}`);
  const ids = [...new Set(rows.map((r) => r.id))]
    .sort()
    .map((id) => `${id} ${rows.filter((r) => r.id === id).length}`);
  return [
    DECIDED_OPEN,
    "",
    "## Decided by Claude",
    "",
    `<details><summary>${kinds.join(", ")} (${ids.join(", ")})</summary>`,
    "",
    "The principles are in docs/process/decisions.md. `#` is the row in the local review record.",
    "",
    "| # | Principle | Finding | Where | Decision |",
    "| --- | --- | --- | --- | --- |",
    ...rows.map(
      (r) => `| ${r.n} | ${r.id} | ${[r.finding, r.where, r.answer].map(escapeCell).join(" | ")} |`,
    ),
    "",
    "</details>",
    "",
    DECIDED_CLOSE,
  ].join("\n");
}

/** The section's text in `body`, null when there is none, or an error when it cannot be read. */
function decidedSection(body: string): { text: string | null } | { error: string } {
  const start = body.indexOf(DECIDED_OPEN);
  if (start < 0) return { text: null };
  if (body.includes(DECIDED_OPEN, start + 1)) {
    return { error: "the PR body has more than one ## Decided by Claude section" };
  }
  const end = body.indexOf(DECIDED_CLOSE, start);
  if (end < 0)
    return { error: `the ## Decided by Claude section is not closed with ${DECIDED_CLOSE}` };
  return { text: body.slice(start, end + DECIDED_CLOSE.length) };
}

/**
 * What is wrong with the principle ids in a record and with the `## Decided by
 * Claude` section written from it. Asked on every tier, High included: most of
 * these decisions are made there. A body without a record has nothing to check, and
 * neither has a record that names no principle, has no section and leaves no
 * {@link isImplRow} unfixed.
 */
export function decisionErrors(body: string, parsed: ParseResult): string[] {
  const section = decidedSection(body);
  if ("error" in section) return [section.error];
  const findings = "record" in parsed ? parsed.record.findings : [];
  const errors = findings.flatMap((f, i) => {
    const n = `finding ${i + 1}`;
    if (hasUnreadPrinciple(f.disposition)) {
      return [
        `${n}: write one principle id at the very end, as in "→ #3900 (P1a)": ${f.disposition}`,
      ];
    }
    const { id } = splitPrinciple(f.disposition);
    const kind = answerOf(f.disposition);
    if (id === null) {
      const d = f.disposition.trim();
      const answered = kind === "fixed" || ASKED.test(d) || (kind !== null && ANSWERED.test(d));
      return isImplRow(f) && !answered
        ? [
            `${n}: a problem found while working (impl) needs the principle that left it unfixed, ` +
              `as in "declined: <reason> (P1a)", or it is not listed for kompiro: ${d || "(empty)"}`,
          ]
        : [];
    }
    if (kind !== "declined" && kind !== "deferred") {
      return [`${n}: ${id} goes with "→ #<issue>" or "declined: <reason>" only: ${f.disposition}`];
    }
    const error = principleError(id, kind);
    return error === null ? [] : [`${n}: ${error}`];
  });
  // The web editor saves CRLF.
  if ((section.text?.replace(/\r\n/g, "\n") ?? null) !== renderDecisions(findings)) {
    errors.push(
      "the ## Decided by Claude section does not list what the local review record decided under a " +
        "principle. Write both with node scripts/review/local-review-record.ts render --into.",
    );
  }
  return errors;
}

/**
 * Everything the `Review tier` check asks of a PR body's record and of the section
 * written from it. High reads no record, and an index regeneration needs none, but
 * both are held to {@link decisionErrors}.
 */
export function recordErrors(
  body: string,
  tier: "low" | "design" | "medium" | "high",
  facts: (() => GitFacts) | "record not needed",
): string[] {
  const parsed = parseRecord(body);
  const errors = decisionErrors(body, parsed);
  if (tier !== "high" && facts !== "record not needed") {
    return [...errors, ...verifyRecord(parsed, tier, facts())];
  }
  // The record is optional here, but one that cannot be read would hide its ids.
  return "error" in parsed && body.search(OPEN) >= 0 ? [...errors, parsed.error] : errors;
}

/**
 * `body` with its `## Decided by Claude` section replaced by the one `record`
 * gives, placed right before the record, or removed when the record gives none.
 */
export function upsertDecisions(body: string, findings: readonly Finding[]): string {
  const section = decidedSection(body);
  if ("error" in section) throw new Error(section.error);
  const next = renderDecisions(findings);
  if (section.text !== null) {
    return next === null
      ? body.replace(section.text, () => "").replace(/\n{3,}(?=<!--\s*local-review:v1)/, "\n\n")
      : body.replace(section.text, () => next);
  }
  if (next === null) return body;
  const at = body.search(new RegExp(OPEN.source));
  return at < 0
    ? `${body.replace(/\s*$/, "")}\n\n${next}\n`
    : `${body.slice(0, at)}${next}\n\n${body.slice(at)}`;
}

/** `body` with its record replaced by `block`, or `block` appended when it has none. */
export function upsertRecord(body: string, block: string): string {
  const open = new RegExp(OPEN.source).exec(body);
  if (open) {
    const end = body.indexOf(CLOSE, open.index);
    if (end >= 0) return body.slice(0, open.index) + block + body.slice(end + CLOSE.length);
  }
  return `${body.replace(/\s*$/, "")}\n\n${block}\n`;
}

/**
 * `body` with row `n` of its record given `disposition`, and both blocks written
 * again from the result. For an answer that comes after the record was written and
 * adds no commit (docs/process/decisions.md), so nothing else in the record moves.
 */
export function answerRow(body: string, n: number, disposition: string): string {
  const parsed = parseRecord(body);
  if ("error" in parsed) throw new Error(parsed.error);
  const { record } = parsed;
  if (record.findings[n - 1] === undefined) {
    throw new Error(`the record has no row ${n}; it has ${record.findings.length}`);
  }
  const findings = record.findings.map((f, i) => (i === n - 1 ? { ...f, disposition } : f));
  return upsertDecisions(upsertRecord(body, renderRecord({ ...record, findings })), findings);
}

// ---------------------------------------------------------------------------
// CLI

function flag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

const git = (...args: string[]): string => execFileSync("git", args, { encoding: "utf-8" }).trim();

const USAGE = `usage:
  local-review-record.ts render --findings <file.json> [--base <ref>] [--head <rev>]
      [--reviewers <text>] [--waived <reason>]
      [--verification <text>] [--into <pr-body-file>]
  local-review-record.ts answer --into <pr-body-file> --row <n> --disposition <text>

<file.json> is an array of {reviewer, sev, where, finding, disposition}.
Without --into the block is printed; with it, the file's record is replaced
(or the block appended) in place, ready for gh pr edit --body-file.
Without --reviewers, the Reviewers: line of the replaced record is kept; a new record
names /engineering:code-review and the CLI only.
A disposition that ends in a principle id, e.g. "→ #3900: <reason> (P1a)", also goes into
the ## Decided by Claude section, which is written right before the record.
answer changes the disposition of one row (the # column) and writes both blocks again.`;

/** The options of render. Each takes a value. */
const RENDER_OPTIONS = [
  "--findings",
  "--base",
  "--head",
  "--reviewers",
  "--waived",
  "--verification",
  "--into",
];

/** What is wrong with the options of render: a name it does not know, or one without its value. */
function optionProblem(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i += 2) {
    const [name, value] = argv.slice(i, i + 2);
    if (!RENDER_OPTIONS.includes(name)) return `unknown option: ${name}`;
    // The name of another option is not a value: the one before it lost its own.
    if (!value?.trim() || RENDER_OPTIONS.includes(value)) return `no value for ${name}`;
  }
  return undefined;
}

const DEFAULT_REVIEWERS = "/engineering:code-review (fresh subagent), coderabbit CLI --deep";

/** The exit code for `body`: 1, with the reasons on stderr, when the PR's check would fail on it. */
function reportErrors(body: string): number {
  const errors = decisionErrors(body, parseRecord(body));
  for (const error of errors) console.error(error);
  return errors.length === 0 ? 0 : 1;
}

function answerCommand(argv: string[]): number {
  const into = flag(argv, "--into");
  const row = flag(argv, "--row") ?? "";
  const disposition = flag(argv, "--disposition");
  if (into === undefined || !/^[1-9]\d*$/.test(row) || disposition === undefined) {
    console.error(USAGE);
    return 2;
  }
  if (answerOf(disposition) === null) {
    console.error(`not a disposition: ${disposition}`);
    return 1;
  }
  let body: string;
  try {
    body = answerRow(readFileSync(into, "utf-8"), Number(row), disposition);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 1;
  }
  writeFileSync(into, body);
  return reportErrors(body);
}

function main(argv: string[]): number {
  const [cmd, ...rest] = argv;
  if (cmd === "answer") return answerCommand(rest);
  if (cmd !== "render") {
    console.error(USAGE);
    return 2;
  }
  const problem = optionProblem(rest);
  if (problem !== undefined) {
    console.error(`${problem}\n${USAGE}`);
    return 2;
  }
  const findingsFile = flag(rest, "--findings");
  if (findingsFile === undefined) {
    console.error(USAGE);
    return 2;
  }
  const head = git("rev-parse", flag(rest, "--head") ?? "HEAD");
  const base = git("merge-base", flag(rest, "--base") ?? "origin/main", head);
  const into = flag(rest, "--into");
  const before = into === undefined ? "" : readFileSync(into, "utf-8");
  const previous = parseRecord(before);
  if ("error" in previous && before.search(OPEN) >= 0) {
    console.error(
      `${previous.error}: remove that record from the body, then render with --reviewers`,
    );
    return 1;
  }
  // A record written again keeps saying who ran. A new one names /branch-review
  // and /code-review only when --reviewers does, so a forgotten run stays visible.
  const reviewers =
    flag(rest, "--reviewers") ??
    ("record" in previous ? previous.record.reviewers : DEFAULT_REVIEWERS);
  const block = renderRecord({
    base,
    head,
    reviewers,
    waived: flag(rest, "--waived"),
    findings: JSON.parse(readFileSync(findingsFile, "utf-8")) as Finding[],
    verification: flag(rest, "--verification"),
  });
  // Both blocks are read back from what is written, as the check reads them.
  const parsed = parseRecord(block);
  const findings = "record" in parsed ? parsed.record.findings : [];
  const body = upsertDecisions(upsertRecord(before, block), findings);
  if (into === undefined) console.log(body.trim());
  else writeFileSync(into, body);
  return reportErrors(body);
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
