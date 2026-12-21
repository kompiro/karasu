/**
 * The third-party packages inside a bundle, and the packages a notices file
 * names (#4014, TPL-3137). The pack tests of the `.vsix`
 * (`packages/vscode/pack/vsix-notices.test.ts`) and of the CLI tarball
 * (`packages/cli/pack/serve-from-tarball.test.ts`) compare the two for every
 * bundle they ship, so the set they check is read from the bundles themselves
 * rather than kept by hand: a dependency that enters a bundle later is checked
 * without anyone adding its name.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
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
 * module's code with a `// <path>` comment, relative to the directory the
 * build ran in, whatever the module's type (`.js`, `.json`, `.css`, …), so any
 * one-word line comment is taken; one that is not a path under `node_modules`
 * names no package and is dropped later. A minified bundle has none, so the
 * caller must check that the entry's own comment is among them before
 * trusting the set.
 */
export function esbuildModulePaths(code: string): string[] {
  return [...code.matchAll(/^\/\/ (\S+)$/gm)].map((match) => match[1] as string);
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

/**
 * The packages a generated `THIRD_PARTY_NOTICES.md` lists, from its
 * `## <name>@<version>` headings. Headings inside a fenced license text
 * (`## Purpose` in the Blue Oak licence) are skipped. Throws when the file
 * does not open with the generator's title, so a renamed or hand-written file
 * fails here instead of reading as "lists nothing".
 */
export function noticedPackages(markdown: string): PackageId[] {
  if (!markdown.startsWith(`${NOTICES_TITLE}\n`)) {
    throw new Error(`The notices do not start with "${NOTICES_TITLE}".`);
  }
  const packages: PackageId[] = [];
  let inFence = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      continue;
    }
    const match = /^## ((?:@[^/\s]+\/)?[^@\s]+)@(\S+)$/.exec(line);
    if (match !== null) {
      packages.push({ name: match[1] as string, version: match[2] as string });
    }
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
   * each package those stylesheets `@import` (`cssImportedPackages`).
   */
  modules: string[];
}

const STYLESHEET = /\.(?:css|scss|sass|less|styl)(?:\?|$)/;

/**
 * The `package.json` of every package the stylesheet at `cssPath` reaches by
 * a bare `@import`, `@plugin` or `@reference` (`@import "tailwindcss"`). The
 * CSS processor inlines that code into the CSS asset without making it a
 * module, so the chunk does not list it. Relative imports are followed (and
 * count the package a path into `node_modules` lands in), and
 * so is the stylesheet a bare `@import` or `@reference` lands on inside its
 * package (`packageStylesheet`), so a package's stylesheet that imports
 * another package is counted too. `@plugin` names a build-time plugin whose
 * output is CSS, so its package is counted and not read. Remote URLs are
 * skipped. Throws when an import resolves to nothing.
 */
