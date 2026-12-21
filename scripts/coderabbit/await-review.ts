/* eslint-disable no-console -- CLI entry point; stdout/stderr reporting is the whole job */
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { gitFacts } from "../review/tier.ts";
import {
  ACTIONABLE_KINDS,
  changeCommittedAt,
  CODERABBIT_LOGINS,
  DEFAULT_CLASSIFY_OPTIONS,
  type AuthorComment,
  bodyFindingCount,
  bodyFindingIds,
  classify,
  commitsWithSameChange,
  type CodeRabbitComment,
  findingSeverity,
  type CodeRabbitReview,
  type ReviewState,
  type ReviewThread,
  type Snapshot,
  threadsAwaitingReply,
  unreviewedFiles,
} from "./review-state.ts";

// Reads a PR's CodeRabbit state and, unless `--once`, polls until the author has
// something to act on (Issue #2846). Read-only on GitHub: it never posts, pushes or
// resolves — `.claude/skills/coderabbit-converge` does that. Locally it fetches the
// base and the PR head, which moves the `origin/<base>` ref all worktrees share.
//
//   pnpm exec tsx scripts/coderabbit/await-review.ts <pr> --once
//   pnpm exec tsx scripts/coderabbit/await-review.ts <pr> --since <iso> [--timeout-min 30] [--limit-budget-min 120]
//
// Invoke it through `pnpm exec tsx`, not a `pnpm run` alias: flags after `--`
// do not reliably reach the script that way (TPL-2046).
//
// Run it from a checkout of the repository: which earlier commits still count as the
// head is read from local git against `origin/<base>`, after fetching both. A failed
// fetch goes to stderr and the comparison still runs on what is here. A step git cannot
// answer ends the walk: only the commits verified before it count, so the run waits
// rather than converging early.
//
// stdout is one JSON line: { pr, headSha, sameChangeCommits, since, state, bodyFindings,
// bodyFindingIds, threadReplies, threadReplyUrls, unreviewedFiles, waitedMin, limitWaitedMin,
// outcome }.
// `sameChangeCommits` lists the earlier commits an answer may name in place of the head:
// a push that only merged the base gets no review of its own, and leaves the change as
// it was reviewed (#3657). Without `--since`, the oldest of them sets `since`.
// `threadReplies` counts the open threads where CodeRabbit answered a reply and now
// waits on the author, whatever the outcome (#2954); `threadReplyUrls` links each
// answer.
// `bodyFindings` counts the findings that live only in a review body (outside the
// diff, nitpicks) and have not been answered: no thread tracks them, so `converged`
// does not mean they were read. `bodyFindingIds` names them, and a comment on the
// PR quoting an id retires it. A count above `bodyFindingIds.length` means a review
// declared a finding it filed no id for, which only a human can clear.
// `unreviewedFiles` names the files CodeRabbit's latest review of the head could not
// read (their changes were unavailable). Such a review can end the round without a
// finding, so `converged` does not mean a bot read them (#3730).
// `outcome` is the state kind, or `timeout` / `limit_budget_exceeded` when a
// budget ran out first (the last observed `state` is still reported).

const REPO = "kompiro/karasu";
const POLL_MS = 60_000;
const ISO_INSTANT = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * An ISO 8601 instant with a time and a zone, on a real calendar day. `Date.parse`
 * also takes "September 15, 2026" (local midnight) and rolls 2026-02-30 over to
 * March 2; either silently moves the round boundary.
 */
function isIsoInstant(value: string): boolean {
  const m = ISO_INSTANT.exec(value);
  if (!m || Number.isNaN(Date.parse(value))) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const calendar = new Date(Date.UTC(year, month - 1, day));
  return calendar.getUTCMonth() === month - 1 && calendar.getUTCDate() === day;
}

function gh(args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
}

/** `gh api --paginate --slurp` wraps each page in an outer array. */
function ghPages<T>(args: string[]): T[] {
  return JSON.parse(gh(["api", "--paginate", "--slurp", ...args])) as T[];
}

interface RestReview {
  user: { login: string } | null;
  state: string;
  body: string | null;
  commit_id: string | null;
  submitted_at: string | null;
}

interface RestComment {
  user: { login: string } | null;
  body: string;
  created_at: string;
  updated_at: string;
}

interface ThreadPage {
  data: {
    repository: {
      pullRequest: {
        reviewThreads: {
          nodes: {
            isResolved: boolean;
            opening: { nodes: { author: { login: string } | null; body: string }[] };
            comments: {
              totalCount: number;
              nodes: { author: { login: string } | null; createdAt: string; url: string }[];
            };
          }[];
        };
      };
    };
  };
}

