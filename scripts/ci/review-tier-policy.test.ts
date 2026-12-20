import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ROOT,
  type Yaml,
  asList,
  asMap,
  asStrings,
  jobs,
  readWorkflow,
  trackedFiles,
  triggers,
  workflowFiles,
} from "./workflow-yaml";

// The tier judgment (Issue #3286, TPL-3286) is held by where and when its
// classifier runs, which no unit test of `scripts/review/tier.ts` can see:
// - it runs on every push and on every change to the label or the body (#1);
// - nothing lets a light PR skip it: no path filter, no job or step `if`, no
//   stub that reports its check name without judging (#5);
// - the classifier that judges a PR is the base's copy, not the PR's own (#7).
//   Only while the base has no `tier.ts` (the PR that adds it) does the head's
//   copy run.
//
// The sites are found, not listed: every workflow that runs `tier.ts`, or a
// script under `scripts/` that imports it (directly or through other scripts),
// is judged here. A second judging workflow is held the same way as
// `review-tier.yml`. A PR-started one must run the classifier from the base
// worktree, which this checks by running the step's script against a scratch
// repository; one not started by a PR (the Low PR merger) runs the default
// branch's copy and may check out only `main`.
//
// The `edited` trigger is asserted for the tier check and for any PR workflow
// whose YAML hands the PR's title or body to a step. That is a related test of
// TPL-3286 #17, not its guard: a check that fetches the title or body inside a
// script is out of reach.

type Map = { [key: string]: Yaml };

/** Events that start a workflow on a PR, with the PR's merge ref or head in reach. */
const PR_EVENTS = ["pull_request", "pull_request_target"];

/**
 * The PR events the tier check must list, and why. `labeled` / `unlabeled`: a
 * label change can raise or lower the tier. `edited`: the record and the
 * declarations live in the body and title.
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

const CLASSIFIER = "scripts/review/tier.ts";

/** Every non-test script under `scripts/` that is `tier.ts` or imports it, transitively. */
function judgingScripts(): string[] {
  const scripts = trackedFiles().filter(
    (file) => /^scripts\/.*\.[cm]?ts$/.test(file) && !/\.test\.[cm]?ts$/.test(file),
  );
  const imports = new Map(
    scripts.map((file) => {
      const source = readFileSync(resolve(ROOT, file), "utf-8");
      const targets = [...source.matchAll(/\bfrom\s+["'](\.{1,2}\/[^"']+)["']/g)].map(([, spec]) =>
        join(dirname(file), spec!).replace(/\.js$/, ".ts"),
      );
      return [file, targets];
    }),
  );
  const found = new Set([CLASSIFIER]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [file, targets] of imports) {
      if (!found.has(file) && targets.some((target) => found.has(target))) {
        found.add(file);
        grew = true;
      }
    }
  }
  return [...found].sort();
}

const JUDGING = judgingScripts();
const JUDGING_NAMES = JUDGING.map((file) => basename(file));

/** Whether a `run:` script starts one of the judging scripts (by path or `$dir/<name>`). */
const runsJudge = (script: string): boolean =>
  script
    .split("\n")
    .filter((line) => !line.trim().startsWith("#"))
    .some((line) =>
      JUDGING_NAMES.some((name) =>
        new RegExp(`(?:^|[\\s"'/])${name.replace(".", "\\.")}(?=["'\\s]|$)`).test(line),
      ),
    );

interface JudgingStep {
  file: string;
  jobId: string;
  job: Map;
  step: Map;
  prStarted: boolean;
  on: Map;
}

function judgingSteps(): JudgingStep[] {
  return workflowFiles().flatMap((file) => {
    const workflow = readWorkflow(file);
    const on = triggers(workflow);
    const prStarted = PR_EVENTS.some((event) => event in on);
    return Object.entries(asMap(workflow.jobs)).flatMap(([jobId, body]) => {
      const job = asMap(body);
      return asList(job.steps)
        .map(asMap)
        .filter((step) => typeof step.run === "string" && runsJudge(step.run))
        .map((step) => ({ file, jobId, job, step, prStarted, on }));
    });
  });
}

