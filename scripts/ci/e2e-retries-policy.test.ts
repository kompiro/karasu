import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ROOT,
  type Yaml,
  asList,
  asMap,
  readWorkflow,
  trackedFiles,
  workflowFiles,
} from "./workflow-yaml";

// E2E runs with no retries (#1008, TPL-1171, TPL-976). A retry turns a test that
// failed once into a pass, and the flake it hid comes back on another PR. With
// retries at 0 there is no retry-pass to hide, so the item "passes at
// retries=0" and the item "no flake hidden as a retry-pass" both come down to:
// no runner setting, CI flag or retry action asks for a retry.
//
// The sites are found, not listed:
// - every E2E root: a workspace package that depends on a test runner with
//   retries (Playwright Test, Mocha and the VS Code runners on it), and the
//   directory of any runner config file (`playwright.config.*`,
//   `.vscode-test.*`, `.mocharc.*`) anywhere in the repo. A runner config at
//   the repo root makes the whole repo a root, since its tests can live
//   anywhere. The root package.json's own `@playwright/test` (used by
//   scripts) does not, but the file itself is always read (a `mocha` key);
// - in each root, every tracked source, JSON and YAML file. Comments, regex
//   literals and the contents of strings are set aside, so a test title or a
//   comment that says "retries" is not one; in JSON and YAML only a `retries`
//   key counts, not the word inside a value. Every other `retries` must read
//   the literal 0 and end there: a key (`retries: 0`, quoted or not), a call
//   (`retries(0)`) or an assignment. A value that is not a literal 0 (a
//   number, a variable, a shorthand property, an expression on `CI`,
//   `0 || 2`) fails. The word is reserved in these roots even outside the
//   runner's own options (a helper's `{ retries: 3 }` fails too), because a
//   constant could otherwise carry a retry into `test.describe.configure`.
//   Only a member read (`testInfo.retries`) passes, since it sets nothing; a
//   compound assignment (`??=`, `+=`) or `++` / `--` is a write;
// - every tracked file but prose: a `--retries` flag must be `--retries=0` or
//   `--retries 0`, and no `--last-failed` (a re-run of what failed) is passed.
//   That covers the workflows, package scripts and hooks;
// - every workflow: no step uses a retry action (a `uses:` whose name holds
//   `retry`, or a `max_attempts` / `retry_on` input), and none re-runs a run
//   or its failed jobs (`gh run rerun`, the `rerun-failed-jobs` or `/rerun`
//   API);
// - in each root, no test reads which attempt it is on (`testInfo.retry`, Mocha's
//   `currentRetry()`), since one that does can pass only on a retry. The two words
//   are reserved there too;
// - every workflow job that runs Playwright then runs `playwright-flaky-summary.ts`,
//   which fails when the run retried anything, whatever set the retry up. That
//   covers, for Playwright, the settings this scan cannot read.
//
// Out of reach, except where that last check sees it: a retry written in shell (`cmd || cmd`, a loop around the
// test command), a second step that runs the suite again on `if: failure()`,
// a retry count set under a key not spelled `retries` (a computed key), and
// one set in a module outside these roots that a config imports.

/** Dependencies that bring a test runner with a `retries` option. */
const RUNNERS = ["@playwright/test", "mocha", "@vscode/test-cli", "vscode-extension-tester"];
const RUNNER_CONFIG =
  /^(?:playwright(?:\.[\w-]+)?\.config|\.vscode-test|\.mocharc)\.[cm]?[jt]s$|^\.mocharc\.(?:jsonc?|ya?ml)$/;
const SOURCE = /\.(?:[cm]?[jt]sx?|jsonc?|ya?ml)$/;
const SELF = relative(ROOT, import.meta.filename);

function e2eRoots(): string[] {
  const files = trackedFiles();
  const packages = files
    .filter((file) => /^packages\/[^/]+\/package\.json$/.test(file))
    .filter((file) => {
      const pkg = JSON.parse(readFileSync(resolve(ROOT, file), "utf-8")) as Record<
        string,
        Record<string, string> | undefined
      >;
      const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
      return RUNNERS.some((runner) => runner in deps);
    })
    .map((file) => dirname(file));
  const configs = files.filter((file) => RUNNER_CONFIG.test(basename(file))).map(dirname);
  return [...new Set([...packages, ...configs])].sort();
}

