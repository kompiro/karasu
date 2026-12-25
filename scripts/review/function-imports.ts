// What a Cloudflare Pages Function imports, and the checks the review-tier
// guard runs on it (#3799). Used by `tier.test.ts`; kept apart so that test
// holds only the policy and the expected result.
//
// Two readers, each for what it alone can tell:
//
// - esbuild, which wrangler bundles the functions with, resolves each import
//   the bundle keeps, with wrangler's options. The guard does not resolve a
//   path itself, so it checks the file the bundle loads: extension order, a
//   written `.js` naming a `.ts`, a directory's `package.json`, a link's real
//   path. An import the bundle drops (`import type`, an unused binding in a
//   `.ts` file) loads nothing and is not checked.
// - @babel/parser reads the syntax tree, so a specifier computed at run time
//   (`import(name)`, `require("" + x)`) is reported with its line: esbuild
//   leaves such a call alone, so it never reaches the resolver.
//
// `checkImports` reads the modules a function imports directly; `checkReach`
// follows them through the whole bundle, workspace packages included (#3827). It
// checks which installed packages load, not what those packages load in turn.
//
// `require` itself is banned in `functions/**` by lint, so `import()` is the
// only run-time load a function can write. `checkReach` bans it below them.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join, matchesGlob, relative, resolve, sep } from "node:path";
import { type ParserPlugin, parse } from "@babel/parser";
import { build, type Metafile, type OutputFile, type Plugin } from "esbuild";

/**
 * One import a file writes. `specifier` is null when it is computed at run
 * time; `call` is true for `import()` and `require()`.
 */
export interface ImportSite {
  line: number;
  specifier: string | null;
  call: boolean;
  /** Set on an `import()` with a second argument. */
  options?: true;
}