const STEPS = judgingSteps();
const PR_STEPS = STEPS.filter((s) => s.prStarted);
const where = (s: JudgingStep) => `${s.file}#${s.jobId}`;

describe("the review tier check runs on every change (TPL-3286 #1, #5)", () => {
  it("finds the judging scripts and the tier check among the workflows", () => {
    // A renamed classifier or workflow would otherwise turn this into a silent pass (TPL-2804).
    expect(JUDGING).toContain(CLASSIFIER);
    expect(PR_STEPS.map(where)).toContain("review-tier.yml#review-tier");
  });

  it("starts on every event that can change the tier or the record", () => {
    const missing = PR_STEPS.flatMap((s) => {
      const listed = PR_EVENTS.flatMap((event) =>
        event in s.on ? asStrings(asMap(s.on[event]).types) : [],
      );
      return REQUIRED_TYPES.filter((type) => !listed.includes(type)).map(
        (type) => `${where(s)}: types has no ${type}`,
      );
    });
    expect(missing).toEqual([]);
  });

  it("has no path or branch filter that lets a PR skip it", () => {
    const filtered = PR_STEPS.flatMap((s) =>
      PR_EVENTS.flatMap((event) =>
        Object.keys(asMap(s.on[event]))
          .filter((key) => /^(?:paths|paths-ignore|branches-ignore)$/.test(key))
          .map((key) => `${where(s)}: on.${event}.${key}`),
      ),
    );
    expect(filtered).toEqual([]);
  });

  it("has no job or step condition that skips it", () => {
    // A skipped job reports success to a required check (TPL-2643).
    const conditioned = PR_STEPS.flatMap((s) => [
      ...("if" in s.job ? [`${where(s)}: job if: ${String(s.job.if)}`] : []),
      ...("if" in s.step ? [`${where(s)}: step if: ${String(s.step.if)}`] : []),
      ...("continue-on-error" in s.job || "continue-on-error" in s.step
        ? [`${where(s)}: continue-on-error`]
        : []),
    ]);
    expect(conditioned).toEqual([]);
  });

  it("is the only job that reports its check name", () => {
    // A skip stub under the same name would pass the PRs it covers without judging them.
    const names = new Set(
      PR_STEPS.map((s) => (typeof s.job.name === "string" ? s.job.name : s.jobId)),
    );
    const judging = new Set(PR_STEPS.map(where));
    const stubs = workflowFiles().flatMap((file) =>
      jobs(readWorkflow(file))
        .filter((job) => names.has(job.name) && !judging.has(`${file}#${job.id}`))
        .map((job) => `${file}#${job.id} reports "${job.name}"`),
    );
    expect(stubs).toEqual([]);
  });

  it("starts again on `edited` wherever a PR workflow hands the title or body to a step", () => {
    // Related to TPL-3286 #17 (see the header): the YAML-level readers only.
    const readers = workflowFiles().filter((file) => {
      const on = triggers(readWorkflow(file));
      if (!PR_EVENTS.some((event) => event in on)) return false;
      const text = readFileSync(resolve(ROOT, ".github/workflows", file), "utf-8");
      return /github\.event\.pull_request\.(?:title|body)\b/.test(text);
    });
    const missing = readers.filter((file) => {
      const on = triggers(readWorkflow(file));
      return !PR_EVENTS.some((event) => asStrings(asMap(on[event]).types).includes("edited"));
    });
    expect(missing).toEqual([]);
  });
});

/** The value of each `${{ … }}` the judging step may read, for the scratch run. */
function expressions(base: string, head: string): Record<string, string> {
  return {
    "github.event.pull_request.number": "7",
    "github.event.pull_request.base.ref": "main",
    "github.event.pull_request.base.sha": base,
    "github.event.pull_request.head.sha": head,
    "github.token": "token",
  };
}

