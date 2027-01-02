/**
 * The third-party packages inside a bundle, and the packages a notices file
 * names (#4014, TPL-3137). The pack tests of the `.vsix`
 * (`packages/vscode/pack/vsix-notices.test.ts`) and of the CLI tarball
 * (`packages/cli/pack/serve-from-tarball.test.ts`) compare the two for every
 * bundle they ship, so the set they check is read from the bundles themselves
 * rather than kept by hand: a dependency that enters a bundle later is checked
 * without anyone adding its name.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "@babel/parser";
import { bundledWorkspaceDirs } from "./generate-third-party-notices.ts";

/** A package as `## <name>@<version>` names it in `THIRD_PARTY_NOTICES.md`. */
export interface PackageId {
  name: string;
  version: string;
}

export function formatPackage({ name, version }: PackageId): string {
  return `${name}@${version}`;
}

/**
 * The directory of the package `modulePath` belongs to: the path up to the
 * last `node_modules/<name>` (or `node_modules/@scope/name`), or `null` for a
 * module outside `node_modules` (the workspace's own sources). A leading NUL
 * and a `?query`, which bundlers put on virtual module ids, are dropped.
 */
export function packageDirOf(modulePath: string): string | null {
  const path = modulePath.replace(/^\0/, "").replace(/\?.*$/, "").replaceAll("\\", "/");
  const match = /^((?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/@.][^/]*)(?:\/|$)/.exec(path);
  if (match === null) {
    return null;
  }
  // `/node_modules/.pnpm/<id>/node_modules/<name>` matches at the inner
  // `node_modules`, since the pattern is greedy and `.pnpm` starts with a dot.
  return match[1] ?? null;
}

/**
 * The module paths in an unminified esbuild bundle. esbuild opens each
 * module's code with a `// <path>` line at column 0: the path as it is, spaces
 * included and nothing escaped, relative to the directory the build ran in
 * (`baseDir`), whatever the module's type (`.js`, `.json`, …). So the rest of
 * such a comment is the path, and it counts when it resolves from `baseDir`
 * to an existing file, wherever that is (`../../node_modules/…` leaves
 * `baseDir`). The comments come from a parse of the bundle, so a line that
 * only looks like one, inside a template literal or a block comment, is not
 * read; a bundle that does not parse throws. A comment that resolves to no
 * file (a license banner, a word) is not a module, and one that names a
 * package's file which is not there throws. A minified bundle has none, so
 * the caller must check that the entry's own comment is among them before
 * trusting the set.
 */
