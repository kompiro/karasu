import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { statusOf } from "@kompiro/tpl-tools";
import {
  CHECKLIST_HEADING,
  check,
  checklistItems,
  identifierExistsIn,
  pathExistsIn,
  identifiers,
  type Input,
  parseRules,
  parseTpl,
  readReviewFiles,
  readTpls,
  type Tpl,
  TPL_DIR,
} from "./review-md-refs.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const SCRIPT = "scripts/lint/review-md-refs.ts";

const tpl = (id: string, items: boolean[], status = "active"): Tpl => ({
  id,
  path: `docs/test-perspectives/${id}-x.md`,
  status,
  items: items.map((guarded) => ({ guarded })),
});

const TPLS = new Map(
  [
    tpl("TPL-1", [false, true]),
    tpl("TPL-2", [true, true]),
    tpl("TPL-3", [false], "deprecated"),
    tpl("TPL-4", [false]),
  ].map((t) => [t.id, t]),
);

function input(
  text: string,
  known: string[] = [],
  paths: string[] = [],
  externalNames: Record<string, string> = {},
): Input {
  return {
    reviewFiles: [{ path: "packages/x/REVIEW.md", text }],
    tpls: TPLS,
    identifierExists: (name) => known.includes(name),
    pathExists: (path, under) => paths.includes(path) || paths.includes(`${under}/${path}`),
    externalNames,
  };
}

const doc = (...rules: string[]) => ["# Review rules", "", "Intro.", "", ...rules, ""].join("\n");

describe("parseTpl", () => {
  it("reads id, status and which checklist items carry a guard marker", () => {
    const text = [
      "---",
      "id: TPL-12",
      'title: "t"',
      "status: active",
      "---",
      "",
      "## 発生パターン",
      "",
      "- [ ] not a checklist item [guard: `a.test.ts`]",
      "",
      "## チェックリスト",
      "",
      "- [ ] held by a test [guard: `a.test.ts`, `b.test.ts`]",
      "- [ ] a reviewer checks this [judgment]",
      "- [ ] not held yet",
      "",
      "## 既知の対処パターン",
      "",
      "- [ ] after the checklist",
    ].join("\n");
    expect(parseTpl("p", text)).toEqual({
      id: "TPL-12",
      path: "p",
      status: "active",
      items: [{ guarded: true }, { guarded: false }, { guarded: false }],
    });
  });
});

