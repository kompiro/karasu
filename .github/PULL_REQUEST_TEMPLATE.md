## Purpose

<!-- Link to related issue(s) -->
<!-- e.g. Closes #12 -->

## Summary

<!-- Brief description of the changes in this PR (1-3 lines) -->

## Changes

<!-- List the main changes -->

-

## Before / after

<!--
For a PR that changes what users see (the rendered diagram, the app UI),
before/after screenshots taken locally with `pnpm pr:shots` and uploaded with
`gh pr edit <n> --body-file <file> --attach <png>` (docs/process.md PR workflow
step 10). `pnpm pr:shots` writes this section to reports/pr-shots/<branch>/body.md;
when it finds no rendering change, paste its "No rendering change" line.
Write "N/A" for a PR that touches neither rendering code nor examples.
-->

## Risk

<!--
The review tier from `node scripts/review/tier.ts classify`, matching the PR's
`risk: *` label (docs/process/review.md "リスク段階"), and what made it that tier:
copy each line of the classifier's `tierReasons` as it is, one bullet a line,
without rewording it (docs/process/review.md "段階の理由"). Your own words go
after the list. Low has no such line: say what the PR changes. When a Design Doc
backs the PR, classify with `--closes <n>` (`--refs <n>=<path>` for a `Refs #<n>`
line that names the Design Doc). When only the label raised the tier,
start with one line that says why you raised it, above the list.
CodeRabbit reviews only `risk: high` and `risk: design` PRs; a PR without a
tier label is High.
Add "+ security review" when the classifier asks for one (`securityReview`:
a security boundary or .github/workflows), with what /security-review found.
e.g.
  High + security review (no findings)
  - `packages/cli/src/serve.ts: high`

The Review tier check also asks, whatever the tier (docs/process/review.md):
- a PR titled `fix` or closing a `bug` Issue adds a test case, or says why not
  on a line of its own, outside this comment: "No test: <reason>";
- a PR that removes lines from, deletes or skips existing tests says why:
  "Test change: <reason>". A `refactor` may change tests only by moving imports
  and swapping module paths or comments.
-->

## Local review

<!--
Below High, the check "Review tier" reads the local review record
from this body (docs/process/review.md "ローカルレビューの記録"): what the
step 8 reviewers and the CodeRabbit CLI found on the branch diff, what
Claude found by itself while working and did not fix here (reviewer `impl`), and
the disposition of each finding (fixed in <sha> / declined: <reason> (P1f) /
→ #<issue>: <reason> (P1a), with the principle of docs/process/decisions.md). A problem
this PR did not bring in gets an Issue only when that page's table says so;
otherwise it stays here as declined: <reason> (P1a). Write it with
  node scripts/review/local-review-record.ts render --findings <file.json> --reviewers "<who ran>" --into <body file>
which replaces this section's record or appends one, folded into <details>
under the heading. On High it is optional, but Claude's PRs keep it. The same
command writes `## Decided by Claude` right before it, from the rows that name a
principle; do not write that section by hand.
-->

## For Reviewers

<!--
The points that need the reviewer's decision, on any tier (docs/process/review.md
"High の PR で人間が読むもの"), and only those docs/process/decisions.md leaves to
the reviewer: P3 questions, questions that touch a recorded decision (deviations
where the Design Doc no longer fits included), and the principles that still ask
(P1g, P2; write the id and your recommendation). At
most 3 unanswered ones at a time, each with the point, the record it touches,
the options, and a link to the thread or comment. When there is nothing, write "None" on High and "N/A" below it.
-->

## How to revert

<!--
How to undo this change if it misbehaves after merge: usually "revert the
squash commit". Say what else a revert must touch when it is not enough on its
own (a ruleset or label change, a published package, a migration, a deploy).
-->

## Preview URL

<!-- Cloudflare Pages preview URL (generated automatically by the Preview workflow) -->
<!-- app:  https://<branch-alias>.karasu.pages.dev -->
<!--
docs site: https://<branch-alias>.karasu-docs.pages.dev/karasu/ — note the
trailing /karasu/. The site is served under the same base path as production,
so the bare host redirects there. Cloudflare slugs and truncates the branch
alias, so read the URL from the Docs Preview run summary rather than building
it from the branch name.
-->