/** Whether `file` lies in `root`; the repo root (`.`) holds every file. */
const inRoot = (file: string, root: string) => root === "." || file.startsWith(`${root}/`);

/**
 * Blanks comments and regex literals, and the contents of strings when
 * `strings` is set, keeping every line number. A `/` starts a regex where an
 * operand is expected (after `(,=:[!&|?{};` or `return`), so `/\/*\/` does not
 * open a comment.
 */
function blank(source: string, strings: boolean): string {
  const spaces = (text: string) => text.replace(/[^\n]/g, " ");
  const regexStart = (index: number): boolean => {
    if (source[index + 1] === "/" || source[index + 1] === "*") return false;
    const before = source.slice(0, index);
    if (/\breturn\s*$/.test(before)) return true;
    return /(?:^|[(,=:[!&|?{};])\s*$/.test(before);
  };
  let out = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    let end = i + 1;
    if (ch === '"' || ch === "'" || ch === "`") {
      while (end < source.length && source[end] !== ch) {
        if (ch !== "`" && source[end] === "\n") break;
        end += source[end] === "\\" ? 2 : 1;
      }
      end = Math.min(end + 1, source.length);
      const body = source.slice(i, end);
      out += strings ? ch + spaces(body.slice(1, -1)) + (body.length > 1 ? ch : "") : body;
    } else if (ch === "/" && (source[i + 1] === "/" || source[i + 1] === "*")) {
      const close = source[i + 1] === "/" ? source.indexOf("\n", i) : source.indexOf("*/", i + 2);
      end = close === -1 ? source.length : source[i + 1] === "/" ? close : close + 2;
      out += spaces(source.slice(i, end));
    } else if (ch === "/" && regexStart(i)) {
      let inClass = false;
      while (end < source.length && source[end] !== "\n") {
        const c = source[end]!;
        if (c === "\\") end += 1;
        else if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) break;
        end += 1;
      }
      end = Math.min(end + 1, source.length);
      out += spaces(source.slice(i, end));
    } else {
      out += ch;
    }
    i = end;
  }
  return out;
}

const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length;

