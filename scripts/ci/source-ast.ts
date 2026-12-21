// Shared by the scans in this directory that read the repo's source as a
// syntax tree (@babel/parser) instead of as text, so an alias, a re-export or
// a line break cannot hide what they look for.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type ParserPlugin, parse } from "@babel/parser";

export const ROOT = resolve(import.meta.dirname, "../..");

/** A syntax tree node, read loosely: the scans look at a few fields only. */
export interface Node {
  type: string;
  loc?: { start: { line: number } };
  [key: string]: unknown;
}

/** The files git tracks under `pathspecs`, relative to the repo root. */
export function trackedFiles(pathspecs: string[]): string[] {
  // `-z` prints each path raw: without it core.quotePath quotes a non-ASCII
  // name, which then matches no extension and drops out of the scan.
  return execFileSync("git", ["ls-files", "-z", "--", ...pathspecs], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split("\0")
    .filter((f) => f !== "");
}

/**
 * The extensions `parseFile` reads. An `.astro` file is read as its code: the
 * frontmatter between the leading `---` fences and each `<script>` block the
 * browser runs as JavaScript (no `type`, or a JavaScript one).
 */
export const SCRIPT_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|astro)$/;

/** A `<script>` type the browser runs as JavaScript; no `type` is one too. */
const EXECUTABLE_SCRIPT =
  /^(module|text\/javascript|application\/javascript|text\/ecmascript|application\/ecmascript)$/i;

/**
 * The code ranges of an `.astro` file: the frontmatter and each `<script>`
 * the browser would run (no `type`, or a JavaScript one). A `<script>` of
 * another type (`application/ld+json`, `text/template`) is data, not code.
 */
function astroCodeRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  const front = /^---\r?\n([\s\S]*?)\r?\n---\s*(\r?\n|$)/.exec(text);
  if (front) {
    const start = text.indexOf("\n") + 1;
    ranges.push([start, start + front[1].length]);
  }
  for (const match of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const type = /\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[1]);
    const value = type ? (type[1] ?? type[2] ?? type[3]).trim() : undefined;
    if (value !== undefined && !EXECUTABLE_SCRIPT.test(value)) continue;
    const start = (match.index ?? 0) + match[0].indexOf(">") + 1;
    ranges.push([start, start + match[2].length]);
  }
  return ranges;
}

const blankText = (text: string) => text.replace(/[^\n]/g, " ");

/**
 * The code blocks of an `.astro` file, each as text the length of the whole
 * file with everything outside the block blanked, so a line number in the
 * block is the line in the file.
 */
function astroBlocks(text: string): string[] {
  return astroCodeRanges(text).map(
    ([from, to]) =>
      blankText(text.slice(0, from)) + text.slice(from, to) + blankText(text.slice(to)),
  );
}

/**
 * The template of an `.astro` file: the file with its code blocks blanked, so
 * a markup scan reads only what `parseFile` does not, at the same lines.
 */
export function astroTemplate(text: string): string {
  let out = text;
  for (const [from, to] of astroCodeRanges(text)) {
    out = out.slice(0, from) + blankText(out.slice(from, to)) + out.slice(to);
  }
  return out;
}

/** A test file by name: vitest's and Playwright's naming. */
export const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;

const parsed = new Map<string, { program: Node; comments: Node[] }>();

/**
 * The syntax tree of a file (path relative to the repo root, or absolute). A file
 * that does not parse throws with its path: a scan that skipped it would read
 * as a clean result.
 */
export function parseFile(file: string): { program: Node; comments: Node[] } {
  const cached = parsed.get(file);
  if (cached) return cached;
  // What TypeScript and esbuild also accept: decorators and `accessor` fields.
  // Without these a valid file would read as unparsable.
  const plugins: ParserPlugin[] = ["decorators", "decoratorAutoAccessors"];
  if (/\.[cm]?tsx?$/.test(file)) plugins.push("typescript");
  if (!/\.[cm]?ts$/.test(file)) plugins.push("jsx");
  if (/\.astro$/.test(file)) plugins.push("typescript");
  let result: { program: Node; comments: Node[] };
  try {
    const text = readFileSync(resolve(ROOT, file), "utf8");
    const sources = /\.astro$/.test(file) ? astroBlocks(text) : [text];
    const asts = sources.map((source) =>
      parse(source, {
        // A CommonJS file may `return` at its top level (Node wraps it in a function).
        sourceType: /\.cjs$/.test(file) ? "script" : "module",
        allowReturnOutsideFunction: /\.cjs$/.test(file),
        plugins,
      }),
    );
    // One program over the blocks (one block for every file but `.astro`).
    // Each block is as long as the file, so offsets stay the file's.
    result = {
      program: {
        type: "Program",
        start: 0,
        end: text.length,
        body: asts.flatMap((ast) => ast.program.body),
      } as unknown as Node,
      comments: asts.flatMap((ast) => ast.comments ?? []) as unknown as Node[],
    };
  } catch (error) {
    throw new Error(`${file} does not parse: ${(error as Error).message}`, { cause: error });
  }
  parsed.set(file, result);
  return result;
}

/** Visit every node under `node`, each with its parent. */
export function walk(node: unknown, visit: (node: Node, parent: Node | null) => void): void {
  const go = (current: unknown, parent: Node | null) => {
    if (Array.isArray(current)) {
      for (const child of current) go(child, parent);
      return;
    }
    if (current === null || typeof current !== "object") return;
    const n = current as Node;
    if (typeof n.type !== "string") return;
    visit(n, parent);
    for (const [key, child] of Object.entries(n)) {
      if (key === "loc" || key === "leadingComments" || key === "trailingComments") continue;
      if (key === "innerComments" || key === "extra") continue;
      if (child !== null && typeof child === "object") go(child, n);
    }
  };
  go(node, null);
}

/**
 * The string a node spells: a string literal, or a template literal with no
 * `${}`. Anything else is undefined.
 */
export function literalString(node: unknown): string | undefined {
  let n = node as Node | null | undefined;
  // A cast or `satisfies` around a literal does not change its text.
  while (
    n &&
    (n.type === "TSAsExpression" ||
      n.type === "TSSatisfiesExpression" ||
      n.type === "TSTypeAssertion" ||
      n.type === "TSNonNullExpression" ||
      n.type === "ParenthesizedExpression")
  ) {
    n = n.expression as Node;
  }
  if (!n) return undefined;
  if (n.type === "StringLiteral") return n.value as string;
  if (n.type === "TemplateLiteral" && (n.expressions as unknown[]).length === 0) {
    return ((n.quasis as Node[])[0].value as { cooked: string }).cooked;
  }
  return undefined;
}

export const lineOf = (node: Node): number => node.loc?.start.line ?? 0;
