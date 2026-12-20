/* eslint-disable no-console -- CLI entry point; stdout/stderr reporting is the whole job */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { dirname, join as joinPosix, normalize } from "node:path/posix";

// Holds the `REVIEW.md` files to the TPLs they are distilled from (Issue #4160).
//
// Claude Code Review, `/code-review` and CodeRabbit read every `REVIEW.md`. Each
// rule in one is a TPL checklist item that a reviewer can decide and a program
// cannot, and it names the TPLs it comes from so the reviewer can open the
// failure mode. Three things rot that link without touching a `REVIEW.md`:
//
// - a TPL is deprecated or merged into another, so the citation points nowhere
//   a reviewer should go;
// - every checklist item of a cited TPL gains `[guard: …]`, so CI holds the
//   perspective and the rule asks a reviewer to re-check what a test already
//   checks (the root `REVIEW.md` tells reviewers not to);
// - code a rule names in backticks is renamed or removed, so the rule sends the
//   reviewer looking for something that is gone.
//
// It also fails a rule (a top-level bullet outside the preamble sections) that
// cites no TPL, and a `REVIEW.md` in which it finds no rule at all, so a change
// of format cannot make the whole check pass on nothing (TPL-2804).
//
// WHERE IT RUNS: lefthook pre-push, and both jobs that report the Required
// `Check`: `ci.yml`, for the code rename that breaks a backticked name, and the
// docs-only stub `ci-skip.yml`, for a `REVIEW.md` or TPL edit, which
// `ci.yml`'s `paths-ignore` (`docs/**`, `**/*.md`) skips (TPL-1480). The stub has
// no `pnpm install`, so this file is erasable TypeScript run by plain `node`.

export const TPL_DIR = "docs/test-perspectives";
/** The checklist heading, as `tpl.config.json` `checklistHeading` sets it. */
export const CHECKLIST_HEADING = "## チェックリスト";
/** Sections whose bullets tell a reviewer how to report, not what to check. */
export const PREAMBLE_SECTIONS = ["Severity", "Do not report"];
/**
 * Paths not searched for a backticked name: ADR bodies keep names as they were
 * on their date (ADR-2687), and a `REVIEW.md` would find its own mention.
 */
export const IDENTIFIER_SEARCH_EXCLUDES = [":(exclude)docs/adr", ":(exclude,glob)**/REVIEW.md"];

export interface Tpl {
  id: string;
  path: string;
  status: string;
  /** Checklist items, each with whether it ends in a `[guard: …]` marker. */
  items: { guarded: boolean }[];
}

export interface ReviewFile {
  path: string;
  text: string;
}

export interface Rule {
  /** 1-based line where the bullet starts. */
  line: number;
  text: string;
}

export interface Input {
  reviewFiles: readonly ReviewFile[];
  tpls: ReadonlyMap<string, Tpl>;
  /** Whether a backticked name still occurs in the repository. */
  identifierExists: (name: string) => boolean;
  /** Whether a repository-relative path exists. */
  pathExists: (path: string) => boolean;
}

const TPL_REF = /\bTPL-(\d+)\b/g;
/** A code span that holds one name: an identifier, a dotted or slashed path, or a call. */
const IDENTIFIER_SPAN = /`([A-Za-z_][\w.\-/]*)(\(\))?`/g;
/** Short or generic words that occur everywhere, so finding them proves nothing. */
const IDENTIFIER_SKIP = new Set(["true", "false", "code", "else", "default"]);

/** Parses one TPL file: frontmatter `id` and `status`, and its checklist items. */
export function parseTpl(path: string, text: string): Tpl | undefined {
  const front = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!front) return undefined;
  const field = (name: string): string =>
    new RegExp(`^${name}:\\s*"?([^"\\n]*)"?\\s*$`, "m").exec(front[1])?.[1].trim() ?? "";
  const id = field("id");
  if (id === "") return undefined;
  const items: { guarded: boolean }[] = [];
  let inChecklist = false;
  for (const line of text.split("\n")) {
    if (/^## /.test(line)) {
      inChecklist = line.trim() === CHECKLIST_HEADING;
      continue;
    }
    if (inChecklist && /^\s*- \[[ xX]\] /.test(line)) {
      items.push({ guarded: /\[guard: [^\]]*\]\s*$/.test(line) });
    }
  }
  return { id, path, status: field("status"), items };
}

/**
 * The rules of a `REVIEW.md`: each top-level bullet with its continuation lines,
 * outside fenced code and outside the preamble sections.
 */
