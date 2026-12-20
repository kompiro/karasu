import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  parseYaml,
  readWorkflow,
  trackedFiles,
  triggers,
  workflowFiles,
} from "./workflow-yaml";

// The tier judgment (Issue #3286, TPL-3286) is held by where and when its
// classifier runs, which no unit test of `scripts/review/tier.ts` can see:
// - it runs on every push and on every change to the label or the body (#1);
// - nothing lets a light PR skip it: no path or branch filter, no job or step
//   `if`, no upstream job it waits for, no stub that reports its check name
//   without judging (#5);
// - the classifier that judges a PR is the base's copy, not the PR's own (#7).
//   Only while the base has no `tier.ts` (the PR that adds it) does the head's
//   copy run.
//
// The sites are found, not listed. A judging script is `tier.ts` or any
// tracked non-test JS/TS file in the repo that imports a value from it,
// directly or through other files, by a static, side-effect, re-export or
// dynamic `import` (or `require`) with a literal relative path, with or
// without an extension (`./tier`, `./tier.js`, `./dir` for `dir/index.ts`). A
// type-only import runs nothing and does not count. A judging step names one of them (with or without its
// extension) in its `run:` or in an `env:` value of the step, job or workflow,
// or starts a package.json script (root or package, through `pnpm` / `npm` /
// `yarn`) that does, or uses a local composite action that does. Every
// workflow with such a step is judged here, so a second one is held the same
// way as `review-tier.yml`:
// - one started by a PR must run the classifier from the base worktree. This
//   runs the step's script once against a scratch repository, with the
//   runner's default variables and files set and a `node` that records what it
//   was asked to run: every script it runs must be the base's copy, and the
//   head's only when the base has no `tier.ts`. A step whose judge does not
//   reach that `node` with the script's path (a package.json script such as
//   `pnpm <name>`, `gh`, a composite action) records nothing and fails
//   closed, until this test is taught to run it;
// - one started only by `schedule` or `workflow_run` runs the default
//   branch's workflow; `workflow_dispatch` runs the workflow of the ref its
//   dispatcher picks, which takes write access, and this test assumes a
//   maintainer dispatches it on `main`. Such a workflow may check out only
//   `main` of this repository (no other `ref:`, no `repository:`), and its
//   judging job may not switch the working tree in a `run:` (`git checkout`,
//   `git switch`, `gh pr checkout`);
// - any other event (`push`, `merge_group`, `workflow_call`, ...) runs the
//   PR's own code with nothing in between, so it fails until this test is
//   taught to hold it.
//
// Out of reach: a path assembled at run time from pieces (string concatenation
// or a variable computed in the step); an import whose specifier is not a
// literal; a script that starts a judging script as a child process; a
// condition inside the step's script that the one scratch input does not take
// (a skip on the changed paths, a choice made from the event's labels); a
// status posted under the check's name by a step rather than a job; and, in a
// workflow not started by a PR, a checkout done any other way than those named
// above.
//
// The `edited` trigger is asserted for the tier check and for any PR workflow
// whose YAML hands the PR's title or body to a step. That is a related test of
// TPL-3286 #17, not its guard: a check that fetches the title or body inside a
// script is out of reach.

type Map = { [key: string]: Yaml };

/** Events that start a workflow on a PR, with the PR's merge ref or head in reach. */
const PR_EVENTS = ["pull_request", "pull_request_target"];

/**
 * Events whose workflow is not the PR's: `schedule` and `workflow_run` run the
 * default branch's; `workflow_dispatch` runs the dispatched ref's, assumed `main`.
 */
const DEFAULT_BRANCH_EVENTS = ["schedule", "workflow_dispatch", "workflow_run"];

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

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The files a relative import specifier may name: as written, with an extension, or a directory's index. */
const candidates = (from: string, spec: string): string[] => {
  const path = join(dirname(from), spec);
  const stem = path.replace(/\.[cm]?[jt]s$/, "");
  return [
    path,
    ...["ts", "mts", "cts", "js", "mjs", "cjs"].map((ext) => `${stem}.${ext}`),
    ...["ts", "mts", "js", "mjs"].map((ext) => `${path}/index.${ext}`),
  ];
};

/**
 * The files a script may load through a value import. A type-only import
 * (`import type { A } from`, `import type A from`, `export type { A } from`)
 * is erased before the script runs; the eraser stops at the bindings, so in a
 * file without semicolons it does not run on into the next import.
 */
