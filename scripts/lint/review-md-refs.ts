/* eslint-disable no-console -- CLI entry point; stdout/stderr reporting is the whole job */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { dirname, normalize } from "node:path/posix";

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
//   reviewer looking for something that is gone. Names are searched for in code
//   and config only: Markdown and `docs/` (the TPL the rule came from, ADR
//   bodies) keep a name after the code drops it, and would hide the rename.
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
/** The checklist heading's text, as `tpl.config.json` `checklistHeading` sets it. */
export const CHECKLIST_HEADING = "チェックリスト";
/** Sections whose bullets tell a reviewer how to report, not what to check. */
export const PREAMBLE_SECTIONS = ["Severity", "Do not report"];
/**
 * Paths not searched for a backticked name: prose keeps a name after the code
 * drops it (a TPL, an ADR body, a guide), a `REVIEW.md` finds its own mention,
 * and this check and its test quote real names as examples.
 */
export const IDENTIFIER_SEARCH_EXCLUDES = [
  ":(exclude)docs",
  ":(exclude,glob)**/*.md",
  ":(exclude,glob)scripts/lint/review-md-refs*",
];
/**
 * Names a rule may give that are not in this repository's code: APIs of the
 * platforms karasu builds on. Each entry must still be named by some `REVIEW.md`.
 */
export const EXTERNAL_NAMES: Record<string, string> = {
  cloneElement: "React's API, named by a rule about Radix `asChild` children",
  waitForURL: "Playwright's API, named by a rule about waiting for a reached state",
  "navigator.languages":
    "the browser's API, named by the locale rule as a source the app does not read",
};
/** File extensions: a dotted name ending in one is a file name, not `Type.member`. */
const FILE_EXTENSION = /\.(?:[cm]?[jt]sx?|json|md|ya?ml|krs|style|css|html|sh)$/;

export interface Tpl {
  id: string;
  path: string;
  status: string;
  /** Checklist items, each with whether it carries a `[guard: …]` marker; undefined without a checklist heading. */
  items: { guarded: boolean }[] | undefined;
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
  /** Whether a backticked name occurs in a tracked file outside IDENTIFIER_SEARCH_EXCLUDES. */
  identifierExists: (name: string) => boolean;
  /**
   * Whether `path` names a file or directory, from the root or from `under` (the
   * REVIEW.md's directory), or as the tail of a tracked path under `under`.
   */
  pathExists: (path: string, under: string) => boolean;
  /** Platform API names a rule may give (EXTERNAL_NAMES). */
  externalNames: Readonly<Record<string, string>>;
}

const TPL_REF = /\bTPL-(\d+)\b/g;
/** A code span that holds one name: an identifier, a dotted or slashed path, or a call. */
const IDENTIFIER_SPAN = /`([.-]?[A-Za-z_][\w.\-/:]*)(\(\))?`/g;
/** Short or generic words that occur everywhere, so finding them proves nothing. */
const IDENTIFIER_SKIP = new Set(["true", "false", "code", "else", "default"]);