export function parseRules(markdown: string): Rule[] {
  const rules: Rule[] = [];
  let current: Rule | undefined;
  let preamble = false;
  let fenced = false;
  markdown.split("\n").forEach((text, i) => {
    if (/^\s*```/.test(text)) fenced = !fenced;
    if (fenced) return;
    const heading = /^#{1,6} (.*)$/.exec(text);
    if (heading) {
      current = undefined;
      preamble = PREAMBLE_SECTIONS.includes(heading[1].trim());
      return;
    }
    if (/^- /.test(text)) {
      current = preamble ? undefined : { line: i + 1, text };
      if (current) rules.push(current);
      return;
    }
    if (current && /^\s+\S/.test(text)) {
      current.text += `\n${text}`;
      return;
    }
    if (text.trim() !== "" || !current) current = undefined;
  });
  return rules;
}

/** Each distinct name in a backticked code span of `markdown`. */
export function identifiers(markdown: string): string[] {
  const names = new Set<string>();
  for (const m of markdown.matchAll(IDENTIFIER_SPAN)) {
    const name = m[1];
    if (name.length > 3 && !IDENTIFIER_SKIP.has(name)) names.add(name);
  }
  return [...names];
}

export function check(input: Input): string[] {
  const problems: string[] = [];
  if (input.reviewFiles.length === 0)
    problems.push("no REVIEW.md found; the check would pass on nothing");

  for (const file of input.reviewFiles) {
    const rules = parseRules(file.text);
    if (rules.length === 0) {
      problems.push(
        `${file.path}: no rule found (a top-level "- " bullet outside ${PREAMBLE_SECTIONS.join(" / ")})`,
      );
    }
    for (const rule of rules) {
      if (!new RegExp(TPL_REF.source).test(rule.text)) {
        problems.push(
          `${file.path}:${rule.line}: rule cites no TPL; end it with the TPL(s) it comes from`,
        );
      }
    }

    const lines = file.text.split("\n");
    const seen = new Set<string>();
    lines.forEach((text, i) => {
      for (const m of text.matchAll(TPL_REF)) {
        const id = `TPL-${m[1]}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const where = `${file.path}:${i + 1}`;
        const tpl = input.tpls.get(id);
        if (!tpl) {
          problems.push(`${where}: ${id} is not a TPL in ${TPL_DIR}/`);
        } else if (tpl.status !== "active") {
          problems.push(
            `${where}: ${id} is ${tpl.status || "without a status"} (${tpl.path}); cite the TPL that replaced it or drop the rule`,
          );
        } else if (!tpl.items.some((item) => !item.guarded)) {
          problems.push(
            `${where}: every checklist item of ${id} is [guard: …], so CI holds it; drop the citation, or the rule if no other TPL backs it`,
          );
        }
      }
    });

    for (const name of identifiers(file.text)) {
      // A name that is a path, from the root or from this file's directory
      // (`src/path-arg.ts` in packages/cli/REVIEW.md), is checked as one.
      const asPath = [normalize(name), normalize(joinPosix(dirname(file.path), name))];
      if (!asPath.some((path) => input.pathExists(path)) && !input.identifierExists(name)) {
        const line = lines.findIndex((text) => text.includes(`\`${name}`)) + 1;
        problems.push(
          `${file.path}:${line}: \`${name}\` no longer occurs in the repository outside docs/adr`,
        );
      }
    }
  }
  return problems;
}

/** Every `REVIEW.md` in the repository, tracked or not yet added (but not ignored). */
export function readReviewFiles(root: string): ReviewFile[] {
  const listed = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ":(glob)**/REVIEW.md"],
    { cwd: root, encoding: "utf8" },
  );
  return [...new Set(listed.split("\0").filter((path) => path !== ""))]
    .sort()
    .map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
}

export function readTpls(root: string): Map<string, Tpl> {
  const tpls = new Map<string, Tpl>();
  for (const name of readdirSync(join(root, TPL_DIR)).sort()) {
    if (!/^TPL-\d+.*\.md$/.test(name)) continue;
    const path = `${TPL_DIR}/${name}`;
    const tpl = parseTpl(path, readFileSync(join(root, path), "utf8"));
    if (tpl) tpls.set(tpl.id, tpl);
  }
  return tpls;
}

/**
 * Whether `name` occurs in a tracked text file outside IDENTIFIER_SEARCH_EXCLUDES.
 * The files are read once and searched in memory: one `git grep` per name took
 * seconds for the ~150 names the rules hold.
 */
export function identifierExistsIn(root: string): (name: string) => boolean {
  const listed = execFileSync("git", ["ls-files", "-z", "--", ".", ...IDENTIFIER_SEARCH_EXCLUDES], {
    cwd: root,
    encoding: "utf8",
  });
  const texts: string[] = [];
  for (const path of listed.split("\0")) {
    if (path === "") continue;
    let bytes: Buffer;
    try {
      bytes = readFileSync(join(root, path));
    } catch {
      continue; // a symlink to a directory, or a file deleted but not yet staged
    }
    if (bytes.subarray(0, 8000).includes(0)) continue; // binary, as git decides it
    texts.push(bytes.toString("utf8"));
  }
  const corpus = texts.join("\n");
  return (name) => corpus.includes(name);
}

function main(): void {
  const root = process.cwd();
  const input: Input = {
    reviewFiles: readReviewFiles(root),
    tpls: readTpls(root),
    identifierExists: identifierExistsIn(root),
    pathExists: (path) => existsSync(join(root, path)),
  };
  const problems = check(input);
  if (problems.length > 0) {
    console.error(`review-md-refs: ${problems.length} problem(s):`);
    for (const problem of problems) console.error(`✗ ${problem}`);
    process.exit(1);
  }
  const rules = input.reviewFiles.reduce((n, file) => n + parseRules(file.text).length, 0);
  console.log(
    `review-md-refs: ok (${input.reviewFiles.length} REVIEW.md file(s), ${rules} rule(s))`,
  );
}

const invokedDirectly =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  /review-md-refs\.ts$/.test(process.argv[1]);

if (invokedDirectly) {
  main();
}