/** Every `retries` in code that does not set the literal 0. */
function retrySettings(file: string, source: string): string[] {
  const yaml = /\.ya?ml$/.test(file);
  const json = file.endsWith(".json");
  // The literal 0 and nothing after it but the end of the value: `0 || 2` or
  // `0 + n` is not a 0. A YAML value ends at its line, or in a flow mapping
  // (`{retries: 0}`) at its delimiter, but a comma
  // before a digit is part of the value (`0,2`); a JS one may continue on the next line,
  // so only a closing token ends it there.
  const zero = yaml
    ? /^["']?[ \t]*:[ \t]*0[ \t]*(?:[}\]\n]|,(?!\s*\d)|$)/
    : /^["'`]?\s*(?::|=(?!=))\s*0\s*(?:[,}\]);]|$)/;
  const zeroCall = /^\s*(?:\?\.)?\(\s*0\s*\)/;
  const bad = (code: string, index: number, length: number) =>
    !zero.test(code.slice(index + length)) && !zeroCall.test(code.slice(index + length));
  if (yaml || json || file.endsWith(".jsonc")) {
    // Data files: only a `retries` key counts, not the word inside a value
    // (a script `"mocha --retries=0"`, a path `tests/retries.spec.js`).
    const code = yaml
      ? source.replace(/(^|\s)#.*$/gm, (_, lead: string) => lead)
      : json
        ? source
        : blank(source, false);
    const key = yaml
      ? /(?:^|[{,])[ \t]*(?:-[ \t]+)?(["']?)retries\1(?=[ \t]*:)/gm
      : /"retries"(?=\s*:)/g;
    return [...code.matchAll(key)]
      .filter((match) => {
        const at = match.index + match[0].indexOf("retries");
        const end = at + "retries".length + (match[1] ? 1 : 0) + (yaml ? 0 : 1);
        return bad(code, end, 0);
      })
      .map((match) => `${file}:${lineOf(code, match.index)}`);
  }
  const code = blank(source, true);
  const withStrings = blank(source, false);
  // A member read (`testInfo.retries`) sets nothing; a call or an assignment
  // does, compound (`??=`, `+=`) and `++` / `--` included.
  const writes = (index: number) =>
    /^\s*(?:\(|\?\.\(|(?:[-+*/%&|^]|\?\?|\*\*|<<|>>>?|&&|\|\|)?=(?!=)|\+\+|--)/.test(
      code.slice(index + "retries".length),
    ) || /(?:\+\+|--)\s*(?:[\w$.]*\.)?$/.test(code.slice(0, index));
  const identifiers = [...code.matchAll(/\bretries\b/g)].filter((match) => {
    const read = code[match.index - 1] === "." && !writes(match.index);
    return !read && bad(code, match.index, "retries".length);
  });
  // A quoted key (`{ "retries": 1 }`), whose name the string blanking hid. It
  // must be a string token of its own: in the blanked code its opening quote
  // is still there, while a `"retries":` inside a test title is blanked away.
  const quoted = [...withStrings.matchAll(/(["'`])retries\1(?=\s*:)/g)].filter(
    (match) => code[match.index] === match[1] && bad(withStrings, match.index, match[0].length),
  );
  return [...identifiers, ...quoted].map((match) => `${file}:${lineOf(code, match.index)}`).sort();
}

/**
 * Every `--retries` flag whose value is not the complete literal 0, and every
 * `--last-failed`. `--retries=0` and `--retries 0` (optionally quoted) pass
 * only when the 0 ends the argument: `--retries=0${N}` expands to more, and
 * `--retries=0"2"` is `02`. Quotes end it only where they close the text the
 * command sits in (`"sh -c 'mocha --retries=0'"`), so no value may follow them.
 */
function retryFlags(file: string, source: string): string[] {
  const flags = [...source.matchAll(/--retries\b/g)].filter(
    (match) =>
      !/^(?:=|[ \t]+)(["']?)0\1(?=["'`]*(?:[\s;&|)\]}]|,(?!\d)|$))/.test(
        source.slice(match.index + "--retries".length),
      ),
  );
  const reruns = [...source.matchAll(/--last-failed\b/g)];
  return [...flags, ...reruns].map((match) => `${file}:${lineOf(source, match.index)}`).sort();
}

/** Every step that uses a retry action, or passes one its inputs. */
function retryActions(file: string, source: string): string[] {
  return [
    ...source.matchAll(/^\s*(?:-\s+)?uses:\s*["']?[^\s"'#]*retry[^\s"'#]*/gim),
    ...source.matchAll(/^\s*(?:max_attempts|retry_on|retry_wait_seconds)\s*:/gm),
    // A re-run of the run or its failed jobs.
    ...source.matchAll(/\bgh\s+run\s+rerun\b|rerun-failed-jobs|\/rerun\b/g),
  ].map((match) => `${file}:${lineOf(source, match.index)}`);
}

/** Every place that reads which attempt a test is on. */
function attemptReads(file: string, source: string): string[] {
  const code = blank(source, true);
  return [...code.matchAll(/\b(?:retry|currentRetry)\b/g)].map(
    (match) => `${file}:${lineOf(code, match.index)}`,
  );
}

/** The workspace packages that depend on Playwright Test: directory and name. */
function playwrightPackages(): { dir: string; name: string }[] {
  return trackedFiles()
    .filter((file) => /^packages\/[^/]+\/package\.json$/.test(file))
    .map((file) => ({ file, pkg: JSON.parse(readFileSync(resolve(ROOT, file), "utf-8")) }))
    .filter(({ pkg }) => "@playwright/test" in { ...pkg.dependencies, ...pkg.devDependencies })
    .map(({ file, pkg }) => ({ dir: dirname(file), name: pkg.name as string }));
}

const SUMMARY_COMMAND = "pnpm exec tsx scripts/ci/playwright-flaky-summary.ts";

/** Jobs that run a Playwright package's tests without checking the run for retries after. */
function uncheckedRuns(workflow: { [key: string]: Yaml }, packages: { name: string }[]): string[] {
  return Object.entries(asMap(workflow.jobs)).flatMap(([id, body]) => {
    const steps = asList(asMap(body).steps).map(asMap);
    const commandOf = (step: { [key: string]: Yaml }) => String(step.run ?? "");
    const runs = steps.flatMap((step, index) =>
      // Any command that names the package or calls Playwright, but its installer.
      commandOf(step)
        .split("\n")
        .some(
          (line) =>
            (packages.some(({ name }) => line.includes(name)) || /\bplaywright\b/.test(line)) &&
            !/\bplaywright install(?:-deps)?\b/.test(line) &&
            !line.includes("playwright-flaky-summary"),
        )
        ? [index]
        : [],
    );
    const last = runs.at(-1);
    if (last === undefined) return [];
    const checked = steps.some(
      (step, index) =>
        index > last &&
        commandOf(step).trim() === SUMMARY_COMMAND &&
        step.if === "always()" &&
        !("continue-on-error" in step),
    );
    return checked ? [] : [id];
  });
}

describe("E2E asks for no retries (TPL-1171 #5, TPL-976 #4)", () => {
  const roots = e2eRoots();

  it("finds the E2E roots", () => {
    // A renamed package or dependency would otherwise turn this into a silent pass (TPL-2804).
    expect(roots).toEqual(expect.arrayContaining(["packages/e2e", "packages/vscode-e2e"]));
  });

  it("sets retries to the literal 0 wherever an E2E root names them", () => {
    const files = trackedFiles().filter(
      (file) =>
        file !== SELF &&
        SOURCE.test(file) &&
        (file === "package.json" || roots.some((root) => inRoot(file, root))),
    );
    expect(files.length).toBeGreaterThan(0);
    const found = files.flatMap((file) =>
      retrySettings(file, readFileSync(resolve(ROOT, file), "utf-8")),
    );
    expect(found).toEqual([]);
  });

  it("reads the attempt number in no E2E root", () => {
    const found = trackedFiles()
      .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && roots.some((root) => inRoot(file, root)))
      .flatMap((file) => attemptReads(file, readFileSync(resolve(ROOT, file), "utf-8")));
    expect(found).toEqual([]);
  });

  it("checks every Playwright run for retries", () => {
    const packages = playwrightPackages();
    // The summary reads this package's report; another one needs a summary of its own.
    expect(packages.map(({ dir }) => dir)).toEqual(["packages/e2e"]);
    const files = workflowFiles();
    expect(
      files.filter((file) =>
        readFileSync(resolve(ROOT, ".github/workflows", file), "utf-8").includes(SUMMARY_COMMAND),
      ),
    ).toEqual(["e2e-nightly.yml", "e2e.yml"]);
    expect(
      files.flatMap((file) =>
        uncheckedRuns(readWorkflow(file), packages).map((job) => `${file}#${job}`),
      ),
    ).toEqual([]);
  });

  it("the Playwright config keeps an explicit `retries: 0`", () => {
    // Playwright's default is 0, but the explicit value carries the #1008 comment.
    const config = readFileSync(resolve(ROOT, "packages/e2e/playwright.config.ts"), "utf-8");
    expect(blank(config, true)).toMatch(/\bretries:\s*0,/);
  });

  it("passes no `--retries` or `--last-failed` flag anywhere a process is started from", () => {
    // `git grep` exits 1 when nothing matches, which is the expected case.
    const grep = spawnSync(
      "git",
      ["grep", "-lI", "-e", "--retries", "-e", "--last-failed", "--", ".", ":!*.md", `:!${SELF}`],
      { cwd: ROOT, encoding: "utf-8" },
    );
    if (grep.status !== 0 && grep.status !== 1) throw new Error(grep.stderr);
    const hits = grep.stdout
      .split("\n")
      .filter((file) => file !== "" && existsSync(resolve(ROOT, file)));
    const found = hits.flatMap((file) =>
      retryFlags(file, readFileSync(resolve(ROOT, file), "utf-8")),
    );
    expect(found).toEqual([]);
  });

  it("uses no retry action in a workflow", () => {
    const found = trackedFiles()
      .filter((file) => /^\.github\/(?:workflows|actions)\/.*\.ya?ml$/.test(file))
      .flatMap((file) => retryActions(file, readFileSync(resolve(ROOT, file), "utf-8")));
    expect(found).toEqual([]);
  });

  describe("what the scan catches", () => {
    it.each([
      ["a config value", "export default { retries: 2 };"],
      ["a value on CI", "retries: process.env.CI ? 2 : 0,"],
      ["a constant", "const n = 1;\nexport default { retries: n };"],
      ["a describe-level retry", "test.describe.configure({ retries: 2 });"],
      ["a shorthand property", "test.describe.configure({ retries });"],
      ["a project-level value", "projects: [{ name: 'c', retries: 1 }]"],
      ["a Mocha call", "this.retries(3);"],
      ["an optional Mocha call", "this.retries?.(3);"],
      ["an assignment", "config.retries = 2;"],
      ["a nullish assignment", "config.retries ??= 2;"],
      ["an added assignment", "config.retries += 1;"],
      ["an increment", "config.retries++;"],
      ["a prefix increment", "++config.retries;"],
      ["a quoted key", '{ "retries": 1 }'],
      ["a fractional zero", "retries: 0.5,"],
      ["a zero or more", "retries: 0 || 2,"],
      ["a zero plus more", "retries: 0 + n,"],
      ["a zero continued on the next line", "retries: 0\n    || 2,"],
      ["a helper's option", "await withRetry(fn, { retries: 3 });"],
      [
        "code after a regex holding a comment opener",
        "const r = /\\/*/;\nconst o = { retries: 1 };",
      ],
    ])("flags %s", (_name, source) => {
      expect(retrySettings("x.ts", source)).toHaveLength(1);
    });

    it.each([
      ["a YAML value", "ui: bdd\nretries: 2\ntimeout: 1", 1],
      ["a YAML zero", "ui: bdd\nretries: 0\ntimeout: 1", 0],
      ["a YAML zero at the end", "retries: 0", 0],
      ["a YAML comment", "# retries: 2 hid the flake\nui: bdd", 0],
      ["a value that names a file", 'spec: "tests/retries.spec.js"\nui: bdd', 0],
      ["a quoted YAML key", '"retries": 2', 1],
      ["an indented YAML key", "mocha:\n  retries: 2", 1],
      ["a flow-mapping value", "{retries: 2}", 1],
      ["a zero that goes on after a comma", "retries: 0,2", 1],
      ["a flow-mapping zero", "{retries: 0}", 0],
      ["a flow-mapping zero before another key", "{retries: 0, ui: bdd}", 0],
    ])("reads %s in .mocharc.yml", (_name, source, count) => {
      expect(retrySettings(".mocharc.yml", source)).toHaveLength(count);
    });

    it.each([
      ["a Mocha key", '{ "mocha": { "retries": 2 } }', 1],
      ["a zero", '{ "mocha": { "retries": 0 } }', 0],
      ["a script that passes a zero", '{ "scripts": { "test": "mocha --retries=0" } }', 0],
    ])("reads %s in package.json", (_name, source, count) => {
      expect(retrySettings("package.json", source)).toHaveLength(count);
    });

    it.each([
      ["a value", '{\n  // flaky on CI\n  "retries": 2\n}', 1],
      ["a commented-out value", '{\n  // "retries": 2\n  "ui": "bdd"\n}', 0],
    ])("reads %s in .mocharc.jsonc", (_name, source, count) => {
      expect(retrySettings(".mocharc.jsonc", source)).toHaveLength(count);
    });

    it.each([
      ["a zero", "retries: 0,"],
      ["a last zero", "{ retries: 0 }"],
      ["a zero on its own line", "{\n  retries: 0\n}"],
      ["a Mocha zero", "this.retries(0);"],
      ["a JSON zero", '{ "retries": 0 }'],
      ["a line comment", "// retries=2 hid the flake\nconst a = 1;"],
      ["a block comment", "/* retries: 2 */ const a = 1;"],
      ["a test title", 'test("retries nothing on its own", async () => {});'],
      ["a quoted key inside a test title", "test('handles {\"retries\": 2}', async () => {});"],
      ["an optional Mocha zero", "this.retries?.(0);"],
      ["a member read", "expect(testInfo.retries).toBe(0);"],
      ["a regex literal", "const r = /retries: 2/;"],
    ])("leaves %s alone", (_name, source) => {
      expect(retrySettings("x.ts", source)).toEqual([]);
    });

    it.each([
      ["a test for a retry only", "expect(testInfo.retry).toBeGreaterThan(0);", 1],
      ["a skipped first attempt", "test.skip(test.info().retry === 0);", 1],
      ["a destructured attempt", "async ({}, { retry }) => {}", 1],
      ["a Mocha attempt", "if (this.test.currentRetry() > 0) {}", 1],
      ["a title and a comment", 'test("free for a retry", () => {}); // retry', 0],
      ["another word", "await openFileWithRetry(path);", 0],
    ])("reads %s as %i attempt read(s)", (_name, source, count) => {
      expect(attemptReads("x.ts", source)).toHaveLength(count);
    });

    const RUN = { run: "pnpm --filter @karasu-tools/e2e test" };
    const CHECK = { run: SUMMARY_COMMAND, if: "always()" };
    it.each<[string, { [key: string]: Yaml }[], string[]]>([
      ["a run with no check", [RUN], ["a"]],
      ["a check before the run", [CHECK, RUN], ["a"]],
      ["a check a failed run skips", [RUN, { run: SUMMARY_COMMAND }], ["a"]],
      ["a check that may fail", [RUN, { ...CHECK, "continue-on-error": "true" }], ["a"]],
      ["a direct Playwright run", [{ run: "npx playwright test" }], ["a"]],
      ["a checked run", [RUN, CHECK], []],
      ["an install", [{ run: "pnpm --filter @karasu-tools/e2e exec playwright install" }], []],
    ])("judges %s", (_name, steps, found) => {
      expect(uncheckedRuns({ jobs: { a: { steps } } }, [{ name: "@karasu-tools/e2e" }])).toEqual(
        found,
      );
    });

    it("keeps comment markers inside strings", () => {
      expect(retrySettings("x.ts", 'route("/api/*");\nconst o = { retries: 1 };')).toEqual([
        "x.ts:2",
      ]);
    });

    it.each([
      ["playwright test --retries=2", 1],
      ["playwright test --retries 1", 1],
      ["mocha --retries", 1],
      ["playwright test || playwright test --last-failed", 1],
      ["mocha --retries=0${COUNT}", 1],
      ["mocha --retries 0$N", 1],
      ["mocha --retries=$RETRIES", 1],
      ['mocha --retries=0"2"', 1],
      ["mocha --retries 0'2'", 1],
      ["mocha --retries=0,2", 1],
      [`"test": "mocha '--retries=0'"`, 0],
      ['mocha --retries="0"', 0],
      ["run: \"sh -c 'mocha --retries=0'\"", 0],
      ['"test": "mocha --retries=0",', 0],
      ["playwright test --retries=0", 0],
      ["playwright test --retries 0", 0],
      ['"test": "mocha --retries=0"', 0],
      ["playwright test --retries=0 && echo ok", 0],
      ["curl --retry 3", 0],
    ])("reads `%s` as %i retry flag(s)", (line, count) => {
      expect(retryFlags("x.yml", line)).toHaveLength(count);
    });

    it.each([
      [
        "a retry action",
        "      - uses: nick-fields/retry@v3\n        with:\n          max_attempts: 3",
        2,
      ],
      ["a retry input alone", "        with:\n          max_attempts: 3", 1],
      ["a run re-run", '        run: gh run rerun "$RUN" --failed', 1],
      [
        "the failed-jobs API",
        "        run: gh api -X POST repos/o/r/actions/runs/1/rerun-failed-jobs",
        1,
      ],
      ["the re-run API", "        run: gh api -X POST repos/o/r/actions/runs/1/rerun", 1],
      ["a checkout", "      - uses: actions/checkout@v7.0.1", 0],
    ])("reads %s as %i retry action line(s)", (_name, yaml, count) => {
      expect(retryActions("x.yml", yaml)).toHaveLength(count);
    });
  });
});
