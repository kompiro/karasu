import { describe, expect, it } from "vitest";
import {
  type ClosingIssues,
  type Deps,
  MERGER_LOGIN,
  type Options,
  type PrState,
  awaitLowMerge,
} from "./await-low-merge-flow.ts";
import type { Verdict } from "./low-pr-merger-flow.ts";

const HEAD = "0123456789abcdef0123456789abcdef01234567";
const PUSHED = "fedcba9876543210fedcba9876543210fedcba98";
const MIN = 60_000;
const OPTS: Options = { pollMs: MIN, settleMs: 30 * MIN, budgetMs: 180 * MIN, closeMs: MIN / 2 };

const open = (over: Partial<PrState> = {}): PrState => ({
  state: "open",
  merged: false,
  mergedBy: null,
  mergeSha: null,
  headSha: HEAD,
  headRef: "docs/adr-1",
  ...over,
});
const merged = (over: Partial<PrState> = {}): PrState =>
  open({
    state: "closed",
    merged: true,
    mergedBy: MERGER_LOGIN,
    mergeSha: "abcabcabcabcabcabcabcabcabcabcabcabcabca",
    ...over,
  });

const issue = (number: number, state: "OPEN" | "CLOSED", nameWithOwner = "kompiro/karasu") => ({
  number,
  state,
  repository: { nameWithOwner },
});
const closing = (...nodes: ClosingIssues["nodes"]): ClosingIssues => ({
  totalCount: nodes.length,
  nodes,
});

/**
 * A fake GitHub on a fake clock: `sleep` moves the clock, and each read of the
 * PR or the verdict takes the next scripted value (the last one repeats).
 */
function fake(script: {
  pulls: PrState[];
  verdicts?: (Verdict | null)[];
  branchExists?: boolean;
  closing?: ClosingIssues[];
}) {
  let now = Date.parse("2026-11-11T10:10:00Z");
  const next = <T>(list: T[]): T => (list.length > 1 ? list.shift()! : list[0]!);
  const deps: Deps = {
    pull: () => next(script.pulls),
    judge: () => next(script.verdicts ?? [null]),
    branchExists: () => script.branchExists ?? false,
    closingIssues: () => next(script.closing ?? [closing()]),
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
  };
  return { deps };
}

const mergeVerdict = (sha = HEAD): Verdict => ({ pr: 7, sha, outcome: "merge" });
const waitVerdict = (reasons: string[], stalled: boolean): Verdict =>
  ({ pr: 7, sha: HEAD, outcome: "wait", reasons, details: ["Check"], stalled }) as Verdict;

describe("awaitLowMerge: a merged PR", () => {
  it("reports a merge under the merger's App, with the merge commit and the head branch", async () => {
    const { deps } = fake({ pulls: [merged()] });
    expect(await awaitLowMerge(deps, 7, OPTS)).toEqual({
      outcome: "merged-by-merger",
      mergedBy: "low-pr-merger[bot]",
      mergeSha: "abcabcabcabcabcabcabcabcabcabcabcabcabca",
      branchDeleted: true,
      openIssues: [],
      pr: 7,
      head: HEAD,
      waitedMin: 0,
    });
  });

  it("reports a head branch still there", async () => {
    const { deps } = fake({ pulls: [merged()], branchExists: true });
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({ branchDeleted: false });
  });

  it("does not count a person's merge, nor another app's", async () => {
    for (const mergedBy of ["kompiro", "dependabot[bot]", null]) {
      const { deps } = fake({ pulls: [merged({ mergedBy })] });
      expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
        outcome: "merged-otherwise",
        mergedBy,
      });
    }
  });
});

describe("awaitLowMerge: the Issues a merged PR closes (#4028)", () => {
  it("gives GitHub a moment to close them before calling them open", async () => {
    const { deps } = fake({ pulls: [merged()] });
    const closedAt = deps.now() + OPTS.closeMs;
    deps.closingIssues = () => closing(issue(3681, deps.now() < closedAt ? "OPEN" : "CLOSED"));
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
      outcome: "merged-by-merger",
      openIssues: [],
    });
  });

  it("names the ones that stay open, in other repositories too", async () => {
    const { deps } = fake({
      pulls: [merged()],
      closing: [
        closing(issue(3673, "OPEN"), issue(3681, "CLOSED"), issue(20, "OPEN", "kompiro/tpl-tools")),
      ],
    });
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
      outcome: "merged-by-merger",
      openIssues: ["kompiro/karasu#3673", "kompiro/tpl-tools#20"],
    });
  });

  it.each<[string, () => ClosingIssues]>([
    [
      "the read fails",
      () => {
        throw new Error("gh api: HTTP 502");
      },
    ],
    ["an Issue is not readable", () => closing(issue(3681, "CLOSED"), null)],
    ["there is more than one page", () => ({ totalCount: 2, nodes: [issue(3681, "CLOSED")] })],
  ])("says they are unknown, not closed, when %s (TPL-2786)", async (_, closingIssues) => {
    const { deps } = fake({ pulls: [merged()] });
    deps.closingIssues = closingIssues;
    // With no budget left, a thrown read would end as `timeout`.
    expect(await awaitLowMerge(deps, 7, { ...OPTS, budgetMs: 0 })).toMatchObject({
      outcome: "merged-by-merger",
      openIssues: null,
    });
  });

  it("says they are unknown when only the second read fails", async () => {
    const { deps } = fake({ pulls: [merged()] });
    let calls = 0;
    deps.closingIssues = () => {
      if (calls++ > 0) throw new Error("gh api: HTTP 502");
      return closing(issue(3673, "OPEN"));
    };
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({ openIssues: null });
  });
});

