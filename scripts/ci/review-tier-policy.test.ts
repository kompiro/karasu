import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ROOT,
  WORKFLOW_DIR,
  type Yaml,
  asList,
  asMap,
  asStrings,
  jobs,
  readWorkflow,
  triggers,
  workflowFiles,
} from "./workflow-yaml";
import { JUDGING_WORKFLOWS } from "../review/tier.ts";

// The `Review tier` check (Issue #3286, TPL-3286) is held by where and when its
// classifier runs, which no unit test of `scripts/review/tier.ts` can see:
// - it runs on every push and on every change to the label or the body (#1);
// - nothing lets a light PR skip it: no path or branch filter, no `if`, no
//   upstream job it waits for, no stub that reports its check name without
//   judging (#5).
//
// Another workflow that judges has to name the classifier or the Low PR merger,
// which `tier-importers.test.ts` lets no unlisted file do. The classifier also refuses to give a tier in a workflow that
// is not on `JUDGING_WORKFLOWS` (`tier-self-check.test.ts`). Every workflow on that list
// is held by a test, which the first case below checks, and has no job but the known ones.
//
// `review-tier.yml` is the one workflow that reports the check, so its fields and
// the script and `env:` of its judging step are pinned here: an edit to the script (a skip
// on the changed paths, another classifier) fails until this test is changed too.
//
// That the classifier is the base's copy (#7) is not read from the workflows.
// The classifier refuses, in CI, to give a tier from any other copy, whichever step,
// script or action starts it (`scripts/review/tier-self-check.test.ts`).
//
// Out of reach: a status posted under the check's name by a step rather than a
// job, or by a job whose `name:` is an expression.

const WORKFLOW = "review-tier.yml";
const CHECK = "Review tier";

/** Events that start a workflow on a PR. */
const PR_EVENTS = ["pull_request", "pull_request_target"];

/**
 * The PR events the check must list, and why. `labeled` / `unlabeled`: a label
 * change can raise or lower the tier. `edited`: the record and the declarations
 * live in the body and title.
 */
const REQUIRED_TYPES = [
  "opened",
  "synchronize",
  "reopened",
  "ready_for_review",
  "labeled",
  "unlabeled",
  "edited",
];

const JUDGING_SCRIPT = `dir=scripts/review
if git cat-file -e "origin/$BASE:$dir/tier.ts" 2>/dev/null; then
  git worktree add --detach "$RUNNER_TEMP/base" "origin/$BASE"
  dir="$RUNNER_TEMP/base/$dir"
fi
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$dir/tier.ts" check --pr "$PR"`;

const workflow = readWorkflow(WORKFLOW);
const on = triggers(workflow);
const job = asMap(asMap(workflow.jobs)["review-tier"]);
const steps = asList(job.steps).map(asMap);

const usesCheckout = (step: { [key: string]: Yaml }) =>
  String(step.uses ?? "").startsWith("actions/checkout@");

/** The test that holds when each judging workflow runs. */
const HELD_BY: Record<string, string> = {
  [WORKFLOW]: "scripts/ci/review-tier-policy.test.ts",
  "low-pr-merger.yml": "scripts/ci/low-pr-merger-triggers.test.ts",
};

