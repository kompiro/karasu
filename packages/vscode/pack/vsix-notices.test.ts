import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  esbuildModulePaths,
  formatPackage,
  noticedPackages,
  type PackageId,
  packagesOfModules,
  rootOnlyDependencies,
  viteChunksInMemory,
} from "../../../scripts/ci/bundled-packages.ts";

/**
 * The notices inside the `.vsix` against the bundles inside it (#4014,
 * TPL-3137). `scripts/ci/generate-third-party-notices.test.ts` checks how the
 * generator walks the workspace; only the packed extension shows whether
 * what it wrote covers what ships. This packs `out/` as the release workflow
 * does (`vsce package --no-dependencies`), unzips it, and requires every
 * third-party package inside its three bundles to be named in its
 * `THIRD_PARTY_NOTICES.md` at the version bundled.
 *
 * The packages are read from the bundles, not listed here: the esbuild
 * bundles name each module in a comment, and the webview bundle is built
 * again in memory, checked to be the same bytes, and asked for its modules.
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

/** The webview `stage-webview.ts` copies from the app's `build:vscode-webview`. */
const WEBVIEW = {
  file: "out/webview/viewer.js",
  config: "vite.vscode-webview.config.ts",
  chunk: "assets/viewer.js",
} as const;

let work: string;
let unpacked: string;
let entries: string[];
let noticed: Set<string>;

const shipped = (file: string): string => join(unpacked, "extension", file);

/** The packages in `packages` that the notices do not name at that version. */
function missingFromNotices(packages: readonly PackageId[]): string[] {
  return packages.map(formatPackage).filter((id) => !noticed.has(id));
}

beforeAll(() => {
  for (const file of [...ESBUILD_BUNDLES.map((bundle) => bundle.file), WEBVIEW.file]) {
    if (!existsSync(join(EXTENSION_ROOT, file))) {
      throw new Error(`No ${file}. Run \`pnpm --filter karasu-vscode run build\` first.`);
    }
  }
  work = mkdtempSync(join(tmpdir(), "karasu-vsix-"));
  const vsix = join(work, "karasu-vscode.vsix");
  execFileSync("pnpm", ["exec", "vsce", "package", "--no-dependencies", "--out", vsix], {
    cwd: EXTENSION_ROOT,
    stdio: "pipe",
  });
  entries = execFileSync("unzip", ["-Z1", vsix], { encoding: "utf8" })
    .split("\n")
    .filter((entry) => entry !== "");
  unpacked = join(work, "unpacked");
  execFileSync("unzip", ["-q", vsix, "-d", unpacked]);
  noticed = new Set(
    noticedPackages(readFileSync(shipped("THIRD_PARTY_NOTICES.md"), "utf8")).map(formatPackage),
  );
  if (noticed.size === 0) {
    throw new Error("The .vsix's THIRD_PARTY_NOTICES.md names no package.");
  }
});

afterAll(() => {
  if (work !== undefined) rmSync(work, { recursive: true, force: true });
});

describe("the karasu .vsix (TPL-3137)", () => {
  it("ships the notices and the three bundles they must cover", () => {
    expect(entries).toContain("extension/THIRD_PARTY_NOTICES.md");
    for (const file of [...ESBUILD_BUNDLES.map((bundle) => bundle.file), WEBVIEW.file]) {
      expect(entries).toContain(`extension/${file}`);
    }
  });

  it.each(ESBUILD_BUNDLES)(
    "names every package bundled into $file at its version",
    ({ file, builtIn, entry }) => {
      const modules = esbuildModulePaths(readFileSync(shipped(file), "utf8"));
      // The entry's own comment shows that the bundle still carries module
      // comments (it is not minified) and that they are relative to `builtIn`.
      expect(modules).toContain(entry);
      const packages = packagesOfModules(modules, builtIn);
      expect(packages.length).toBeGreaterThan(0);
      expect(missingFromNotices(packages)).toEqual([]);
    },
  );

  it("names every package bundled into the webview at its version", async () => {
    const chunks = await viteChunksInMemory(APP_ROOT, WEBVIEW.config);
    expect(chunks.map((chunk) => chunk.fileName)).toEqual([WEBVIEW.chunk]);
    const [script] = chunks as [(typeof chunks)[number]];
    // The modules describe the shipped file only if the build gives the same bytes.
    expect(
      Buffer.from(script.code).equals(readFileSync(shipped(WEBVIEW.file))),
      `building ${WEBVIEW.config} again gave a ${WEBVIEW.chunk} that differs from the .vsix's ${WEBVIEW.file}`,
    ).toBe(true);
    const packages = packagesOfModules(script.modules, APP_ROOT);
    expect(packages.length).toBeGreaterThan(0);
    expect(missingFromNotices(packages)).toEqual([]);
  }, 120_000);

  it("names none of the workspace root's own dependencies", () => {
    const rootOnly = rootOnlyDependencies(EXTENSION_ROOT, REPO_ROOT);
    // Without one, this check would hold for any notices.
    expect(rootOnly.length).toBeGreaterThan(0);
    const leaked = [...noticed].filter((id) => rootOnly.some((name) => id.startsWith(`${name}@`)));
    expect(leaked).toEqual([]);
  });
});
