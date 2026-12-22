// Shared by the scans in this directory that read the repo's source as a
// syntax tree (@babel/parser) instead of as text, so an alias, a re-export or
// a line break cannot hide what they look for.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { type ParserPlugin, parse } from "@babel/parser";
import { API } from "typescript/unstable/sync";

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
 * browser runs as JavaScript (see `runsAsJavaScript`).
 */
export const SCRIPT_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|astro)$/;

/**
 * The JavaScript MIME type essences of the HTML standard, plus `module`: a
 * `<script>` of one of these types runs as code.
 */
const JAVASCRIPT_TYPES =
  /^(module|(text|application)\/(x-)?(javascript|ecmascript)|text\/javascript1\.[0-5]|text\/(jscript|livescript))$/i;

/** The value of one attribute in a tag's attribute text, or undefined when absent. */
function attribute(attributes: string, name: string): string | undefined {
  // Preceded by space, so `data-type="x"` is not `type`. Written bare
  // (`<script type>`), its value is the empty string.
  const match = new RegExp(
    `(?:^|\\s)${name}(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?(?=[\\s/]|$)`,
    "i",
  ).exec(attributes);
  return match ? (match[1] ?? match[2] ?? match[3] ?? "").trim() : undefined;
}

/**
 * Whether the browser runs a `<script>` as JavaScript, by the HTML standard's
 * rule: no `type`, an empty one, or a JavaScript type; with no `type`, a
 * `language` attribute names it (`text/<language>`). Parameters after `;` are
 * dropped, as oxlint's Astro loader does, so a block either reader takes is
 * read. Any other type (`application/ld+json`, `text/template`) is data.
 */
function runsAsJavaScript(attributes: string): boolean {
  const type = attribute(attributes, "type");
  const language = attribute(attributes, "language");
  if (type === undefined && (language === undefined || language === "")) return true;
  const value = (type ?? `text/${language as string}`).split(";")[0].trim();
  return value === "" || JAVASCRIPT_TYPES.test(value);
}

/**
 * The code ranges of an `.astro` file: the frontmatter and each `<script>`
 * the browser would run. The `<script>` blocks are looked for after the
 * frontmatter only, as oxlint's Astro loader does: a `<script>` written in a
 * frontmatter string is that string, not a block.
 */
function astroCodeRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  const front = /^---\r?\n([\s\S]*?)\r?\n---\s*(\r?\n|$)/.exec(text);
  let templateStart = 0;
  if (front) {
    const start = text.indexOf("\n") + 1;
    ranges.push([start, start + front[1].length]);
    templateStart = front[0].length;
  }
  const scripts = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;
  scripts.lastIndex = templateStart;
  for (let match = scripts.exec(text); match !== null; match = scripts.exec(text)) {
    if (!runsAsJavaScript(match[1])) continue;
    const start = match.index + match[0].indexOf(">") + 1;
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

const compilerOptionsCache = new Map<string, Record<string, unknown>>();

/**
 * The compiler options a tsconfig sets, read by TypeScript itself: `extends`
 * followed, comments and trailing commas allowed, `paths` with the directory
 * they are relative to (`pathsBasePath`). A config TypeScript reports an error
 * in (a syntax error, an `extends` it cannot read) throws: options read past
 * an error could drop an alias.
 */
function compilerOptions(tsconfig: string): Record<string, unknown> {
  const cached = compilerOptionsCache.get(tsconfig);
  if (cached) return cached;
  const api = new API({ cwd: dirname(tsconfig) });
  try {
    const project = api.updateSnapshot({ openProjects: [tsconfig] }).getProject(tsconfig);
    if (project === undefined) throw new Error(`TypeScript did not open ${tsconfig}`);
    // 18003, "No inputs were found", says only that the config names no file.
    const errors = project.program
      .getConfigFileParsingDiagnostics()
      .filter((d) => d.code !== 18003);
    if (errors.length > 0) {
      const error = new Error(
        `${tsconfig}: ${errors.map((d) => `TS${d.code} ${d.text}`).join("; ")}`,
      );
      // A caller that may pass over a module it cannot follow must not pass
      // over this: the config is broken for every file under it.
      error.name = "TsconfigError";
      throw error;
    }
    const options = project.program.getCompilerOptions() as Record<string, unknown>;
    compilerOptionsCache.set(tsconfig, options);
    return options;
  } finally {
    api.close();
  }
}

/** The tsconfig.json nearest above a file (absolute), as an editor picks it. */
function nearestTsconfig(file: string): string | undefined {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "tsconfig.json"))) return join(dir, "tsconfig.json");
    if (dirname(dir) === dir) return undefined;
  }
}