## Scope filter (new-feature PRs only)

<!--
For PRs that introduce a new user-facing feature or external integration,
confirm the change stays inside karasu's scope filter from
docs/concepts.md "Goals and non-goals → Non-goals":

> karasu handles a slowly-changing structural context — what exists,
> how things relate, and who owns them; implementation details and
> runtime state sit outside that.

If any of the bullets below is checked (the PR pulls karasu *toward* one
of those failure modes), justify it in the Summary or in the linked
DesignDoc. For pure refactor / docs / chore / bug-fix PRs, mark "N/A".
-->

- [ ] N/A — not a new-feature PR
- [ ] Pulls implementation detail into the model (code generation, DB schema, function signatures, ...)
- [ ] Pulls runtime metrics / operational state into the model (per-pod state, live metrics, deploy status, ...)
- [ ] Pulls time-axis / high-frequency state into the model (sequence diagrams, execution logs, traces, ...)

## Dependency & license impact

<!--
Fires when this PR adds a production dependency or bumps one across a major
version (including Dependabot PRs). See CONTRIBUTING.md "License compliance".
The CI `License allowlist` check enforces the allowlist automatically; the
NOTICE item below is a manual check CI cannot do. Mark "N/A" otherwise.
-->

- [ ] N/A — no production dependency added or bumped across a major version
- [ ] New / major-bumped prod dep: its SPDX license is in the CONTRIBUTING.md allowlist (CI `License allowlist` passes)
- [ ] If a new Apache-2.0 dep was added, checked upstream for a `NOTICE` file and merged it into our `NOTICE` if present

## Manual Verification Checklist

<!-- List items that cannot be verified by CI -->
<!-- Copy here the manual items of the acceptance records (docs/acceptance/) this PR adds or whose area it changes, and check them on this PR's preview or a local checkout before merge (ADR-3169) -->
<!-- If none, write "N/A — all covered by automated tests" -->
<!-- An error state a user can see that you decided not to check: a plain line "- Not checked: <error state> on <screen>: <reason>" (#4003) -->

- [ ]

## TPL impact

<!--
TPL = Test Perspective Library (docs/test-perspectives/README.md).
Lifecycle: concept → proactive TPL → development → bug → retrospective TPL.

First run `pnpm tpl:changed`: it lists the TPLs whose body (or
`scope.paths`) names a file this PR changes (stacked PR:
`pnpm tpl:related --base origin/<base>`). Cite the ones that apply and how
the change meets them; skipped ones need no reason.

Then pick the row(s) that apply; write "N/A" if no row applies and nothing
the list shows applies (pure refactor / docs / chore):

- Bug-fix PR (closes a `bug` Issue) — walk the 3-Yes rule:
  could the same root cause occur in another feature / structurally
  recurring / not yet covered. If all yes, add a retrospective TPL in
  this PR (or open a follow-up). If a matching TPL exists, append the
  Issue to its `discovered_from`.
- New-feature PR (DesignDoc-driven) — scan the design's `topic` in
  `docs/concepts.md` and related ADRs. If a principle could be
  violated by this design and isn't yet a TPL, add a proactive TPL.
  Also: for every TPL (proactive or existing) this feature is designed
  against, turn the relevant checklist items into contract tests / ACs
  shipped with the feature — not later. Record this below.

Examples for Disposition:
  "Added TPL-1223 from #N; checklist items 1,3 covered by `foo.test.ts`"
  "Designed against TPL-1207; round-trip contract test in `bar.test.ts`"
  "Updated TPL-1032.discovered_from with #M"
  "N/A — pure refactor"

Keep the heading visible and fold the rest: the summary line reads
"Cited: <TPL ids>" (e.g. "Cited: TPL-1223, TPL-1207") or "N/A", and the
Disposition goes inside.
Keep the blank lines around the body, or GitHub does not render its markdown.
-->

<details><summary>Cited: </summary>

> Disposition:

</details>

## Related Docs

<!-- Documents updated or referenced -->
<!-- e.g. docs/acceptance/NNNN-xxx.md -->
