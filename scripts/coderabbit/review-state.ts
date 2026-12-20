// Classifies where a PR stands in its CodeRabbit rounds (Issue #2846).
//
// `docs/process/coderabbit-rounds.md` has the author of a High PR run CodeRabbit's rounds until no
// Critical or Major finding is open (#3286). CodeRabbit no longer approves
// (`request_changes_workflow: false`), so the rounds end on what is open, not on a
// review state. The rounds are driven by `.claude/skills/coderabbit-converge`; this module is
// the deterministic half of that loop: given a snapshot of what CodeRabbit has
// posted, it says whether the author has something to act on yet. It never
// reads a comment body as an instruction — bodies are only matched against the
// fixed markers below.
//
// Pure: `await-review.ts` fetches the snapshot and owns the clock.

import type { GitFacts } from "../review/local-review-record.ts";

/** REST reports the App as `coderabbitai[bot]`, GraphQL as `coderabbitai`. */
export const CODERABBIT_LOGINS: ReadonlySet<string> = new Set([
  "coderabbitai",
  "coderabbitai[bot]",
  "coderabbit[bot]",
]);

/**
 * Written into the PR summary comment when an automatic review hits the
 * allowance, together with "Next included review available in N minutes".
 * CodeRabbit does not retry once the allowance comes back (#2835, #2836).
 */
const RATE_LIMIT_MARKER = "rate limited by coderabbit.ai";
/** The bare answer to an `@coderabbitai review` command that hit the allowance. */
const COMMAND_RATE_LIMITED = "Review rate limited.";
/** Marks a reply to an `@coderabbitai review` / `resolve` command. */
const COMMAND_REPLY_MARKER = "CodeRabbit review command invocation";
/** A command reply is edited in place once the command settles. */
const COMMAND_SETTLED = ["Action performed", "Action not completed"];
/** Signals CodeRabbit posts while a review is still running. */
const IN_PROGRESS_MARKERS = [
  "review in progress by coderabbit.ai",
  "Come back again in a few minutes",
];
/** The summary comment's section about the latest review, rewritten every round. */
const RECENT_REVIEW_SECTION = /<!-- recent_review_start -->([\s\S]*?)<!-- recent_review_end -->/;
/** Where the verdict has been since CodeRabbit moved it out of that section (#3657). */
const RECENT_REVIEW_STATUS_SECTION =
  /<!-- recent_review_status_start -->([\s\S]*?)<!-- recent_review_status_end -->/;
/** What those sections say when a review found nothing to file. */
const NO_ACTIONABLE_COMMENTS = "No actionable comments were generated";
/**
 * What those sections said, in an older layout, when a review filed findings. Current
 * reviews with findings write it nowhere in the summary; they post a review of the head
 * and its threads, and those decide the outcome.
 */
const ACTIONABLE_COMMENTS_POSTED = "Actionable comments posted";
/** The summary comment's section of warnings about the review run itself (#3730). */
const OPERATIONAL_WARNINGS_SECTION =
  /<!-- operational_warnings_start -->([\s\S]*?)<!-- operational_warnings_end -->/;
/**
 * The warning a review writes there when it could not read some files. Such a review
 * drops the clean sentence even when it found nothing (#3730, on #3729).
 */
const COVERAGE_INCOMPLETE = "Review coverage is incomplete";
/** The `recent_review` entry that lists the files the review could not read. */
const UNREVIEWED_FILES_ENTRY = /Files not fully reviewed\b[\s\S]*?<\/details>/;

export interface CodeRabbitReview {
  state: string;
  /** Empty when GitHub no longer has the commit: it then names no head. */
  commitId: string;
  submittedAt: string;
  body: string;
}

/**
 * CodeRabbit files an answer inside a review thread as a review of its own: state
 * `COMMENTED`, empty body. It says nothing about the commit, so it must not stand
 * in for the review of a push (#2847: one landed two seconds before the
 * rate-limit notice for that push). A real review is `CHANGES_REQUESTED`,
 * `APPROVED`, or `COMMENTED` with a body (findings outside the diff only).
 * `DISMISSED` is an approval GitHub withdrew when a later push arrived.
 */
