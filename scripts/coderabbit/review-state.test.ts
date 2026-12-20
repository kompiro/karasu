import { describe, expect, it } from "vitest";
import {
  type AuthorComment,
  bodyFindingCount,
  bodyFindingIds,
  changeCommittedAt,
  classify,
  commitsWithSameChange,
  findingSeverity,
  parseAnnouncedWaitMs,
  parseNoticeHeadSha,
  threadsAwaitingReply,
  unmarkedBodyFindings,
  unreviewedFiles,
  type CodeRabbitComment,
  type Snapshot,
} from "./review-state.ts";

const HEAD = "bd54f5b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6";
const OLD = "88c0551aa1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6";
/** Body of a COMMENTED review that carries only findings outside the diff. */
const OUTSIDE_DIFF = "> [!CAUTION]\n> Some comments are outside the diff";

function snapshot(over: Partial<Snapshot>): Snapshot {
  return {
    headSha: HEAD,
    since: "2026-09-15T14:00:00Z",
    now: "2026-09-15T14:30:00Z",
    reviews: [],
    comments: [],
    authorComments: [],
    threads: [],
    ...over,
  };
}

/** The marker CodeRabbit closes one body finding with, as it appears in a review. */
const finding = (id: string): string => `> <!-- cr-comment:v1:${id} -->`;

/** A top-level answer of the author's, which only covers filings before it. */
const answer = (createdAt: string, body: string): AuthorComment => ({ body, createdAt });

/** Shape of the summary comment once an automatic review hits the allowance (#2843). */
function limitNotice(updatedAt: string, minutes: number, head = HEAD): CodeRabbitComment {
  return {
    createdAt: "2026-09-15T12:56:11Z",
    updatedAt,
    body: [
      "<!-- This is an auto-generated comment: summarize by coderabbit.ai -->",
      "<!-- This is an auto-generated comment: rate limited by coderabbit.ai -->",
      "> ## Review limit reached",
      `> **Next included review available in ${minutes} minutes.**`,
      `> Reviewing files that changed from the base of the PR and between 57394fc1a482adeda0c4de91868a056800414445 and ${head}.`,
      "<!-- end of auto-generated comment: rate limited by coderabbit.ai -->",
    ].join("\n"),
  };
}

/**
 * The summary comment after a review that filed nothing, trimmed from #3384
 * (#3385). Since #3365 this is the only trace such a round leaves.
 */
function cleanSummary(
  updatedAt: string,
  head = HEAD,
  verdict = "No actionable comments were generated in the recent review.",
): CodeRabbitComment {
  return {
    createdAt: "2026-09-15T12:56:11Z",
    updatedAt,
    body: [
      "<!-- This is an auto-generated comment: summarize by coderabbit.ai -->",
      "<!-- recent_review_start -->",
      "",
      verdict,
      "",
      "<details>",
      "<summary><strong>Commits</strong></summary>",
      `Reviewing files that changed from the base of the PR and between 762d7acf27310987374c27493a731afa00d15587 and ${head}.`,
      "</details>",
      "<!-- recent_review_end -->",
    ].join("\n"),
  };
}

/**
 * The summary comment since the verdict moved to its own section, trimmed from
 * #3628 (#3657). `skipped` adds the notice a merge-only push writes above the rest.
 */
function statusSummary(
  updatedAt: string,
  head = HEAD,
  {
    skipped = false,
    verdict = "No actionable comments were generated in the recent review.",
    walkthrough = "The PR rewrites the guides around the skill.",
  } = {},
): CodeRabbitComment {
  return {
    createdAt: "2026-09-15T12:56:11Z",
    updatedAt,
    body: [
      "<!-- This is an auto-generated comment: summarize by coderabbit.ai -->",
      ...(skipped
        ? [
            "<!-- This is an auto-generated comment: skip review by coderabbit.ai -->",
            "> ## Review skipped",
            "> Auto incremental reviews are disabled on this repository.",
            "<!-- end of auto-generated comment: skip review by coderabbit.ai -->",
          ]
        : []),
      "<!-- recent_review_status_start -->",
      "",
      verdict,
      "",
      "<!-- recent_review_status_end -->",
      "<!-- walkthrough_start -->",
      walkthrough,
      "<!-- walkthrough_end -->",
      "<!-- recent_review_start -->",
      "<details>",
      "<summary><strong>Commits</strong></summary>",
      `Reviewing files that changed from the base of the PR and between 762d7acf27310987374c27493a731afa00d15587 and ${head}.`,
      "</details>",
      "<!-- recent_review_end -->",
    ].join("\n"),
  };
}

/**
 * The summary comment after a review that could not read some files, trimmed from
 * #3729 (#3730): no verdict anywhere, a coverage warning, and the skipped files
 * listed in `recent_review`. `verdict` adds one to `recent_review_status`.
 */
