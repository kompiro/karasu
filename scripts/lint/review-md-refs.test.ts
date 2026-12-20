import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { statusOf } from "@kompiro/tpl-tools";
import {
  CHECKLIST_HEADING,
  check,
  checklistItems,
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
    pathExists: (path) => paths.includes(path),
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

  // ci-skip.yml cannot install tpl-tools, so the script carries its own reader.
  // It has to agree with tpl-tools, which `tpl validate` and the TPL status use,
  // on every TPL: a disagreement either fails a rule whose TPL a reviewer still
  // needs, or passes one CI already holds.
  it("agrees with tpl-tools on every TPL in the repository", () => {
    const tpls = [...readTpls(REPO_ROOT).values()];
    expect(tpls.length).toBeGreaterThan(100);
    const ours = tpls.map((t) => ({
      id: t.id,
      items: t.items.length,
      guarded: t.items.filter((item) => item.guarded).length,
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

  it("reads a member path segment by segment, but not a file name", () => {
    const text = doc("- When `KrsFile.systems`, `Gone.member` or `gone.ts` changes. (TPL-1)");
    const problems = check(input(text, ["KrsFile", "systems", "gone", "member"]));
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^packages\/x\/REVIEW\.md:5: `Gone\.member` is not a file/);
    expect(problems[1]).toMatch(/^packages\/x\/REVIEW\.md:5: `gone\.ts` is not a file/);
  });

  it("accepts a listed platform API, and fails an entry no REVIEW.md names", () => {
    const text = doc("- When `waitForURL` is skipped. (TPL-1)");
    expect(check(input(text, [], [], { waitForURL: "Playwright", cloneElement: "React" }))).toEqual(
      ["EXTERNAL_NAMES lists `cloneElement`, which no REVIEW.md names; remove the entry"],
    );
  });

  it("fails a REVIEW.md with no rule, and no REVIEW.md at all, rather than passing on nothing", () => {
    expect(check(input("# Review rules\n\nProse only.\n"))).toEqual([
      'packages/x/REVIEW.md: no rule found (a top-level "- " bullet outside Severity / Do not report)',
    ]);
    expect(check({ ...input(""), reviewFiles: [] })).toEqual([
      "no REVIEW.md found; the check would pass on nothing",
    ]);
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