export function esbuildModulePaths(code: string, baseDir: string): string[] {
  const paths = new Set<string>();
  // A CommonJS bundle may `return` at the top level; an ESM one may not.
  const { comments } = parse(code, {
    sourceType: "unambiguous",
    allowReturnOutsideFunction: true,
    // Syntax esbuild prints unchanged without a `--target`, which Babel reads
    // only when asked.
    plugins: [
      "decorators",
      "decoratorAutoAccessors",
      "deferredImportEvaluation",
      "sourcePhaseImports",
    ],
  });
  for (const comment of comments ?? []) {
    if (
      comment.type !== "CommentLine" ||
      comment.loc?.start.column !== 0 ||
      !comment.value.startsWith(" ")
    ) {
      continue;
    }
    const path = comment.value.slice(1);
    if (path !== "" && isFile(resolve(baseDir, path))) {
      paths.add(path);
    } else if (packageDirOf(path) !== null) {
      // It names a package's file that is not there: the bundle was built
      // somewhere else, or the path was read wrong. Either way the set
      // would miss that package.
      throw new Error(
        `The bundle's module comment "//${comment.value}" names no file under ${baseDir}.`,
      );
    }
  }
  return [...paths];
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** A file a JavaScript runtime loads: what a bundle check must account for. */
export const SCRIPT_FILE = /\.[cm]?js$/;

/** Read `name` and `version` from the package at `dir`; throws when it has neither. */
function readPackageId(dir: string): PackageId {
  const manifestPath = join(dir, "package.json");
  if (!existsSync(manifestPath)) {
    throw new Error(`${dir} looks like a package directory, but has no package.json.`);
  }
  const { name, version } = JSON.parse(readFileSync(manifestPath, "utf8")) as Partial<PackageId>;
  if (typeof name !== "string" || typeof version !== "string") {
    throw new Error(`${manifestPath} has no name or no version.`);
  }
  return { name, version };
}

/**
 * The third-party packages the given module paths belong to, keyed by
 * `name@version`. Relative paths resolve against `baseDir`. Workspace
 * packages are linked into `node_modules` under `@karasu-tools/`; they ship
 * under the repo's own LICENSE, so they are left out like the generator does.
 */
export function packagesOfModules(modulePaths: readonly string[], baseDir: string): PackageId[] {
  const byId = new Map<string, PackageId>();
  for (const modulePath of modulePaths) {
    const dir = packageDirOf(modulePath);
    if (dir === null) {
      continue;
    }
    const pkg = readPackageId(resolve(baseDir, dir));
    if (pkg.name.startsWith("@karasu-tools/")) {
      continue;
    }
    byId.set(formatPackage(pkg), pkg);
  }
  return [...byId.values()].sort((a, b) => formatPackage(a).localeCompare(formatPackage(b)));
}

const NOTICES_TITLE = "# Third-Party Notices";

const NOTICE_HEADING = /^## ((?:@[^/\s]+\/)?[^@\s]+)@(\S+)$/;
const UPSTREAM_NOTICES_LINE = /^Third-party notices of `[^`]+` itself:$/;

/**
 * The packages a generated `THIRD_PARTY_NOTICES.md` lists, read in the
 * layout `renderNotices` writes: an entry is `## <name>@<version>`, a blank
 * line and `License: <SPDX>`, and its license text (and its own upstream
 * notices) follow in ``` fences. License texts are pasted in unescaped, so a
 * fence holds whatever they say, `## ` headings and fences included. A
 * heading counts only outside a fence; inside one, a ``` line closes it only
 * where the generator's closing fence can stand: followed by a blank line and
 * then the end, the next entry, or an upstream-notices line. Within that, the
 * format is ambiguous: a license text that has a ``` line, a blank line and a
 * whole entry frame after it would be read as an entry. Throws when the file
 * does not open with the generator's title, so a renamed or hand-written file
 * fails here instead of reading as "lists nothing".
 */
export function noticedPackages(markdown: string): PackageId[] {
  if (!markdown.startsWith(`${NOTICES_TITLE}\n`)) {
    throw new Error(`The notices do not start with "${NOTICES_TITLE}".`);
  }
  const lines = markdown.split("\n");
  const isEntry = (i: number): boolean =>
    NOTICE_HEADING.test(lines[i] ?? "") &&
    lines[i + 1] === "" &&
    (lines[i + 2]?.startsWith("License: ") ?? false);
  const closesFence = (i: number): boolean =>
    lines[i] === "```" &&
    lines[i + 1] === "" &&
    (lines.slice(i + 2).every((rest) => rest === "") ||
      isEntry(i + 2) ||
      UPSTREAM_NOTICES_LINE.test(lines[i + 2] ?? ""));
  const packages: PackageId[] = [];
  let inFence = false;
  lines.forEach((line, i) => {
    if (inFence) {
      inFence = !closesFence(i);
      return;
    }
    if (line === "```") {
      inFence = true;
      return;
    }
    const match = NOTICE_HEADING.exec(line);
    if (match !== null && isEntry(i)) {
      packages.push({ name: match[1] as string, version: match[2] as string });
    }
  });
  if (inFence) {
    throw new Error("The notices end inside a code fence.");
  }
  return packages;
}