function partialSummary(
  updatedAt: string,
  head = HEAD,
  { verdict = "", warning = true } = {},
): CodeRabbitComment {
  return {
    createdAt: "2026-09-15T12:56:11Z",
    updatedAt,
    body: [
      "<!-- This is an auto-generated comment: summarize by coderabbit.ai -->",
      ...(verdict === ""
        ? []
        : ["<!-- recent_review_status_start -->", verdict, "<!-- recent_review_status_end -->"]),
      "<!-- operational_warnings_start -->",
      ...(warning
        ? [
            "> [!WARNING]",
            "> Review coverage is incomplete: 2 files could not be fully reviewed. Findings from completed review steps are included; see review info for details.",
          ]
        : []),
      "<!-- operational_warnings_end -->",
      "<!-- recent_review_start -->",
      "<details>",
      "<summary><strong>Commits</strong></summary>",
      `Reviewing files that changed from the base of the PR and between d7ee4e97ad002233ca322061bae84f2b54d811ed and ${head}.`,
      "</details>",
      "<details>",
      "<summary><strong>Files selected for processing: 3</strong></summary>",
      "",
      "* `docs/spec/diagnostics.md`",
      "* `scripts/lint/skill-diagnostic-codes.ts`",
      "",
      "</details>",
      "<details>",
      '<summary><strong><picture><img src="file-unavailable.svg"></picture> Files not fully reviewed because their changes were unavailable: 2</strong></summary>',
      "<dl>",
      "<dd>",
      "<br>",
      "",
      "* docs/spec/diagnostics.md",
      "* packages/skills/skills/karasu-author/reference/diagnostics.md",
      "",
      "</dd>",
      "</dl>",
      "</details>",
      "<!-- recent_review_end -->",
    ].join("\n"),
  };
}

/** Reply to `@coderabbitai review`, as CodeRabbit edits it in place (#2798). */
function commandReply(at: string, outcome: "limited" | "finished" | "running"): CodeRabbitComment {
  const details = {
    limited: "<summary>⚠️ Action not completed</summary>\n\nReview rate limited.",
    finished: "<summary>✅ Action performed</summary>\n\nReview finished.",
    running: "Review triggered.",
  }[outcome];
  return {
    createdAt: at,
    updatedAt: at,
    body: `<!-- This is an auto-generated reply by CodeRabbit -->\n<!-- CodeRabbit review command invocation: v2:abc -->\n${details}`,
  };
}

describe("findingSeverity", () => {
  it("reads the label at the head of a finding, in both formats CodeRabbit uses", () => {
    expect(findingSeverity("_⚠️ Potential issue_ | _🟠 Major_\n\n**Title**")).toBe("major");
    expect(
      findingSeverity('**<picture><img alt=""></picture> Minor** · **Functional Correctness**'),
    ).toBe("minor");
    expect(findingSeverity("_🧹 Nitpick_ | _🔵 Trivial_")).toBe("trivial");
  });

  it("is undefined for a body without a label", () => {
    expect(findingSeverity("Please rename this.")).toBeUndefined();
  });
});

