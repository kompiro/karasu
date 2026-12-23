import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type BuiltChunk,
  esbuildModulePaths,
  formatPackage,
  noticedPackages,
  type PackageId,
  packagesOfModules,
  rootOnlyDependencies,
  SCRIPT_FILE,
  viteChunksInMemory,
} from "../../../scripts/ci/bundled-packages.ts";

/**
 * The notices inside the `.vsix` against the bundles inside it (#4014,
 * TPL-3137). `scripts/ci/generate-third-party-notices.test.ts` checks how the
 * generator walks the workspace; only the packed extension shows whether
 * what it wrote covers what ships. This packs `out/` as the release workflow
 * does (`vsce package --no-dependencies`), reads it, and requires every
 * third-party package inside its bundles to be named in its
 * `THIRD_PARTY_NOTICES.md` at the version bundled, and every script it ships
 * to be one of those bundles.
 *
 * The packages are read from the bundles, not listed here: the esbuild
 * bundles name each module in a comment, and the webview is built again in
 * memory, checked to be the same bytes, and asked for its modules. The two
 * esbuild bundles are listed by hand; the shipped-scripts check fails when
 * another script appears.
 *
 * Run after `pnpm --filter karasu-vscode run build`, which writes `out/` and
 * the notices.
 */
const EXTENSION_ROOT = resolve(import.meta.dirname, "..");
const REPO_ROOT = resolve(EXTENSION_ROOT, "../..");
const APP_ROOT = resolve(REPO_ROOT, "packages/app");

/** The esbuild bundles the `.vsix` ships, and the directory each was built in. */
const ESBUILD_BUNDLES = [
  // `build` in this package's package.json.
  { file: "out/extension.js", builtIn: EXTENSION_ROOT, entry: "src/extension.ts" },
  // `build` in packages/lsp, copied into out/ by this package's `build`.
  { file: "out/server.js", builtIn: resolve(REPO_ROOT, "packages/lsp"), entry: "src/server.ts" },
] as const;

/**
 * The webview: `stage-webview.ts` copies the `assets/` directory of the app's
 * `build:vscode-webview` into `out/webview/`.
 */
const WEBVIEW = {
  config: "vite.vscode-webview.config.ts",
  builtDir: "assets/",
  stagedDir: "out/webview/",
} as const;

let work: string;
/** The `.vsix`'s files by path (`extension/out/extension.js`, …). */
let packed: Record<string, Uint8Array>;
let entries: string[];
let noticed: Set<string>;
/** The webview's chunks, built again in memory, each with the file it ships as. */
let webview: { file: string; chunk: BuiltChunk }[];

/** The bytes of `file` (relative to the extension root) inside the `.vsix`. */
function shipped(file: string): Buffer {
  const data = packed[`extension/${file}`];
  if (data === undefined) throw new Error(`The .vsix has no extension/${file}.`);
  return Buffer.from(data);
}

/** fflate, which packages/app depends on, to read the `.vsix` (a zip) without an `unzip` binary. */
const { unzipSync } = createRequire(join(APP_ROOT, "package.json"))("fflate") as {
  unzipSync(data: Uint8Array): Record<string, Uint8Array>;
};

/** The packages in `packages` that the notices do not name at that version. */
function missingFromNotices(packages: readonly PackageId[]): string[] {
  return packages.map(formatPackage).filter((id) => !noticed.has(id));
}

beforeAll(async () => {
  for (const file of ESBUILD_BUNDLES.map((bundle) => bundle.file)) {
    if (!existsSync(join(EXTENSION_ROOT, file))) {
      throw new Error(`No ${file}. Run \`pnpm --filter karasu-vscode run build\` first.`);
    }
  }
  webview = (await viteChunksInMemory(APP_ROOT, WEBVIEW.config)).map((chunk) => {
    if (!chunk.fileName.startsWith(WEBVIEW.builtDir)) {
      throw new Error(
        `The webview chunk ${chunk.fileName} is outside ${WEBVIEW.builtDir}, which is all that is staged.`,
      );
    }
    return { file: WEBVIEW.stagedDir + chunk.fileName.slice(WEBVIEW.builtDir.length), chunk };
  });
  work = mkdtempSync(join(tmpdir(), "karasu-vsix-"));
  const vsix = join(work, "karasu-vscode.vsix");
  execFileSync("pnpm", ["exec", "vsce", "package", "--no-dependencies", "--out", vsix], {
    cwd: EXTENSION_ROOT,
    stdio: "pipe",
  });
  packed = unzipSync(readFileSync(vsix));
  entries = Object.keys(packed).filter((entry) => !entry.endsWith("/"));
  noticed = new Set(
    noticedPackages(shipped("THIRD_PARTY_NOTICES.md").toString("utf8")).map(formatPackage),
  );
  if (noticed.size === 0) {
    throw new Error("The .vsix's THIRD_PARTY_NOTICES.md names no package.");
  }
});

afterAll(() => {
  if (work !== undefined) rmSync(work, { recursive: true, force: true });
});

describe("the karasu .vsix (TPL-3137)", () => {
  it("ships the notices, and no script but the bundles checked below", () => {
    expect(entries).toContain("extension/THIRD_PARTY_NOTICES.md");
    // A script outside this set (a worker, a second entry) would carry
    // packages no test reads.
    const scripts = entries.filter((entry) => SCRIPT_FILE.test(entry)).sort();
    const checked = [
      ...ESBUILD_BUNDLES.map((bundle) => bundle.file),
      ...webview.map(({ file }) => file),
    ].map((file) => `extension/${file}`);
    expect(scripts).toEqual(checked.sort());
  });

  it.each(ESBUILD_BUNDLES)(
    "names every package bundled into $file at its version",
    ({ file, builtIn, entry }) => {
      const modules = esbuildModulePaths(shipped(file).toString("utf8"), builtIn);
      // The entry's own comment shows that the bundle still carries module
      // comments (it is not minified) and that they are relative to `builtIn`.
      expect(modules).toContain(entry);
      const packages = packagesOfModules(modules, builtIn);
      expect(packages.length).toBeGreaterThan(0);
      expect(missingFromNotices(packages)).toEqual([]);
    },
  );

  it("names every package bundled into the webview at its version", () => {
    const packages: PackageId[] = [];
    for (const { file, chunk } of webview) {
      // The modules describe the shipped file only if the build gives the same bytes.
      expect(
        Buffer.from(chunk.code).equals(shipped(file)),
        `building ${WEBVIEW.config} again gave a ${chunk.fileName} that differs from the .vsix's ${file}`,
      ).toBe(true);
      packages.push(...packagesOfModules(chunk.modules, APP_ROOT));
    }
    expect(packages.length).toBeGreaterThan(0);
    expect(missingFromNotices(packages)).toEqual([]);
  });

  it("names none of the workspace root's own dependencies", () => {
    const rootOnly = rootOnlyDependencies(EXTENSION_ROOT, REPO_ROOT);
    expect(
      rootOnly,
      "the root no longer has a dependency the extension cannot reach, so this check holds for any notices: pin another or drop it",
    ).toContain("@resvg/resvg-wasm");
    const leaked = [...noticed].filter((id) => rootOnly.some((name) => id.startsWith(`${name}@`)));
    expect(leaked).toEqual([]);
  });
});