/** A script chunk of a Vite build, with the modules that put code into it. */
export interface BuiltChunk {
  fileName: string;
  code: string;
  /**
   * Ids of the modules whose code the chunk carries (tree-shaken ones left
   * out); of the stylesheets it imports, whose code Vite moves into a CSS
   * asset and reports here with no rendered length; and the `package.json` of
   * each package those stylesheets reach by `@import`, `@reference`,
   * `@plugin` or `@config` (`cssImportedPackages`).
   */
  modules: string[];
}

/** The part of PostCSS that `cssImportedPackages` uses: its parser and the at-rules it finds. */
interface CssParser {
  parse(
    css: string,
    options: { from: string },
  ): { walkAtRules(callback: (rule: { name: string; params: string }) => void): void };
}

/**
 * Resolves `spec` as imported from the file `importer`: an absolute path,
 * maybe with a query, or undefined.
 */
type Resolve = (spec: string, importer: string) => Promise<string | undefined>;

/** What `cssImportedPackages` reads a stylesheet with. */
export interface CssReaders {
  /**
   * Whether Vite processes a module id as a stylesheet: its own
   * `isCSSRequest`, so every type it takes (`.pcss`, `.scss`, …) counts.
   */
  isStylesheet: (id: string) => boolean;
  /** PostCSS, as the package's Vite carries it (Vite depends on it). */
  parser: CssParser;
  /**
   * `@import` and `@reference`, resolved as `@tailwindcss/vite` and Vite's
   * own CSS plugin resolve them: Vite's resolver with the build's `resolve`
   * options (its aliases) and `extensions: [".css"]`, `mainFields: ["style"]`,
   * `conditions: ["style", "development|production"]`, `tryIndex: false`,
   * `preferRelative: true`.
   */
  resolveCss: Resolve;
  /**
   * `@plugin` and `@config`, resolved as `@tailwindcss/vite` resolves them:
   * Vite's resolver with the build's `resolve` options.
   */
  resolveJs: Resolve;
}

/** The parts of Vite's resolved config that `cssReadersFrom` uses. */
interface ResolvedConfig {
  resolve: Record<string, unknown>;
  createResolver(
    options: Record<string, unknown>,
  ): (
    id: string,
    importer?: string,
    aliasOnly?: boolean,
    ssr?: boolean,
  ) => Promise<string | undefined>;
}

/**
 * The readers for the stylesheets of the Vite build `configFile` (or none,
 * `false`) of the package at `packageRoot`, from the same resolved config, so
 * a spec resolves to what that build loads: aliases (`@/`), a bare sibling
 * (`@import "tokens.css"`), an extensionless path, `exports` conditions and
 * patterns. Vite and PostCSS are loaded from the package.
 */
export async function cssReadersFrom(
  packageRoot: string,
  configFile: string | false,
): Promise<CssReaders> {
  const vitePath = createRequire(join(packageRoot, "package.json")).resolve("vite");
  const vite = (await import(pathToFileURL(vitePath).href)) as {
    isCSSRequest(id: string): boolean;
    resolveConfig(
      config: Record<string, unknown>,
      command: string,
      mode: string,
    ): Promise<ResolvedConfig>;
  };
  const config = await vite.resolveConfig(
    {
      root: packageRoot,
      configFile: configFile === false ? false : join(packageRoot, configFile),
      logLevel: "silent",
    },
    "build",
    "production",
  );
  // The options `@tailwindcss/vite` passes for CSS (`dist/index.mjs`); Vite's
  // CSS plugin uses the same ones without `...config.resolve`
  // (`createCSSResolvers` in vite/dist/node/chunks/node.js).
  const css = config.createResolver({
    ...config.resolve,
    extensions: [".css"],
    mainFields: ["style"],
    conditions: ["style", "development|production"],
    tryIndex: false,
    preferRelative: true,
  });
  const js = config.createResolver(config.resolve);
  return {
    isStylesheet: vite.isCSSRequest,
    parser: createRequire(vitePath)("postcss") as CssParser,
    resolveCss: (spec, importer) => css(spec, importer, false, false),
    resolveJs: (spec, importer) => js(spec, importer, false, false),
  };
}

