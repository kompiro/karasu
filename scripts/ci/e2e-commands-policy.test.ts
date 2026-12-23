import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { type E2ePackage, e2ePackages } from "./e2e-roots";
import {
  ROOT,
  type Yaml,
  asList,
  asMap,
  parseYaml,
  readWorkflow,
  shellCommands,
  trackedFiles,
  workflowFiles,
} from "./workflow-yaml";

// CI runs each E2E suite once, and checks what the run did (TPL-1171 #5, TPL-976 #4).
// `e2e-retries-policy.test.ts` keeps the runners from retrying a test; a suite can
// also be run again around the runner (`test || test`, a loop, a second step after
// `continue-on-error`), and the second run overwrites the report of the first. So how
// CI starts a suite is pinned:
// - a step that names an E2E package, its directory or a runner, or runs the tests of
//   every package, must be exactly one of `COMMANDS`, with no key beyond `STEP_KEYS`;
// - a job runs at most one suite, and neither the job nor the step may pass on a
//   failure;
// - after a Playwright suite, `playwright-flaky-summary.ts` fails the job when the run
//   retried anything, whatever set the retry up;
// - the package scripts and runner files behind those commands start the suite once,
//   and no other tracked file starts one.
//
// Out of reach: a command built at run time from parts that name none of these.

const SUMMARY = "pnpm exec tsx scripts/ci/playwright-flaky-summary.ts";
const NOT_CANCELLED = "${{ !cancelled() }}";

/** Every way a workflow may start an E2E package: a suite, or something else. */
const COMMANDS: Record<string, "playwright" | "mocha" | "no suite"> = {
  "pnpm --filter @karasu-tools/e2e test": "playwright",
  "xvfb-run -a pnpm --filter @karasu-tools/vscode-e2e test": "mocha",
  "xvfb-run -a pnpm --filter @karasu-tools/vscode-e2e run test:webview": "mocha",
  "xvfb-run -a pnpm --filter @karasu-tools/vscode-e2e run capture:screenshots": "no suite",
  "pnpm --filter @karasu-tools/e2e exec playwright install --with-deps chromium": "no suite",
  "pnpm --filter @karasu-tools/e2e exec playwright install-deps chromium": "no suite",
};
const STEP_KEYS = ["name", "id", "if", "timeout-minutes", "env", "run"];

type Map = { [key: string]: Yaml };
const packages = e2ePackages();