export function cssImportedPackages(cssPath: string, seen = new Set<string>()): string[] {
  if (seen.has(cssPath)) {
    return [];
  }
  seen.add(cssPath);
  const css = readFileSync(cssPath, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const found: string[] = [];
  for (const match of css.matchAll(/@(import|plugin|reference)\s+(?:url\(\s*)?["']([^"']+)["']/g)) {
    const rule = match[1] as string;
    const spec = match[2] as string;
    if (/^[a-z]+:/i.test(spec)) {
      continue;
    }
    if (spec.startsWith(".") || spec.startsWith("/")) {
      const target = resolve(dirname(cssPath), spec);
      if (!existsSync(target)) {
        throw new Error(`${cssPath} imports ${spec}, which does not exist.`);
      }
      // A path straight into a package (`../node_modules/x/theme.css`) ships
      // that package's code as much as `@import "x/theme.css"` does.
      const packageDir = packageDirOf(target);
      if (packageDir !== null) {
        found.push(join(packageDir, "package.json"));
      }
      found.push(...cssImportedPackages(target, seen));
      continue;
    }
    const name = /^(?:@[^/]+\/)?[^/]+/.exec(spec)?.[0] as string;
    const manifest = findPackageManifest(dirname(cssPath), name, cssPath);
    found.push(manifest);
    if (rule !== "plugin") {
      const target = packageStylesheet(dirname(manifest), spec.slice(name.length), cssPath, spec);
      found.push(...cssImportedPackages(target, seen));
    }
  }
  return found;
}

/**
 * The stylesheet `@import "<name><subpath>"` loads from the package at
 * `packageDir`: the `style` condition of its `exports` (or its `style` field)
 * for the bare name, the file itself for a subpath (with `.css` added when the
 * subpath has no extension, as Tailwind's `tailwindcss/theme` does). Throws
 * when there is none, rather than skip the package's own imports.
 */
function packageStylesheet(
  packageDir: string,
  subpath: string,
  importer: string,
  spec: string,
): string {
  const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as {
    style?: string;
    exports?: Record<string, unknown>;
  };
  const entry = manifest.exports?.[subpath === "" ? "." : `.${subpath}`];
  const exported =
    typeof entry === "string"
      ? entry
      : typeof entry === "object" && entry !== null
        ? (entry as Record<string, unknown>).style
        : undefined;
  const candidates = [
    typeof exported === "string" ? exported : undefined,
    subpath === "" ? manifest.style : undefined,
    subpath === "" ? undefined : `.${subpath}`,
    subpath === "" ? undefined : `.${subpath}.css`,
  ].filter((candidate): candidate is string => candidate !== undefined);
  for (const candidate of candidates) {
    const path = resolve(packageDir, candidate);
    if (STYLESHEET.test(path) && existsSync(path)) {
      return path;
    }
  }
  throw new Error(`${importer} imports ${spec}, but ${packageDir} has no stylesheet for it.`);
}

/**
 * `node_modules/<name>/package.json` in `fromDir` or the nearest directory above
 * it that has one, as its real path. Under pnpm `node_modules/<name>` is a link
 * into `.pnpm/<id>/node_modules/<name>`, and the package's own dependencies sit
 * beside the real directory, so a stylesheet inside it resolves its imports from
 * there, as the bundler does.
 */
function findPackageManifest(fromDir: string, name: string, importer: string): string {
  for (let dir = fromDir; ; dir = dirname(dir)) {
    const manifest = join(dir, "node_modules", name, "package.json");
    if (existsSync(manifest)) {
      return realpathSync(manifest);
    }
    if (dirname(dir) === dir) {
      throw new Error(`${importer} imports ${name}, which no node_modules above it holds.`);
    }
  }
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
 */
export async function viteChunksInMemory(
  packageRoot: string,
  configFile: string,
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
  try {
    result = await vite.build({
      root: packageRoot,
      configFile: join(packageRoot, configFile),
      logLevel: "silent",
      build: { write: false },
    });
  } finally {
    process.chdir(cwd);
    if (nodeEnv !== undefined) process.env.NODE_ENV = nodeEnv;
  }
  const outputs = (Array.isArray(result) ? result : [result]) as { output?: ViteOutputFile[] }[];
  const files = outputs.flatMap((output) => output.output ?? []);
  const scriptAssets = files.filter(
    (file) => file.type === "asset" && SCRIPT_FILE.test(file.fileName),
  );
  if (scriptAssets.length > 0) {
    throw new Error(
      `Building ${configFile} emitted scripts as assets, whose modules are unknown: ${scriptAssets.map((file) => file.fileName).join(", ")}.`,
    );
  }
  const chunks = files
    .filter((file) => file.type === "chunk")
    .map((file) => {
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
        .filter(([id, module]) => module.renderedLength > 0 || STYLESHEET.test(id))
        .map(([id]) => id);
      // A virtual stylesheet would have no file to read; readFileSync throws on it.
      const cssPackages = modules
        .filter((id) => STYLESHEET.test(id))
        .flatMap((id) => cssImportedPackages(id.replace(/^\0/, "").replace(/\?.*$/, "")));
      return { fileName: file.fileName, code: file.code, modules: [...modules, ...cssPackages] };
    });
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