/** The syntax tree of `text`, or the parse error when it does not parse. */
function parseModule(fileName: string, text: string): { program: unknown } | { error: string } {
  // What esbuild also builds: decorators and `accessor` fields. Babel 8 no longer
  // reads `assert` on an import; such a file reports "does not parse".
  const plugins: ParserPlugin[] = ["decorators", "decoratorAutoAccessors"];
  if (/\.[cm]?tsx?$/.test(fileName)) plugins.push("typescript");
  if (!/\.[cm]?ts$/.test(fileName)) plugins.push("jsx");
  try {
    return { program: parse(text, { sourceType: "module", plugins }).program };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

/** The imports in `text`, or the parse error when it does not parse. */
export function readImports(
  fileName: string,
  text: string,
): { imports: ImportSite[] } | { error: string } {
  const module = parseModule(fileName, text);
  return "error" in module ? module : { imports: importSites(module.program) };
}

/**
 * The literal specifiers of the `import()` calls, and of the calls to a name
 * `requireName` matches if given, that esbuild's output still makes.
 */
function callsLeft(outputs: readonly OutputFile[], requireName?: RegExp): Set<string> {
  const left = new Set<string>();
  for (const { path, text } of outputs) {
    // A bundled `.css` has an output of its own.
    if (!path.endsWith(".js") && path !== "<stdout>") continue;
    // Reading a whole bundle is slow, and most hold no such call.
    if (!text.includes("import(") && !(requireName && text.includes("require"))) continue;
    const module = parseModule("output.js", text);
    if ("error" in module) throw new Error(`its bundle does not parse: ${module.error}`);
    for (const { call, specifier } of importSites(module.program, requireName)) {
      if (call && specifier !== null) left.add(specifier);
    }
  }
  return left;
}

function importSites(program: unknown, requireName = /^require$/): ImportSite[] {
  const imports: ImportSite[] = [];
  const add = (node: Node, arg: Node | undefined, call = false) =>
    imports.push({ line: node.loc?.start.line ?? 0, specifier: literal(arg), call });
  walk(program, (node) => {
    switch (node.type) {
      case "ImportDeclaration":
      case "ExportAllDeclaration":
        add(node, node.source);
        break;
      case "ExportNamedDeclaration":
        if (node.source) add(node, node.source);
        break;
      case "ImportExpression":
        add(node, node.source, true);
        if (node.options) (imports.at(-1) as ImportSite).options = true;
        break;
      case "CallExpression":
      case "OptionalCallExpression": {
        // Babel 8 parses `import()` as an ImportExpression (above), so only `require` is a call here.
        const callee = unwrap(node.callee as Node);
        if (callee.type === "Identifier" && requireName.test(callee.name as string)) {
          add(node, (node.arguments as Node[])[0], true);
        }
        break;
      }
      case "TSExternalModuleReference":
        add(node, node.expression);
        break;
      case "TSImportType":
        add(node, node.source);
        break;
    }
  });
  return imports;
}

/** Whether the module declares an enum, whose values esbuild inlines elsewhere. */
function declaresEnum(program: unknown): boolean {
  let found = false;
  walk(program, (node) => {
    if (node.type === "TSEnumDeclaration") found = true;
  });
  return found;
}

/**
 * The lines that name `require` where it can be the global: not a property, a
 * key, a label, another module's export or a name inside a type. A variable of
 * that name counts too.
 */
function requireLines(program: unknown): number[] {
  const names = new Set<Node>();
  const others = new Set<unknown>();
  walk(program, (node) => {
    if (node.type === "Identifier" && node.name === "require") names.add(node);
    if (node.computed === false) others.add(node.property).add(node.key);
    switch (node.type) {
      case "PrivateName":
      case "TSEnumMember":
        others.add(node.id);
        break;
      case "ImportSpecifier":
        others.add(node.imported);
        break;
      case "ExportSpecifier":
        others.add(node.exported);
        break;
      case "LabeledStatement":
      case "BreakStatement":
      case "ContinueStatement":
        others.add(node.label);
        break;
      case "TSTypeAnnotation":
      case "TSTypeAliasDeclaration":
      case "TSInterfaceDeclaration":
      case "TSTypeParameterInstantiation":
        walk(node, (inner) => others.add(inner));
        break;
    }
  });
  const lines = [...names].filter((n) => !others.has(n)).map((n) => n.loc?.start.line ?? 0);
  return [...new Set(lines)];
}

/** What may be imported besides repo files on the boundary. */
export interface ImportPolicy {
  /** Package names, such as `@resvg/resvg-wasm`. */
  packages: ReadonlySet<string>;
  /** Node built-ins, written with the `node:` prefix. */
  builtins: ReadonlySet<string>;
}

/**
 * The files under `dir` (repo paths, POSIX), as wrangler finds the functions:
 * a symbolic link to a file is listed under its own path, a linked directory
 * is walked, and a directory whose name looks like a source (`v1.js/`) is not
 * listed itself.
 */
export function listFiles(root: string, dir: string): string[] {
  return readdirSync(resolve(root, dir), { recursive: true, withFileTypes: true })
    .map((entry) => join(entry.parentPath, entry.name))
    .filter(isFile)
    .map((path) => toRepoPath(root, path));
}

/**
 * Checks each function (repo paths, POSIX) and the modules it imports
 * directly: both must be on the boundary, a package or built-in must be in
 * the policy, and every specifier must be a string that resolves. A symbolic
 * link is judged by the file it points to, since that is what gets bundled.
 * Returns one line per problem, and the repo files the functions import.
 */
export async function checkImports(options: {
  root: string;
  files: readonly string[];
  policy: ImportPolicy;
  onBoundary: (path: string) => boolean;
}): Promise<{ problems: string[]; imported: string[] }> {
  const { root, files, policy, onBoundary } = options;
  const problems: string[] = [];
  const imported = new Set<string>();
  // Real paths on both sides, so a root reached through a link still contains its files.
  const realRoot = realpathSync(root);
  const offBoundary = (path: string) => path.startsWith("../") || !onBoundary(path);
  for (const file of files) {
    const onDisk = resolve(root, file);
    const real = toRepoPath(realRoot, realpathSync(onDisk));
    if (offBoundary(file)) problems.push(`${file}: off the boundary`);
    else if (offBoundary(real)) problems.push(`${file}: links to ${real}, off the boundary`);

    const result = readImports(file, readFileSync(onDisk, "utf-8"));
    if ("error" in result) {
      problems.push(`${file}: does not parse: ${result.error}`);
      continue;
    }
    const lineOf = (specifier: string, call: boolean) => {
      const sites = result.imports.filter((s) => s.specifier === specifier);
      const site = sites.find((s) => s.call === call) ?? sites[0];
      return site ? `${file}:${site.line}` : file;
    };

    let bundle: Bundle;
    try {
      bundle = await bundledImports(realRoot, onDisk);
    } catch (error) {
      problems.push(`${file}: does not build: ${(error as Error).message}`);
      continue;
    }
    // A call the bundle does not resolve stays a run-time `require` /
    // `import()`, such as `require?.(x)` or `(0, require)(x)`; the guard
    // cannot tell what it loads, so it fails, as a computed specifier does.
    // esbuild reports specifiers, not call sites, so this misses such a call
    // beside a bundled one of the same specifier: the lint rule that bans
    // `require` in `functions/**` closes that (`.oxlintrc.json`), and for an
    // `import()` with options `checkReach`, which reads the functions too, does.
    // A plain `import()` in a branch esbuild drops is gone from the output, and passes.
    // One with options stays there even so, and fails.
    const keptCalls = new Set(bundle.imports.filter((b) => b.call).map((b) => b.specifier));
    for (const { line, specifier, call } of result.imports) {
      if (specifier === null) problems.push(`${file}:${line}: computed import specifier`);
      else if (call && !keptCalls.has(specifier) && bundle.callsLeft.has(specifier))
        problems.push(`${file}:${line}: "${specifier}" is loaded at run time, not bundled`);
    }
    // The walk is one level: esbuild reads another module's imports only when
    // the guard did not expect it to, so that module goes unchecked.
    for (const other of bundle.otherImporters)
      problems.push(
        `${file}: esbuild read the imports of ${toRepoPath(realRoot, other)}, unchecked`,
      );

    for (const { specifier, call, target } of bundle.imports) {
      const at = lineOf(specifier, call);
      if (target === "builtin") {
        const name = specifier.startsWith("node:") ? specifier : `node:${specifier}`;
        if (!policy.builtins.has(name))
          problems.push(`${at}: Node built-in "${name}" is not allowed`);
        continue;
      }
      if (!/^[./]/.test(specifier)) {
        const name = packageName(specifier);
        if (!policy.packages.has(name)) {
          problems.push(`${at}: package "${name}" is not allowed`);
          continue;
        }
        if (specifier.split("/").some((part) => part === "." || part === "..")) {
          // `pkg/../../x` can load a repo file when the package has no `exports`.
          problems.push(`${at}: "${specifier}" leaves the package`);
          continue;
        }
      }
      if (target === null) {
        problems.push(`${at}: "${specifier}" does not resolve`);
        continue;
      }
      const path = toRepoPath(realRoot, realpathSync(target));
      // An allowed package is checked by its name. A package name that lands on
      // a repo file (a tsconfig `paths` or `browser` alias) is that file.
      if (!/^[./]/.test(specifier) && (path.startsWith("../") || path.includes("node_modules/")))
        continue;
      imported.add(path);
      if (offBoundary(path)) problems.push(`${at}: ${path} is off the boundary`);
    }
  }
  return { problems, imported: [...imported] };
}

/** Modules the walk accepts off the boundary, and why a change to them needs no security review. */
export interface Stop {
  /** A repo path or glob, POSIX. One a directory: a dead `{a,b}` alternative would go unseen. */
  glob: string;
  reason: string;
}

/**
 * Checks every repo module whose code the functions' bundle holds, however deep:
 * each is on the boundary or matched by a stop, the packages and built-ins it
 * loads are in the policy, and no specifier is computed. A stop accepts a module
 * and does not end the walk, so what that module imports is checked too. A stop
 * that accepts nothing is a problem: it would pass a later module unseen.
 *
 * Only what esbuild keeps after tree shaking counts, so a workspace package's
 * barrel stands for the modules the functions use, not for all it exports.
 * esbuild copies an enum's values into the module that reads them and counts no
 * byte for the enum's own module, so any module of the graph that declares one
 * counts as kept.
 *
 * `workspace` maps a workspace package to its source entry: its `dist/` is that
 * source compiled, and is not built when the guard runs.
 *
 * A computed `import()` counts wherever a kept module writes it, in a function
 * tree shaking dropped too: esbuild does not report where a call went. The lint
 * rule that bans `require` covers `functions/**` only, so here a kept module that
 * names it at all is a problem.
 */
export async function checkReach(options: {
  root: string;
  files: readonly string[];
  policy: ImportPolicy;
  workspace: Readonly<Record<string, string>>;
  onBoundary: (path: string) => boolean;
  stops: readonly Stop[];
}): Promise<{ problems: string[]; reached: string[] }> {
  const { files, policy, workspace, onBoundary, stops } = options;
  const root = realpathSync(options.root);
  /** Who first imported each module, to name in a problem. */
  const importedFrom = new Map<string, string>();
  /** Imports that load no repo file and are not allowed. */
  const refused: { importer: string; specifier: string; problem: string }[] = [];
  /** Marks in the output what the plugin resolved and left outside the bundle. */
  const RESOLVED = "resolved:";
  const RESOLVING = Symbol("resolving");
  const plugin: Plugin = {
    name: "reach",
    setup(b) {
      b.onResolve({ filter: /.*/ }, async (args) => {
        if (args.kind === "entry-point" || args.pluginData === RESOLVING) return undefined;
        const { importer, path: specifier } = args;
        const leave = (problem?: string, sideEffects = true) => {
          if (problem) refused.push({ importer: withoutSuffix(importer), specifier, problem });
          return { path: RESOLVED + specifier, external: true, sideEffects };
        };
        if (isBuiltin(specifier)) {
          const name = specifier.startsWith("node:") ? specifier : `node:${specifier}`;
          return leave(
            policy.builtins.has(name) ? undefined : `Node built-in "${name}" is not allowed`,
          );
        }
        const found = await b.resolve(specifier, {
          kind: args.kind,
          importer,
          resolveDir: args.resolveDir,
          pluginData: RESOLVING,
        });
        if (found.errors.length > 0) return leave(`"${specifier}" does not resolve`);
        if (found.external || found.namespace !== "file") {
          return leave(`"${specifier}" is not a file the bundle loads`);
        }
        // A `browser` map to `false`: esbuild puts an empty module in its place. Any
        // other missing file fails the build when esbuild loads it.
        if (!existsSync(found.path)) return undefined;
        const path = realpathSync(found.path);
        const repoPath = toRepoPath(root, path);
        // A package is the one whose files load, whatever the specifier calls it:
        // `ok/../no` and a tsconfig `paths` alias name another.
        const inPackage = /^(?:.*\/)?node_modules\/(.+)$/.exec(repoPath)?.[1];
        if (inPackage !== undefined) {
          const name = packageName(inPackage);
          return leave(
            policy.packages.has(name) ? undefined : `package "${name}" is not allowed`,
            found.sideEffects,
          );
        }
        if (repoPath.startsWith("../")) return leave(`"${specifier}" leaves the repository`);
        if (!importedFrom.has(path)) importedFrom.set(path, importer);
        // esbuild resolves it again: a path returned here would lose the module's
        // tsconfig (`jsx`, `verbatimModuleSyntax`) and its package's `sideEffects`.
        return undefined;
      });
    },
  };
  let metafile: Metafile;
  let atRunTime: Set<string>;
  try {
    const result = await build({
      ...wranglerOptions(root),
      alias: Object.fromEntries(
        Object.entries(workspace).map(([name, source]) => [name, resolve(root, source)]),
      ),
      entryPoints: files.map((file) => resolve(root, file)),
      // Never written; esbuild wants a directory for more than one entry.
      outdir: resolve(root, "unwritten"),
      metafile: true,
      plugins: [plugin],
    });
    metafile = result.metafile;
    // A call esbuild resolved is bundled or has the mark; `import("x", {})` has neither.
    const left = callsLeft(result.outputFiles);
    atRunTime = new Set([...left].filter((specifier) => !specifier.startsWith(RESOLVED)));
  } catch (error) {
    return { problems: [`does not build: ${(error as Error).message}`], reached: [] };
  }
  const outputs = Object.values(metafile.outputs);
  const withBytes = new Set(
    outputs.flatMap((o) =>
      Object.entries(o.inputs)
        .filter(([, input]) => input.bytesInOutput > 0)
        .map(([path]) => path),
    ),
  );
  /** What the bundle still loads from outside: tree shaking drops an unused package. */
  const loaded = new Set(outputs.flatMap((o) => o.imports.map((i) => i.path)));

  const problems: string[] = [];
  const reached: string[] = [];
  const entries = new Set(files.map((file) => realpathSync(resolve(root, file))));
  const accepted = new Set<Stop>();
  /** The calls that may be the one left to run time, by specifier. */
  const suspects = new Map<string, { problem: string; hasOptions: boolean }[]>();
  for (const input of Object.keys(metafile.inputs)) {
    if (input.startsWith("(disabled):")) continue;
    const path = withoutSuffix(resolve(root, input));
    const file = toRepoPath(root, path);
    const isCode = /\.[cm]?[jt]sx?$/.test(file);
    const text = readFileSync(path, "utf-8");
    const module = isCode ? parseModule(file, text) : null;
    const program = module !== null && "program" in module ? module.program : null;
    // A module that does not parse may still be an enum's.
    const hasEnum = program === null ? isCode && /\benum\b/.test(text) : declaresEnum(program);
    // Such as a `.css`, whose imports only esbuild reads. It can add no byte to the script.
    const unreadable = !isCode && !file.endsWith(".json");
    if (!withBytes.has(input) && !hasEnum && !unreadable) continue;
    reached.push(file);
    if (unreadable) problems.push(`${file}: neither a script nor JSON, so its imports are unread`);
    if (module !== null && "error" in module) {
      problems.push(`${file}: does not parse: ${module.error}`);
    }
    const imports = program === null ? [] : importSites(program);
    const requires = program === null ? [] : requireLines(program);
    for (const { line, specifier, call, options: hasOptions = false } of imports) {
      if (specifier === null) problems.push(`${file}:${line}: computed import specifier`);
      else if (call && atRunTime.has(specifier) && !requires.includes(line)) {
        const problem = `${file}:${line}: "${specifier}" is loaded at run time, not bundled`;
        suspects.set(specifier, [...(suspects.get(specifier) ?? []), { problem, hasOptions }]);
      }
    }
    for (const line of requires) {
      problems.push(`${file}:${line}: names \`require\`, which can load a module at run time`);
    }
    for (const { importer, specifier, problem } of refused) {
      if (importer !== path || !loaded.has(RESOLVED + specifier)) continue;
      const line = imports.find((i) => i.specifier === specifier)?.line;
      problems.push(`${file}${line === undefined ? "" : `:${line}`}: ${problem}`);
    }
    if (entries.has(path) || onBoundary(file)) continue;
    const by = stops.filter((stop) => matchesGlob(file, stop.glob));
    for (const stop of by) accepted.add(stop);
    if (by.length === 0) {
      const from = importedFrom.get(path);
      problems.push(
        `${file}: off the boundary, imported by ${from ? toRepoPath(root, from) : "a function"}`,
      );
    }
  }
  // The output does not say which module wrote a call. Its options are what keep
  // esbuild from bundling one, so a plain call of the same specifier is not named; a
  // bundled one with import attributes can be.
  for (const specifier of atRunTime) {
    const sites = suspects.get(specifier) ?? [];
    const withOptions = sites.filter((site) => site.hasOptions);
    problems.push(...(withOptions.length > 0 ? withOptions : sites).map((site) => site.problem));
    if (sites.length === 0) problems.push(`"${specifier}" is loaded at run time, not bundled`);
  }
  for (const stop of stops) {
    if (!accepted.has(stop)) problems.push(`stop "${stop.glob}" accepts no module`);
  }
  return { problems, reached };
}

/**
 * One import the bundle keeps, resolved by esbuild: the file it loads,
 * `builtin`, or null when it does not resolve.
 */
interface BundledImport {
  specifier: string;
  /** Kept as `require()` or `import()`, not as a declaration. */
  call: boolean;
  target: string | "builtin" | null;
}

/** What esbuild read in one function. */
interface Bundle {
  imports: BundledImport[];
  /** Modules other than the entry whose imports esbuild asked to resolve. */
  otherImporters: Set<string>;
  /** The specifiers of the `import()` and `require()` calls in the output. */
  callsLeft: Set<string>;
}

// What wrangler passes esbuild that decides which file an import loads
// (workers-sdk `packages/wrangler/src/deployment-bundle/bundle.ts`): no
// `platform`, so esbuild's `browser` and its `mainFields`; these conditions;
// `.js` read as JSX; no `preserveSymlinks`, so a link resolves from its target;
// `NODE_ENV` as a deploy sets it, which decides the branches esbuild drops.
const WRANGLER_CONDITIONS = ["workerd", "worker", "browser"];
const WRANGLER_LOADER = { ".js": "jsx", ".mjs": "jsx", ".cjs": "jsx" } as const;
const WRANGLER_DEFINE = {
  "process.env.NODE_ENV": '"production"',
  "global.process.env.NODE_ENV": '"production"',
  "globalThis.process.env.NODE_ENV": '"production"',
  "navigator.userAgent": '"Cloudflare-Workers"',
} as const;

const wranglerOptions = (root: string) =>
  ({
    absWorkingDir: root,
    bundle: true,
    write: false,
    format: "esm",
    conditions: WRANGLER_CONDITIONS,
    loader: WRANGLER_LOADER,
    define: WRANGLER_DEFINE,
    logLevel: "silent",
  }) as const;

/**
 * The imports esbuild keeps in `entry`, each resolved by esbuild itself. Only
 * the entry's own imports are followed: each is marked external once it is
 * resolved, so nothing it imports in turn is read.
 */
async function bundledImports(root: string, entry: string): Promise<Bundle> {
  const imports: BundledImport[] = [];
  const otherImporters = new Set<string>();
  // esbuild names a linked entry by its target (no `preserveSymlinks`).
  const importer = realpathSync(entry);
  const RESOLVING = Symbol("resolving");
  const direct: Plugin = {
    name: "direct-imports",
    setup(b) {
      b.onResolve({ filter: /.*/ }, async (args) => {
        if (args.kind === "entry-point" || args.pluginData === RESOLVING) return undefined;
        if (args.importer !== importer) {
          // Only a file a template import expands reaches here, and the
          // template already fails as computed; anything else is reported.
          otherImporters.add(args.importer);
          return { path: args.path, external: true };
        }
        const call = args.kind === "require-call" || args.kind === "dynamic-import";
        if (isBuiltin(args.path)) {
          imports.push({ specifier: args.path, call, target: "builtin" });
        } else {
          // A package name too, since tsconfig `paths` or a `browser` map can
          // point it at a repo file.
          const r = await b.resolve(args.path, {
            kind: args.kind,
            importer: args.importer,
            resolveDir: args.resolveDir,
            pluginData: RESOLVING,
          });
          imports.push({ specifier: args.path, call, target: r.errors.length > 0 ? null : r.path });
        }
        return { path: args.path, external: true };
      });
    },
  };
  const { outputFiles } = await build({
    ...wranglerOptions(root),
    entryPoints: [entry],
    plugins: [direct],
  });
  // esbuild writes a `require` it leaves in an ES module as its helper `__require`.
  return { imports, otherImporters, callsLeft: callsLeft(outputFiles, /^(?:__)?require\d*$/) };
}

/** esbuild names a module imported as `x.ts?raw` or `x.ts#a` with the suffix; the file has none. */
const withoutSuffix = (path: string) => (existsSync(path) ? path : path.replace(/[?#].*$/, ""));

// The classifier's globs are POSIX; `relative` uses a backslash on Windows.
const toRepoPath = (root: string, path: string) => relative(root, path).split(sep).join("/");

/** `@scope/name/sub` → `@scope/name`, `name/sub` → `name`. */
const packageName = (specifier: string) => {
  const parts = specifier.split("/");
  return parts[0].startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0];
};

const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

// A Babel node, loosely typed: the walk only reads `type` and a few fields.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = { type: string; loc?: { start: { line: number } } } & Record<string, any>;

/** The expression under `x as T`, `x!`, `x satisfies T`, `<T>x` and `(0, x)`. */
function unwrap(node: Node): Node {
  switch (node.type) {
    case "TSAsExpression":
    case "TSNonNullExpression":
    case "TSSatisfiesExpression":
    case "TSTypeAssertion":
    case "ParenthesizedExpression":
      return unwrap(node.expression as Node);
    case "SequenceExpression":
      return unwrap((node.expressions as Node[]).at(-1) as Node);
    default:
      return node;
  }
}

/** A plain string specifier, or null when it is computed. */
function literal(node: Node | undefined): string | null {
  if (node?.type === "StringLiteral") return node.value as string;
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0].value.cooked as string;
  }
  return null;
}

function walk(value: unknown, visit: (node: Node) => void): void {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, visit);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  if (typeof (value as Node).type === "string") visit(value as Node);
  for (const [key, child] of Object.entries(value)) {
    if (
      key !== "loc" &&
      key !== "leadingComments" &&
      key !== "trailingComments" &&
      key !== "innerComments"
    ) {
      walk(child, visit);
    }
  }
}
