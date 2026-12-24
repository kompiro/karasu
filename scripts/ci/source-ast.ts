// Shared by the scans in this directory that read the repo's source as a
// syntax tree (@babel/parser) instead of as text, so an alias, a re-export or
// a line break cannot hide what they look for. Each format is read by its own
// tool where one is installed: an `.astro` file by Astro's compiler, a
// tsconfig by TypeScript.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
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
 * frontmatter and each `<script>` block the browser runs as JavaScript, as
 * Astro's own compiler finds them (see `astroCodeRanges`).
 */
export const SCRIPT_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|astro)$/;

/**
 * The JavaScript MIME type essences of the HTML standard, plus `module`: a
 * `<script>` of one of these types runs as code.
 */
const JAVASCRIPT_TYPES =
  /^(module|(text|application)\/(x-)?(javascript|ecmascript)|text\/javascript1\.[0-5]|text\/(jscript|livescript))$/i;

/**
 * Whether the browser runs a `<script>` as JavaScript, by the HTML standard's
 * rule: no `type`, an empty one, or a JavaScript type; with no `type`, a
 * `language` attribute names it (`text/<language>`). Parameters after `;` are
 * dropped, as oxlint's Astro loader does, so a block either reader takes is
 * read. Any other type (`application/ld+json`, `text/template`) is data.
 * An attribute written bare (`<script type>`) has the empty string as value.
 */
function runsAsJavaScript(attributes: { type?: string; language?: string }): boolean {
  const { type, language } = attributes;
  if (type === undefined && (language === undefined || language.trim() === "")) return true;
  const value = (type ?? `text/${language as string}`).split(";")[0].trim();
  return value === "" || JAVASCRIPT_TYPES.test(value);
}

interface AstroParseResult {
  ast: Node;
  diagnostics: { severity: string; text: string; labels: { line: number; column: number }[] }[];
}

let astroParser: ((text: string) => AstroParseResult) | undefined;

/**
 * Astro's own parser (`@astrojs/compiler-rs`), the one `astro` itself loads:
 * reached through docs-site's `astro`, so the version is the one the site
 * builds with and no dependency is added. Its offsets are UTF-16, as
 * JavaScript's string offsets are.
 */
function parseAstro(text: string): AstroParseResult {
  if (astroParser === undefined) {
    const fromSite = createRequire(join(ROOT, "packages/docs-site/package.json"));
    const fromAstro = createRequire(fromSite.resolve("astro/package.json"));
    astroParser = (fromAstro("@astrojs/compiler-rs") as { parse: typeof astroParser }).parse;
  }
  return (astroParser as (text: string) => AstroParseResult)(text);
}

/** Where a code block of an `.astro` file lies, and whether it is the frontmatter. */
interface AstroBlock {
  from: number;
  to: number;
  frontmatter: boolean;
}

/** The value an attribute of a `<script>` sets, or undefined when it has none. */
function scriptAttributes(opening: Node): { type?: string; language?: string } {
  const out: { type?: string; language?: string } = {};
  for (const attribute of opening.attributes as Node[]) {
    if (attribute.type !== "JSXAttribute") {
      // A spread (`{...props}`) may set the type; nothing here can tell which.
      throw new Error(`a <script> with a ${attribute.type}, whose type cannot be read`);
    }
    const raw = (attribute.name as Node).name;
    // A namespaced name (`is:inline`, `define:vars`) is Astro's, never `type`.
    if (typeof raw !== "string") continue;
    const name = raw.toLowerCase();
    if (name !== "type" && name !== "language") continue;
    const value = attribute.value as Node | null;
    if (value === null) out[name] = "";
    else if (typeof value.value === "string") out[name] = value.value;
    else throw new Error(`a <script> whose ${name} is ${value.type}, not a fixed string`);
  }
  return out;
}

/**
 * The code ranges of an `.astro` file, read by Astro's compiler: the
 * frontmatter between its fences, and the content of each `<script>` element
 * of the template that the browser would run (`runsAsJavaScript`), in markup
 * or inside an expression. A `<script>` in a string of the frontmatter or in
 * an HTML comment is not an element; a self-closing one has no content. A
 * file the compiler reports an error in throws, and so does a shape this does
 * not know: a range read wrong would be a silent pass.
 */
