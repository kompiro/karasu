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
// - a step whose `run:` names an E2E package, its directory or a runner, or runs the
//   tests of every package, must be exactly one of `COMMANDS`, with no key beyond
//   `STEP_KEYS`. No action input or `env:` value may hold such a command;
// - a job runs at most one suite, and neither the job nor the step may pass on a
//   failure;
// - after a Playwright suite, `playwright-flaky-summary.ts` fails the job when the run
//   retried anything, whatever set the retry up;
// - the package scripts and runner files behind those commands start the suite once,
//   and the other tracked files that name an E2E package are pinned.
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
  "pnpm --filter @karasu-tools/sandbox-skill exec playwright install --with-deps chromium":
    "no suite",
  "pnpm --filter @karasu-tools/sandbox-skill exec playwright install-deps chromium": "no suite",
};
/**
 * The other files that name an E2E package or its directory. Review holds that none starts
 * a suite: the scan of their lines sees a shell command, not every call from code.
 */
const NAMING = [
  ".changeset/config.json",
  ".claude/skills/pr-verify/scripts/playwright.preview.config.mts",
  ".coderabbit.yaml",
  ".oxlintrc.json",
  "knip.json",
  "lefthook.yml",
  "scripts/acceptance/coverage.ts",
  "scripts/census/vocabulary.ts",
  "scripts/ci/playwright-flaky-summary.ts",
  "scripts/demo-video/lib/vscode.mts",
  "scripts/lint/e2e-command-coverage.ts",
  "scripts/lint/no-direct-page-goto.ts",
  "scripts/lint/vitest-projects-sync.ts",
  "scripts/report/screenshot.ts",
];
/** The lines, in any of the files read, that look like a start and are not one. */
const HARMLESS = [
  '.changeset/config.json: "@karasu-tools/e2e",',
  '.changeset/config.json: "@karasu-tools/vscode-e2e"',
  'scripts/ci/e2e-roots.ts: const RUNNERS = ["mocha", "@vscode/test-cli", "vscode-extension-tester"];',
  "scripts/report/screenshot.ts: `  pnpm --filter @karasu-tools/e2e install-browsers\\n` +",
];
const STEP_KEYS = ["name", "id", "if", "timeout-minutes", "env", "run"];

type Map = { [key: string]: Yaml };
const packages = e2ePackages();

const escaped = (text: string) => text.replace(/[.\\/@]/g, "\\$&");