describe("checklistItems", () => {
  it("reads a marker on a continuation line, and an item without a box", () => {
    const text = [
      "## チェックリスト",
      "",
      "- [ ] a long item that wraps",
      "  onto a second line [guard: `a.test.ts`]",
      "- [ ] wraps lazily",
      "without indent [guard: `b.test.ts`]",
      "- an item without a box",
      "- [ ] names `[guard: x]` only inside a code span",
      "",
      "A paragraph after a blank line ends the item [guard: `c.test.ts`]",
      "",
      "```md",
      "- [ ] inside a fence",
      "```",
      "",
      "### 次の節",
      "",
      "- [ ] after the checklist",
    ].join("\n");
    expect(checklistItems(text)).toEqual([
      { guarded: true },
      { guarded: true },
      { guarded: false },
      { guarded: false },
    ]);
  });

  it("ends an item at a thematic break or an unindented comment, and strips any code span", () => {
    const text = [
      "## チェックリスト",
      "",
      "- [ ] ended by a comment",
      "<!-- note -->",
      "lazy text [guard: `a.test.ts`]",
      "- [ ] ended by a break",
      "***",
      "lazy text [guard: `b.test.ts`]",
      "- - -",
      "- [ ] names ``[guard: `x`]`` only inside a double-backtick span",
    ].join("\n");
    expect(checklistItems(text)).toEqual([
      { guarded: false },
      { guarded: false },
      { guarded: false },
    ]);
  });

  it("keeps a fence open until a line closes it the CommonMark way", () => {
    const text = [
      "## チェックリスト",
      "",
      "- [ ] held [guard: `a.test.ts`]",
      "",
      "````md",
      "```md",
      "- [ ] an example inside the fence",
      "```",
      "````",
      "",
      "```",
      "```md",
      "- [ ] after a fence line with an info string",
      "```",
    ].join("\n");
    expect(checklistItems(text)).toEqual([{ guarded: true }]);
  });

  it("reads fence indentation against the item that holds the fence, as tpl-tools does", () => {
    const text = [
      "## チェックリスト",
      "",
      // Four spaces in at the top level is indented code, not a fence.
      "    ~~~",
      "",
      "- [ ] first",
      "  ```",
      // Four spaces past the item's content column: code, so it does not close.
      "      ```",
      "  - [ ] inside the fence [guard: `x.test.ts`]",
      "  ```",
      "- [ ] second [guard: `y.test.ts`]",
    ].join("\n");
    expect(checklistItems(text)).toEqual([{ guarded: false }, { guarded: true }]);
    const status = statusOf(text, CHECKLIST_HEADING);
    expect(status.guarded + status.unguarded + status.judgment).toBe(2);
    expect(status.guarded).toBe(1);
  });

  it("reads a closing sequence of hashes as tpl-tools does", () => {
    const text = [
      "## チェックリスト ##",
      "",
      "- [ ] a",
      "#######",
      "- [ ] b [guard: `b.test.ts`]",
    ].join("\n");
    expect(checklistItems(text)).toEqual([{ guarded: false }, { guarded: true }]);
    expect(checklistItems("## チェックリスト#\n\n- [ ] a\n")).toBeUndefined();
    expect(statusOf(text, CHECKLIST_HEADING)).toMatchObject({ guarded: 1, unguarded: 1 });
  });

  it("reads frontmatter written with CRLF", () => {
    const text =
      "---\r\nid: TPL-12\r\nstatus: active\r\n---\r\n\r\n## チェックリスト\r\n\r\n- [ ] x\r\n";
    expect(parseTpl("p", text)).toEqual({
      id: "TPL-12",
      path: "p",
      status: "active",
      items: [{ guarded: false }],
    });
  });

  it("tells a TPL without a checklist heading from one with an empty checklist", () => {
    expect(checklistItems("## 発生パターン\n\n- [ ] x\n")).toBeUndefined();
    expect(checklistItems("## チェックリスト\n\nProse only.\n")).toEqual([]);
  });

  // ci-skip.yml cannot install tpl-tools, so the script carries its own reader.
  // It has to agree with tpl-tools, which `tpl validate` and the TPL status use,
  // on every TPL: a disagreement either fails a rule whose TPL a reviewer still
  // needs, or passes one CI already holds.
  it("agrees with tpl-tools on every TPL in the repository", () => {
    const tpls = [...readTpls(REPO_ROOT).values()];
    expect(tpls.length).toBeGreaterThan(100);
    const ours = tpls.map((t) => ({
      id: t.id,
      items: t.items?.length ?? 0,
      guarded: t.items?.filter((item) => item.guarded).length ?? 0,
    }));
    const theirs = tpls.map((t) => {
      const status = statusOf(readFileSync(join(REPO_ROOT, t.path), "utf8"), CHECKLIST_HEADING);
      return {
        id: t.id,
        items: status.guarded + status.unguarded + status.judgment,
        guarded: status.guarded,
      };
    });
    expect(ours).toEqual(theirs);
    // The heading the script reads is the one tpl-tools is configured with.
    const config = JSON.parse(readFileSync(join(REPO_ROOT, "tpl.config.json"), "utf8")) as {
      checklistHeading: string;
    };
    expect(config.checklistHeading).toBe(CHECKLIST_HEADING);
    expect(TPL_DIR).toBe("docs/test-perspectives");
  });
});

describe("parseRules", () => {
  it("takes top-level bullets with their continuation lines, outside the preamble sections", () => {
    const text = [
      "# Review rules",
      "",
      "## Severity",
      "",
      "- **Important**: not a rule",
      "",
      "## Do not report",
      "",
      "- Generated files",
      "",
      "## Parser",
      "",
      "- When a diff reads",
      "  a value. (TPL-1)",
      "- When a diff writes. (TPL-4)",
      "",
      "```md",
      "- inside a fence",
      "```",
    ].join("\n");
    expect(parseRules(text)).toEqual([
      { line: 13, text: "- When a diff reads\n  a value. (TPL-1)" },
      { line: 15, text: "- When a diff writes. (TPL-4)" },
    ]);
  });
});

describe("parseRules, fenced examples", () => {
  it("does not let a shorter fence line inside a longer fence end it", () => {
    const text = [
      "# R",
      "",
      "- When A. (TPL-1)",
      "",
      "````md",
      "```",
      "- not a rule",
      "```",
      "````",
      "",
      "- When B.",
    ].join("\n");
    expect(parseRules(text).map((rule) => rule.text)).toEqual(["- When A. (TPL-1)", "- When B."]);
  });
});

describe("parseRules, fence lines that are not fences", () => {
  it("reads a fenced example written with CRLF", () => {
    const text = [
      "# R",
      "",
      "- When A. (TPL-1)",
      "",
      "```md",
      "- not a rule",
      "```",
      "",
      "- When B.",
    ].join("\r\n");
    expect(parseRules(text).map((rule) => rule.text)).toEqual(["- When A. (TPL-1)", "- When B."]);
  });

  it("does not open or close a fence on a line indented four spaces past its container", () => {
    expect(parseRules("# R\n\n    ~~~\n\n- When B.").map((rule) => rule.text)).toEqual([
      "- When B.",
    ]);
    const text = [
      "# R",
      "",
      "- When A. (TPL-1)",
      "",
      "  ```md",
      "      ```",
      "  - not a rule",
      "  ```",
      "",
      "- When B.",
    ].join("\n");
    expect(parseRules(text).map((rule) => rule.line)).toEqual([3, 10]);
  });
});