function astroCodeRanges(text: string): AstroBlock[] {
  const { ast, diagnostics } = parseAstro(text);
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length > 0) {
    throw new Error(
      errors
        .map((d) => `${d.labels[0]?.line ?? "?"}:${d.labels[0]?.column ?? "?"} ${d.text}`)
        .join("; "),
    );
  }
  const blocks: AstroBlock[] = [];
  const frontmatter = ast.frontmatter as Node;
  const [fmStart, fmEnd] = [frontmatter.start as number, frontmatter.end as number];
  if (fmEnd > fmStart) {
    const open = text.indexOf("---", fmStart);
    if (open === -1 || open + 3 > fmEnd - 3 || text.slice(fmEnd - 3, fmEnd) !== "---") {
      throw new Error(`a frontmatter at ${fmStart}..${fmEnd} without two \`---\` fences`);
    }
    blocks.push({ from: open + 3, to: fmEnd - 3, frontmatter: true });
  }
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node === null || typeof node !== "object") return;
    const n = node as Node;
    const opening = n.openingElement as Node | undefined;
    const name = (opening?.name as Node | undefined)?.name;
    if (n.type === "JSXElement" && typeof name === "string" && name.toLowerCase() === "script") {
      const closing = n.closingElement as Node | null;
      const runs = runsAsJavaScript(scriptAttributes(opening as Node));
      if (closing === null) {
        if (!opening?.selfClosing) throw new Error(`a <script> at ${n.start as number} not closed`);
      } else {
        const from = (opening as Node).end as number;
        const to = closing.start as number;
        if (
          text[from - 1] !== ">" ||
          !/^<\/script\s*>$/i.test(text.slice(to, closing.end as number))
        ) {
          throw new Error(
            `a <script> at ${n.start as number} whose tags are not where the compiler says`,
          );
        }
        if (runs) blocks.push({ from, to, frontmatter: false });
      }
      return;
    }
    for (const [key, child] of Object.entries(n)) {
      // The frontmatter's code is the frontmatter block; an Astro script's
      // program is read from its element's range.
      if (key === "frontmatter" || (n.type === "AstroScript" && key === "program")) continue;
      if (child !== null && typeof child === "object") visit(child);
    }
  };
  visit(ast.body);
  blocks.sort((a, b) => a.from - b.from);
  for (let i = 1; i < blocks.length; i++) {
    if (blocks[i].from < blocks[i - 1].to) throw new Error("two code blocks overlap");
  }
  return blocks;
}

const blankText = (text: string) => text.replace(/[^\n]/g, " ");

/**
 * The code blocks of an `.astro` file, each as text the length of the whole
 * file with everything outside the block blanked, so a line number in the
 * block is the line in the file.
 */
function astroBlocks(text: string): { source: string; frontmatter: boolean }[] {
  return astroCodeRanges(text).map(({ from, to, frontmatter }) => ({
    source: blankText(text.slice(0, from)) + text.slice(from, to) + blankText(text.slice(to)),
    frontmatter,
  }));
}

/**
 * The template of an `.astro` file: the file with its code blocks blanked, so
 * a markup scan reads only what `parseFile` does not, at the same lines.
 */