/** Whether `text` starts an E2E package, wherever it is written: its name, a filter or path to it, a runner. */
function startsE2e(text: string, known: readonly E2ePackage[]): boolean {
  if (text === SUMMARY) return false;
  const dirs = known.map(({ dir }) => escaped(dir)).join("|");
  // pnpm resolves `--filter e2e` without the scope.
  const short = known.map(({ name }) => escaped(name.replace(/^@[^/]+\//, ""))).join("|");
  return (
    known.some(({ name }) => text.includes(name)) ||
    new RegExp(`\\s(?:-F|--filter)[\\s=]*\\S*\\b(?:${short})\\b`).test(text) ||
    new RegExp(
      `(?:\\bcd|\\s-C|--dir|--prefix|\\b(?:node|tsx|bash|sh))[\\s=]+\\S*(?:${dirs})(?![\\w-])`,
    ).test(text) ||
    /\bplaywright["',\s]+test\b/.test(text) ||
    /(?:^|[;&|("']\s*|\b(?:npx|exec|dlx|run|-a)\s+)(?:vscode-test|mocha|extest)(?=$|[\s;&|)"'])/.test(
      text,
    ) ||
    // `pnpm -r test`, or a filter that is a pattern or takes dependents: it reaches
    // the E2E packages too.
    (/\bpnpm\b.*\btest\b/.test(text) &&
      /\s(?:-r|--recursive)\b|\s(?:-F|--filter)[\s=]*(?:\S*[*!^{[]|["']?\.{3})/.test(text))
  );
}

/** For a `run:`, stricter: any mention of a package's directory or of a runner. */
const mentionsE2e = (command: string, known: readonly E2ePackage[]) =>
  startsE2e(command, known) ||
  known.some(({ dir }) => new RegExp(`${escaped(dir)}(?![\\w-])`).test(command)) ||
  /\b(?:playwright|vscode-test|mocha|extest)\b(?!-)/.test(command);

/** Every line of every string under `value`, but comment lines. */
const linesIn = (value: Yaml | undefined): string[] =>
  typeof value === "string"
    ? shellCommands(value).filter((line) => !line.startsWith("//"))
    : value && typeof value === "object"
      ? Object.values(value).flatMap((item) => linesIn(item as Yaml))
      : [];

/** What is wrong with how a job (or a composite action) runs E2E suites. */
function problems(job: Map, workflow: Map, known: readonly E2ePackage[]): string[] {
  const steps = asList(job.steps).map(asMap);
  const defaultDir = [workflow, job].map((map) =>
    String(asMap(asMap(map.defaults).run)["working-directory"] ?? ""),
  );
  const found: string[] = [];
  const suites: { index: number; kind: string }[] = [];
  // A step can run a value of `env:` or of the matrix, and a reusable workflow its input.
  const outside = Object.entries(job).filter(([key]) => key !== "steps");
  for (const line of [...linesIn(workflow.env), ...linesIn(Object.fromEntries(outside))]) {
    if (startsE2e(line, known)) found.push(`holds a command that starts E2E in a value: ${line}`);
  }
  steps.forEach((step, index) => {
    const run = typeof step.run === "string" ? step.run : "";
    const dir = String(step["working-directory"] ?? (defaultDir[1] || defaultDir[0]));
    // A command can also sit in an input of an action, or in a variable the step runs.
    const aside = [...linesIn(step.with), ...linesIn(step.env)];
    const inPackage = known.some((pkg) => `${dir}/`.includes(`${pkg.dir}/`));
    const mentioned =
      (run !== "" && inPackage) || shellCommands(run).some((text) => mentionsE2e(text, known));
    const smuggled = aside.find((text) => startsE2e(text, known));
    if (smuggled !== undefined) {
      found.push(`step ${index} starts E2E from outside its \`run:\`: ${smuggled}`);
      return;
    }
    if (!mentioned) return;
    const kind = Object.hasOwn(COMMANDS, run.trim()) ? COMMANDS[run.trim()] : undefined;
    if (kind === undefined) {
      found.push(
        `step ${index} names an E2E package or runner, and \`${run.trim()}\` is not in COMMANDS of ` +
          "scripts/ci/e2e-commands-policy.test.ts. List it there: as `no suite` if it runs no test",
      );
      return;
    }
    if (kind === "no suite") return;
    const extra = Object.keys(step).filter((key) => !STEP_KEYS.includes(key));
    // A default directory or shell changes what the same text runs.
    if (extra.length > 0 || "defaults" in job || "defaults" in workflow) {
      found.push(`step ${index} runs with ${extra.join(", ") || "`defaults:`"} set`);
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
    // Mocha has no check of the run behind it, so the calls are pinned where they stand:
    // a loop, a `try` or a condition around one would indent it, and a `.catch()` would
    // change its closing line.
    const runner = (file: string) =>
      readFileSync(resolve(ROOT, "packages/vscode-e2e", file), "utf-8")
        .split("\n")
        .filter((line) => !/^\s*(?:\*|\/\/|\/\*)/.test(line));
    const using = (file: string, name: string) =>
      runner(file).filter((line) => line.includes(name) && !line.startsWith("import "));
    expect(
      [
        ...using("run-webview-tests.mjs", "runExtester"),
        ...using("run-webview-tests.mjs", "exitCode"),
        ...using("extester-bootstrap.mjs", "runTests"),
        ...runner("run-webview-tests.mjs").filter((line) => line.startsWith("})")),
        ...runner("extester-bootstrap.mjs").filter((line) => line.startsWith("  })")),
      ],
      "run the suite once here: a retry hides a flake (TPL-1171)",
    ).toEqual([
      "const exitCode = await runExtester({",
      "const exitCode = await runExtester({",
      "process.exit(exitCode);",
      "  return await extester.runTests(testGlob, {",
      "});",
      "  });",
      "  });",
    ]);
  });

  it("is named by no other tracked file but the reviewed ones", () => {
    // A script that a workflow calls could run a suite twice, in more ways than a scan can
    // recognise (`spawnSync("pnpm", ["test"], { cwd })`). So the files that name an E2E
    // package or its directory at all are pinned, and none of them may start one.
    const names = packages.map(({ name }) => name.replace(/^@[^/]+\//, ""));
    const mention = new RegExp(
      `(?:${packages.map(({ dir }) => escaped(dir)).join("|")}|@karasu-tools/(?:${names.join("|")})|\\bvscode-e2e|filter\\W+e2e|["']e2e["'])(?![\\w-])`,
    );
    const lines = trackedFiles()
      .filter(
        (file) =>
          !/\.md$|\.test\.[cm]?[jt]sx?$|^\.github\/.*\.ya?ml$|^pnpm-lock\.yaml$/.test(file) &&
          !packages.some(({ dir }) => file.startsWith(`${dir}/`)) &&
          /\.(?:[cm]?[jt]sx?|jsonc?|ya?ml|sh|py)$|(?:^|\/)[^./]+$/.test(file) &&
          // Not a link to a directory.
          lstatSync(resolve(ROOT, file)).isFile(),
      )
      .flatMap((file) =>
        readFileSync(resolve(ROOT, file), "utf-8")
          .split("\n")
          .filter((line) => !/^\s*(?:\*|\/\/|\/\*|#(?!!))/.test(line))
          .map((line) => ({ file, line })),
      );
    expect(
      [...new Set(lines.filter(({ line }) => mention.test(line)).map(({ file }) => file))].sort(),
      "a file newly names an E2E package: if it starts no suite, list it in NAMING",
    ).toEqual(NAMING);
    expect(
      lines
        .filter(({ line }) => startsE2e(line, packages))
        .map(({ file, line }) => `${file}: ${line.trim()}`),
      "only a workflow may start an E2E suite, in one of COMMANDS",
    ).toEqual(HARMLESS);
  });

  it.each([
    ['"browser:ci": "cd packages/e2e && (pnpm test || pnpm test)",', true],
    ["pnpm --filter=vscode-e2e test", true],
    ["node packages/vscode-e2e/run-webview-tests.mjs", true],
    ['spawnSync("npx", ["playwright", "test"]);', true],
    ['grep -r "foo" packages/app/test', false],
    ['"Runs before the mocha suite"', false],
    ['const E2E_TESTS_DIR = "packages/e2e/tests";', false],
    ['glob: "{packages/app/src/**,packages/e2e/tests/**}"', false],
  ])("reads `%s` as a start: %s", (line, starts) => {
    expect(startsE2e(line, packages)).toBe(starts);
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
      ["a filter on dependents", [{ run: "pnpm --filter ...@karasu-tools/core test" }]],
      ["a filter pattern", [{ run: "pnpm --filter './packages/*' test" }]],
      ["a filter without the scope", [{ run: "pnpm --filter e2e test || pnpm --filter e2e test" }]],
      ["a run from an action's input", [{ uses: "x", with: { run: `${TEST} || ${TEST}` } }]],
      ["a command in a variable", [{ run: "$SUITE || $SUITE", env: { SUITE: TEST } }]],
      ["a run from github-script", [{ uses: "x", with: { script: `exec("${TEST}")` } }]],
    ])("flags %s", (_name, steps) => {
      expect(problems({ steps }, {}, known)).toHaveLength(1);
    });

    it("flags a job that may fail, a command in a job's value, and a default directory or shell", () => {
      const job = { steps: [RUN, CHECK] };
      const matrix = { matrix: { command: [TEST] } };
      const step = { run: "${{ matrix.command }} || ${{ matrix.command }}" };
      expect(problems({ strategy: matrix, steps: [step] }, {}, known)).toHaveLength(1);
      expect(problems({ ...job, env: { SUITE: TEST } }, {}, known)).toHaveLength(1);
      expect(problems({ ...job, "continue-on-error": "true" }, {}, known)).toHaveLength(1);
      const defaults = { run: { "working-directory": "packages/e2e" } };
      expect(problems({ steps: [{ run: "pnpm test" }], defaults }, {}, known)).toHaveLength(1);
      expect(problems({ steps: [{ run: "pnpm test" }] }, { defaults }, known)).toHaveLength(1);
      const shell = { run: { shell: "bash {0} || true" } };
      expect(problems({ ...job, defaults: shell }, {}, known)).toHaveLength(1);
      expect(problems(job, { defaults: shell }, known)).toHaveLength(1);
    });

    it.each<[string, Map[]]>([
      ["a checked run", [INSTALL, RUN, CHECK]],
      ["another package's tests", [{ run: "pnpm --filter ./packages/cli run test:pack" }]],
      ["a lint of the specs", [{ run: "pnpm run lint:e2e-command-coverage" }]],
      ["a recursive typecheck", [{ run: "pnpm -r run typecheck" }]],
      ["an upload of the report", [{ uses: "x", with: { path: "packages/e2e/test-results" } }]],
      ["a comment", [{ run: `# ${TEST}\necho ok` }]],
    ])("leaves %s alone", (_name, steps) => {
      expect(problems({ steps }, {}, known)).toEqual([]);
    });
  });
});