const THREADS_QUERY = `query($owner: String!, $name: String!, $pr: Int!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $pr) {
      reviewThreads(first: 100, after: $endCursor) {
        nodes {
          isResolved
          opening: comments(first: 1) { nodes { author { login } body } }
          comments(last: 1) { totalCount nodes { author { login } createdAt url } }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`;

const byCodeRabbit = (login: string | undefined): boolean =>
  login !== undefined && CODERABBIT_LOGINS.has(login);

interface PrHead {
  headSha: string;
  sameChangeCommits: string[];
  defaultSince: string;
}

/** Heads already fetched: the commits a head merged cannot change, so once per head. */
const fetchedHeads = new Set<string>();

/**
 * "Update branch" or a merge from another machine leaves HEAD or the merged commits
 * missing here, and that would read as not the same change for the whole wait. A
 * failure only warns: what is already here may still answer, and what is not reads
 * as not the same change. A later poll retries it.
 */
function fetchForComparison(pr: number, headSha: string, baseRefName: string): void {
  if (fetchedHeads.has(headSha)) return;
  const refspec = `+refs/heads/${baseRefName}:refs/remotes/origin/${baseRefName}`;
  try {
    execFileSync("git", ["fetch", "--quiet", "--no-tags", "origin", refspec, `pull/${pr}/head`], {
      stdio: ["ignore", "ignore", "inherit"],
      // A stalled connection would otherwise block the polling for good. The low-speed
      // limit ends it from inside git first: a killed fetch leaves its http helper
      // alive, holding this script's stderr.
      timeout: 30_000,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
        GIT_HTTP_LOW_SPEED_LIMIT: "1",
        GIT_HTTP_LOW_SPEED_TIME: "20",
      },
    });
    fetchedHeads.add(headSha);
  } catch (err) {
    console.error(`could not fetch ${headSha}, comparing what is here: ${String(err)}`);
  }
}

function readSameChangeCommits(pr: number, headSha: string, baseRefName: string): string[] {
  fetchForComparison(pr, headSha, baseRefName);
  return commitsWithSameChange(headSha, gitFacts(`origin/${baseRefName}`, headSha), (err) => {
    console.error(`could not compare the commits before ${headSha}: ${String(err)}`);
  });
}

function fetchHead(pr: number): PrHead {
  const view = JSON.parse(
    gh(["pr", "view", String(pr), "--repo", REPO, "--json", "headRefOid,baseRefName,commits"]),
  ) as {
    headRefOid: string;
    baseRefName: string;
    commits: { oid: string; committedDate: string }[];
  };
  const sameChangeCommits = readSameChangeCommits(pr, view.headRefOid, view.baseRefName);
  return {
    headSha: view.headRefOid,
    sameChangeCommits,
    defaultSince: changeCommittedAt(view.commits, view.headRefOid, sameChangeCommits),
  };
}

function fetchSnapshot(pr: number, since: string | undefined): Snapshot {
  const { headSha, sameChangeCommits, defaultSince } = fetchHead(pr);
  const [owner, name] = REPO.split("/");

  const reviews: CodeRabbitReview[] = ghPages<RestReview[]>([`repos/${REPO}/pulls/${pr}/reviews`])
    .flat()
    .filter((r) => byCodeRabbit(r.user?.login) && r.submitted_at !== null)
    .map((r) => ({
      state: r.state,
      commitId: r.commit_id ?? "",
      submittedAt: r.submitted_at as string,
      body: r.body ?? "",
    }));

  const allComments = ghPages<RestComment[]>([`repos/${REPO}/issues/${pr}/comments`]).flat();
  const comments: CodeRabbitComment[] = allComments
    .filter((c) => byCodeRabbit(c.user?.login))
    .map((c) => ({ body: c.body, createdAt: c.created_at, updatedAt: c.updated_at }));
  const authorComments: AuthorComment[] = allComments
    .filter((c) => !byCodeRabbit(c.user?.login))
    .map((c) => ({ body: c.body, createdAt: c.created_at }));

  const threads: ReviewThread[] = ghPages<ThreadPage>([
    "graphql",
    "-F",
    `owner=${owner}`,
    "-F",
    `name=${name}`,
    "-F",
    `pr=${pr}`,
    "-f",
    `query=${THREADS_QUERY}`,
  ]).flatMap((page) =>
    page.data.repository.pullRequest.reviewThreads.nodes.map((t) => {
      const last = t.comments.nodes.at(-1);
      const opening = t.opening.nodes[0];
      return {
        isResolved: t.isResolved,
        severity: byCodeRabbit(opening?.author?.login) ? findingSeverity(opening.body) : undefined,
        lastCommentAt: last?.createdAt ?? new Date(0).toISOString(),
        lastCommentByCodeRabbit: byCodeRabbit(last?.author?.login),
        commentCount: t.comments.totalCount,
        lastCommentUrl: last?.url,
      };
    }),
  );

  return {
    headSha,
    sameChangeCommits,
    since: since ?? defaultSince,
    now: new Date().toISOString(),
    reviews,
    comments,
    authorComments,
    threads,
  };
}