describe("awaitLowMerge: what the session must do first", () => {
  it("stops on a PR the merger does not judge", async () => {
    const { deps } = fake({ pulls: [open()], verdicts: [null] });
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
      outcome: "out-of-scope",
      why: "not labeled risk: low",
    });
  });

  it("hands a rejection back as something to fix on the PR", async () => {
    const reject: Verdict = {
      pr: 7,
      sha: HEAD,
      outcome: "reject",
      reasons: ["checks-failed"],
      details: ["Check: failure"],
    };
    const { deps } = fake({ pulls: [open()], verdicts: [reject] });
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
      outcome: "fix-pr",
      reasons: ["checks-failed"],
    });
  });

  it("reports checks that stalled, and keeps waiting while they only run", async () => {
    const { deps } = fake({
      pulls: [open()],
      verdicts: [waitVerdict(["checks-pending"], false), waitVerdict(["checks-stuck"], true)],
    });
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
      outcome: "checks-stuck",
      reasons: ["checks-stuck"],
      waitedMin: 1,
    });
  });

  it("reports a closed PR", async () => {
    const { deps } = fake({ pulls: [open({ state: "closed" })] });
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({ outcome: "closed" });
  });
});

describe("awaitLowMerge: the merger leaves a ready PR unmerged", () => {
  it("falls back once the merger could merge for 30 minutes and did not", async () => {
    const { deps } = fake({ pulls: [open()], verdicts: [mergeVerdict()] });
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
      outcome: "fallback",
      verdict: "merge",
      waitedMin: 30,
    });
  });

  it("does not count the time while the PR still waited on its checks", async () => {
    const { deps } = fake({
      pulls: [open()],
      verdicts: [
        ...Array.from({ length: 20 }, () => waitVerdict(["checks-pending"], false)),
        mergeVerdict(),
      ],
    });
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
      outcome: "fallback",
      waitedMin: 50,
    });
  });

  it("starts the 30 minutes again when a push moves the head", async () => {
    const { deps } = fake({
      pulls: [...Array.from({ length: 20 }, () => open()), open({ headSha: PUSHED })],
      verdicts: [...Array.from({ length: 20 }, () => mergeVerdict()), mergeVerdict(PUSHED)],
    });
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
      outcome: "fallback",
      head: PUSHED,
      waitedMin: 50,
    });
  });

  it("falls back when the merger cannot decide the PR for 30 minutes", async () => {
    const undecided: Verdict = {
      pr: 7,
      sha: HEAD,
      outcome: "no-conclusion",
      details: ["check run 1 (Check) has no workflow run to belong to"],
    };
    const { deps } = fake({ pulls: [open()], verdicts: [undecided] });
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
      outcome: "fallback",
      verdict: "no-conclusion",
      details: undecided.details,
    });
  });

  it("reads again when a push lands between reading the PR and judging it", async () => {
    const { deps } = fake({
      pulls: [open(), open({ headSha: PUSHED })],
      verdicts: [
        { pr: 7, sha: PUSHED, outcome: "reject", reasons: ["tier"], details: ["no record"] },
      ],
    });
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
      outcome: "fix-pr",
      head: PUSHED,
      waitedMin: 1,
    });
  });

  it("ends with timeout when nothing settles within the budget", async () => {
    const { deps } = fake({ pulls: [open()], verdicts: [waitVerdict(["checks-pending"], false)] });
    expect(await awaitLowMerge(deps, 7, { ...OPTS, budgetMs: 0 })).toMatchObject({
      outcome: "timeout",
      last: "wait",
      waitedMin: 0,
    });
  });
});

describe("awaitLowMerge: failed reads", () => {
  it("reads again on the next poll after a failed read", async () => {
    const { deps } = fake({ pulls: [merged()] });
    const pull = deps.pull;
    let calls = 0;
    deps.pull = (n) => {
      if (calls++ === 0) throw new Error("gh api: HTTP 502");
      return pull(n);
    };
    expect(await awaitLowMerge(deps, 7, OPTS)).toMatchObject({
      outcome: "merged-by-merger",
      waitedMin: 1,
    });
  });

  it("reports the last failure when the budget runs out", async () => {
    const { deps } = fake({ pulls: [open()] });
    deps.pull = () => {
      throw new Error("gh api: HTTP 502");
    };
    expect(await awaitLowMerge(deps, 7, { ...OPTS, budgetMs: 0 })).toMatchObject({
      outcome: "timeout",
      last: "error: gh api: HTTP 502",
    });
  });
});
