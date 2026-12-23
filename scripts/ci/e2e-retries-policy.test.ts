import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { type ParserPlugin, parse, parseExpression } from "@babel/parser";
import { describe, expect, it } from "vitest";
import { e2eRoots } from "./e2e-roots";
import { ROOT, trackedFiles } from "./workflow-yaml";

// E2E runs with no retries (#1008, TPL-1171, TPL-976). A retry turns a test that
// failed once into a pass, and the flake it hid comes back on another PR. With
// retries at 0 there is no retry-pass to hide, so the item "passes at
// retries=0" and the item "no flake hidden as a retry-pass" both come down to:
// no runner setting, CI flag or retry action asks for a retry.
//
// The sites are found, not listed:
// - every E2E root: a package other than the root that depends on a test runner with
//   retries (Playwright Test, Mocha and the VS Code runners on it), and the
//   directory of any runner config file (`playwright.config.*`,
//   `.vscode-test.*`, `.mocharc.*`) anywhere in the repo. A runner config at
//   the repo root makes the whole repo a root, since its tests can live
//   anywhere. The root package.json's own `@playwright/test` (used by
//   scripts) does not, but the file itself is always read (a `mocha` key);
// - in each root, every tracked source, JSON and YAML file, read as a syntax tree (YAML
//   by its keys), so a comment or a longer string or test title that says "retries" is
//   not one. Every `retries` must be the literal 0: a key (`retries: 0`, quoted or not), a
//   call (`retries(0)`) or an assignment. Anything else fails (a variable, a shorthand
//   property, an expression on `CI`, `0 || 2`, `??=`, `++`). The word is reserved in
//   these roots even outside the runner's own options (a helper's `{ retries: 3 }`
//   fails too), because a constant could otherwise carry a retry into
//   `test.describe.configure`. Only a member read (`testInfo.retries`) passes, since it
//   sets nothing. A string that is exactly "retries" fails too, since a variable could
//   carry it into a key;
// - every tracked file but prose: a `--retries` flag must be `--retries=0` or
//   `--retries 0`, and no `--last-failed` (a re-run of what failed) is passed.
//   That covers the workflows, package scripts and hooks;
// - every workflow: no step uses a retry action (a `uses:` whose name holds
//   `retry`, or a `max_attempts` / `retry_on` input), and none re-runs a run
//   or its failed jobs (`gh run rerun`, the `rerun-failed-jobs` or `/rerun`
//   API);
// - in each root, no test reads which attempt it is on (`testInfo.retry`, Mocha's
//   `currentRetry()`), since one that does can pass only on a retry: no property of
//   either name is read there.
//
// How CI starts the suites is held by `e2e-commands-policy.test.ts`: once per job, and
// for Playwright with a check of what the run did (`playwright-flaky-summary.ts`),
// which also sees a retry count set in a way this scan cannot read.
//
// Out of reach for Mocha, which has no such check: a retry count set under a key that
// only running the code can tell, or in a module outside these roots.

const SOURCE = /\.(?:[cm]?[jt]sx?|jsonc?|ya?ml)$/;
const SELF = relative(ROOT, import.meta.filename);

/** Whether `file` lies in `root`; the repo root (`.`) holds every file. */
const inRoot = (file: string, root: string) => root === "." || file.startsWith(`${root}/`);

type Node = { type: string; [key: string]: unknown };
const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && typeof (value as Node).type === "string";

/** Visits every node with its ancestors, the nearest last. */
function walk(value: unknown, visit: (node: Node, above: Node[]) => void, above: Node[] = []) {
  if (Array.isArray(value)) for (const item of value) walk(item, visit, above);
  else if (isNode(value)) {
    visit(value, above);
    for (const child of Object.values(value)) walk(child, visit, [...above, value]);
  }
}

/** The syntax tree of a source or JSON file; one that does not parse throws. */
function tree(file: string, source: string): unknown {
  if (/\.jsonc?$/.test(file)) return parseExpression(`(${source}\n)`);
  const plugins: ParserPlugin[] = ["decorators"];
  if (/\.[cm]?tsx?$/.test(file)) plugins.push("typescript");
  if (!/\.[cm]?ts$/.test(file)) plugins.push("jsx");
  return parse(source, { sourceType: "unambiguous", plugins }).program;
}

const lineNumber = (node: Node) => (node.loc as { start: { line: number } }).start.line;
const isZero = (node: unknown) =>
  isNode(node) && node.type === "NumericLiteral" && node.value === 0;

/** The string `node` always is: a literal, a template or a `+` of such parts. */
function constant(node: unknown): string | undefined {
  if (!isNode(node)) return undefined;
  if (node.type === "StringLiteral") return node.value as string;
  if (node.type === "BinaryExpression" && node.operator === "+") {
    const [left, right] = [constant(node.left), constant(node.right)];
    return left === undefined || right === undefined ? undefined : left + right;
  }
  if (node.type !== "TemplateLiteral") return undefined;
  const parts = (node.expressions as unknown[]).map(constant);
  if (parts.includes(undefined)) return undefined;
  const quasis = node.quasis as { value: { cooked: string } }[];
  return quasis.map(({ value }, i) => value.cooked + (parts[i] ?? "")).join("");
}