const ITEM_START = /^(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * Whether `line` closes the fence `open` (CommonMark): the same character, at
 * least as long, and nothing but whitespace after it. A longer example fence can
 * hold a shorter fence line, and ` ```md ` inside a block does not close it.
 */
function closesFence(line: string, open: string): boolean {
  const m = FENCE.exec(line);
  return m !== null && m[1][0] === open[0] && m[1].length >= open.length && m[2].trim() === "";
}
/** An item marker at most three spaces in, with the whitespace after it. */
const LIST_MARKER = /^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+/;

/**
 * The content column of an item whose marker (with its trailing whitespace) is
 * `marker`. Five or more spaces after the marker start indented code, so the
 * content sits one space after the marker and nothing on that line can open a fence.
 */
function itemWidth(marker: string): { width: number; indentedCode: boolean } {
  const bare = marker.trimEnd().length;
  return marker.length - bare > 4
    ? { width: bare + 1, indentedCode: true }
    : { width: marker.length, indentedCode: false };
}

/** `text` with at most `width` leading spaces removed: the container's indentation, no more. */
function dropIndent(text: string, width: number): string {
  let at = 0;
  while (at < width && text[at] === " ") at++;
  return text.slice(at);
}

/** An open fence: its delimiter, and the content column of the item that holds it (undefined at the top level). */
interface OpenFence {
  delim: string;
  indent: number | undefined;
}

/**
 * The fence `line` opens, if any. At the top level the line may be indented at
 * most three spaces; inside an item, only the item's own indentation is removed
 * first, so a line indented four spaces past its container is code, not a fence.
 * A backtick fence's info string cannot hold a backtick (CommonMark).
 */
function fenceOpener(
  line: string,
  itemStart: RegExpExecArray | null,
  currentWidth: number | undefined,
): OpenFence | undefined {
  let subject = line;
  let indent: number | undefined;
  if (itemStart !== null) {
    const { width, indentedCode } = itemWidth(itemStart[0]);
    if (indentedCode) return undefined;
    indent = width;
    subject = line.slice(itemStart[0].length);
  } else if (currentWidth !== undefined && line.trim() !== "" && /^\s/.test(line)) {
    indent = currentWidth;
    subject = dropIndent(line, indent);
    const nested = LIST_MARKER.exec(subject);
    if (nested !== null) {
      indent += nested[0].length;
      subject = subject.slice(nested[0].length);
    }
  }
  const m = FENCE.exec(subject);
  if (m === null || (m[1][0] === "`" && m[2].includes("`"))) return undefined;
  return { delim: m[1], indent };
}

/**
 * What `line` does to the open fence `open`: an unindented line ends an item's
 * fence along with the item ("leave"); a closing fence after the container's
 * indentation closes it ("close"); anything else stays inside ("inside").
 */
function stepFence(line: string, open: OpenFence): "leave" | "close" | "inside" {
  if (open.indent !== undefined && line.trim() !== "" && !/^\s/.test(line)) return "leave";
  const subject = open.indent === undefined ? line : dropIndent(line, open.indent);
  return closesFence(subject, open.delim) ? "close" : "inside";
}
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const COMMENT_LINE = /^\s*<!--[\s\S]*-->\s*$/;
/** A code span: a backtick run closed by the next run of exactly the same length (CommonMark). */
const CODE_SPAN = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;
/** A plain identifier, matched as a whole token rather than a substring. */
const PLAIN_IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** `Type.member`: dotted identifiers, unless the last part is a file extension. */
const MEMBER_PATH = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/;
const HEADING = /^ {0,3}#{1,6}(?:[ \t]+(.*?))?[ \t]*$/;
/** A heading's closing sequence, removed from its text as tpl-tools removes it. */
const CLOSING_HASHES = /[ \t]+#+$|^#+$/;

/**
 * Whether each checklist item carries a `[guard: …]` marker, read the way
 * `@kompiro/tpl-tools` `extractChecklist` reads it (the parser `tpl validate`
 * uses): an item is a list item at column 0 under the checklist heading, with or
 * without a `[ ]` box, and runs on over the lines that follow it until a blank
 * line followed by an unindented one; the marker may sit on any of its lines,
 * outside code spans. This copy exists because `ci-skip.yml` runs without
 * `pnpm install`; `review-md-refs.test.ts` compares it with tpl-tools over every
 * TPL in the repository.
 */
export function checklistItems(markdown: string): { guarded: boolean }[] | undefined {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  if (lines[0]?.trim() === "---") {
    const close = lines.findIndex((line, k) => k > 0 && /^---\s*$/.test(line));
    i = close === -1 ? lines.length : close + 1;
  }
  const items: { width: number; lines: string[] }[] = [];
  let current: { width: number; lines: string[] } | undefined;
  let inChecklist = false;
  let found = false;
  let fence: OpenFence | undefined;
  let afterBlank = false;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (fence !== undefined) {
      const step = stepFence(line, fence);
      if (step === "inside") continue;
      const leftItem = step === "leave";
      if (step === "close" && fence.indent !== undefined) afterBlank = true;
      fence = undefined;
      if (!leftItem) continue;
      current = undefined;
    }
    const itemStart = ITEM_START.exec(line);
    const opener = fenceOpener(line, itemStart, current?.width);
    if (opener !== undefined) {
      fence = opener;
      if (inChecklist && itemStart !== null) {
        items.push(
          (current = { width: opener.indent ?? itemStart[0].length, lines: [itemStart[0]] }),
        );
      } else if (opener.indent === undefined) {
        current = undefined;
      }
      afterBlank = false;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      if (inChecklist) break;
      inChecklist = (heading[1] ?? "").replace(CLOSING_HASHES, "").trim() === CHECKLIST_HEADING;
      found ||= inChecklist;
      continue;
    }
    if (!inChecklist) continue;
    if (THEMATIC_BREAK.test(line)) {
      if (current === undefined || !/^\s/.test(line)) current = undefined;
    } else if (itemStart !== null) {
      items.push((current = { width: itemWidth(itemStart[0]).width, lines: [line] }));
      afterBlank = false;
    } else if (line.trim() === "") {
      afterBlank = true;
    } else if (COMMENT_LINE.test(line)) {
      if (current === undefined || !/^\s/.test(line)) current = undefined;
      else afterBlank = true;
    } else if (current && (!afterBlank || /^\s/.test(line))) {
      current.lines.push(line);
      afterBlank = false;
    } else {
      current = undefined;
    }
  }
  if (!found) return undefined;
  // Any `[guard` outside a code span counts. tpl-tools would call a malformed
  // marker neither guarded nor unguarded, but `tpl:validate` rejects it in the
  // same CI runs, so such a TPL cannot reach main.
  return items.map((item) => ({
    guarded: /\[\s*guard\b/i.test(item.lines.join("\n").replace(CODE_SPAN, "")),
  }));
}

/** Parses one TPL file: frontmatter `id` and `status`, and its checklist items. */
export function parseTpl(path: string, raw: string): Tpl | undefined {
  const text = raw.replace(/\r\n/g, "\n");
  const front = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!front) return undefined;
  const field = (name: string): string =>
    new RegExp(`^${name}:\\s*"?([^"\\n]*)"?\\s*$`, "m").exec(front[1])?.[1].trim() ?? "";
  const id = field("id");
  if (id === "") return undefined;
  return { id, path, status: field("status"), items: checklistItems(text) };
}