/**
 * The at-rules that pull code from another file into the build: `@import`
 * inlines a stylesheet; `@plugin` and `@config` (Tailwind) run a module that
 * writes CSS. Tailwind's `@reference` emits nothing, but it is counted like
 * `@import`, which errs on the side of naming a package.
 */
const IMPORTING_AT_RULES = new Set(["import", "reference", "plugin", "config"]);
const MODULE_AT_RULES = new Set(["plugin", "config"]);
/** Sass's own imports, whose resolution (partials, load paths) no reader here follows. */
const SASS_AT_RULES = new Set(["use", "forward"]);

/**
 * The URL an at-rule names: the string or `url()` its parameters open with
 * (`"x"`, `'x'`, `url(x)`, `url("x")`), before any `layer()` or media query.
 * Comments are dropped and CSS escapes decoded first. Throws on any other
 * form, so a spelling this does not know fails instead of being skipped.
 */
function atRuleUrl(params: string): string {
  const text = stripCssComments(params).trim();
  const quoted = /^(["'])((?:\\[\s\S]|(?!\1)[^\\])*)\1/.exec(text);
  if (quoted !== null) {
    return unescapeCss(quoted[2] as string);
  }
  const url =
    /^url\(\s*(?:(["'])((?:\\[\s\S]|(?!\1)[^\\])*)\1|((?:\\[\s\S]|[^"'()\s\\])+))\s*\)/i.exec(text);
  if (url !== null) {
    return unescapeCss((url[2] ?? url[3]) as string);
  }
  throw new Error(`Cannot read the URL of an at-rule with parameters ${params}.`);
}

/** `text` without its `/* … *\/` comments; a comment opener inside a string stays. */
function stripCssComments(text: string): string {
  return text.replace(/(["'])(?:\\[\s\S]|(?!\1)[^\\])*\1|\/\*[\s\S]*?\*\//g, (token) =>
    token.startsWith("/*") ? "" : token,
  );
}

/**
 * Decode CSS escapes: `\` + 1–6 hex digits (and one whitespace after them),
 * `\` + newline (dropped), `\` + any other character (that character).
 */
function unescapeCss(text: string): string {
  return text.replace(
    /\\(?:([0-9a-f]{1,6})[ \t\n\f]?|(\r\n|[\n\r\f])|([\s\S]))/gi,
    (_, hex, newline, char) => {
      if (hex !== undefined) {
        const code = Number.parseInt(hex, 16);
        return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)
          ? "�"
          : String.fromCodePoint(code);
      }
      return newline !== undefined ? "" : (char as string);
    },
  );
}

/** Whether `spec` names a file on another host (`https:`, `data:`, protocol-relative `//`). */
function isRemote(spec: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(spec) || spec.startsWith("//");
}

/**
 * The `package.json` of every package the stylesheet at `cssPath` pulls code
 * from by an `@import`, `@reference`, `@plugin` or `@config`
 * (`@import "tailwindcss"`). The CSS processor inlines that code into the CSS
 * asset without making it a module, so the chunk does not list it. The
 * stylesheet is parsed with PostCSS, so only real at-rules count: a comment or
 * a string that spells one does not. Each URL is resolved with the build's own
 * resolvers (`cssReadersFrom`); a target inside `node_modules` names its
 * package, and an imported stylesheet is read in turn, so a package's
 * stylesheet that imports another package is counted too. A `@plugin` or
 * `@config` module is not read, so the packages it loads are not counted.
 * Remote URLs are skipped. Throws when a URL resolves to nothing, and on
 * Sass's `@use` / `@forward`, which it cannot follow.
 */
export async function cssImportedPackages(
  cssPath: string,
  readers: CssReaders,
  seen = new Set<string>(),
): Promise<string[]> {
  if (seen.has(cssPath)) {
    return [];
  }
  seen.add(cssPath);
  const rules: { name: string; params: string }[] = [];
  readers.parser.parse(readFileSync(cssPath, "utf8"), { from: cssPath }).walkAtRules((rule) => {
    const name = rule.name.toLowerCase();
    if (SASS_AT_RULES.has(name)) {
      throw new Error(`${cssPath}: @${name} is a Sass import, which this check does not follow.`);
    }
    if (IMPORTING_AT_RULES.has(name)) {
      rules.push({ name, params: rule.params });
    }
  });
  const found: string[] = [];
  for (const rule of rules) {
    const spec = atRuleUrl(rule.params);
    if (isRemote(spec)) {
      continue;
    }
    const isModule = MODULE_AT_RULES.has(rule.name);
    const resolved = await (isModule ? readers.resolveJs : readers.resolveCss)(spec, cssPath);
    const target = resolved?.replace(/\?.*$/, "");
    if (target === undefined || !isFile(target)) {
      throw new Error(`${cssPath}: @${rule.name} "${spec}" resolves to no file (${resolved}).`);
    }
    const packageDir = packageDirOf(target);
    if (packageDir !== null) {
      found.push(join(packageDir, "package.json"));
    }
    if (!isModule) {
      found.push(...(await cssImportedPackages(target, readers, seen)));
    }
  }
  return found;
}

/** The parts of Vite's API and of its output that `viteChunksInMemory` reads. */
interface Vite {
  build(config: Record<string, unknown>): Promise<unknown>;
}
interface ViteOutputFile {
  type: "chunk" | "asset";
  fileName: string;
  code?: string;
  modules?: Record<string, { renderedLength: number }>;
}

/**
 * The file of a chunk module whose at-rules the build follows, or `null` when
 * the build does not process it: a script, or a stylesheet imported with `?raw`,
 * whose text is embedded as a string and whose `@import`s pull nothing in. A
 * virtual stylesheet keeps its id, which names no file: reading it throws.
 */
export function stylesheetToRead(
  id: string,
  { isStylesheet }: Pick<CssReaders, "isStylesheet">,
): string | null {
  if (!isStylesheet(id)) return null;
  const query = id.indexOf("?");
  if (query >= 0 && new URLSearchParams(id.slice(query + 1)).has("raw")) return null;
  return id.replace(/^\0/, "").replace(/\?.*$/, "");
}

/** A module id that Vite turns into a worker built apart from the chunk. */
const WORKER_QUERY = /[?&](?:shared)?worker(?:[&=]|$)/;

/**
 * Run the Vite build `configFile` of the package at `packageRoot` again
 * without writing it, and return its script chunks. Vite is resolved from that
 * package. The caller compares each chunk with the shipped file before
 * trusting its modules. Throws when the build has no chunk, and on output
 * whose modules it cannot read: a script emitted as an asset (a
 * `new Worker(new URL(…))` worker, a `?url` import) and a `?worker` import,
 * whose code Vite builds apart and inlines or emits without listing its
 * modules in the chunk.
 *
 * With `inlined`, for a config whose own plugin moves the chunks into the HTML,
 * the output is read before that plugin runs.
 */
export async function viteChunksInMemory(
  packageRoot: string,
  configFile: string,
  { inlined = false }: { inlined?: boolean } = {},
): Promise<BuiltChunk[]> {
  const vitePath = createRequire(join(packageRoot, "package.json")).resolve("vite");
  const vite = (await import(pathToFileURL(vitePath).href)) as Vite;
  // Vitest sets NODE_ENV to `test`, and Vite would build React's development
  // code from it; the package scripts run the build with it unset. They also
  // run it from the package's directory, and rolldown's chunk names depend on
  // the working directory once the build splits into several chunks.
  // `process.chdir` throws in a worker thread, so a test run in Vitest's
  // `threads` pool fails here instead of building from the wrong directory.
  const nodeEnv = process.env.NODE_ENV;
  const cwd = process.cwd();
  delete process.env.NODE_ENV;
  process.chdir(packageRoot);
  let result: unknown;
  let readers: CssReaders;
  const beforeInlining: ViteOutputFile[] = [];
  const keepOutput = {
    name: "keep-output-before-inlining",
    generateBundle: {
      order: "pre",
      handler: (_options: unknown, bundle: Record<string, ViteOutputFile>) => {
        beforeInlining.push(...Object.values(bundle));
      },
    },
  };
  try {
    result = await vite.build({
      root: packageRoot,
      configFile: join(packageRoot, configFile),
      logLevel: "silent",
      build: { write: false },
      plugins: inlined ? [keepOutput] : [],
    });
    readers = await cssReadersFrom(packageRoot, configFile);
  } finally {
    process.chdir(cwd);
    if (nodeEnv !== undefined) process.env.NODE_ENV = nodeEnv;
  }
  const outputs = (Array.isArray(result) ? result : [result]) as { output?: ViteOutputFile[] }[];
  const files = inlined ? beforeInlining : outputs.flatMap((output) => output.output ?? []);
  const scriptAssets = files.filter(
    (file) => file.type === "asset" && SCRIPT_FILE.test(file.fileName),
  );
  if (scriptAssets.length > 0) {
    throw new Error(
      `Building ${configFile} emitted scripts as assets, whose modules are unknown: ${scriptAssets.map((file) => file.fileName).join(", ")}.`,
    );
  }
  const chunks: BuiltChunk[] = [];
  for (const file of files) {
    if (file.type !== "chunk") {
      continue;
    }
    if (file.code === undefined || file.modules === undefined) {
      throw new Error(`Vite's chunk ${file.fileName} has no code or no modules.`);
    }
    const workers = Object.keys(file.modules).filter((id) => WORKER_QUERY.test(id));
    if (workers.length > 0) {
      throw new Error(
        `${file.fileName} imports workers, whose modules the chunk does not list: ${workers.join(", ")}.`,
      );
    }
    const modules = Object.entries(file.modules)
      .filter(([id, module]) => module.renderedLength > 0 || readers.isStylesheet(id))
      .map(([id]) => id);
    const cssPackages: string[] = [];
    for (const id of modules) {
      const path = stylesheetToRead(id, readers);
      if (path !== null) cssPackages.push(...(await cssImportedPackages(path, readers)));
    }
    chunks.push({
      fileName: file.fileName,
      code: file.code,
      modules: [...modules, ...cssPackages],
    });
  }
  if (chunks.length === 0) {
    throw new Error(`Building ${configFile} in memory gave no script chunk.`);
  }
  return chunks;
}

type Manifest = Partial<
  Record<
    "dependencies" | "devDependencies" | "peerDependencies" | "optionalDependencies",
    Record<string, string>
  >
>;

const readManifest = (dir: string): Manifest =>
  JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;

/**
 * The workspace root's dependencies that no workspace package bundled into
 * `packageDir`'s artifact declares: they have no way into its notices. The
 * private root shares the name `karasu` with the CLI, and a filter by name
 * once pulled them in (#3137).
 */
export function rootOnlyDependencies(packageDir: string, repoRoot: string): string[] {
  const declared = new Set(
    bundledWorkspaceDirs(packageDir).flatMap((dir) => {
      const manifest = readManifest(dir);
      return Object.keys({
        ...manifest.dependencies,
        ...manifest.devDependencies,
        ...manifest.peerDependencies,
        ...manifest.optionalDependencies,
      });
    }),
  );
  return Object.keys(readManifest(repoRoot).dependencies ?? {}).filter(
    (name) => !declared.has(name),
  );
}