describe("parseRules, other list forms", () => {
  it("takes `*`, `+` and numbered items as rules too, but not a thematic break", () => {
    const text = ["# R", "", "* When A.", "+ When B.", "1. When C.", "***", ""].join("\n");
    expect(parseRules(text).map((rule) => rule.text)).toEqual([
      "* When A.",
      "+ When B.",
      "1. When C.",
    ]);
  });
});

describe("identifiers", () => {
  it("takes code spans that hold one name, and skips prose, globs and short words", () => {
    expect(
      identifiers(
        "Use `resolveLocaleTag`, `src/path-arg.ts`, `render()`, `a b`, `docs/**`, `if`, `true`.",
      ),
    ).toEqual(["resolveLocaleTag", "src/path-arg.ts", "render"]);
  });
});

describe("check", () => {
  it("passes a rule that cites an active TPL with an unguarded item", () => {
    expect(check(input(doc("- When X. (TPL-1)")))).toEqual([]);
  });

  it("fails a rule that cites no TPL", () => {
    expect(check(input(doc("- When X.", "- When Y. (TPL-1)")))).toEqual([
      "packages/x/REVIEW.md:5: rule cites no TPL; end it with the TPL(s) it comes from",
    ]);
  });

  it("fails an unknown, a deprecated and an all-guard TPL", () => {
    const problems = check(input(doc("- When X. (TPL-9, TPL-3)", "- When Y. (TPL-2)")));
    expect(problems).toHaveLength(3);
    expect(problems[0]).toBe(
      "packages/x/REVIEW.md:5: TPL-9 is not a TPL in docs/test-perspectives/",
    );
    expect(problems[1]).toMatch(/^packages\/x\/REVIEW\.md:5: TPL-3 is deprecated /);
    expect(problems[2]).toMatch(
      /^packages\/x\/REVIEW\.md:6: every checklist item of TPL-2 is \[guard: …\]/,
    );
  });

  it("fails a backticked name that is neither in code nor a path", () => {
    const text = doc("- When `gone` or `present` or `src/a.ts` or `REVIEW.md` changes. (TPL-1)");
    expect(check(input(text, ["present"], ["packages/x/src/a.ts", "REVIEW.md"]))).toEqual([
      "packages/x/REVIEW.md:5: `gone` is not a file and occurs in no code or config; rename it in the rule, or add it to EXTERNAL_NAMES if it is a platform API",
    ]);
  });

  it("accepts a listed platform API, and fails an entry no REVIEW.md names", () => {
    const text = doc("- When `waitForURL` is skipped. (TPL-1)");
    expect(check(input(text, [], [], { waitForURL: "Playwright", cloneElement: "React" }))).toEqual(
      ["EXTERNAL_NAMES lists `cloneElement`, which no REVIEW.md names; remove the entry"],
    );
  });

  it("names a cited TPL that has no checklist", () => {
    const tpls = new Map(TPLS);
    tpls.set("TPL-5", { id: "TPL-5", path: "p", status: "active", items: undefined });
    expect(check({ ...input(doc("- When X. (TPL-5)")), tpls })).toEqual([
      'packages/x/REVIEW.md:5: TPL-5 has no checklist under "## チェックリスト" (p); a rule cites the TPL for its checklist',
    ]);
  });

  it("fails a REVIEW.md with no rule, and no REVIEW.md at all, rather than passing on nothing", () => {
    expect(check(input("# Review rules\n\nProse only.\n"))).toEqual([
      "packages/x/REVIEW.md: no rule found (a top-level list item outside Severity / Do not report)",
    ]);
    expect(check({ ...input(""), reviewFiles: [] })).toEqual([
      "no REVIEW.md found; the check would pass on nothing",
    ]);
  });
});