function isCommitReview(r: CodeRabbitReview): boolean {
  if (r.state === "DISMISSED") return false;
  return !(r.state === "COMMENTED" && r.body.trim() === "");
}

/** A top-level PR comment by CodeRabbit (summary, command reply). */
export interface CodeRabbitComment {
  body: string;
  createdAt: string;
  updatedAt: string;
}

/** A top-level PR comment by anyone other than CodeRabbit: an answer, or prose. */
export interface AuthorComment {
  body: string;
  createdAt: string;
}

/** The severity CodeRabbit gives a finding. */
export type FindingSeverity = "critical" | "major" | "minor" | "trivial";

/**
 * The severity label CodeRabbit puts at the head of a finding ("_🟠 Major_", or
 * an icon followed by "Major **·**"). The label comes before the finding's text,
 * so the first severity word is the label. `undefined` when there is none.
 */
export function findingSeverity(body: string): FindingSeverity | undefined {
  const m = /(?<![A-Za-z])(Critical|Major|Minor|Trivial|Nitpick)(?![A-Za-z])/.exec(
    body.slice(0, 600),
  );
  if (!m) return undefined;
  return m[1] === "Nitpick" ? "trivial" : (m[1].toLowerCase() as FindingSeverity);
}

export interface ReviewThread {
  isResolved: boolean;
  /**
   * The severity of the finding that opened the thread, when CodeRabbit opened it.
   * A thread without one (a human's, or an unlabeled finding) counts as heavy.
   */
  severity?: FindingSeverity;
  /** Newest comment in the thread, used to see CodeRabbit answering in it. */
  lastCommentAt: string;
  lastCommentByCodeRabbit: boolean;
  /** Comments in the thread; more than one means someone replied to the finding. */
  commentCount?: number;
  /** Link to the newest comment, reported so the author can open it. */
  lastCommentUrl?: string;
}

export interface Snapshot {
  headSha: string;
  /**
   * Earlier commits whose change HEAD still is: only merges of the base came after
   * them, and those left the PR's lines as they were ({@link commitsWithSameChange}).
   * An answer about one of these is an answer about HEAD, because such a push gets no
   * review of its own (`auto_incremental_review: false`, ADR-3286).
   */
  sameChangeCommits?: readonly string[];
  /**
   * The author's last action on the PR — a push, a thread reply, a posted
   * command; a push that only merged the base is none ({@link changeCommittedAt}).
   * Only CodeRabbit output at or after this instant answers it.
   */
  since: string;
  now: string;
  /** CodeRabbit's reviews only. */
  reviews: CodeRabbitReview[];
  /** CodeRabbit's top-level comments only. */
  comments: CodeRabbitComment[];
  /**
   * The PR's top-level comments that are not CodeRabbit's. A body finding has no
   * thread to answer in, so this is where the round answers one, and naming its
   * id there is what retires it ({@link bodyFindingIds}). The time is needed
   * because an answer only covers the filings that came before it.
   */
  authorComments: AuthorComment[];
  /** Every review thread on the PR, whoever opened it. */
  threads: ReviewThread[];
}

export interface ClassifyOptions {
  /**
   * CodeRabbit answers one round as a burst — thread replies, COMMENTED
   * reviews, then APPROVED, seconds apart (#2840). The round is read only once
   * CodeRabbit has been silent this long.
   */
  quietMs: number;
  /** Wait after a bare `Review rate limited.` reply that names no ready time. */
  fallbackBackoffMs: number;
}

export const DEFAULT_CLASSIFY_OPTIONS: ClassifyOptions = {
  quietMs: 90_000,
  fallbackBackoffMs: 15 * 60_000,
};

export type ReviewState =
  /**
   * CodeRabbit answered the last action and no thread is open: the rounds are
   * done. The answer may be a review of the head, or only the summary comment
   * saying the review of the head found nothing (#3385). An `APPROVED` review of
   * the head (from before CodeRabbit stopped approving) also lands here.
   */
  | { kind: "converged" }
  /**
   * CodeRabbit answered the last action and threads are open: read and act.
   * `heavy` counts the open ones that are Critical, Major or unlabeled; only a
   * round that fixes one of those asks CodeRabbit for another review.
   */
  | { kind: "changes"; unresolved: number; heavy: number }
  /** Rate limited; the announced ready time has passed: re-request once. */
  | { kind: "limit_elapsed"; readyAt: string }
  /** Rate limited; wait until `readyAt`. */
  | { kind: "rate_limited"; readyAt: string }
  /** A review is running, or CodeRabbit's burst has not gone quiet yet. */
  | { kind: "in_progress" }
  /** Nothing from CodeRabbit since the last action. */
  | { kind: "waiting" };