interface Args {
  pr: number;
  since?: string;
  once: boolean;
  timeoutMin: number;
  limitBudgetMin: number;
}

/** A budget in minutes. NaN would never compare as spent, so polling would not end. */
function minutes(flag: string, value: string | undefined): number {
  const n = Number(value);
  if (value === undefined || value.trim() === "" || !Number.isFinite(n) || n < 0) {
    throw new Error(`${flag} needs a non-negative number of minutes, got: ${value ?? "(missing)"}`);
  }
  return n;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { pr: Number.NaN, once: false, timeoutMin: 30, limitBudgetMin: 120 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--once") args.once = true;
    else if (a === "--since") {
      // Without an operand the default `since` would silently stand in, and an
      // earlier round's answer could read as the answer to this one.
      const value = argv[++i];
      if (value === undefined || value.startsWith("--"))
        throw new Error("--since needs a timestamp");
      args.since = value;
    } else if (a === "--timeout-min") args.timeoutMin = minutes(a, argv[++i]);
    else if (a === "--limit-budget-min") args.limitBudgetMin = minutes(a, argv[++i]);
    else if (/^\d+$/.test(a)) args.pr = Number(a);
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!Number.isInteger(args.pr))
    throw new Error("usage: await-review.ts <pr> [--once] [--since <iso>] ...");
  if (args.since !== undefined && !isIsoInstant(args.since)) {
    throw new Error(
      `--since needs an ISO 8601 timestamp such as 2026-09-15T15:31:13Z: ${args.since}`,
    );
  }
  return args;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  let waitedMs = 0;
  let limitWaitedMs = 0;

  const report = (snap: Snapshot, state: ReviewState, outcome: string) => {
    console.log(
      JSON.stringify({
        pr: args.pr,
        headSha: snap.headSha,
        sameChangeCommits: snap.sameChangeCommits,
        since: snap.since,
        state,
        bodyFindings: bodyFindingCount(snap),
        bodyFindingIds: bodyFindingIds(snap),
        threadReplies: threadsAwaitingReply(snap).length,
        threadReplyUrls: threadsAwaitingReply(snap).map((t) => t.lastCommentUrl ?? ""),
        unreviewedFiles: unreviewedFiles(snap),
        waitedMin: Math.round(waitedMs / 60_000),
        limitWaitedMin: Math.round(limitWaitedMs / 60_000),
        outcome,
      }),
    );
  };

  for (;;) {
    const snap = fetchSnapshot(args.pr, args.since);
    const state = classify(snap, DEFAULT_CLASSIFY_OPTIONS);

    if (args.once || ACTIONABLE_KINDS.has(state.kind)) return report(snap, state, state.kind);

    if (state.kind === "rate_limited") {
      const budgetLeft = args.limitBudgetMin * 60_000 - limitWaitedMs;
      if (budgetLeft <= 0) return report(snap, state, "limit_budget_exceeded");
      // Sleep to the announced time rather than polling through it; re-check a
      // little early in case the review is re-requested from elsewhere, and
      // never past the budget.
      const untilReady = Math.max(Date.parse(state.readyAt) - Date.now(), 0);
      const step = Math.min(untilReady + 5_000, 10 * POLL_MS, budgetLeft);
      console.error(
        `#${args.pr} rate limited until ${state.readyAt}; sleeping ${Math.round(step / 1000)}s`,
      );
      await sleep(step);
      limitWaitedMs += step;
      continue;
    }

    const timeoutLeft = args.timeoutMin * 60_000 - waitedMs;
    if (timeoutLeft <= 0) return report(snap, state, "timeout");
    const step = Math.min(POLL_MS, timeoutLeft);
    console.error(`#${args.pr} ${state.kind}; polling again in ${Math.round(step / 1000)}s`);
    await sleep(step);
    waitedMs += step;
  }
}

if (process.argv[1]?.endsWith("await-review.ts")) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  });
}