describe("classify", () => {
  it("counts only Critical, Major and unlabeled open threads as heavy (#3286)", () => {
    const thread = (severity?: "critical" | "major" | "minor" | "trivial") => ({
      isResolved: false,
      lastCommentAt: "2026-09-15T14:05:00Z",
      lastCommentByCodeRabbit: true,
      severity,
    });
    const state = classify(
      snapshot({
        reviews: [
          { state: "COMMENTED", commitId: HEAD, submittedAt: "2026-09-15T14:05:00Z", body: "x" },
        ],
        threads: [thread("minor"), thread("trivial"), thread("major"), thread()],
      }),
    );
    expect(state).toEqual({ kind: "changes", unresolved: 4, heavy: 2 });
  });

  it("is converged when the latest review approves the head and nothing is open", () => {
    const state = classify(
      snapshot({
        reviews: [
          { state: "APPROVED", commitId: HEAD, submittedAt: "2026-09-15T14:13:33Z", body: "" },
        ],
        threads: [
          {
            isResolved: true,
            lastCommentAt: "2026-09-15T14:07:10Z",
            lastCommentByCodeRabbit: true,
          },
        ],
      }),
    );
    expect(state).toEqual({ kind: "converged" });
  });

  it("does not read an approval of an older commit as converged", () => {
    const state = classify(
      snapshot({
        reviews: [
          { state: "APPROVED", commitId: OLD, submittedAt: "2026-09-15T13:00:00Z", body: "" },
        ],
      }),
    );
    expect(state).toEqual({ kind: "waiting" });
  });

  it("waits for the burst to go quiet before reading a round (#2840)", () => {
    // A review with outside-diff findings, then a thread answer seconds later.
    const burst = snapshot({
      reviews: [
        {
          state: "CHANGES_REQUESTED",
          commitId: OLD,
          submittedAt: "2026-09-15T12:59:52Z",
          body: "",
        },
        {
          state: "COMMENTED",
          commitId: HEAD,
          submittedAt: "2026-09-15T14:11:24Z",
          body: OUTSIDE_DIFF,
        },
        { state: "COMMENTED", commitId: HEAD, submittedAt: "2026-09-15T14:13:28Z", body: "" },
      ],
      threads: [
        { isResolved: false, lastCommentAt: "2026-09-15T14:13:28Z", lastCommentByCodeRabbit: true },
      ],
      now: "2026-09-15T14:13:30Z",
    });
    expect(classify(burst)).toEqual({ kind: "in_progress" });
    expect(classify({ ...burst, now: "2026-09-15T14:20:00Z" })).toEqual({
      kind: "changes",
      unresolved: 1,
      heavy: 1,
    });
  });

  it("reports changes when CodeRabbit reviewed the head after the last action", () => {
    const state = classify(
      snapshot({
        reviews: [
          {
            state: "CHANGES_REQUESTED",
            commitId: HEAD,
            submittedAt: "2026-09-15T14:05:00Z",
            body: "",
          },
        ],
        threads: [
          {
            isResolved: false,
            lastCommentAt: "2026-09-15T14:05:00Z",
            lastCommentByCodeRabbit: true,
          },
          {
            isResolved: false,
            lastCommentAt: "2026-09-15T14:05:00Z",
            lastCommentByCodeRabbit: true,
          },
          {
            isResolved: true,
            lastCommentAt: "2026-09-15T13:00:00Z",
            lastCommentByCodeRabbit: false,
          },
        ],
      }),
    );
    expect(state).toEqual({ kind: "changes", unresolved: 2, heavy: 2 });
  });

  it("counts a CodeRabbit answer inside a thread as a response to a reply-only round", () => {
    const state = classify(
      snapshot({
        reviews: [
          {
            state: "CHANGES_REQUESTED",
            commitId: HEAD,
            submittedAt: "2026-09-15T13:00:00Z",
            body: "",
          },
        ],
        threads: [
          {
            isResolved: false,
            lastCommentAt: "2026-09-15T14:07:10Z",
            lastCommentByCodeRabbit: true,
          },
        ],
      }),
    );
    expect(state).toEqual({ kind: "changes", unresolved: 1, heavy: 1 });
  });

  it("is waiting when the only CodeRabbit output predates the last action", () => {
    const state = classify(
      snapshot({
        reviews: [
          {
            state: "CHANGES_REQUESTED",
            commitId: HEAD,
            submittedAt: "2026-09-15T13:00:00Z",
            body: "",
          },
        ],
        threads: [
          {
            isResolved: false,
            lastCommentAt: "2026-09-15T13:00:00Z",
            lastCommentByCodeRabbit: true,
          },
        ],
      }),
    );
    expect(state).toEqual({ kind: "waiting" });
  });

  it("is converged when CodeRabbit answered and nothing is open, without an approval (#3286)", () => {
    const state = classify(
      snapshot({
        reviews: [
          {
            state: "CHANGES_REQUESTED",
            commitId: HEAD,
            submittedAt: "2026-09-15T14:05:00Z",
            body: "",
          },
        ],
        threads: [
          {
            isResolved: true,
            lastCommentAt: "2026-09-15T14:05:00Z",
            lastCommentByCodeRabbit: true,
          },
        ],
      }),
    );
    expect(state).toEqual({ kind: "converged" });
  });

  it("stays converged when CodeRabbit answers a thread after approving", () => {
    const state = classify(
      snapshot({
        reviews: [
          { state: "APPROVED", commitId: HEAD, submittedAt: "2026-09-15T14:13:33Z", body: "" },
          { state: "COMMENTED", commitId: HEAD, submittedAt: "2026-09-15T14:20:00Z", body: "" },
        ],
      }),
    );
    expect(state).toEqual({ kind: "converged" });
  });

  it("does not read a thread answer as the review of a push that has none yet", () => {
    const state = classify(
      snapshot({
        reviews: [
          {
            state: "CHANGES_REQUESTED",
            commitId: OLD,
            submittedAt: "2026-09-15T13:50:00Z",
            body: "x",
          },
          { state: "COMMENTED", commitId: HEAD, submittedAt: "2026-09-15T14:00:16Z", body: "" },
        ],
        threads: [
          {
            isResolved: true,
            lastCommentAt: "2026-09-15T14:00:16Z",
            lastCommentByCodeRabbit: true,
          },
        ],
      }),
    );
    expect(state).toEqual({ kind: "waiting" });
  });

  describe("a round that filed nothing (#3385)", () => {
    it("is converged when the summary says the review of the head found nothing", () => {
      expect(classify(snapshot({ comments: [cleanSummary("2026-09-15T14:05:00Z")] }))).toEqual({
        kind: "converged",
      });
    });

    it("waits when the summary describes a commit pushed over since", () => {
      const state = classify(snapshot({ comments: [cleanSummary("2026-09-15T14:05:00Z", OLD)] }));
      expect(state).toEqual({ kind: "waiting" });
    });

    it("waits when the summary was written before the last action", () => {
      const state = classify(snapshot({ comments: [cleanSummary("2026-09-15T13:55:00Z")] }));
      expect(state).toEqual({ kind: "waiting" });
    });

    it("waits when the summary of the head is not a clean one", () => {
      const state = classify(
        snapshot({
          comments: [cleanSummary("2026-09-15T14:05:00Z", HEAD, "Actionable comments posted: 1")],
        }),
      );
      expect(state).toEqual({ kind: "waiting" });
    });

    it("waits for the burst to go quiet like any other answer", () => {
      const state = classify(
        snapshot({ comments: [cleanSummary("2026-09-15T14:05:00Z")], now: "2026-09-15T14:05:30Z" }),
      );
      expect(state).toEqual({ kind: "in_progress" });
    });

    it("lets the clean summary supersede an earlier rate-limited re-request", () => {
      const state = classify(
        snapshot({
          comments: [
            commandReply("2026-09-15T14:01:00Z", "limited"),
            cleanSummary("2026-09-15T14:20:00Z"),
          ],
        }),
      );
      expect(state).toEqual({ kind: "converged" });
    });

    it("reads a thread answer once the head was reviewed clean", () => {
      // Clean review of the head, then the author replied in an old thread
      // (`since`) and CodeRabbit answered there.
      const state = classify(
        snapshot({
          comments: [cleanSummary("2026-09-15T13:50:00Z")],
          threads: [
            {
              isResolved: false,
              lastCommentAt: "2026-09-15T14:05:00Z",
              lastCommentByCodeRabbit: true,
            },
          ],
        }),
      );
      expect(state).toEqual({ kind: "changes", unresolved: 1, heavy: 1 });
    });
  });

  describe("a verdict in the recent_review_status section (#3657)", () => {
    it("is converged when the status says the review of the head found nothing", () => {
      expect(classify(snapshot({ comments: [statusSummary("2026-09-15T14:05:00Z")] }))).toEqual({
        kind: "converged",
      });
    });

    it("waits when the status section holds another verdict", () => {
      const state = classify(
        snapshot({
          comments: [
            statusSummary("2026-09-15T14:05:00Z", HEAD, {
              verdict: "Actionable comments posted: 1",
            }),
          ],
        }),
      );
      expect(state).toEqual({ kind: "waiting" });
    });

    it("does not read the sentence quoted in the walkthrough as the verdict", () => {
      const state = classify(
        snapshot({
          comments: [
            statusSummary("2026-09-15T14:05:00Z", HEAD, {
              verdict: "Actionable comments posted: 1",
              walkthrough: "The script now reads 'No actionable comments were generated'.",
            }),
          ],
        }),
      );
      expect(state).toEqual({ kind: "waiting" });
    });
  });

  describe("a review that could not read some files (#3730)", () => {
    it("is converged when the review of the head filed nothing", () => {
      expect(classify(snapshot({ comments: [partialSummary("2026-09-15T14:05:00Z")] }))).toEqual({
        kind: "converged",
      });
    });

    it("waits when the summary describes a commit pushed over since", () => {
      const state = classify(snapshot({ comments: [partialSummary("2026-09-15T14:05:00Z", OLD)] }));
      expect(state).toEqual({ kind: "waiting" });
    });

    it("waits when the summary says it filed findings (older layout)", () => {
      const state = classify(
        snapshot({
          comments: [
            partialSummary("2026-09-15T14:05:00Z", HEAD, {
              verdict: "Actionable comments posted: 1",
            }),
          ],
        }),
      );
      expect(state).toEqual({ kind: "waiting" });
    });

    it("waits when the summary names the head without a verdict or a warning", () => {
      const state = classify(
        snapshot({ comments: [partialSummary("2026-09-15T14:05:00Z", HEAD, { warning: false })] }),
      );
      expect(state).toEqual({ kind: "waiting" });
    });

    // Current reviews with findings say so nowhere in the summary: the review of the
    // head and its threads are what keep such a round from reading as clean.
    it("still reads the threads the review opened", () => {
      const state = classify(
        snapshot({
          comments: [partialSummary("2026-09-15T14:05:00Z")],
          threads: [
            {
              isResolved: false,
              lastCommentAt: "2026-09-15T14:04:00Z",
              lastCommentByCodeRabbit: true,
              severity: "major",
            },
          ],
        }),
      );
      expect(state).toEqual({ kind: "changes", unresolved: 1, heavy: 1 });
    });
  });

  // #3628: a clean review of the commit before a merge of main. CodeRabbit skips the
  // merge-only push, so the verdict never names HEAD (ADR-3286).
  describe("a commit HEAD only merged the base into (#3657)", () => {
    const merged = { sameChangeCommits: [OLD] };

    it("reads the clean verdict on that commit as the answer", () => {
      const state = classify(
        snapshot({
          ...merged,
          comments: [statusSummary("2026-09-15T14:05:00Z", OLD, { skipped: true })],
        }),
      );
      expect(state).toEqual({ kind: "converged" });
    });

    it("waits when that commit does not count as the same change", () => {
      const state = classify(
        snapshot({ comments: [statusSummary("2026-09-15T14:05:00Z", OLD, { skipped: true })] }),
      );
      expect(state).toEqual({ kind: "waiting" });
    });

    it("waits when the verdict names a commit outside the list", () => {
      const state = classify(
        snapshot({
          sameChangeCommits: ["0123abc"],
          comments: [statusSummary("2026-09-15T14:05:00Z", OLD, { skipped: true })],
        }),
      );
      expect(state).toEqual({ kind: "waiting" });
    });

    it("reads a review with findings on that commit", () => {
      const state = classify(
        snapshot({
          ...merged,
          reviews: [
            { state: "COMMENTED", commitId: OLD, submittedAt: "2026-09-15T14:05:00Z", body: "x" },
          ],
          threads: [
            {
              isResolved: false,
              lastCommentAt: "2026-09-15T14:05:00Z",
              lastCommentByCodeRabbit: true,
              severity: "major",
            },
          ],
        }),
      );
      expect(state).toEqual({ kind: "changes", unresolved: 1, heavy: 1 });
    });

    it("does not read a review of a commit GitHub lost as a review of the head", () => {
      const state = classify(
        snapshot({
          ...merged,
          reviews: [
            { state: "COMMENTED", commitId: "", submittedAt: "2026-09-15T14:05:00Z", body: "x" },
          ],
        }),
      );
      expect(state).toEqual({ kind: "waiting" });
    });

    it("still reads an answer that names HEAD itself", () => {
      const state = classify(
        snapshot({ ...merged, comments: [statusSummary("2026-09-15T14:05:00Z")] }),
      );
      expect(state).toEqual({ kind: "converged" });
    });

    it("still answers to a limit notice on that commit, whose review never ran", () => {
      const state = classify(
        snapshot({ ...merged, comments: [limitNotice("2026-09-15T14:27:57Z", 39, OLD)] }),
      );
      expect(state).toEqual({ kind: "rate_limited", readyAt: "2026-09-15T15:06:57.000Z" });
    });
  });

  describe("rate limit", () => {
    // #2841: the last review covers an older commit, the push after it hit the limit.
    const limited = snapshot({
      since: "2026-09-15T14:26:00Z",
      reviews: [
        {
          state: "CHANGES_REQUESTED",
          commitId: "058da51",
          submittedAt: "2026-09-15T14:15:46Z",
          body: "",
        },
        { state: "COMMENTED", commitId: OLD, submittedAt: "2026-09-15T14:20:00Z", body: "" },
      ],
      comments: [limitNotice("2026-09-15T14:27:57Z", 39)],
      now: "2026-09-15T14:30:00Z",
    });

    it("waits until the announced ready time", () => {
      expect(classify(limited)).toEqual({
        kind: "rate_limited",
        readyAt: "2026-09-15T15:06:57.000Z",
      });
    });

    it("asks for the re-request once the ready time has passed", () => {
      expect(classify({ ...limited, now: "2026-09-15T15:07:00Z" })).toEqual({
        kind: "limit_elapsed",
        readyAt: "2026-09-15T15:06:57.000Z",
      });
    });

    it("ignores a notice about a different head commit", () => {
      const other = { ...limited, comments: [limitNotice("2026-09-15T14:27:57Z", 39, "0123abc")] };
      expect(classify(other)).toEqual({ kind: "waiting" });
    });

    it("ignores a notice the author already answered with a re-request", () => {
      const answered = { ...limited, since: "2026-09-15T15:07:30Z", now: "2026-09-15T15:08:00Z" };
      expect(classify(answered)).toEqual({ kind: "waiting" });
    });

    it("backs off by the fixed interval after a bare `Review rate limited.` reply", () => {
      const state = classify(
        snapshot({
          since: "2026-09-15T15:07:30Z",
          comments: [commandReply("2026-09-15T15:07:40Z", "limited")],
          now: "2026-09-15T15:08:00Z",
        }),
      );
      expect(state).toEqual({ kind: "rate_limited", readyAt: "2026-09-15T15:22:40.000Z" });
    });

    it("treats an accepted re-request as running even while the old notice is still shown", () => {
      const state = classify({
        ...limited,
        since: "2026-09-15T15:07:30Z",
        comments: [
          limitNotice("2026-09-15T15:07:35Z", 39),
          commandReply("2026-09-15T15:07:36Z", "running"),
        ],
        now: "2026-09-15T15:08:00Z",
      });
      expect(state).toEqual({ kind: "in_progress" });
    });

    it("is not hidden by a thread answer filed next to the notice (#2847)", () => {
      // The push at 15:31:13 hit the limit; CodeRabbit had just answered a thread
      // about the previous round, which GitHub records as a review of the head.
      const base = snapshot({
        since: "2026-09-15T15:31:13Z",
        reviews: [
          {
            state: "CHANGES_REQUESTED",
            commitId: OLD,
            submittedAt: "2026-09-15T15:25:40Z",
            body: "x",
          },
          { state: "COMMENTED", commitId: HEAD, submittedAt: "2026-09-15T15:31:29Z", body: "" },
        ],
        threads: [
          {
            isResolved: true,
            lastCommentAt: "2026-09-15T15:31:29Z",
            lastCommentByCodeRabbit: true,
          },
        ],
        now: "2026-09-15T15:33:37Z",
      });
      for (const noticeAt of ["2026-09-15T15:31:31Z", "2026-09-15T15:31:20Z"]) {
        const state = classify({ ...base, comments: [limitNotice(noticeAt, 20)] });
        expect(state.kind).toBe("rate_limited");
      }
    });

    it("lets a review of the head supersede the notice", () => {
      const state = classify({
        ...limited,
        reviews: [
          { state: "APPROVED", commitId: HEAD, submittedAt: "2026-09-15T15:10:00Z", body: "" },
        ],
        comments: [
          limitNotice("2026-09-15T14:27:57Z", 39),
          commandReply("2026-09-15T15:07:36Z", "finished"),
        ],
        now: "2026-09-15T15:20:00Z",
      });
      expect(state).toEqual({ kind: "converged" });
    });
  });
});