describe("identifierExistsIn and pathExistsIn", () => {
  const files: Record<string, string> = {
    "packages/core/src/a.ts": "export function resolveThingTags() {}\nconst inCode = 1;",
    "packages/core/src/model.ts": "export interface ModelFile { systems: string[] }",
    "packages/core/src/other.ts": "const Lonely = 1;\nconst members = 2;",
    "packages/core/config.json": '{ "inConfig": true, "run": "lint:thing" }',
    "packages/lsp/src/locale.ts": "export {};",
    "docs/test-perspectives/TPL-1-x.md": "`onlyInTpl`",
    "packages/core/README.md": "onlyInMarkdown",
    "scripts/lint/review-md-refs.test.ts": "onlyInThisTest",
  };
  let root = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "review-md-refs-"));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["add", "."], { cwd: root });
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  // The search scope is what makes a rename visible: prose (a TPL, an ADR, a
  // guide) and this check's own files keep a name after the code drops it.
  it("finds names in code and config only, as whole tokens", () => {
    const exists = identifierExistsIn(root);
    expect(["inCode", "inConfig", "resolveThingTags", "lint:thing"].filter(exists)).toEqual([
      "inCode",
      "inConfig",
      "resolveThingTags",
      "lint:thing",
    ]);
    expect(
      ["onlyInTpl", "onlyInMarkdown", "onlyInThisTest", "resolveThingTag"].filter(exists),
    ).toEqual([]);
  });

  it("finds a member path only where one file holds every segment, and not a file name", () => {
    const exists = identifierExistsIn(root);
    expect(exists("ModelFile.systems")).toBe(true);
    expect(exists("Lonely.systems")).toBe(false); // the segments are in different files
    expect(exists("Lonely.members")).toBe(true);
    expect(exists("other.ts")).toBe(false); // a file name is a path, not a member
  });

  it("finds a path from the root, from the REVIEW.md's directory, or as a tail under it", () => {
    const exists = pathExistsIn(root);
    expect(exists("packages/core/src/a.ts", "packages/core")).toBe(true);
    expect(exists("src/a.ts", "packages/core")).toBe(true);
    expect(exists("a.ts", "packages/core")).toBe(true);
    // A tail elsewhere in the repository does not keep a rule's path alive.
    expect(exists("src/locale.ts", "packages/i18n")).toBe(false);
    expect(exists("src/locale.ts", "")).toBe(true);
    expect(exists("gone.ts", "packages/core")).toBe(false);
    expect(exists("packages/core/src/", "")).toBe(true); // a directory
  });

  it("does not take a file that exists only on disk, which a clean checkout lacks", () => {
    writeFileSync(join(root, "packages/core/untracked.ts"), "");
    expect(pathExistsIn(root)("packages/core/untracked.ts", "")).toBe(false);
  });
});

describe("the repository", () => {
  it("has the root REVIEW.md and finds the nested ones", () => {
    const paths = readReviewFiles(REPO_ROOT).map((file) => file.path);
    expect(paths).toContain("REVIEW.md");
    expect(paths).toContain("packages/core/REVIEW.md");
  });

  // ci-skip.yml runs the script with plain `node`, everything else with `tsx`.
  // Plain node only strips erasable TypeScript, so a construct it cannot run
  // would break the docs-only side alone.
  it("passes under plain node exactly as ci-skip.yml invokes it, and under tsx", () => {
    const run = (command: string, args: string[]) =>
      spawnSync(command, args, { cwd: REPO_ROOT, encoding: "utf8" });
    const [, ...args] = ciSkipCommand() ?? [];
    const viaNode = run(process.execPath, args);
    const viaTsx = run(join(REPO_ROOT, "node_modules/.bin/tsx"), [SCRIPT]);

    expect(viaNode.stderr).toBe("");
    expect(viaNode.status).toBe(0);
    expect(viaTsx.status).toBe(0);
    expect(viaNode.stdout).toBe(viaTsx.stdout);
    expect(viaNode.stdout).toMatch(/^review-md-refs: ok /);
  });
});

describe("wiring", () => {
  const read = (path: string) => readFileSync(join(REPO_ROOT, path), "utf8");

  it("is a package script", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts["lint:review-md-refs"]).toBe(`tsx ${SCRIPT}`);
  });

  it("runs on pre-push with no glob, since a code rename can break a rule", () => {
    const job = /^ {4}review-md-refs:\n((?: {6}.*\n| *\n)*)/m.exec(read("lefthook.yml"));
    expect(job, "lefthook.yml has no `review-md-refs` pre-push job").not.toBeNull();
    expect(job?.[1]).toContain("run: pnpm run lint:review-md-refs");
    expect(job?.[1]).not.toMatch(/^\s*glob:/m);
  });

  it("runs in ci.yml, the Check for code changes", () => {
    expect(read(".github/workflows/ci.yml")).toMatch(/^\s*run: pnpm run lint:review-md-refs\s*$/m);
  });

  it("runs in ci-skip.yml, the Check for docs-only PRs", () => {
    expect(ciSkipCommand()).toBeDefined();
  });
});

/** The exact command ci-skip.yml runs, split into argv; undefined when missing. */
function ciSkipCommand(): string[] | undefined {
  const stub = readFileSync(join(REPO_ROOT, ".github/workflows/ci-skip.yml"), "utf8");
  const run = /^\s*run: (node\s.*review-md-refs\.ts)\s*$/m.exec(stub);
  return run?.[1].split(/\s+/);
}