function importTargets(file: string, source: string): string[] {
  const code = source.replace(
    /\b(?:import|export)\s+type\s+(?:\{[^}]*\}|\*\s+as\s+[\w$]+|[\w$]+)\s+from\s*["'][^"']+["']/g,
    "",
  );
  return [
    ...code.matchAll(
      /(?:\bfrom|\bimport|\bimport\s*\(|\brequire\s*\()\s*["'](\.{1,2}\/[^"']+)["']/g,
    ),
  ].flatMap(([, spec]) => candidates(file, spec!));
}

/** Every tracked non-test JS/TS file that is `tier.ts` or reaches it, transitively. */
function judgingScripts(): string[] {
  const scripts = trackedFiles().filter(
    (file) =>
      /\.[cm]?[jt]s$/.test(file) &&
      !/\.(?:test|spec)\.[cm]?[jt]s$/.test(file) &&
      !/(?:^|\/)(?:node_modules|dist|out)\//.test(file),
  );
  const sources = new Map(
    scripts.map((file) => [file, readFileSync(resolve(ROOT, file), "utf-8")] as const),
  );
  const imports = new Map(
    [...sources].map(([file, source]) => [file, importTargets(file, source)] as const),
  );
  const found = new Set([CLASSIFIER]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [file, targets] of imports) {
      if (found.has(file)) continue;
      if (targets.some((target) => found.has(target))) {
        found.add(file);
        grew = true;
      }
    }
  }
  return [...found].sort();
}

const JUDGING = judgingScripts();

/**
 * Whether a command text names a judging script: by name with an extension
 * (`scripts/…/x.ts`, `$dir/x.ts`, `x.mts`), or by a path without one
 * (`scripts/review/tier`, as `tsx` takes it).
 */
const namesJudge = (text: string): boolean =>
  text
    .split("\n")
    .filter((line) => !line.trim().startsWith("#"))
    .some((line) =>
      JUDGING.some((file) => {
        const stem = escape(basename(file).replace(/\.[cm]?[jt]s$/, ""));
        const end = `(?=["'\`\\s;)&|<>]|$)`;
        return (
          new RegExp(`(?:^|[\\s"'\`/=(])${stem}\\.[cm]?[jt]s${end}`).test(line) ||
          new RegExp(`/${stem}${end}`).test(line)
        );
      }),
    );

/** The `scripts` of the root and every workspace package.json. */
function packageScripts(): [string, string][] {
  return trackedFiles()
    .filter((file) => file === "package.json" || /^packages\/[^/]+\/package\.json$/.test(file))
    .flatMap((file) => {
      const pkg = JSON.parse(readFileSync(resolve(ROOT, file), "utf-8")) as {
        scripts?: Record<string, string>;
      };
      return Object.entries(pkg.scripts ?? {});
    });
}

/** Whether a command starts the package.json script `name` through a package manager. */
const startsScript = (text: string, name: string): boolean =>
  new RegExp(
    `\\b(?:pnpm|npm|yarn)\\b[^;&|\\n]*?\\s(?:run\\s+|run-script\\s+)?${escape(name)}(?=["'\\s;)&|]|$)`,
  ).test(text);

/** package.json script names that start a judging script, directly or through another one. */
function judgingPackageScripts(): string[] {
  const scripts = packageScripts();
  const found = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const [name, command] of scripts) {
      if (found.has(name)) continue;
      if (namesJudge(command) || [...found].some((other) => startsScript(command, other))) {
        found.add(name);
        grew = true;
      }
    }
  }
  return [...found];
}

const JUDGING_PACKAGE_SCRIPTS = judgingPackageScripts();

const judges = (text: string): boolean =>
  namesJudge(text) || JUDGING_PACKAGE_SCRIPTS.some((name) => startsScript(text, name));

const envText = (value: Yaml | undefined) =>
  Object.values(asMap(value))
    .map((v) => String(v))
    .join("\n");

/** Whether a local composite action (`uses: ./…`) runs a judging step, at any depth. */
function actionJudges(uses: string, seen = new Set<string>()): boolean {
  if (!uses.startsWith("./") || seen.has(uses)) return false;
  seen.add(uses);
  const dir = resolve(ROOT, uses);
  const file = ["action.yml", "action.yaml"].map((n) => join(dir, n)).find((f) => existsSync(f));
  if (file === undefined) return false;
  const steps = asList(asMap(asMap(parseYaml(readFileSync(file, "utf-8"))).runs).steps).map(asMap);
  return steps.some(
    (step) =>
      judges(`${String(step.run ?? "")}\n${envText(step.env)}`) ||
      (typeof step.uses === "string" && actionJudges(step.uses, seen)),
  );
}

interface JudgingStep {
  file: string;
  jobId: string;
  job: Map;
  workflow: Map;
  step: Map;
  events: string[];
  prStarted: boolean;
  on: Map;
}