describe("changeCommittedAt (#3657)", () => {
  const commits = [
    { oid: "a", committedDate: "2026-09-15T10:00:00Z" },
    { oid: "b", committedDate: "2026-09-15T11:00:00Z" },
    { oid: "c", committedDate: "2026-09-15T12:00:00Z" },
  ];

  it("is the head's time when no earlier commit has the same change", () => {
    expect(changeCommittedAt(commits, "c", [])).toBe("2026-09-15T12:00:00Z");
  });

  it("is the oldest same-change commit's time, past every merge", () => {
    expect(changeCommittedAt(commits, "c", ["b", "a"])).toBe("2026-09-15T10:00:00Z");
  });

  it("falls back to the head when GitHub does not list that commit", () => {
    expect(changeCommittedAt(commits, "c", ["z"])).toBe("2026-09-15T12:00:00Z");
  });

  it("is the epoch when GitHub lists neither", () => {
    expect(changeCommittedAt(commits, "z", [])).toBe(new Date(0).toISOString());
  });
});

describe("commitsWithSameChange (#3657)", () => {
  /** A first-parent chain, newest first; each listed commit merges the base when `merges` says so. */
  const facts = (chain: string[], merges: string[], differs: string[] = []) => ({
    resolve: (rev: string) => {
      const i = chain.indexOf(rev.replace(/\^1$/, ""));
      return i >= 0 && i + 1 < chain.length ? chain[i + 1] : null;
    },
    onlyBaseMerges: (_from: string, to: string) => merges.includes(to),
    sameChange: (a: string, _b: string) => !differs.includes(a),
  });

  it("is empty when HEAD is not a merge", () => {
    expect(commitsWithSameChange("c", facts(["c", "b", "a"], []))).toEqual([]);
  });

  it("names the commit a merge of the base sits on, and stops at the first real commit", () => {
    expect(commitsWithSameChange("c", facts(["c", "b", "a"], ["c"]))).toEqual(["b"]);
  });

  it("walks through consecutive merges of the base", () => {
    expect(commitsWithSameChange("c", facts(["c", "b", "a"], ["c", "b"]))).toEqual(["b", "a"]);
  });

  it("stops when a merge changed the PR's lines", () => {
    expect(commitsWithSameChange("c", facts(["c", "b", "a"], ["c"], ["b"]))).toEqual([]);
  });

  it("stops at a commit with no parent to read", () => {
    expect(commitsWithSameChange("c", facts(["c"], ["c"]))).toEqual([]);
  });

  it("keeps what it found when git cannot answer a later step", () => {
    const git = {
      ...facts(["c", "b", "a"], ["c", "b"]),
      sameChange: (a: string) => {
        if (a === "a") throw new Error("no merge base");
        return true;
      },
    };
    const failures: unknown[] = [];
    expect(commitsWithSameChange("c", git, (err) => failures.push(err))).toEqual(["b"]);
    expect(failures).toEqual([new Error("no merge base")]);
  });

  it.each(["resolve", "onlyBaseMerges", "sameChange"] as const)(
    "is empty when %s fails on the first step",
    (question) => {
      const git = {
        ...facts(["c", "b"], ["c"]),
        [question]: () => {
          throw new Error("no answer");
        },
      };
      expect(commitsWithSameChange("c", git)).toEqual([]);
    },
  );
});

