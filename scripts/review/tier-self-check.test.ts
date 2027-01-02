import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CLASSIFIER_FILES, JUDGING_WORKFLOWS } from "./tier.ts";

// The classifier refuses to judge a PR in CI unless it is the base's copy, in a
// workflow that is held to run on every change (TPL-3286 #1, #5, #7). These run the real `tier.ts check` in a scratch repository whose
// `gh` is a stub, because the refusals are about which file runs where.

const ROOT = resolve(import.meta.dirname, "../..");
const TIER = "scripts/review/tier.ts";

// A caller's GIT_DIR or GIT_INDEX_FILE (a pre-push hook sets them) must not
// point the scratch repository's git at the real one. The prefix takes the
// runner's GITHUB_* too, so each case says itself whether it is in CI.
const ENV = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT") && key !== "NODE_OPTIONS"),
  ),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

const workflowRef = (file: string) => `kompiro/karasu/.github/workflows/${file}@refs/pull/7/merge`;

/** What the runner sets in the workflow that reports the check. */
const CI = { GITHUB_ACTIONS: "true", GITHUB_WORKFLOW_REF: workflowRef("review-tier.yml") };

let dir: string;
let repo: string;
let base: string;

const git = (...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd: repo, encoding: "utf-8", env: ENV },
  ).trim();

function commit(message: string): string {
  git("add", "-A");
  git("commit", "-q", "--allow-empty", "-m", message);
  return git("rev-parse", "HEAD");
}

function copyClassifier(to: string): void {
  for (const file of CLASSIFIER_FILES) {
    mkdirSync(join(to, dirname(file)), { recursive: true });
    copyFileSync(resolve(ROOT, file), join(to, file));
  }
}

/** `tier.ts check --pr 7`, run from the checkout at `from`, on the scratch repo's HEAD. */
function check(from: string, env: Record<string, string> = CI) {
  const view = {
    number: 7,
    author: { login: "kompiro" },
    labels: [{ name: "risk: high" }],
    headRefOid: git("rev-parse", "HEAD"),
    baseRefName: "main",
    title: "chore: x",
    body: "",
    closingIssuesReferences: [],
  };
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(dir, "view.json"), JSON.stringify(view));
  writeFileSync(
    join(bin, "gh"),
    `#!/bin/sh\nif [ "$1" = pr ]; then cat "${join(dir, "view.json")}"; fi\n`,
    { mode: 0o755 },
  );
  const run = spawnSync(process.execPath, [join(from, TIER), "check", "--pr", "7"], {
    cwd: repo,
    encoding: "utf-8",
    env: { ...ENV, ...env, PATH: `${bin}${delimiter}${process.env.PATH}` },
  });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tier-self-check-"));
  repo = join(dir, "repo");
  base = join(dir, "base");
  mkdirSync(repo);
  git("init", "-q", "-b", "pr");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A base with the classifier, a worktree of it, and a PR that edits `file`. */
function prEditing(file: string): void {
  copyClassifier(repo);
  git("update-ref", "refs/remotes/origin/main", commit("base"));
  git("worktree", "add", "-q", "--detach", base, "origin/main");
  appendFileSync(join(repo, file), "\n// edited by the PR\n");
  commit("head");
}

describe("the classifier judges only in the workflows that are held to run (TPL-3286 #1, #5)", () => {
  it.each(JUDGING_WORKFLOWS)("judges in %s", (file) => {
    prEditing("README");
    expect(check(base, { ...CI, GITHUB_WORKFLOW_REF: workflowRef(file) }).status).toBe(0);
  });

  // The run's log is where the runner reads the annotation from (#3984).
  it("annotates the PR with why it is above Low", () => {
    prEditing("README");
    expect(check(base).stdout.split("\n")).toContain(
      '::notice title=Review tier is high::The label "risk: high" raises the PR. ' +
        "Its change is medium.%0AREADME: medium",
    );
  });

  it.each([
    ["another workflow", workflowRef("new-gate.yml"), "new-gate.yml may not"],
    ["no workflow name", "", "an unnamed workflow may not"],
  ])("refuses in %s, from the base's copy too", (_name, ref, message) => {
    prEditing("README");
    const run = check(base, { ...CI, GITHUB_WORKFLOW_REF: ref });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain(`::error::${message} give a review tier`);
  });
});

describe("the classifier judges only from the base's copy (TPL-3286 #7)", () => {
  it.each(CLASSIFIER_FILES)("refuses the PR's own copy when the PR edits %s", (file) => {
    prEditing(file);
    const own = check(repo);
    expect(own.status).not.toBe(0);
    expect(own.stderr).toContain(
      `::error::this classifier is not the copy on origin/main (${file})`,
    );
    // The same PR, judged from the base's worktree.
    expect(check(base)).toMatchObject({ status: 0 });
  });

  it("refuses `classify` from the PR's own copy too", () => {
    prEditing(TIER);
    const classify = (from: string, env: Record<string, string> = CI) =>
      spawnSync(process.execPath, [join(from, TIER), "classify", "--author", "kompiro"], {
        cwd: repo,
        encoding: "utf-8",
        env: { ...ENV, ...env },
      });
    expect(classify(repo).stderr).toContain("this classifier is not the copy on origin/main");
    expect(classify(base).status).toBe(0);
    const other = classify(base, { ...CI, GITHUB_WORKFLOW_REF: workflowRef("other.yml") });
    expect(other.stderr).toContain("other.yml may not give a review tier");
  });

  it("lets the PR that adds the classifier judge with it", () => {
    writeFileSync(join(repo, "README"), "base\n");
    git("update-ref", "refs/remotes/origin/main", commit("base"));
    copyClassifier(repo);
    commit("head");
    expect(check(repo)).toMatchObject({ status: 0 });
  });

  it("does not take a base that was not fetched for a base with no classifier", () => {
    prEditing(TIER);
    git("update-ref", "-d", "refs/remotes/origin/main");
    expect(check(repo).status).not.toBe(0);
  });

  it("judges with the working copy outside CI", () => {
    prEditing(TIER);
    expect(check(repo, {})).toMatchObject({ status: 0 });
  });

  it("compares every repo file the classifier loads at startup", () => {
    // Node says what it loaded, so a static import in any spelling is seen. A file
    // loaded later, by a call inside a function, is not.
    const log = join(dir, "loaded");
    const hook = join(dir, "hook.mjs");
    writeFileSync(
      hook,
      `import { appendFileSync } from "node:fs";
import { registerHooks } from "node:module";
registerHooks({ load(url, context, next) {
  appendFileSync(${JSON.stringify(log)}, url + "\\n");
  return next(url, context);
} });
`,
    );
    spawnSync(process.execPath, ["--import", pathToFileURL(hook).href, resolve(ROOT, TIER)], {
      cwd: ROOT,
      env: ENV,
    });
    const loaded = readFileSync(log, "utf-8")
      .split("\n")
      .filter((url) => url.startsWith("file:"))
      .map((url) => relative(ROOT, fileURLToPath(url)));
    expect([...new Set(loaded)].sort()).toEqual([...CLASSIFIER_FILES].sort());
  });
});
