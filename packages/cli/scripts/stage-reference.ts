/**
 * Write the docs `karasu reference` prints into `dist/reference/` (#3015).
 *
 *   tsx scripts/stage-reference.ts   (run by `pnpm run build`)
 *
 * The directory is emptied first, so the tarball carries exactly the topics of
 * `src/reference-topics.ts` and nothing a previous build left (TPL-1681).
 *
 * Each file is its source in `docs/` with only the links changed: a relative
 * link resolves against `docs/`, which an installed CLI does not have (#3103).
 * `scripts/lint/cli-reference-links.ts` checks that the changed links resolve.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { REFERENCE_TOPICS } from "../src/reference-topics.ts";

const CLI_ROOT = resolve(import.meta.dirname, "..");
const REPO_ROOT = resolve(CLI_ROOT, "../..");
export const STAGED_REFERENCE_DIR = join(CLI_ROOT, "dist/reference");

/** Where a link to a file that is not bundled points instead. */
export const REPOSITORY_BLOB_URL = "https://github.com/kompiro/karasu/blob/main/";

/** A markdown link or image target: `](target)` or `](target "title")`, also across a line break. */
const LINK_TARGET = /(\]\(\s*)([^)\s]+)((?:\s+"[^"]*")?\s*\))/g;

/**
 * A code span that holds one link and nothing else, `[a](b.md)`: an example.
 * Only this form counts as code. Pairing backticks without parsing Markdown can
 * take a real link for code, which would then be neither rewritten nor checked;
 * a link in any other code span is read as a link, so the check reports it.
 */
const LINK_EXAMPLE = /(?<![^\s(])`!?\[[^\]`]*\]\([^)`]*\)`(?!\w)/g;

/**
 * A line-by-line scanner for fenced code blocks: returns whether each line it
 * is given opens, sits inside, or closes one. A fence closes only on a line of
 * the opener's character, at least as long, with nothing but whitespace after
 * it (CommonMark), so a `~~~` block may hold a line starting with three
 * backticks and a four-backtick block may hold a three-backtick one.
 */
function fenceScanner(): (line: string) => boolean {
  let open: { char: string; length: number } | null = null;
  return (line) => {
    if (open === null) {
      const opener = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      // A backtick fence's info string may not contain a backtick.
      if (opener && !(opener[1][0] === "`" && line.slice(opener[0].length).includes("`"))) {
        open = { char: opener[1][0], length: opener[1].length };
        return true;
      }
      return false;
    }
    const closer = /^ {0,3}(`+|~+)\s*$/.exec(line);
    if (closer && closer[1][0] === open.char && closer[1].length >= open.length) open = null;
    return true;
  };
}

/**
 * Returns whether an offset of `content` is example text, not a link: in a
 * fenced block, or in a code span that holds only a link.
 */
export function codeAt(content: string): (offset: number) => boolean {
  const inFence = fenceScanner();
  const ranges: Array<[start: number, end: number]> = [];
  let start = 0;
  for (const line of content.split("\n")) {
    if (inFence(line)) ranges.push([start, start + line.length]);
    start += line.length + 1;
  }
  for (const m of content.matchAll(LINK_EXAMPLE)) ranges.push([m.index, m.index + m[0].length]);
  return (offset) => ranges.some(([from, to]) => offset >= from && offset < to);
}

/**
 * `source`'s contents as the bundled copy carries them (#3103).
 *
 * A relative link target (no scheme, not `#…`, not `/…`) is resolved against
 * the source's directory. When it names a bundled source, it points at that
 * sibling (unchanged when it already reads that way, as `./syntax.md`
 * does from `docs/spec/`); otherwise it points at the file on GitHub. A link
 * written as an example (`codeAt`) is left alone.
 */
export function bundledContent(source: string, content: string): string {
  const sourceDir = posix.dirname(source);
  const bundledNames = new Map(REFERENCE_TOPICS.map((t) => [t.source, `${t.topic}.md`]));
  const isCode = codeAt(content);
  return content.replace(
    LINK_TARGET,
    (whole, open: string, target: string, close: string, offset: number) => {
      if (
        isCode(offset) ||
        /^[a-z][a-z0-9+.-]*:/i.test(target) ||
        target.startsWith("#") ||
        target.startsWith("/")
      ) {
        return whole;
      }
      const hash = target.indexOf("#");
      const path = hash === -1 ? target : target.slice(0, hash);
      const anchor = hash === -1 ? "" : target.slice(hash);
      const repoPath = posix.normalize(posix.join(sourceDir, path));
      // Outside the repository: there is nothing to point at.
      if (repoPath.startsWith("..")) return whole;
      const sibling = bundledNames.get(repoPath);
      if (sibling !== undefined) {
        if (posix.normalize(path) === sibling) return whole;
        return `${open}${sibling}${anchor}${close}`;
      }
      return `${open}${REPOSITORY_BLOB_URL}${repoPath}${anchor}${close}`;
    },
  );
}

/** Replace `outDir` with every topic, built from the docs under `repoRoot`. */
export function stageReference(repoRoot: string, outDir: string): void {
  const files = REFERENCE_TOPICS.map(({ topic, source }) => ({
    name: `${topic}.md`,
    content: bundledContent(source, readFileSync(resolve(repoRoot, source), "utf8")),
  }));
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const { name, content } of files) writeFileSync(join(outDir, name), content);
}

// Only run when invoked directly (not when imported by tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  stageReference(REPO_ROOT, STAGED_REFERENCE_DIR);
  process.stdout.write(`Staged the reference docs into ${STAGED_REFERENCE_DIR}\n`);
}