/**
 * The substitutions of the `paths` entry a specifier matches, by TypeScript's
 * rule: an exact key first, else the `*` pattern with the longest prefix, its
 * `*` replaced by the text it matched. Undefined when no key matches.
 */
function pathsSubstitutions(
  paths: Record<string, string[]>,
  specifier: string,
): string[] | undefined {
  if (Object.hasOwn(paths, specifier) && !specifier.includes("*")) return paths[specifier];
  let best: { key: string; prefix: string; star: string } | undefined;
  for (const key of Object.keys(paths)) {
    const parts = key.split("*");
    if (parts.length !== 2) continue;
    const [prefix, suffix] = parts;
    const fits =
      specifier.length >= prefix.length + suffix.length &&
      specifier.startsWith(prefix) &&
      specifier.endsWith(suffix);
    if (fits && (best === undefined || prefix.length > best.prefix.length)) {
      best = {
        key,
        prefix,
        star: specifier.slice(prefix.length, specifier.length - suffix.length),
      };
    }
  }
  return best && paths[best.key].map((s) => s.replace("*", (best as { star: string }).star));
}

/** Whether a package of that name is installed where Node or TypeScript would look from `file`. */
function installed(file: string, name: string): boolean {
  const types = name.replace(/^@([^/]+)\//, "$1__");
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "node_modules", name))) return true;
    if (existsSync(join(dir, "node_modules", "@types", types))) return true;
    if (dirname(dir) === dir) return false;
  }
}

/** A specifier's target: paths to try, or a package outside the repo's source. */
export type ModuleTarget = { kind: "path"; bases: string[] } | { kind: "package"; name: string };

/**
 * What a module specifier written in `file` names, read the way TypeScript
 * resolves it:
 * - a path: a relative specifier, or one the `paths` of the file's nearest
 *   tsconfig maps (`@/lib/x`); `bases` are the paths to try, in TypeScript's
 *   order, before any extension is added, relative to the repo root (absolute
 *   when `file` is);
 * - a package: an installed one (a workspace package included), a Node
 *   builtin, or a module the host provides (`astro:content`).
 *
 * Anything else throws: a specifier read as "some package" without being one
 * (an alias this reader does not know) would hide the file it names.
 */
export function moduleTarget(file: string, specifier: string): ModuleTarget {
  const bare = specifier.replace(/\?.*$/, "");
  const from = resolve(ROOT, file);
  const style = (path: string) => (isAbsolute(file) ? path : relative(ROOT, path));
  if (bare.startsWith(".")) return { kind: "path", bases: [style(join(dirname(from), bare))] };
  const tsconfig = nearestTsconfig(from);
  const options = tsconfig === undefined ? {} : compilerOptions(tsconfig);
  const paths = options.paths as Record<string, string[]> | undefined;
  const substitutions = paths === undefined ? undefined : pathsSubstitutions(paths, bare);
  if (substitutions !== undefined) {
    const base = options.pathsBasePath as string;
    return { kind: "path", bases: substitutions.map((s) => style(resolve(base, s))) };
  }
  if (isBuiltin(bare)) return { kind: "package", name: bare };
  // A scheme names a module the host or the bundler provides, never a file.
  if (/^[a-z][a-z0-9+.-]*:/i.test(bare)) return { kind: "package", name: bare };
  const name = /^(@[^/]+\/[^/]+|[^@#/][^/]*)/.exec(bare)?.[1];
  if (name !== undefined && installed(from, name)) return { kind: "package", name };
  throw new Error(
    `${file}: ${specifier} is not a relative path, matches no \`paths\` alias of ${
      tsconfig === undefined ? "a tsconfig (none above the file)" : relative(ROOT, tsconfig)
    }, and names no installed package. Teach scripts/ci/source-ast.ts how it resolves.`,
  );
}
