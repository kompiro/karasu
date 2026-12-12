/* eslint-disable no-console -- CLI entry point; stdout/stderr reporting is the whole job */
// Waits for the Low PR merger to merge one Low PR (Issue #3673). The waiting and
// the outcomes are in `await-low-merge-flow.ts`; this file is the real GitHub and
// git they run against. Read-only on GitHub: the session acts on the outcome
// (`.claude/rules/adr.md`). Locally it fetches `main`
// and the PR head's objects for the judge's tier check, as the merger does.
//
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/review/await-low-merge.ts <pr> [--once]
//
// Run it in the background from the repository's checkout: it returns when the PR
// merged or the session has something to do, up to 3 hours. `--once` reads the PR
// once and reports `timeout` with the current verdict when nothing is decided yet.
// A merged PR whose Issues are still open is read again after 30 seconds either way.
//
// stdout is one JSON line: { outcome, pr, head, waitedMin, ... }. The outcomes and
// their fields are the `Outcome` type in `await-low-merge-flow.ts`.

import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import {
  type ClosingIssues,
  DEFAULT_OPTIONS,
  type Deps,
  type PrState,
  awaitLowMerge,
} from "./await-low-merge-flow.ts";
import { judge } from "./low-pr-merger-flow.ts";
import { checkTier, gh, restGitHub } from "./low-pr-merger.ts";
import { BASE, REPO } from "../adr/regenerate-pr-flow.ts";

const PR_FIELDS =
  "{state, merged, mergedBy: .merged_by.login, mergeSha: .merge_commit_sha, " +
  "headSha: .head.sha, headRef: .head.ref}";

const CLOSING_ISSUES =
  "query($owner: String!, $name: String!, $pr: Int!) { repository(owner: $owner, name: $name) { " +
  "pullRequest(number: $pr) { closingIssuesReferences(first: 100) { " +
  "totalCount nodes { number state repository { nameWithOwner } } } } } }";

const realDeps: Deps = {
  pull: (n) => JSON.parse(gh([`repos/${REPO}/pulls/${n}`, "--jq", PR_FIELDS])) as PrState,
  closingIssues: (n) => {
    const [owner, name] = REPO.split("/");
    const reply = gh([
      "graphql",
      "-f",
      `query=${CLOSING_ISSUES}`,
      "-f",
      `owner=${owner}`,
      "-f",
      `name=${name}`,
      "-F",
      `pr=${n}`,
      "--jq",
      ".data.repository.pullRequest.closingIssuesReferences",
    ]);
    return JSON.parse(reply) as ClosingIssues;
  },
  judge: (n) => {
    // The tier check compares against `origin/main`; a stale one would misjudge the diff.
    execFileSync("git", ["fetch", "--quiet", "--no-tags", "origin", BASE], { stdio: "ignore" });
    const [verdict] = judge({
      github: { ...restGitHub, openPulls: () => [restGitHub.pull(n)] },
      // stdout carries only the result line.
      checkTier: (pr, sha) => checkTier(pr, sha, console.error),
      now: () => Date.now(),
    });
    return verdict ?? null;
  },
  branchExists: (ref) => {
    try {
      gh([`repos/${REPO}/branches/${encodeURIComponent(ref)}`, "--silent"]);
      return true;
    } catch (e) {
      if (/HTTP 404/.test((e as Error).message)) return false;
      throw e;
    }
  },
  now: () => Date.now(),
  sleep: (ms) => sleep(ms),
};

async function main(argv: string[]): Promise<number> {
  const pr = Number(argv[0]);
  if (!Number.isInteger(pr) || pr <= 0) {
    console.error("usage: await-low-merge.ts <pr> [--once]");
    return 2;
  }
  const once = argv.includes("--once");
  const result = await awaitLowMerge(
    realDeps,
    pr,
    once ? { ...DEFAULT_OPTIONS, budgetMs: 0 } : DEFAULT_OPTIONS,
  );
  console.log(JSON.stringify(result));
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