describe("the Review tier check runs on every change (TPL-3286 #1, #5)", () => {
  it("knows the test that holds each workflow that may judge", () => {
    expect([...JUDGING_WORKFLOWS].sort()).toEqual(Object.keys(HELD_BY).sort());
    for (const [file, test] of Object.entries(HELD_BY)) {
      expect(readFileSync(resolve(ROOT, test), "utf-8")).toContain(file);
    }
    // This file names every key above, so the line before says nothing about it.
    const own = "scripts/ci/review-tier-policy.test.ts";
    expect(Object.keys(HELD_BY).filter((file) => HELD_BY[file] === own)).toEqual([WORKFLOW]);
  });

  it("has no second job that judges in a workflow that may", () => {
    // `GITHUB_WORKFLOW_REF` names the workflow, not the job: a new job with an `if:` or a
    // path condition would be let through by the classifier.
    expect(Object.keys(asMap(workflow.jobs))).toEqual(["review-tier"]);
    const merger = asMap(readWorkflow("low-pr-merger.yml").jobs);
    expect(Object.keys(merger)).toEqual(["judge", "merge", "notify", "report"]);
    expect(Object.keys(asMap(merger.judge))).not.toContain("if");
    const judging = Object.entries(merger).filter(([, body]) =>
      asList(asMap(body).steps).some((step) =>
        /low-pr-merger\.ts judge\b/.test(String(asMap(step).run ?? "")),
      ),
    );
    expect(judging.map(([id]) => id)).toEqual(["judge"]);
  });

  it("starts on a PR, on every event that can change the tier or the record, unfiltered", () => {
    // The whole trigger: a `paths:` or `branches:` key would let a PR skip the check.
    expect(Object.keys(on)).toEqual(["pull_request"]);
    const trigger = asMap(on.pull_request);
    expect(Object.keys(trigger)).toEqual(["types"]);
    expect(asStrings(trigger.types)).toEqual(expect.arrayContaining(REQUIRED_TYPES));
  });

  it("has no condition that skips it or lets it pass on a failure", () => {
    expect(job.name).toBe(CHECK);
    // A skipped job reports success to a required check (TPL-2643), and a skipped
    // or failed upstream job skips this one too.
    const loose = ["if", "needs", "continue-on-error"];
    expect(Object.keys(job).filter((key) => loose.includes(key))).toEqual([]);
    expect(steps.flatMap((step) => Object.keys(step).filter((k) => loose.includes(k)))).toEqual([]);
  });

  it("judges in its last step, with the reviewed script", () => {
    const last = steps.at(-1);
    expect(String(last?.run).trim()).toBe(JUDGING_SCRIPT);
    expect(steps.filter((step) => "run" in step)).toHaveLength(1);
    // A `shell:` or a `defaults:` could run the same text without `-e`.
    expect(Object.keys(asMap(last)).sort()).toEqual(["env", "name", "run"]);
    expect("defaults" in job || "defaults" in workflow).toBe(false);
    // `PR` and `BASE` decide what is judged and by whose copy; an outer `env:`
    // could change how `node` runs.
    expect(asMap(last?.env)).toEqual({
      GH_TOKEN: "${{ github.token }}",
      PR: "${{ github.event.pull_request.number }}",
      BASE: "${{ github.event.pull_request.base.ref }}",
    });
    expect("env" in job || "env" in workflow).toBe(false);
  });

  it("checks out full history, once, so the base is in reach", () => {
    const checkouts = steps.filter(usesCheckout);
    expect(checkouts.map((step) => asMap(step.with)["fetch-depth"])).toEqual(["0"]);
  });

  it("is the only job that reports its check name", () => {
    // A skip stub under the same name would pass the PRs it covers without judging them.
    const reporters = workflowFiles().flatMap((file) =>
      jobs(readWorkflow(file))
        .filter(({ name }) => name === CHECK)
        .map(({ id }) => `${file}#${id}`),
    );
    expect(reporters).toEqual([`${WORKFLOW}#review-tier`]);
  });
});

it("a PR workflow that hands the title or body to a step starts again on `edited`", () => {
  // Related to TPL-3286 #17, not its guard: a check that fetches the title or
  // body inside a script is out of reach.
  const missing = workflowFiles().filter((file) => {
    const events = triggers(readWorkflow(file));
    if (!PR_EVENTS.some((event) => event in events)) return false;
    const text = readFileSync(resolve(WORKFLOW_DIR, file), "utf-8");
    if (!/github\.event\.pull_request\.(?:title|body)\b/.test(text)) return false;
    return !PR_EVENTS.some((event) => asStrings(asMap(events[event]).types).includes("edited"));
  });
  expect(missing).toEqual([]);
});