/** States the author acts on; `await-review.ts` stops polling at these. */
export const ACTIONABLE_KINDS: ReadonlySet<ReviewState["kind"]> = new Set([
  "converged",
  "changes",
  "limit_elapsed",
]);

const ms = (iso: string): number => Date.parse(iso);
const iso = (t: number): string => new Date(t).toISOString();

/**
 * "Next included review available in 39 minutes." → 39 minutes in ms. Accepts
 * an hour component in case the wait is announced that way. Null when the
 * notice names no duration.
 */
export function parseAnnouncedWaitMs(body: string): number | null {
  const m = /available in\s+(?:(\d+)\s+hours?)?(?:\s*(?:and\s+)?(\d+)\s+minutes?)?/i.exec(body);
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  return (Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60_000;
}

/** "...between <base> and <head>." in the notice's Commits section → head. */
export function parseNoticeHeadSha(body: string): string | null {
  const m = /between\s+[0-9a-f]{7,40}\s+and\s+([0-9a-f]{7,40})/i.exec(body);
  return m ? m[1] : null;
}

/** Both sides may be abbreviated; CodeRabbit writes full shas, a caller may not. */
const sameCommit = (a: string, b: string): boolean =>
  a !== "" && b !== "" && (a.startsWith(b) || b.startsWith(a));

const isHeadCommit = (s: Snapshot, sha: string): boolean =>
  [s.headSha, ...(s.sameChangeCommits ?? [])].some((c) => sameCommit(c, sha));

/**
 * The commits {@link Snapshot.sameChangeCommits} names, newest first: follow first
 * parents from HEAD for as long as each step is a merge of the base that left the
 * change as it was. The local review record asks the same questions before it covers
 * a later HEAD (TPL-3286). A step git cannot answer ends the walk and keeps what was
 * found before it, which leaves the stricter reading of "the head". `onFailure` hears
 * why, for the caller to report: this module does no I/O.
 */
export function commitsWithSameChange(
  headSha: string,
  git: Pick<GitFacts, "resolve" | "onlyBaseMerges" | "sameChange">,
  onFailure: (err: unknown) => void = () => {},
): string[] {
  const commits: string[] = [];
  let current = headSha;
  for (;;) {
    try {
      const parent = git.resolve(`${current}^1`);
      if (
        parent === null ||
        !git.onlyBaseMerges(parent, current) ||
        !git.sameChange(parent, headSha)
      ) {
        return commits;
      }
      commits.push(parent);
      current = parent;
    } catch (err) {
      onFailure(err);
      return commits;
    }
  }
}

/**
 * The default `since`: when the change HEAD carries was committed, not when HEAD was.
 * A merge-only push asks CodeRabbit nothing, so the answer to the commit before it
 * must not read as older than the last action. Epoch when GitHub lists neither.
 */
export function changeCommittedAt(
  commits: readonly { oid: string; committedDate: string }[],
  headSha: string,
  sameChangeCommits: readonly string[],
): string {
  const oldest = sameChangeCommits.at(-1) ?? headSha;
  const at = (sha: string) => commits.find((c) => c.oid === sha)?.committedDate;
  return at(oldest) ?? at(headSha) ?? new Date(0).toISOString();
}

/**
 * When CodeRabbit last said, in its summary comment, that a review of the head
 * found nothing (#3385). Since `request_changes_workflow: false` (#3365) such a
 * round files no review at all: before, an `APPROVED` review followed seconds
 * later, so reading reviews was enough. The `recent_review` section names the
 * reviewed range in its "Commits" line, and only a range ending at the head or
 * at a commit that counts as the head describes this push ({@link isHeadCommit}).
 * The verdict is in that section or, since #3657, in
 * `recent_review_status`; both are matched by section because the rest of the
 * comment summarizes the PR and may quote the sentence.
 *
 * A review that could not read some files writes no verdict at all, only a
 * coverage warning in `operational_warnings` (#3730). The summary then says only that
 * the review of the head ended, not whether it found anything: what it found arrives
 * as a review of the head and its threads, which {@link classify} reads as for any
 * answer, after the same quiet period. The files it skipped are reported apart
 * ({@link unreviewedFiles}), so the author can name them to a human.
 */
function cleanSummaryOfHead(s: Snapshot): number | null {
  let at: number | null = null;
  for (const { comment, section, status } of summariesOfHead(s)) {
    const clean =
      section.includes(NO_ACTIONABLE_COMMENTS) ||
      status.includes(NO_ACTIONABLE_COMMENTS) ||
      ((OPERATIONAL_WARNINGS_SECTION.exec(comment.body)?.[1] ?? "").includes(COVERAGE_INCOMPLETE) &&
        !section.includes(ACTIONABLE_COMMENTS_POSTED) &&
        !status.includes(ACTIONABLE_COMMENTS_POSTED));
    if (clean) at = Math.max(at ?? -Infinity, ms(comment.updatedAt));
  }
  return at;
}

/** Summary comments whose `recent_review` "Commits" line names the head. */
function summariesOfHead(
  s: Snapshot,
): { comment: CodeRabbitComment; section: string; status: string }[] {
  return s.comments.flatMap((comment) => {
    const section = RECENT_REVIEW_SECTION.exec(comment.body)?.[1];
    if (section === undefined) return [];
    const reviewed = parseNoticeHeadSha(section);
    if (reviewed === null || !isHeadCommit(s, reviewed)) return [];
    const status = RECENT_REVIEW_STATUS_SECTION.exec(comment.body)?.[1] ?? "";
    return [{ comment, section, status }];
  });
}

/**
 * The files the latest review of the head could not read ("Files not fully reviewed
 * because their changes were unavailable"), from the newest summary that names the
 * head. No bot read these, so `converged` does not cover them (#3730). Empty when the
 * review read every file, or when no summary names the head.
 */
export function unreviewedFiles(s: Snapshot): string[] {
  const latest = summariesOfHead(s).sort(
    (a, b) => ms(b.comment.updatedAt) - ms(a.comment.updatedAt),
  )[0];
  const entry = latest && UNREVIEWED_FILES_ENTRY.exec(latest.section)?.[0];
  if (!entry) return [];
  return [...entry.matchAll(/^\s*\*\s+`?([^`\n]+?)`?\s*$/gm)].map((m) => m[1]);
}

/**
 * `notAfter`: the latest answer about the head (a commit review, or a clean
 * summary). A notice older than that was followed by the review it announced,
 * and a notice older than `since` was answered by the author's re-request;
 * neither describes the PR any more.
 */
function rateLimitReadyAt(s: Snapshot, opts: ClassifyOptions, notAfter: number): number | null {
  const since = ms(s.since);
  let readyAt: number | null = null;

  for (const c of s.comments) {
    if (ms(c.updatedAt) < since || ms(c.updatedAt) <= notAfter) continue;

    if (c.body.includes(RATE_LIMIT_MARKER)) {
      const noticeHead = parseNoticeHeadSha(c.body);
      if (noticeHead !== null && !isHeadCommit(s, noticeHead)) continue;
      const wait = parseAnnouncedWaitMs(c.body) ?? opts.fallbackBackoffMs;
      readyAt = Math.max(readyAt ?? 0, ms(c.updatedAt) + wait);
    } else if (c.body.includes(COMMAND_REPLY_MARKER) && c.body.includes(COMMAND_RATE_LIMITED)) {
      readyAt = Math.max(readyAt ?? 0, ms(c.updatedAt) + opts.fallbackBackoffMs);
    }
  }
  return readyAt;
}

function reviewRunning(s: Snapshot): boolean {
  const since = ms(s.since);
  return s.comments.some((c) => {
    if (ms(c.updatedAt) < since) return false;
    if (IN_PROGRESS_MARKERS.some((m) => c.body.includes(m))) return true;
    // `@coderabbitai review` accepted: the reply stays unsettled until it ends.
    return (
      c.body.includes(COMMAND_REPLY_MARKER) && !COMMAND_SETTLED.some((m) => c.body.includes(m))
    );
  });
}

/**
 * Findings CodeRabbit can only put in a review body: those outside the diff, and
 * nitpicks. No review thread carries them, and CodeRabbit ends the round regardless
 * (#2847: "Outside diff range comments (2)" five seconds before APPROVED), so the
 * thread count alone would end a round with them unread.
 *
 * The section header says how many a review filed; it is the marker below that
 * makes each one trackable. Counting the header against the head commit tied a
 * finding to whatever was head when it was filed, so the next push dropped it
 * from the count for good — #2909, where a Major finding on #2887 was lost that
 * way and shipped.
 */
const BODY_FINDING_SECTIONS = [
  /Outside diff range comments \((\d+)\)/,
  /Nitpick comments \((\d+)\)/,
];

/** The marker CodeRabbit closes each body finding with; stable across rounds. */
const BODY_FINDING_ID = /<!--\s*cr-comment:v1:([0-9a-f]+)\s*-->/g;
/**
 * The same id in an answer, which may quote the marker as plain text rather than
 * as a comment. Anchored on the `cr-comment:v1:` prefix and read as a whole id:
 * a bare substring search would retire a finding whose 24 hex digits happen to
 * sit inside a commit sha the answer mentions.
 */
const ANSWERED_FINDING_ID = /cr-comment:v1:([0-9a-f]+)/g;

const idsMatching = (re: RegExp, text: string): string[] => [...text.matchAll(re)].map((m) => m[1]);

const findingIdsIn = (body: string): string[] => idsMatching(BODY_FINDING_ID, body);

const declaredFindingsIn = (body: string): number =>
  BODY_FINDING_SECTIONS.reduce((n, re) => n + Number(re.exec(body)?.[1] ?? 0), 0);

/**
 * Body findings still waiting to be answered, by id.
 *
 * Every review counts, whatever commit it reviewed and whenever it was filed: a
 * finding outlives the head it arrived on, exactly as an unresolved thread does.
 * A review whose approval GitHub dismissed counts too. #2847 excluded those on
 * the grounds that a dismissal set the findings aside; that is reversed here,
 * because a dismissal follows a push and says nothing about whether anyone read
 * them. Retiring one now takes the same answer as any other finding, rather than
 * a review state doing it silently.
 *
 * Answered means the id appears in a PR comment that is not CodeRabbit's, posted
 * after the last review that filed it. These findings have no thread to reply
 * in, so the round answers them in a top-level comment; writing the id there is
 * what retires one. CodeRabbit echoing its own id does not, or the finding would
 * retire itself.
 *
 * The answer is compared against the filing because a finding CodeRabbit raises
 * again after it was answered is pending again. Subtracting without the
 * comparison would make an answer permanent and hide the skill's loudest signal,
 * that the same finding came back.
 */
export function bodyFindingIds(s: Snapshot): string[] {
  const answeredAt = new Map<string, number>();
  for (const c of s.authorComments) {
    for (const id of idsMatching(ANSWERED_FINDING_ID, c.body)) {
      answeredAt.set(id, Math.max(answeredAt.get(id) ?? -Infinity, ms(c.createdAt)));
    }
  }

  const filedAt = new Map<string, number>();
  for (const r of s.reviews) {
    for (const id of findingIdsIn(r.body)) {
      filedAt.set(id, Math.max(filedAt.get(id) ?? -Infinity, ms(r.submittedAt)));
    }
  }

  return [...filedAt]
    .filter(([id, at]) => (answeredAt.get(id) ?? -Infinity) < at)
    .map(([id]) => id);
}

/**
 * Findings a review declared in its header but filed without a marker. Nothing
 * can retire one, so the round stops for a human rather than approving over a
 * finding it cannot name — the loud half of the failure #2909 fixes.
 */
export function unmarkedBodyFindings(s: Snapshot): number {
  return s.reviews.reduce(
    (n, r) => n + Math.max(0, declaredFindingsIn(r.body) - findingIdsIn(r.body).length),
    0,
  );
}

/** Body-only findings the author has not answered yet. */
export function bodyFindingCount(s: Snapshot): number {
  return bodyFindingIds(s).length + unmarkedBodyFindings(s);
}

export function classify(
  s: Snapshot,
  opts: ClassifyOptions = DEFAULT_CLASSIFY_OPTIONS,
): ReviewState {
  const since = ms(s.since);
  const now = ms(s.now);
  const open = s.threads.filter((t) => !t.isResolved);
  const unresolved = open.length;
  const heavy = open.filter((t) => t.severity !== "minor" && t.severity !== "trivial").length;
  const reviews = [...s.reviews].sort((a, b) => ms(a.submittedAt) - ms(b.submittedAt));
  const onHead = (r: CodeRabbitReview) => isHeadCommit(s, r.commitId);
  const commitReviews = reviews.filter(isCommitReview);
  const latest = commitReviews.at(-1);

  if (latest && onHead(latest) && latest.state === "APPROVED" && unresolved === 0) {
    return { kind: "converged" };
  }

  const headReviews = commitReviews.filter(onHead);
  const cleanSummary = cleanSummaryOfHead(s);
  const answeredByReview =
    headReviews.some((r) => ms(r.submittedAt) >= since) ||
    (cleanSummary !== null && cleanSummary >= since);
  // An answer in a thread settles a reply-only round. After a push it may be
  // CodeRabbit replying to what was posted before the push, so it counts only
  // once the head itself has been reviewed.
  const answeredInThread =
    (headReviews.length > 0 || cleanSummary !== null) &&
    s.threads.some((t) => t.lastCommentByCodeRabbit && ms(t.lastCommentAt) >= since);

  // Checked before the limit: an accepted re-request can leave the old notice in
  // the summary until the review it started has finished.
  if (reviewRunning(s)) return { kind: "in_progress" };

  const lastHeadAnswer = Math.max(
    cleanSummary ?? -Infinity,
    ...headReviews.map((r) => ms(r.submittedAt)),
  );
  const readyAt = rateLimitReadyAt(s, opts, lastHeadAnswer);
  if (readyAt !== null) {
    return now >= readyAt
      ? { kind: "limit_elapsed", readyAt: iso(readyAt) }
      : { kind: "rate_limited", readyAt: iso(readyAt) };
  }

  if (!answeredByReview && !answeredInThread) return { kind: "waiting" };

  const lastActivity = Math.max(
    ...reviews.map((r) => ms(r.submittedAt)),
    ...s.comments.map((c) => ms(c.updatedAt)),
    ...s.threads.filter((t) => t.lastCommentByCodeRabbit).map((t) => ms(t.lastCommentAt)),
  );
  if (now - lastActivity < opts.quietMs) return { kind: "in_progress" };

  return unresolved > 0 ? { kind: "changes", unresolved, heavy } : { kind: "converged" };
}

/**
 * Open threads where CodeRabbit answered a reply and now waits on the author:
 * more than one comment, the newest one CodeRabbit's (#2954).
 *
 * {@link classify} reads a thread answer only once the head commit has been
 * reviewed, so a reply to something posted before a push cannot end a round.
 * The cost was that an answer arriving while the head's review was blocked (the
 * rate limit, on #2943) showed up in no outcome at all — CodeRabbit said a fix
 * was missing and nobody read it. This list is reported with every outcome, the
 * way body findings are, so such an answer is always in front of the author.
 *
 * Only answers at or after `since` count: `since` is the author's last action
 * (a push, a reply, a command), so an answer before it has been acted on. Without
 * that bound a thread would stay listed after the fix was pushed, until
 * CodeRabbit resolved it, and every round would handle the same answer again.
 *
 * A thread with a single comment is a finding nobody has answered yet; the
 * `changes` outcome already covers it.
 */
export function threadsAwaitingReply(s: Snapshot): ReviewThread[] {
  const since = ms(s.since);
  return s.threads.filter(
    (t) =>
      !t.isResolved &&
      t.lastCommentByCodeRabbit &&
      (t.commentCount ?? 1) > 1 &&
      ms(t.lastCommentAt) >= since,
  );
}