describe("unreviewedFiles (#3730)", () => {
  it("lists the files the latest review of the head could not read", () => {
    expect(
      unreviewedFiles(snapshot({ comments: [partialSummary("2026-09-15T14:05:00Z")] })),
    ).toEqual([
      "docs/spec/diagnostics.md",
      "packages/skills/skills/karasu-author/reference/diagnostics.md",
    ]);
  });

  it("is empty when the review read every file", () => {
    expect(unreviewedFiles(snapshot({ comments: [cleanSummary("2026-09-15T14:05:00Z")] }))).toEqual(
      [],
    );
  });

  it("ignores a summary of a commit pushed over since", () => {
    expect(
      unreviewedFiles(snapshot({ comments: [partialSummary("2026-09-15T14:05:00Z", OLD)] })),
    ).toEqual([]);
  });

  it("reads the files of a commit HEAD only merged the base into", () => {
    expect(
      unreviewedFiles(
        snapshot({
          sameChangeCommits: [OLD],
          comments: [partialSummary("2026-09-15T14:05:00Z", OLD)],
        }),
      ),
    ).toHaveLength(2);
  });
});

describe("parseAnnouncedWaitMs", () => {
  it("reads minutes and hours", () => {
    expect(parseAnnouncedWaitMs("Next included review available in 39 minutes.")).toBe(39 * 60_000);
    expect(parseAnnouncedWaitMs("available in 1 minute")).toBe(60_000);
    expect(parseAnnouncedWaitMs("available in 1 hour and 5 minutes")).toBe(65 * 60_000);
  });

  it("is null when no duration is named", () => {
    expect(parseAnnouncedWaitMs("Review limit reached")).toBeNull();
  });
});