/**
 * The rules of a `REVIEW.md`: each top-level list item (`-`, `*`, `+` or
 * numbered) with its continuation lines,
 * outside fenced code and outside the preamble sections.
 */
export function parseRules(markdown: string): Rule[] {
  const rules: Rule[] = [];
  let current: Rule | undefined;
  let preamble = false;
  let fence: OpenFence | undefined;
  markdown
    .replace(/\r\n/g, "\n")
    .split("\n")
    .forEach((text, i) => {
      if (fence !== undefined) {
        const step = stepFence(text, fence);
        if (step === "inside") return;
        fence = undefined;
        if (step === "close") return;
        current = undefined;
      }
      const itemStart = ITEM_START.exec(text);
      const currentStart = current === undefined ? null : ITEM_START.exec(current.text);
      const opener = fenceOpener(
        text,
        itemStart,
        currentStart ? itemWidth(currentStart[0]).width : undefined,
      );
      if (opener !== undefined) {
        fence = opener;
        if (itemStart !== null) {
          current = preamble ? undefined : { line: i + 1, text };
          if (current) rules.push(current);
        } else if (opener.indent === undefined) {
          current = undefined;
        }
        return;
      }
      const heading = /^#{1,6} (.*)$/.exec(text);
      if (heading) {
        current = undefined;
        preamble = PREAMBLE_SECTIONS.includes(heading[1].trim());
        return;
      }
      if (ITEM_START.test(text) && !THEMATIC_BREAK.test(text)) {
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
    // `dir/index.krs:3:5` shows a position in an example, not a name to keep.
    if (name.length > 3 && !IDENTIFIER_SKIP.has(name) && !/:\d/.test(name)) names.add(name);
  }
  return [...names];
}

export function check(input: Input): string[] {
  const problems: string[] = [];
  const named = new Set<string>();
  if (input.reviewFiles.length === 0)
    problems.push("no REVIEW.md found; the check would pass on nothing");

  for (const file of input.reviewFiles) {
    const rules = parseRules(file.text);
    if (rules.length === 0) {
      problems.push(
        `${file.path}: no rule found (a top-level list item outside ${PREAMBLE_SECTIONS.join(" / ")})`,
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
        } else if (tpl.items === undefined || tpl.items.length === 0) {
          problems.push(
            `${where}: ${id} has no checklist under "## ${CHECKLIST_HEADING}" (${tpl.path}); a rule cites the TPL for its checklist`,
          );
        } else if (!tpl.items.some((item) => !item.guarded)) {
          problems.push(
            `${where}: every checklist item of ${id} is [guard: …], so CI holds it; drop the citation, or the rule if no other TPL backs it`,
          );
        }
      }
    });

    for (const name of identifiers(file.text)) {
      named.add(name);
      if (!nameExists(input, file.path, name)) {
        const line = lines.findIndex((text) => text.includes(`\`${name}`)) + 1;
        problems.push(
          `${file.path}:${line}: \`${name}\` is not a file and occurs in no code or config; rename it in the rule, or add it to EXTERNAL_NAMES if it is a platform API`,
        );
      }
    }
  }
  for (const name of Object.keys(input.externalNames)) {
    if (!named.has(name)) {
      problems.push(`EXTERNAL_NAMES lists \`${name}\`, which no REVIEW.md names; remove the entry`);
    }
  }
  return problems;
}