/** Whether a shell command names an E2E package or runner, or tests every package. */
function namesE2e(command: string, known: readonly E2ePackage[]): boolean {
  if (command === SUMMARY) return false;
  const words = command.split(/[\s"'`;&|()=]+/);
  return (
    known.some(({ name, dir }) =>
      words.some((word) => word.includes(name) || `${word}/`.includes(`${dir}/`)),
    ) ||
    /\b(?:playwright|vscode-test|mocha|extest)\b(?!-)/.test(command) ||
    // `-r test`, or a filter that is a pattern: it reaches the E2E packages too.
    (/\btest\b/.test(command) &&
      /\s(?:-r|--recursive)\b|\s(?:-F|--filter)[\s=]*\S*[*!^{[]/.test(command))
  );
}

/** What is wrong with how a job (or a composite action) runs E2E suites. */
function problems(job: Map, workflow: Map, known: readonly E2ePackage[]): string[] {
  const steps = asList(job.steps).map(asMap);
  const defaultDir = [workflow, job].map((map) =>
    String(asMap(asMap(map.defaults).run)["working-directory"] ?? ""),
  );
  const found: string[] = [];
  const suites: { index: number; kind: string }[] = [];
  steps.forEach((step, index) => {
    const run = typeof step.run === "string" ? step.run : "";
    const script = String(asMap(step.with).script ?? "");
    const dir = String(step["working-directory"] ?? (defaultDir[1] || defaultDir[0]));
    const texts = [...shellCommands(run), ...shellCommands(script)];
    const inPackage = known.some((pkg) => `${dir}/`.includes(`${pkg.dir}/`));
    if (!(run !== "" && inPackage) && !texts.some((text) => namesE2e(text, known))) return;
    const kind = Object.hasOwn(COMMANDS, run.trim()) ? COMMANDS[run.trim()] : undefined;
    if (kind === undefined) {
      found.push(`step ${index} runs an E2E package in a way that is not listed`);
      return;
    }
    if (kind === "no suite") return;
    const extra = Object.keys(step).filter((key) => !STEP_KEYS.includes(key));
    if (extra.length > 0 || defaultDir.some((d) => d !== "")) {
      found.push(`step ${index} sets ${extra.join(", ") || "a default directory"}`);
    }
    suites.push({ index, kind });
  });
  if (suites.length === 0) return found;
  if (suites.length > 1) found.push("runs more than one suite");
  if ("continue-on-error" in job) found.push("may pass on a failure");
  const suite = suites.at(-1)!;
  const checked = steps.some(
    (step, index) =>
      index > suite.index &&
      String(step.run ?? "").trim() === SUMMARY &&
      step.if === NOT_CANCELLED &&
      Object.keys(step).every((key) => ["name", "id", "if", "run"].includes(key)),
  );
  if (suite.kind === "playwright" && !checked) found.push("does not check the run for retries");
  return found;
}

describe("CI runs each E2E suite once and checks it (TPL-1171 #5, TPL-976 #4)", () => {
  it("knows the E2E packages, and the one whose report the summary reads", () => {
    expect(packages.map(({ dir }) => dir)).toEqual(["packages/e2e", "packages/vscode-e2e"]);
    expect(packages.filter((p) => p.playwright).map(({ dir }) => dir)).toEqual(["packages/e2e"]);
  });

  it("starts them only in the listed ways", () => {
    const inWorkflows = workflowFiles().flatMap((file) => {
      const workflow = readWorkflow(file);
      return Object.entries(asMap(workflow.jobs)).flatMap(([id, job]) =>
        problems(asMap(job), workflow, packages).map((problem) => `${file}#${id}: ${problem}`),
      );
    });
    const inActions = trackedFiles()
      .filter((file) => /^\.github\/actions\/.*\.ya?ml$/.test(file))
      .flatMap((file) => {
        const action = asMap(parseYaml(readFileSync(resolve(ROOT, file), "utf-8")));
        return problems(asMap(action.runs), {}, packages).map((problem) => `${file}: ${problem}`);
      });
    expect([...inWorkflows, ...inActions]).toEqual([]);
  });

  it("finds each listed command in a workflow", () => {
    // An entry nobody uses is a way in that nobody reviews.
    const runs = workflowFiles().flatMap((file) =>
      Object.values(asMap(readWorkflow(file).jobs)).flatMap((job) =>
        asList(asMap(job).steps).map((step) => String(asMap(step).run ?? "").trim()),
      ),
    );
    expect(Object.keys(COMMANDS).filter((command) => !runs.includes(command))).toEqual([]);
  });

  it("starts the runner once behind each command", () => {
    const scripts = Object.fromEntries(packages.map(({ name, scripts: s }) => [name, s]));
    const e2e = scripts["@karasu-tools/e2e"];
    const vscode = scripts["@karasu-tools/vscode-e2e"];
    expect(e2e.test).toBe("playwright test");
    expect(vscode.test).toBe("vscode-test");
    expect(vscode["test:webview"]).toBe("pnpm run pretest && node run-webview-tests.mjs");
    // pnpm may run `pre` and `post` scripts around these.
    expect(Object.keys(e2e).filter((name) => /^(?:pre|post)/.test(name))).toEqual([]);
    expect(Object.keys(vscode).filter((name) => /^(?:pre|post)/.test(name))).toEqual(["pretest"]);
    expect(vscode.pretest).not.toMatch(/vscode-test|run-webview|\btest\b/);
    const calls = (file: string, name: string) =>
      readFileSync(resolve(ROOT, "packages/vscode-e2e", file), "utf-8")
        .split("\n")
        .filter((line) => !/^\s*(?:\*|\/\/|\/\*)/.test(line) && line.includes(`${name}(`)).length;
    expect(calls("run-webview-tests.mjs", "runExtester")).toBe(1);
    expect(calls("extester-bootstrap.mjs", "runTests")).toBe(1);
  });

  it("starts them from no other tracked file", () => {
    // A script a workflow calls could run a suite twice. These name a package without
    // running its tests: the changesets config, and a message on installing browsers.
    const found = trackedFiles()
      .filter(
        (file) =>
          !/\.md$|\.test\.[cm]?[jt]sx?$|^\.github\/|^pnpm-lock\.yaml$/.test(file) &&
          !packages.some(({ dir }) => file.startsWith(`${dir}/`)) &&
          /\.(?:[cm]?[jt]s|json|ya?ml|sh)$|(?:^|\/)[^./]+$/.test(file) &&
          // Not a link to a directory.
          lstatSync(resolve(ROOT, file)).isFile(),
      )
      .filter((file) =>
        readFileSync(resolve(ROOT, file), "utf-8")
          .split("\n")
          .filter((line) => !/^\s*(?:\*|\/\/|\/\*|#(?!!))/.test(line))
          .some(
            (line) =>
              packages.some(({ name }) => line.includes(name)) ||
              /\bplaywright["',\s]+test\b/.test(line),
          ),
      );
    expect(found).toEqual([".changeset/config.json", "scripts/report/screenshot.ts"]);
  });

  describe("what it catches", () => {
    const known: E2ePackage[] = [
      { dir: "packages/e2e", name: "@karasu-tools/e2e", playwright: true, scripts: {} },
    ];
    const TEST = "pnpm --filter @karasu-tools/e2e test";
    const RUN = { run: TEST };
    const CHECK = { run: SUMMARY, if: NOT_CANCELLED };
    const INSTALL = {
      run: "pnpm --filter @karasu-tools/e2e exec playwright install --with-deps chromium",
    };
    it.each<[string, Map[]]>([
      ["a run with no check", [RUN]],
      ["a check before the run", [CHECK, RUN]],
      ["a check that a failed run skips", [RUN, { run: SUMMARY }]],
      ["a check that may fail", [RUN, { ...CHECK, "continue-on-error": "true" }]],
      ["a shell re-run", [{ run: `${TEST} || ${TEST}` }, CHECK]],
      ["a loop", [{ run: `for i in 1 2; do ${TEST} && break; done` }, CHECK]],
      ["a second step", [RUN, { ...RUN, if: "failure()" }, CHECK]],
      ["a step that may fail", [{ ...RUN, "continue-on-error": "true" }, CHECK]],
      ["another shell", [{ ...RUN, shell: "bash {0} || true" }, CHECK]],
      ["an install and a run on one line", [{ run: `${INSTALL.run} && ${TEST}` }, CHECK]],
      ["a direct Playwright run", [{ run: "npx playwright test" }, CHECK]],
      ["a run from its directory", [{ run: "pnpm test", "working-directory": "packages/e2e" }]],
      ["a `cd`", [{ run: "cd packages/e2e && pnpm test" }]],
      ["a `--dir`", [{ run: "pnpm --dir=./packages/e2e test" }]],
      ["a recursive run", [{ run: "pnpm -r test" }]],
      ["a filter pattern", [{ run: "pnpm --filter './packages/*' test" }]],
      ["a run from github-script", [{ uses: "x", with: { script: `exec("${TEST}")` } }]],
    ])("flags %s", (_name, steps) => {
      expect(problems({ steps }, {}, known)).toHaveLength(1);
    });

    it("flags a job that may fail, and a default directory", () => {
      const job = { steps: [RUN, CHECK] };
      expect(problems({ ...job, "continue-on-error": "true" }, {}, known)).toHaveLength(1);
      const defaults = { run: { "working-directory": "packages/e2e" } };
      expect(problems({ steps: [{ run: "pnpm test" }], defaults }, {}, known)).toHaveLength(1);
      expect(problems({ steps: [{ run: "pnpm test" }] }, { defaults }, known)).toHaveLength(1);
    });

    it.each<[string, Map[]]>([
      ["a checked run", [INSTALL, RUN, CHECK]],
      ["another package's tests", [{ run: "pnpm --filter ./packages/cli run test:pack" }]],
      ["a lint of the specs", [{ run: "pnpm run lint:e2e-command-coverage" }]],
      ["a recursive typecheck", [{ run: "pnpm -r run typecheck" }]],
      ["a comment", [{ run: `# ${TEST}\necho ok` }]],
    ])("leaves %s alone", (_name, steps) => {
      expect(problems({ steps }, {}, known)).toEqual([]);
    });
  });
});