function judgingSteps(): JudgingStep[] {
  return workflowFiles().flatMap((file) => {
    const workflow = readWorkflow(file);
    const on = triggers(workflow);
    const events = Object.keys(on);
    const prStarted = PR_EVENTS.some((event) => event in on);
    const allJobs = asMap(workflow.jobs);
    return Object.entries(allJobs).flatMap(([jobId, body]) => {
      const job = asMap(body);
      return asList(job.steps)
        .map(asMap)
        .filter(
          (step) =>
            // The env a `run:` step sees: its own, the job's and the workflow's.
            (typeof step.run === "string" &&
              judges(
                [step.run, envText(step.env), envText(job.env), envText(workflow.env)].join("\n"),
              )) ||
            (typeof step.uses === "string" && actionJudges(step.uses)),
        )
        .map((step) => ({
          file,
          jobId,
          job,
          workflow,
          step,
          events,
          prStarted,
          on,
        }));
    });
  });
}

const STEPS = judgingSteps();
const PR_STEPS = STEPS.filter((s) => s.prStarted);
const where = (s: JudgingStep) => `${s.file}#${s.jobId}`;

describe("what the import reader follows", () => {
  const FROM = "scripts/review/x.ts";
  it.each([
    ["a value import", 'import { checkPr } from "./tier.ts";', true],
    ["an import without an extension", 'import { checkPr } from "./tier";', true],
    ["a side-effect import", 'import "./tier.ts";', true],
    ["a dynamic import", 'await import("./tier.js");', true],
    ["a type-only import", 'import type { PrCheck } from "./tier.ts";', false],
    ["a type-only default import", 'import type Tier from "./tier.ts";', false],
    ["a type-only re-export", 'export type { PrCheck } from "./tier.ts";', false],
    [
      "a value import after a type alias, without semicolons",
      'export type Foo = string\nimport { classify } from "./tier"\n',
      true,
    ],
    [
      "a value import after a type-only one, without semicolons",
      'import type { A } from "./other"\nimport { classify } from "./tier"\n',
      true,
    ],
  ])("%s", (_name, source, reaches) => {
    expect(importTargets(FROM, source).includes(CLASSIFIER)).toBe(reaches);
  });
});