describe("parseNoticeHeadSha", () => {
  it("reads the head of the reviewed range", () => {
    expect(
      parseNoticeHeadSha(
        "between 0462d16891a04c63042b47f8494146d75e91d404 and 76760ff79a099fcf2ef091187a4dfaa5c19c6f73.",
      ),
    ).toBe("76760ff79a099fcf2ef091187a4dfaa5c19c6f73");
  });
});

describe("bodyFindingCount", () => {
  it("counts an outside-diff and a nitpick finding, by the id each one carries (#2847)", () => {
    const s = snapshot({
      since: "2026-09-15T16:07:16Z",
      reviews: [
        {
          state: "COMMENTED",
          commitId: HEAD,
          submittedAt: "2026-09-15T16:12:50Z",
          body: [
            "**⚠️ Outside diff range comments (2)**",
            finding("aaa1"),
            finding("aaa2"),
            "<summary>🧹 Nitpick comments (1)</summary>",
            finding("bbb1"),
          ].join("\n"),
        },
        { state: "APPROVED", commitId: HEAD, submittedAt: "2026-09-15T16:12:55Z", body: "" },
      ],
    });
    expect(bodyFindingIds(s).sort()).toEqual(["aaa1", "aaa2", "bbb1"]);
    expect(bodyFindingCount(s)).toBe(3);
    // The findings ride along an approval, which is why the count is reported
    // beside the outcome rather than gating it.
    expect(classify({ ...s, now: "2026-09-15T16:20:00Z" })).toEqual({ kind: "converged" });
  });

  it("keeps a finding once the push it was filed against stops being the head (#2909)", () => {
    const s = snapshot({
      // Both the commit and the round have moved on since the finding was filed.
      since: "2026-09-24T11:23:49Z",
      reviews: [
        {
          state: "CHANGES_REQUESTED",
          commitId: OLD,
          submittedAt: "2026-09-24T09:58:30Z",
          body: `**⚠️ Outside diff range comments (1)**\n${finding("61e81b7d")}`,
        },
        { state: "APPROVED", commitId: HEAD, submittedAt: "2026-09-24T12:16:53Z", body: "" },
      ],
    });
    expect(bodyFindingIds(s)).toEqual(["61e81b7d"]);
  });

  it("retires a finding the author answered by id, and only that one", () => {
    const s = snapshot({
      reviews: [
        {
          state: "COMMENTED",
          commitId: HEAD,
          submittedAt: "2026-09-15T14:05:00Z",
          body: `**⚠️ Outside diff range comments (2)**\n${finding("aaa1")}\n${finding("aaa2")}`,
        },
      ],
      authorComments: [
        answer(
          "2026-09-15T14:10:00Z",
          "Fixed the first one in 9b66575f: the renderer now reads `hop.ry`. <!-- cr-comment:v1:aaa1 -->",
        ),
      ],
    });
    expect(bodyFindingIds(s)).toEqual(["aaa2"]);
    expect(bodyFindingCount(s)).toBe(1);
  });

  it("counts a finding repeated across rounds once", () => {
    const repeated = `**⚠️ Outside diff range comments (1)**\n${finding("aaa1")}`;
    const s = snapshot({
      reviews: [
        {
          state: "CHANGES_REQUESTED",
          commitId: OLD,
          submittedAt: "2026-09-15T15:00:00Z",
          body: repeated,
        },
        {
          state: "CHANGES_REQUESTED",
          commitId: HEAD,
          submittedAt: "2026-09-15T16:00:00Z",
          body: repeated,
        },
      ],
    });
    expect(bodyFindingIds(s)).toEqual(["aaa1"]);
  });

  it("makes a finding pending again when CodeRabbit files it after the answer", () => {
    const repeated = `**⚠️ Outside diff range comments (1)**\n${finding("aaa1")}`;
    const answered = snapshot({
      reviews: [
        {
          state: "CHANGES_REQUESTED",
          commitId: OLD,
          submittedAt: "2026-09-15T15:00:00Z",
          body: repeated,
        },
      ],
      authorComments: [answer("2026-09-15T15:30:00Z", `Fixed. ${finding("aaa1")}`)],
    });
    expect(bodyFindingIds(answered)).toEqual([]);

    // Raising it again is the round's loudest signal: the fix or the judgment
    // did not land. An answer that never expires would hide it.
    const repeatedAfter = snapshot({
      reviews: [
        ...answered.reviews,
        {
          state: "CHANGES_REQUESTED",
          commitId: HEAD,
          submittedAt: "2026-09-15T16:00:00Z",
          body: repeated,
        },
      ],
      authorComments: answered.authorComments,
    });
    expect(bodyFindingIds(repeatedAfter)).toEqual(["aaa1"]);
  });

  it("does not retire a finding whose id merely sits inside a sha the answer mentions", () => {
    const id = "61e81b7ddb6c2c25720f2d81";
    const s = snapshot({
      reviews: [
        {
          state: "COMMENTED",
          commitId: HEAD,
          submittedAt: "2026-09-15T15:00:00Z",
          body: `**⚠️ Outside diff range comments (1)**\n${finding(id)}`,
        },
      ],
      // A 40-digit sha that happens to contain the id. A substring search would
      // read this as an answer.
      authorComments: [
        answer("2026-09-15T15:10:00Z", `Bisected to ${id}9b66575f834db200e603a6a8, unrelated.`),
      ],
    });
    expect(bodyFindingIds(s)).toEqual([id]);
  });

  it("takes an answer that quotes the marker as plain text", () => {
    const s = snapshot({
      reviews: [
        {
          state: "COMMENTED",
          commitId: HEAD,
          submittedAt: "2026-09-15T15:00:00Z",
          body: `**⚠️ Outside diff range comments (1)**\n${finding("aaa1")}`,
        },
      ],
      authorComments: [
        answer(
          "2026-09-15T15:10:00Z",
          "Declined, ADR-1184 switches on the value (cr-comment:v1:aaa1).",
        ),
      ],
    });
    expect(bodyFindingIds(s)).toEqual([]);
  });

  it("keeps the findings of a review whose approval GitHub dismissed (reverses #2847)", () => {
    const s = snapshot({
      reviews: [
        {
          state: "DISMISSED",
          commitId: HEAD,
          submittedAt: "2026-09-15T15:00:00Z",
          body: `**⚠️ Outside diff range comments (1)**\n${finding("aaa1")}`,
        },
      ],
    });
    // A dismissal follows a push, so it says nothing about whether the finding
    // was read; only an answer naming the id retires it.
    expect(bodyFindingIds(s)).toEqual(["aaa1"]);
  });

  it("does not let CodeRabbit's own echo of an id stand in for an answer", () => {
    const s = snapshot({
      reviews: [
        {
          state: "COMMENTED",
          commitId: HEAD,
          submittedAt: "2026-09-15T15:00:00Z",
          body: `**⚠️ Outside diff range comments (1)**\n${finding("aaa1")}`,
        },
      ],
      // The summary comment repeats the marker of everything it filed.
      comments: [
        {
          createdAt: "2026-09-15T15:00:01Z",
          updatedAt: "2026-09-15T15:00:01Z",
          body: `<!-- This is an auto-generated comment: summarize by coderabbit.ai -->\n${finding("aaa1")}`,
        },
      ],
    });
    expect(bodyFindingIds(s)).toEqual(["aaa1"]);
  });

  it("still counts a declared finding that carries no id, which no comment can retire", () => {
    const s = snapshot({
      reviews: [
        {
          state: "COMMENTED",
          commitId: HEAD,
          submittedAt: "2026-09-15T15:00:00Z",
          body: `**⚠️ Outside diff range comments (2)**\n${finding("aaa1")}`,
        },
      ],
      authorComments: [
        answer("2026-09-15T15:10:00Z", `Declined: pre-existing. ${finding("aaa1")}`),
      ],
    });
    expect(bodyFindingIds(s)).toEqual([]);
    expect(unmarkedBodyFindings(s)).toBe(1);
    // Above the id list: the round has to be read by hand.
    expect(bodyFindingCount(s)).toBe(1);
  });
});