/** Whether `node` is the name `word` where `owner` takes a name: `x.word`, `x["word"]`, `{ word: }`. */
function namesMember(node: Node, owner: Node | undefined, word: string): boolean {
  if (owner === undefined) return false;
  const slot = /MemberExpression$/.test(owner.type) ? owner.property : owner.key;
  if (slot !== node) return false;
  if (node.type === "Identifier") return node.name === word && !owner.computed;
  return constant(node) === word;
}

const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length;

/**
 * YAML with its comments and the contents of its quoted values blanked. A quoted scalar
 * opens only where a value or a key may start and closes on its line, so an apostrophe in
 * prose hides no later line, and one that a `:` follows is a key and stays.
 */
const yamlKeys = (source: string): string =>
  source
    .replace(/\\u([\da-f]{4})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(
      /(?<=(?:^|[:,[{]|^[ \t]*-|:[ \t]+-)[ \t]*)(?:"(?:\\.|[^"\\\n])*"|'(?:''|[^'\n])*')(?![ \t]*:)|(?<=^|\s)#.*$/gm,
      (text) => text.replace(/[^\n]/g, " "),
    );

/** Every `retries` in code that does not set the literal 0. */
function retrySettings(file: string, source: string): string[] {
  if (/\.ya?ml$/.test(file)) {
    // Only a `retries` key counts, not the word inside a value. The literal 0 ends at
    // its line, or in a flow mapping (`{retries: 0}`) at its delimiter; a comma before
    // a digit is part of the value (`0,2`).
    const code = yamlKeys(source);
    const zero = /^["']?[ \t]*:[ \t]*0[ \t]*(?:[}\]\n]|,(?!\s*\d)|$)/;
    return [...code.matchAll(/(?:^|[{,])[ \t]*(?:-[ \t]+)?(["']?)retries(?=\1[ \t]*:)/gm)]
      .filter((match) => !zero.test(code.slice(match.index + match[0].length)))
      .map((match) => `${file}:${lineOf(code, match.index + match[0].indexOf("retries"))}`);
  }
  const bad: Node[] = [];
  walk(tree(file, source), (node, above) => {
    const owner = above.at(-1);
    if (namesMember(node, owner, "retries") && owner !== undefined) {
      if (!/MemberExpression$/.test(owner.type)) {
        if (!isZero(owner.value)) bad.push(node);
        return;
      }
      // A read (`testInfo.retries`) sets nothing.
      if (!setsTo0(owner, above.at(-2), true)) bad.push(node);
    } else if (node.type === "Identifier" && node.name === "retries") {
      // The value of a shorthand property was judged with its key.
      if (owner?.type === "ObjectProperty" && owner.shorthand) return;
      if (!setsTo0(node, owner, false)) bad.push(node);
    } else if (constant(node) === "retries" && constant(owner) === undefined) {
      // The bare word as a string (the whole of it, not a part of a longer one), which a variable could carry into a key.
      bad.push(node);
    }
  });
  return bad.map((node) => `${file}:${lineNumber(node)}`);
}

/** Whether `user` gives `target` the literal 0; `otherwise` when it gives it nothing. */
function setsTo0(target: Node, user: Node | undefined, otherwise: boolean): boolean {
  if (user === undefined) return otherwise;
  if (/CallExpression$/.test(user.type) && user.callee === target) {
    const args = user.arguments as unknown[];
    return args.length === 1 && isZero(args[0]);
  }
  if (user.type === "AssignmentExpression" && user.left === target) {
    return user.operator === "=" && isZero(user.right);
  }
  if (user.type === "VariableDeclarator" && user.id === target) return isZero(user.init);
  if (user.type === "UpdateExpression") return false;
  return otherwise;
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
  const found: string[] = [];
  walk(tree(file, source), (node, above) => {
    const owner = above.at(-1);
    // `x.retry`, or `{ retry }` taken out of an object; a variable of that name is not one.
    const reads =
      /MemberExpression$/.test(owner?.type ?? "") || above.at(-2)?.type === "ObjectPattern";
    const words = ["retry", "currentRetry"];
    // A constant of that text could carry the name into `info[k]`.
    const carried = owner?.type === "VariableDeclarator" && words.includes(constant(node) ?? "");
    if (carried || (reads && words.some((word) => namesMember(node, owner, word))))
      found.push(`${file}:${lineNumber(node)}`);
  });
  return found;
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
    expect(found, "`retries` may only be the literal 0 in an E2E root (see the header)").toEqual(
      [],
    );
  });

  it("reads the attempt number in no E2E root", () => {
    const found = trackedFiles()
      .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && roots.some((root) => inRoot(file, root)))
      .flatMap((file) => attemptReads(file, readFileSync(resolve(ROOT, file), "utf-8")));
    expect(found, "an E2E test may not read which attempt it is on (see the header)").toEqual([]);
  });

  it("the Playwright config keeps an explicit `retries: 0`", () => {
    // Playwright's default is 0, but the explicit value carries the #1008 comment.
    const config = readFileSync(resolve(ROOT, "packages/e2e/playwright.config.ts"), "utf-8");
    expect(config).toMatch(/^ {2}retries: 0,$/m);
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
      ["a value on CI", "({ retries: process.env.CI ? 2 : 0 });"],
      ["a constant", "const n = 1;\nexport default { retries: n };"],
      ["a describe-level retry", "test.describe.configure({ retries: 2 });"],
      ["a shorthand property", "test.describe.configure({ retries });"],
      ["a project-level value", "({ projects: [{ name: 'c', retries: 1 }] });"],
      ["a Mocha call", "this.retries(3);"],
      ["an optional Mocha call", "this.retries?.(3);"],
      ["an assignment", "config.retries = 2;"],
      ["a nullish assignment", "config.retries ??= 2;"],
      ["an added assignment", "config.retries += 1;"],
      ["an increment", "config.retries++;"],
      ["a prefix increment", "++config.retries;"],
      ["a quoted key", '({ "retries": 1 });'],
      ["a key joined from parts", 'this["retr" + "ies"](2);'],
      ["a key joined in a template", 'this[`${"retr"}ies`](2);'],
      ["a key held in a constant", 'const k = "retries";\nthis[k](2);'],
      ["a computed string key", 'config["retries"] = 1;'],
      ["code after a template holding a regex", 'f(`${s.replace(/`/g, "")}`);\ng({ retries: 2 });'],
      ["code after a template holding a comment", "f(`${s /* don't */}`);\nthis.retries(2);"],
      ["a fractional zero", "({ retries: 0.5 });"],
      ["a zero or more", "({ retries: 0 || 2 });"],
      ["a zero plus more", "({ retries: 0 + n });"],
      ["a zero continued on the next line", "({ retries: 0\n    || 2 });"],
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
      ["a value after a quoted `#`", '{grep: " # smoke", retries: 2}', 1],
      ["a value after an apostrophe", "title: don't\nretries: 2\nother: 'x'", 1],
      ["a value after a quote in a block scalar", "d: |\n  'tis flaky\nretries: 2\nspec: 'x'", 1],
      ["a value after a quote in a plain scalar", "d: rock, 'n roll\nretries: 2\nspec: 'x'", 1],
      ["an escaped key", '"retr\\u0069es": 2', 1],
      ["the word inside a quoted value", 'title: "{retries: 2}"', 0],
      ["the word inside a quoted list item", "- '{retries: 2}'", 0],
      ["a trailing comment", "ui: bdd # {retries: 2}", 0],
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
      ["a zero", "({ retries: 0, workers: 1 });"],
      ["a last zero", "({ retries: 0 });"],
      ["a zero on its own line", "({\n  retries: 0\n});"],
      ["a Mocha zero", "this.retries(0);"],
      ["a quoted zero", '({ "retries": 0 });'],
      ["a line comment", "// retries=2 hid the flake\nconst a = 1;"],
      ["a block comment", "/* retries: 2 */ const a = 1;"],
      ["a test title", 'test("retries nothing on its own", async () => {});'],
      ["a quoted key inside a test title", "test('handles {\"retries\": 2}', async () => {});"],
      ["a joined key set to zero", 'this["retries" + ""](0);'],
      ["an optional Mocha zero", "this.retries?.(0);"],
      ["a member read", "expect(testInfo.retries).toBe(0);"],
      ["a regex literal", "const r = /retries: 2/;"],
    ])("leaves %s alone", (_name, source) => {
      expect(retrySettings("x.ts", source)).toEqual([]);
    });

    it.each([
      ["a test for a retry only", "expect(testInfo.retry).toBeGreaterThan(0);", 1],
      ["a skipped first attempt", "test.skip(test.info().retry === 0);", 1],
      ["a destructured attempt", "test('x', async ({}, { retry }) => {});", 1],
      ["a Mocha attempt", "if (this.test.currentRetry() > 0) {}", 1],
      ["an interpolation", 'test.skip(`${test.info().retry}` === "0");', 1],
      ["a nested template", "f(`a ${b(`${{ c: t.retry }.c}`)} d`);", 1],
      ["a template's text", "test(`free for a retry ${n} \\` retry`, () => {});", 0],
      ["a title and a comment", 'test("free for a retry", () => {}); // retry', 0],
      ["another word", "await openFileWithRetry(path);", 0],
      ["a variable of the name", "const retry = () => open(); await retry();", 0],
      ["a name held in a constant", 'const k = "retry";\ntest.info()[k];', 1],
      ["a quoted name", 'expect(testInfo["retry"]).toBe(1);', 1],
    ])("reads %s as %i attempt read(s)", (_name, source, count) => {
      expect(attemptReads("x.ts", source)).toHaveLength(count);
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