describe("the review tier check runs on every change (TPL-3286 #1, #5)", () => {
  it("finds the judging scripts and the tier check among the workflows", () => {
    // A renamed classifier or workflow would otherwise turn this into a silent pass (TPL-2804).
    expect(JUDGING).toContain(CLASSIFIER);
    expect(PR_STEPS.map(where)).toContain("review-tier.yml#review-tier");
  });

  it("starts only on PR events, or only on events that run the default branch", () => {
    // `push`, `merge_group` and `workflow_call` check out the PR's own code with no
    // base worktree in between; such a workflow fails here until this test holds it.
    const other = STEPS.flatMap((s) =>
      s.events
        .filter((event) =>
          s.prStarted ? !PR_EVENTS.includes(event) : !DEFAULT_BRANCH_EVENTS.includes(event),
        )
        .map((event) => `${where(s)}: started by ${event}`),
    );
    expect(other).toEqual([]);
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
          .filter((key) => /^(?:paths|paths-ignore|branches|branches-ignore)$/.test(key))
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
      // A skipped or failed upstream job skips this one too.
      ...("needs" in s.job ? [`${where(s)}: needs ${JSON.stringify(s.job.needs)}`] : []),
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
function expressions(base: string, head: string, runnerTemp: string): Record<string, string> {
  return {
    "github.event.pull_request.number": "7",
    "github.event.pull_request.base.ref": "main",
    "github.event.pull_request.base.sha": base,
    "github.event.pull_request.head.ref": "pr",
    "github.event.pull_request.head.sha": head,
    "github.event.number": "7",
    "github.event_name": "pull_request",
    "github.base_ref": "main",
    "github.head_ref": "pr",
    "github.ref": "refs/pull/7/merge",
    "github.sha": head,
    "github.repository": "kompiro/karasu",
    "github.token": "token",
    "secrets.GITHUB_TOKEN": "token",
    "runner.temp": runnerTemp,
  };
}

function substitute(text: string, values: Record<string, string>): string {
  return text.replace(/\$\{\{\s*([^}]+?)\s*\}\}/g, (_, expr: string) => {
    const value = values[expr];
    if (value === undefined) throw new Error(`no scratch value for \${{ ${expr} }}`);
    return value;
  });
}

// A caller's GIT_DIR or GIT_INDEX_FILE (a pre-push hook sets them) must not
// point the scratch repository's git at the real one.
const GIT_ENV = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf-8", env: GIT_ENV },
  ).trim();

/**
 * Runs a judging step the way the runner would after a full-history checkout of
 * the PR head, with a `node` that prints the scripts it was asked to run.
 * `baseHasClassifier` decides whether `origin/main` holds `tier.ts`.
 */
function runStep(s: JudgingStep, baseHasClassifier: boolean): string {
  if (typeof s.step.run !== "string") {
    throw new Error(
      `${where(s)} judges through \`uses: ${String(s.step.uses)}\`; teach this test to run it`,
    );
  }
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
      '#!/usr/bin/env bash\nfor a in "$@"; do case "$a" in *.ts|*.mts|*.cts|*.js|*.mjs|*.cjs) cat "$a" >> "$STUB_LOG";; esac; done\n',
      { mode: 0o755 },
    );
    const runnerTemp = join(dir, "runner-temp");
    mkdirSync(runnerTemp);
    const values = expressions(base, head, runnerTemp);
    // Workflow, then job, then step `env:`, as the runner layers them.
    const env = Object.fromEntries(
      [s.workflow.env, s.job.env, s.step.env].flatMap((layer) =>
        Object.entries(asMap(layer)).map(([key, value]) => [
          key,
          substitute(String(value), values),
        ]),
      ),
    );
    const event = join(dir, "event.json");
    writeFileSync(
      event,
      JSON.stringify({
        number: 7,
        pull_request: {
          number: 7,
          base: { ref: "main", sha: base },
          head: { ref: "pr", sha: head },
        },
      }),
    );
    // The files the runner hands every step, so a step that writes to them runs.
    const files = Object.fromEntries(
      ["GITHUB_STEP_SUMMARY", "GITHUB_OUTPUT", "GITHUB_ENV", "GITHUB_PATH", "GITHUB_STATE"].map(
        (name) => {
          const path = join(dir, name.toLowerCase());
          writeFileSync(path, "");
          return [name, path];
        },
      ),
    );
    const log = join(dir, "ran");
    writeFileSync(log, "");
    const run = spawnSync(
      "bash",
      ["--noprofile", "--norc", "-eo", "pipefail", "-c", substitute(String(s.step.run), values)],
      {
        cwd: repo,
        encoding: "utf-8",
        env: {
          // The runner's default variables (docs: "Store information in variables").
          CI: "true",
          GITHUB_ACTIONS: "true",
          GITHUB_EVENT_NAME: "pull_request",
          GITHUB_EVENT_PATH: event,
          GITHUB_BASE_REF: "main",
          GITHUB_HEAD_REF: "pr",
          GITHUB_REF: "refs/pull/7/merge",
          GITHUB_REF_NAME: "7/merge",
          GITHUB_SHA: head,
          GITHUB_REPOSITORY: "kompiro/karasu",
          GITHUB_WORKSPACE: repo,
          RUNNER_OS: "Linux",
          RUNNER_TEMP: runnerTemp,
          ...files,
          ...env,
          PATH: `${bin}:${process.env.PATH}`,
          HOME: dir,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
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
      // Every script the step ran is the expected copy, and it ran at least one.
      const ran = (baseHas: boolean) => runStep(s, baseHas).split("\n").filter(Boolean);
      const withBase = ran(true);
      expect(withBase.length).toBeGreaterThan(0);
      expect(withBase.filter((line) => line !== "base")).toEqual([]);
      const bootstrap = ran(false);
      expect(bootstrap.length).toBeGreaterThan(0);
      expect(bootstrap.filter((line) => line !== "head")).toEqual([]);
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
    const outside = STEPS.filter((s) => !s.prStarted).flatMap((s) => {
      const steps = asList(s.job.steps).map(asMap);
      const checkouts = steps
        .filter((step) => String(step.uses ?? "").startsWith("actions/checkout@"))
        .map((step) => asMap(step.with));
      const switches = steps
        .filter((step) => typeof step.run === "string")
        .flatMap((step) =>
          String(step.run)
            .split("\n")
            .filter((line) => /\b(?:git\s+(?:checkout|switch)|gh\s+pr\s+checkout)\b/.test(line)),
        );
      return [
        ...checkouts
          .filter((w) => w.ref !== undefined && w.ref !== "main")
          .map((w) => `${where(s)} checks out ${String(w.ref)}`),
        ...checkouts
          .filter((w) => w.repository !== undefined)
          .map((w) => `${where(s)} checks out ${String(w.repository)}`),
        ...switches.map((line) => `${where(s)} switches the tree: ${line.trim()}`),
      ];
    });
    expect(outside).toEqual([]);
  });
});