describe("threadsAwaitingReply (#2954)", () => {
  const thread = (over: Partial<Snapshot["threads"][number]>): Snapshot["threads"][number] => ({
    isResolved: false,
    lastCommentAt: "2026-09-15T14:20:00Z",
    lastCommentByCodeRabbit: true,
    commentCount: 2,
    lastCommentUrl: "https://example/r1",
    ...over,
  });

  it("lists a thread where CodeRabbit answered the author's reply", () => {
    const s = snapshot({ threads: [thread({})] });
    expect(threadsAwaitingReply(s).map((t) => t.lastCommentUrl)).toEqual(["https://example/r1"]);
  });

  it("leaves out a finding nobody has replied to yet", () => {
    expect(threadsAwaitingReply(snapshot({ threads: [thread({ commentCount: 1 })] }))).toEqual([]);
  });

  it("leaves out a resolved thread and one where the author spoke last", () => {
    const s = snapshot({
      threads: [thread({ isResolved: true }), thread({ lastCommentByCodeRabbit: false })],
    });
    expect(threadsAwaitingReply(s)).toEqual([]);
  });

  it("drops an answer the author has acted on since (a later push or reply)", () => {
    const s = snapshot({
      since: "2026-09-15T14:25:00Z",
      threads: [thread({ lastCommentAt: "2026-09-15T14:20:00Z" })],
    });
    expect(threadsAwaitingReply(s)).toEqual([]);
  });

  it("reports the answer even when the round classifies as rate limited (#2943)", () => {
    // The head's review is blocked by the limit, so classify() does not read the
    // thread answer as the end of the round; the answer must still be visible.
    const s = snapshot({
      since: "2026-09-15T14:10:00Z",
      comments: [limitNotice("2026-09-15T14:11:00Z", 5)],
      threads: [thread({ lastCommentAt: "2026-09-15T14:12:00Z" })],
    });
    expect(classify(s).kind).toBe("limit_elapsed");
    expect(threadsAwaitingReply(s)).toHaveLength(1);
  });
});