export function astroTemplate(text: string): string {
  let out = text;
  for (const { from, to } of astroCodeRanges(text)) {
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
    const sources = /\.astro$/.test(file)
      ? astroBlocks(text)
      : [{ source: text, frontmatter: false }];
    const asts = sources.map(({ source, frontmatter }) =>
      parse(source, {
        // A CommonJS file may `return` at its top level (Node wraps it in a
        // function), and so may Astro frontmatter (`return Astro.redirect(…)`).
        sourceType: /\.cjs$/.test(file) ? "script" : "module",
        allowReturnOutsideFunction: /\.cjs$/.test(file) || frontmatter,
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
  // A callback, so a `$&` or `$1` in the specifier is text, not a pattern.
  const star = best?.star ?? "";
  return best && paths[best.key].map((s) => s.replace("*", () => star));
}

/**
 * The extensions a module path may leave out, in any of the scans' readers:
 * TypeScript's, JavaScript's and Astro's.
 */
const MODULE_EXTENSIONS = ["ts", "tsx", "mts", "cts", "d.ts", "js", "jsx", "mjs", "cjs", "astro"];

/** Whether an absolute path names a file as an import would: as is, with an extension, or as a directory's index. */
function namesModule(path: string): boolean {
  const isFile = (p: string) => existsSync(p) && statSync(p).isFile();
  const stem = path.replace(/\.(js|jsx|mjs|cjs|ts|tsx|mts|cts)$/, "");
  return (
    isFile(path) ||
    MODULE_EXTENSIONS.some((e) => isFile(`${stem}.${e}`) || isFile(join(path, `index.${e}`)))
  );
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

/**
 * The path a tsconfig `paths` alias maps a specifier to, absolute, read from
 * the tsconfig nearest above `file`: the first substitution that names a
 * file, as TypeScript picks it, or all of them when none does. Undefined for
 * a relative specifier, or when no alias matches.
 */
export function aliasTargets(file: string, specifier: string): string[] | undefined {
  const bare = specifier.replace(/\?.*$/, "");
  if (bare.startsWith(".")) return undefined;
  const tsconfig = nearestTsconfig(resolve(ROOT, file));
  if (tsconfig === undefined) return undefined;
  const options = compilerOptions(tsconfig);
  const paths = options.paths as Record<string, string[]> | undefined;
  const substitutions = paths === undefined ? undefined : pathsSubstitutions(paths, bare);
  const targets = substitutions?.map((s) => resolve(options.pathsBasePath as string, s));
  const first = targets?.find(namesModule);
  return first === undefined ? targets : [first];
}

/**
 * The files a `#name` specifier maps to in the `imports` of the package.json
 * nearest above `from`, one per condition: which one is read depends on the host.
 */
function subpathImport(from: string, specifier: string): string[] | undefined {
  for (let dir = dirname(from); dirname(dir) !== dir; dir = dirname(dir)) {
    const manifest = join(dir, "package.json");
    if (!existsSync(manifest)) continue;
    const { imports } = JSON.parse(readFileSync(manifest, "utf8")) as {
      imports?: Record<string, string | Record<string, string>>;
    };
    const target = imports?.[specifier];
    if (target === undefined) return undefined;
    const files = typeof target === "string" ? [target] : Object.values(target);
    return files.map((file) => join(dir, file));
  }
  return undefined;
}

/** A specifier's target: paths to try, or a package outside the repo's source. */
export type ModuleTarget = { kind: "path"; bases: string[] } | { kind: "package"; name: string };

/**
 * What a module specifier written in `file` names, read the way TypeScript
 * resolves it:
 * - a path: a relative specifier, or one the `paths` of the file's nearest
 *   tsconfig maps (`@/lib/x`, the first substitution that names a file);
 *   `bases` holds that path, before any extension is added, relative to the repo root (absolute
 *   when `file` is), or a `#name` of the package's own `imports`;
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
  if (bare.startsWith("#")) {
    const targets = subpathImport(from, bare);
    if (targets !== undefined) return { kind: "path", bases: targets.map(style) };
  }
  // An alias wins when one of its substitutions names a file; otherwise
  // TypeScript goes on to packages, so a catch-all (`"*": ["./src/*"]`) does
  // not hide `zod`.
  const aliased = aliasTargets(file, bare);
  if (aliased?.some(namesModule)) return { kind: "path", bases: aliased.map(style) };
  const tsconfig = nearestTsconfig(from);
  if (isBuiltin(bare)) return { kind: "package", name: bare };
  // A scheme names a module the host or the bundler provides, never a file.
  if (/^[a-z][a-z0-9+.-]*:/i.test(bare)) return { kind: "package", name: bare };
  const name = /^(@[^/]+\/[^/]+|[^@#/][^/]*)/.exec(bare)?.[1];
  if (name !== undefined && installed(from, name)) return { kind: "package", name };
  const where =
    tsconfig === undefined
      ? "a tsconfig (none above the file)"
      : isAbsolute(file)
        ? tsconfig
        : relative(ROOT, tsconfig);
  throw new Error(
    aliased === undefined
      ? `${file}: ${specifier} is not a relative path, matches no \`paths\` alias of ${where}, and names no installed package. Teach scripts/ci/source-ast.ts how it resolves.`
      : `${file}: ${specifier} matches a \`paths\` alias of ${where}, but none of its files exists (${aliased.join(", ")}), and it names no installed package.`,
  );
}