/**
 * Whether a backticked name still names something: a platform API listed in
 * EXTERNAL_NAMES, a path under the REVIEW.md's directory (so `parser/node-path.ts`
 * in packages/core/REVIEW.md finds `packages/core/src/parser/node-path.ts`), or
 * a name in code or config.
 */
function nameExists(input: Input, from: string, name: string): boolean {
  if (Object.hasOwn(input.externalNames, name)) return true;
  const under = dirname(from);
  return (
    input.pathExists(normalize(name), under === "." ? "" : under) || input.identifierExists(name)
  );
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
 * A plain identifier must be a whole token, so `resolveLocaleTag` is not found
 * inside `resolveLocaleTags` after a rename. A member path (`KrsFile.systems`)
 * is found as written, or when one file holds every segment as a token, since
 * code reaches a member through a variable. The files are read once and searched
 * in memory: one `git grep` per name took seconds for the ~150 names.
 */
export function identifierExistsIn(root: string): (name: string) => boolean {
  const texts: string[] = [];
  for (const path of trackedPaths(root, IDENTIFIER_SEARCH_EXCLUDES)) {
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
  const tokensOf = (text: string) => new Set(text.match(/[A-Za-z_$][\w$]*/g));
  const tokens = tokensOf(corpus);
  let perFile: Set<string>[] | undefined;
  return (name) => {
    if (PLAIN_IDENTIFIER.test(name)) return tokens.has(name);
    if (corpus.includes(name)) return true;
    if (!MEMBER_PATH.test(name) || FILE_EXTENSION.test(name)) return false;
    perFile ??= texts.map(tokensOf);
    const segments = name.split(".");
    return perFile.some((fileTokens) => segments.every((segment) => fileTokens.has(segment)));
  };
}

/** See Input.pathExists. */
export function pathExistsIn(root: string): (path: string, under: string) => boolean {
  // Tracked files only: ci-skip.yml checks out a clean tree, so a file that
  // exists only on this disk (a build output, node_modules) must not pass here.
  const tracked = trackedPaths(root, []);
  const names = (path: string): boolean =>
    tracked.some((file) => file === path || file.startsWith(`${path}/`));
  return (rawPath, under) => {
    const path = rawPath.replace(/\/+$/, "");
    const prefix = under === "" ? "" : `${under}/`;
    return (
      names(path) ||
      names(`${prefix}${path}`) ||
      tracked.some(
        (file) =>
          file.startsWith(prefix) && (file.endsWith(`/${path}`) || file.includes(`/${path}/`)),
      )
    );
  };
}

function trackedPaths(root: string, excludes: readonly string[]): string[] {
  const listed = execFileSync("git", ["ls-files", "-z", "--", ".", ...excludes], {
    cwd: root,
    encoding: "utf8",
  });
  return listed.split("\0").filter((path) => path !== "");
}

function main(): void {
  const root = process.cwd();
  const input: Input = {
    reviewFiles: readReviewFiles(root),
    tpls: readTpls(root),
    identifierExists: identifierExistsIn(root),
    pathExists: pathExistsIn(root),
    externalNames: EXTERNAL_NAMES,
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
