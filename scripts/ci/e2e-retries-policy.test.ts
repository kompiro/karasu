import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, trackedFiles } from "./workflow-yaml";

// E2E runs with no retries (#1008, TPL-1171, TPL-976). A retry turns a test that
// failed once into a pass, and the flake it hid comes back on another PR. With
// retries at 0 there is no retry-pass to hide, so the item "passes at
// retries=0" and the item "no flake hidden as a retry-pass" both come down to:
// nothing in CI asks for a retry.
//
// The sites are found, not listed:
// - every E2E package: a workspace package that depends on a test runner with
//   retries (Playwright Test, Mocha and the VS Code runners on it), and the
//   directory of any runner config file (`playwright.config.*`,
//   `.vscode-test.*`, `.mocharc.*`) anywhere in the repo;
// - in each, every tracked source, JSON and YAML file. Every `retries` in code
//   (comments aside) must read the literal 0 and end there: `retries: 0` or
//   `retries(0)`. A value that is not a literal 0 (a number, a variable, a
//   shorthand property, an expression on `CI`, `0 || 2`) fails, so a constant cannot carry a retry
//   past this scan the way it can carry a timeout past e2e-spec-conventions;
// - every tracked file but prose: a `--retries` flag must be `--retries=0` or
//   `--retries 0`. That covers the workflows, package scripts and hooks.
//
// Out of reach: a retry count set under a key not spelled `retries` (a
// computed key), or in a module outside these packages that a config imports.

/** Dependencies that bring a test runner with a `retries` option. */
const RUNNERS = ["@playwright/test", "mocha", "@vscode/test-cli", "vscode-extension-tester"];
const RUNNER_CONFIG =
  /^(?:playwright\.config|\.vscode-test|\.mocharc)\.[cm]?[jt]s$|^\.mocharc\.(?:json|ya?ml)$/;
const SOURCE = /\.(?:[cm]?[jt]sx?|json|ya?ml)$/;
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

/** Blanks `//` and `/* *\/` comments outside string literals, keeping line numbers. */
function blankComments(source: string): string {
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
      out += source.slice(i, end);
    } else if (ch === "/" && (source[i + 1] === "/" || source[i + 1] === "*")) {
      const close = source[i + 1] === "/" ? source.indexOf("\n", i) : source.indexOf("*/", i + 2);
      end = close === -1 ? source.length : source[i + 1] === "/" ? close : close + 2;
      out += source.slice(i, end).replace(/[^\n]/g, " ");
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
  const code = file.endsWith(".json")
    ? source
    : yaml
      ? source.replace(/(^|\s)#.*$/gm, (_, lead: string) => lead)
      : blankComments(source);
  // The literal 0 and nothing after it but the end of the value: `0 || 2` or
  // `0 + n` is not a 0. A YAML value ends at its line; a JS one may continue
  // on the next, so only a closing token ends it there.
  const zero = yaml ? /^["']?\s*:[ \t]*0[ \t]*(?:\n|$)/ : /^["']?\s*:\s*0\s*(?:[,}\]);]|$)/;
  return [...code.matchAll(/\bretries\b/g)]
    .filter((match) => {
      const after = code.slice(match.index + "retries".length);
      return !zero.test(after) && !/^\s*\(\s*0\s*\)/.test(after);
    })
    .map((match) => `${file}:${lineOf(code, match.index)}`);
}

/** Every `--retries` flag whose value is not 0. */
function retryFlags(file: string, source: string): string[] {
  return [...source.matchAll(/--retries\b(?:[= ]\s*(\S+))?/g)]
    .filter((match) => !/^["']?0(?![\w.])/.test(match[1] ?? ""))
    .map((match) => `${file}:${lineOf(source, match.index)}`);
}

describe("E2E asks for no retries (TPL-1171 #5, TPL-976 #4)", () => {
  const roots = e2eRoots();

  it("finds the E2E packages", () => {
    // A renamed package or dependency would otherwise turn this into a silent pass (TPL-2804).
    expect(roots).toEqual(expect.arrayContaining(["packages/e2e", "packages/vscode-e2e"]));
    expect(roots).toContain(dirname("packages/e2e/playwright.config.ts"));
  });

  it("sets retries to the literal 0 wherever an E2E package names them", () => {
    const files = trackedFiles().filter(
      (file) => SOURCE.test(file) && roots.some((root) => file.startsWith(`${root}/`)),
    );
    expect(files.length).toBeGreaterThan(0);
    const found = files.flatMap((file) =>
      retrySettings(file, readFileSync(resolve(ROOT, file), "utf-8")),
    );
    expect(found).toEqual([]);
  });

  it("the Playwright config keeps an explicit `retries: 0`", () => {
    // Playwright's default is 0, but the explicit value carries the #1008 comment.
    const config = readFileSync(resolve(ROOT, "packages/e2e/playwright.config.ts"), "utf-8");
    expect(blankComments(config)).toMatch(/\bretries:\s*0,/);
  });

  it("passes no `--retries` flag anywhere a process is started from", () => {
    // `git grep` exits 1 when nothing matches, which is the expected case.
    const grep = spawnSync(
      "git",
      ["grep", "-lI", "-e", "--retries", "--", ".", ":!*.md", `:!${SELF}`],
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

  describe("what the scan catches", () => {
    it.each([
      ["a config value", "export default { retries: 2 };"],
      ["a value on CI", "retries: process.env.CI ? 2 : 0,"],
      ["a constant", "const n = 1;\nexport default { retries: n };"],
      ["a describe-level retry", "test.describe.configure({ retries: 2 });"],
      ["a shorthand property", "test.describe.configure({ retries });"],
      ["a project-level value", "projects: [{ name: 'c', retries: 1 }]"],
      ["a Mocha call", "this.retries(3);"],
      ["a quoted key", '{ "retries": 1 }'],
      ["a fractional zero", "retries: 0.5,"],
      ["a zero or more", "retries: 0 || 2,"],
      ["a zero plus more", "retries: 0 + n,"],
      ["a zero continued on the next line", "retries: 0\n    || 2,"],
    ])("flags %s", (_name, source) => {
      expect(retrySettings("x.ts", source)).toHaveLength(1);
    });

    it.each([
      ["a YAML value", "ui: bdd\nretries: 2\ntimeout: 1", 1],
      ["a YAML zero", "ui: bdd\nretries: 0\ntimeout: 1", 0],
      ["a YAML zero at the end", "retries: 0", 0],
      ["a YAML comment", "# retries: 2 hid the flake\nui: bdd", 0],
    ])("reads %s in .mocharc.yml", (_name, source, count) => {
      expect(retrySettings(".mocharc.yml", source)).toHaveLength(count);
    });

    it.each([
      ["a zero", "retries: 0,"],
      ["a last zero", "{ retries: 0 }"],
      ["a zero on its own line", "{\n  retries: 0\n}"],
      ["a Mocha zero", "this.retries(0);"],
      ["a JSON zero", '{ "retries": 0 }'],
      ["a line comment", "// retries=2 hid the flake\nconst a = 1;"],
      ["a block comment", "/* retries: 2 */ const a = 1;"],
      ["the retry index", "if (test.info().retry > 0) {}"],
    ])("leaves %s alone", (_name, source) => {
      expect(retrySettings("x.ts", source)).toEqual([]);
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
      ["playwright test --retries=0", 0],
      ["playwright test --retries 0", 0],
      ["curl --retry 3", 0],
    ])("reads `%s` as %i retry flag(s)", (line, count) => {
      expect(retryFlags("x.yml", line)).toHaveLength(count);
    });
  });
});