function substitute(text: string, values: Record<string, string>): string {
  return text.replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_, expr: string) => {
    const value = values[expr];
    if (value === undefined) throw new Error(`no scratch value for \${{ ${expr} }}`);
    return value;
  });
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf-8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } },
  ).trim();

/**
 * Runs a judging step the way the runner would after a full-history checkout of
 * the PR head, with a `node` that prints the scripts it was asked to run.
 * `baseHasClassifier` decides whether `origin/main` holds `tier.ts`.
 */
function runStep(s: JudgingStep, baseHasClassifier: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), "review-tier-"));
  try {
    const repo = join(dir, "repo");
    mkdirSync(repo);
    git(repo, "init", "-q", "-b", "pr");
    const write = (text: string) => {
      for (const file of JUDGING) {
        mkdirSync(join(repo, dirname(file)), { recursive: true });
        writeFileSync(join(repo, file), text);
      }
    };
    if (baseHasClassifier) write("base\n");
    else writeFileSync(join(repo, "README"), "base\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "base");
    const base = git(repo, "rev-parse", "HEAD");
    git(repo, "update-ref", "refs/remotes/origin/main", base);
    write("head\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "head");
    const head = git(repo, "rev-parse", "HEAD");

    const bin = join(dir, "bin");
    mkdirSync(bin);
    writeFileSync(
      join(bin, "node"),
      '#!/usr/bin/env bash\nfor a in "$@"; do case "$a" in *.ts) cat "$a" >> "$STUB_LOG";; esac; done\n',
      { mode: 0o755 },
    );
    const values = expressions(base, head);
    const env = Object.fromEntries(
      Object.entries(asMap(s.step.env)).map(([key, value]) => [
        key,
        substitute(String(value), values),
      ]),
    );
    const log = join(dir, "ran");
    writeFileSync(log, "");
    const runnerTemp = join(dir, "runner-temp");
    mkdirSync(runnerTemp);
    const run = spawnSync(
      "bash",
      ["--noprofile", "--norc", "-eo", "pipefail", "-c", substitute(String(s.step.run), values)],
      {
        cwd: repo,
        encoding: "utf-8",
        env: {
          ...env,
          PATH: `${bin}:${process.env.PATH}`,
          HOME: dir,
          GIT_CONFIG_GLOBAL: "/dev/null",
          RUNNER_TEMP: runnerTemp,
          STUB_LOG: log,
        },
      },
    );
    if (run.status !== 0) throw new Error(`${where(s)} failed: ${run.stderr}`);
    return readFileSync(log, "utf-8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("the classifier that judges a PR is the base's (TPL-3286 #7)", () => {
  it.each(PR_STEPS.map((s) => [where(s), s] as const))(
    "%s runs the base's copy, and the head's only while the base has none",
    (_name, s) => {
      expect(runStep(s, true)).toBe("base\n");
      expect(runStep(s, false)).toBe("head\n");
    },
  );

  it.each(PR_STEPS.map((s) => [where(s), s] as const))(
    "%s checks out full history, so the base is in reach and the fallback is not taken by accident",
    (_name, s) => {
      const checkout = asList(s.job.steps)
        .map(asMap)
        .find((step) => String(step.uses ?? "").startsWith("actions/checkout@"));
      expect(asMap(checkout?.with)["fetch-depth"]).toBe("0");
    },
  );

  it("runs the default branch's copy where no PR starts the workflow", () => {
    const outside = STEPS.filter((s) => !s.prStarted).flatMap((s) =>
      asList(s.job.steps)
        .map(asMap)
        .filter((step) => String(step.uses ?? "").startsWith("actions/checkout@"))
        .map((step) => asMap(step.with).ref ?? null)
        .filter((ref) => ref !== null && ref !== "main")
        .map((ref) => `${where(s)} checks out ${String(ref)}`),
    );
    expect(outside).toEqual([]);
  });
});
