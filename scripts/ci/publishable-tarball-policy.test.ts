import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// What a package publishes is decided by its `files` (and `.npmignore`), and
// what those let through depends on what happens to sit in the directories they
// name. A whole-directory entry ships whatever a local or stale build left
// there: compiled tests, test type definitions, source maps of sources the
// tarball does not carry (TPL-1681).
//
// So this asks the packer itself, without building anything: for each
// publishable workspace package it copies the manifest into an empty directory,
// plants probe files of each excluded kind in every directory `files` names,
// and runs `pnpm pack --dry-run`. A probe in the listing is a kind of file the
// package would ship if a build ever emitted it. A new publishable package is
// enumerated the day it lands. The real tarballs are checked by
// `packages/cli/pack/serve-from-tarball.test.ts` and
// `scripts/skills/karasu-skills-package.test.ts`.

const ROOT = resolve(import.meta.dirname, "../..");

/**
 * Files a tarball must not carry, as names planted in each shipped directory.
 * Only these kinds are probed: an arbitrary dev-only file (a script, a config)
 * has no name to plant, so it stays outside this check (TPL-1681 says so).
 */
const PROBES = [
  "probe.test.js",
  "probe.test.mjs",
  "probe.test.ts",
  "probe.spec.js",
  "probe.spec.ts",
  "probe.test.d.ts",
  "probe.js.map",
  "probe.d.ts.map",
];

/**
 * Shipped directories that may hold probes because the package's pack empties
 * and refills them, and the reason. The packer runs no scripts here, so it
 * cannot see that.
 */
const REFILLED_ON_PACK: Record<string, Record<string, string>> = {
  karasu: {
    "dist/app/":
      "`prepack` runs `build:app`, whose `scripts/stage-app.ts` empties dist/app/ and copies in the serve build, which emits no source maps (vite.serve.config.ts); packages/cli/src/packaging.test.ts pins that script.",
    "dist/reference/":
      "`prepack` runs `build`, whose `scripts/stage-reference.ts` empties dist/reference/ and writes one Markdown file per topic; packages/cli/src/packaging.test.ts pins that script.",
  },
};

/**
 * A file an earlier build left behind: a module whose source was deleted or
 * renamed since. No `files` pattern can tell it from a current one.
 */
const STALE_EMIT = "stale-emit-of-a-deleted-module.js";

/** The same leftover in each kind a build emits, so that `dist/*.mjs` is probed too. */
const STALE_EMITS = [".js", ".mjs", ".cjs", ".d.ts"].map((ext) => STALE_EMIT.replace(".js", ext));

/**
 * Build output directories whose stale files do not reach the tarball because
 * the package's pack empties them first, and the reason. The packer runs no
 * scripts here, so it cannot see that.
 */
const EMPTIED_ON_PACK: Record<string, Record<string, string>> = {
  ...REFILLED_ON_PACK,
  "@karasu-tools/core": {
    "dist/":
      "`prepack` empties dist/ before it builds (#3797); the test that runs core's own `prepack` below pins that.",
  },
};

interface Manifest {
  name: string;
  scripts?: Record<string, string>;
  private?: boolean;
  files?: string[];
}

const PUBLISHABLE = readdirSync(resolve(ROOT, "packages"), { withFileTypes: true })
  // A leftover directory without a manifest is not a package.
  .filter(
    (entry) =>
      entry.isDirectory() && existsSync(join(ROOT, "packages", entry.name, "package.json")),
  )
  .map((entry) => ({
    dir: join(ROOT, "packages", entry.name),
    manifest: JSON.parse(
      readFileSync(join(ROOT, "packages", entry.name, "package.json"), "utf-8"),
    ) as Manifest,
  }))
  .filter(({ manifest }) => manifest.private !== true);

/**
 * The directories a `files` list ships: entries ending in `/`, entries that are
 * directories in the package, and extensionless entries (`dist` before a
 * build). A glob ships from its static prefix. No `files` ships the root.
 */
function shippedDirs(pkgDir: string, files: readonly string[] | undefined): string[] {
  if (files === undefined) return [""];
  return files
    .filter((entry) => !entry.startsWith("!"))
    .flatMap((entry) => {
      const glob = entry.search(/[*?{[]/);
      if (glob >= 0) return [entry.slice(0, entry.lastIndexOf("/", glob) + 1)];
      if (entry.endsWith("/")) return [entry];
      const real = join(pkgDir, entry);
      if (existsSync(real) ? statSync(real).isDirectory() : !/\.[^/]+$/.test(entry))
        return [`${entry}/`];
      return [];
    });
}

const work = mkdtempSync(join(tmpdir(), "karasu-pack-probe-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

/**
 * Whether git ignores what sits in the directory, so that a build writes it.
 * A tracked directory (`icons`, `skills`) shows a leftover in `git status`.
 */
function isBuildOutput(pkgDir: string, shipped: string): boolean {
  const { status } = spawnSync("git", ["check-ignore", "-q", join(pkgDir, shipped, STALE_EMIT)], {
    cwd: ROOT,
  });
  if (status !== 0 && status !== 1) throw new Error(`git check-ignore exited with ${status}`);
  return status === 0;
}

/** The planted paths `pnpm pack --dry-run` lists for the package. */
function packedProbes(
  pkgDir: string,
  manifest: Manifest,
  probes: readonly string[] = PROBES,
  dirs: readonly string[] = shippedDirs(pkgDir, manifest.files),
): string[] {
  const dir = mkdtempSync(join(work, "probe-"));
  // Only what decides the listing: no scripts, so nothing builds or stamps.
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: manifest.name, version: "0.0.0", files: manifest.files }),
  );
  if (existsSync(join(pkgDir, ".npmignore")))
    copyFileSync(join(pkgDir, ".npmignore"), join(dir, ".npmignore"));
  for (const shipped of dirs) {
    for (const probe of probes) {
      const path = join(dir, shipped, "nested", probe);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, "");
      writeFileSync(join(dir, shipped, probe), "");
    }
  }
  const listing = JSON.parse(
    execFileSync("pnpm", ["pack", "--dry-run", "--json"], { cwd: dir, encoding: "utf-8" }),
  ) as { files: { path: string }[] };
  return listing.files
    .map((file) => file.path)
    .filter((path) => probes.some((probe) => path.endsWith(probe)));
}

/**
 * The `files` entries that ship build output but none of the stale probes, such
 * as `dist/*.wasm`: a leftover they let through would go unnoticed.
 */
function unprobedEntries(pkgDir: string, manifest: Manifest): string[] {
  return (manifest.files ?? []).filter((entry) => {
    const outputs = shippedDirs(pkgDir, [entry]).filter((dir) => isBuildOutput(pkgDir, dir));
    if (outputs.length === 0) return false;
    return packedProbes(pkgDir, { ...manifest, files: [entry] }, STALE_EMITS, outputs).length === 0;
  });
}

describe("publishable tarballs leave out test and source-map files (TPL-1681)", () => {
  it("finds the publishable packages", () => {
    // Sanity: an empty enumeration would pass every test below.
    expect(PUBLISHABLE.map(({ manifest }) => manifest.name)).toEqual(
      expect.arrayContaining(["@karasu-tools/core", "karasu"]),
    );
  });

  it.each(PUBLISHABLE.map(({ dir, manifest }) => ({ name: manifest.name, dir, manifest })))(
    "$name ships no probe outside a directory its pack refills",
    ({ dir, manifest }) => {
      const refilled = Object.keys(REFILLED_ON_PACK[manifest.name] ?? {});
      const packed = packedProbes(dir, manifest);
      expect(packed.filter((path) => !refilled.some((prefix) => path.startsWith(prefix)))).toEqual(
        [],
      );
      // An exemption that no longer exempts anything has outlived its reason.
      expect(refilled.filter((prefix) => !packed.some((path) => path.startsWith(prefix)))).toEqual(
        [],
      );
    },
  );

  it("plants probes where a whole-directory entry would ship them", () => {
    expect(
      shippedDirs("/nonexistent", ["dist", "dist/index.js", "dist/app/", "lib/*.js", "!dist/x"]),
    ).toEqual(["dist/", "dist/app/", "lib/"]);
    expect(shippedDirs("/nonexistent", undefined)).toEqual([""]);
  });
});

describe("a stale emit in a build output directory does not ship (TPL-1681, #3797)", () => {
  const cases = PUBLISHABLE.map(({ dir, manifest }) => ({
    name: manifest.name,
    dir,
    manifest,
    outputs: shippedDirs(dir, manifest.files).filter((shipped) => isBuildOutput(dir, shipped)),
  })).filter(({ outputs }) => outputs.length > 0);

  it("finds the packages that ship a build output directory", () => {
    // Sanity: an empty enumeration would pass every test below.
    expect(cases.map(({ name, outputs }) => [name, outputs])).toEqual(
      expect.arrayContaining([
        ["@karasu-tools/core", ["dist/"]],
        ["karasu", ["dist/app/", "dist/reference/"]],
      ]),
    );
  });

  it("reads a build output directory from every `files` entry", () => {
    // A glob from the package root (`**/*.js`) ships dist/ without naming it, and
    // git does not ignore the root, so the package would drop out of the cases.
    expect(
      PUBLISHABLE.filter(({ dir, manifest }) => shippedDirs(dir, manifest.files).includes("")).map(
        ({ manifest }) => manifest.name,
      ),
    ).toEqual([]);
  });

  it.each(cases)(
    "$name ships no stale file outside a directory its pack empties",
    ({ name, dir, manifest, outputs }) => {
      const emptied = Object.keys(EMPTIED_ON_PACK[name] ?? {});
      const packed = packedProbes(dir, manifest, STALE_EMITS, outputs);
      expect(packed.filter((path) => !emptied.some((prefix) => path.startsWith(prefix)))).toEqual(
        [],
      );
      // An exemption that no longer exempts anything has outlived its reason.
      expect(emptied.filter((prefix) => !packed.some((path) => path.startsWith(prefix)))).toEqual(
        [],
      );
    },
  );

  it.each(cases)("$name has a stale probe for every `files` entry that ships build output", (c) => {
    expect(unprobedEntries(c.dir, c.manifest)).toEqual([]);
  });

  it("reports an entry whose files no stale probe looks like", () => {
    const core = PUBLISHABLE.find(({ manifest }) => manifest.name === "@karasu-tools/core")!;
    const files = ["dist/**/*.mjs", "dist/*.wasm"];
    expect(unprobedEntries(core.dir, { ...core.manifest, files })).toEqual(["dist/*.wasm"]);
  });

  it("@karasu-tools/core's own prepack empties dist/ and packs only what the build wrote", () => {
    const core = PUBLISHABLE.find(({ manifest }) => manifest.name === "@karasu-tools/core")!;
    const dir = mkdtempSync(join(work, "core-prepack-"));
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: core.manifest.name,
        version: "0.0.0",
        files: core.manifest.files,
        // Core's scripts as they are, with a stand-in for the compiler.
        scripts: { ...core.manifest.scripts, build: "node build.cjs" },
      }),
    );
    writeFileSync(
      join(dir, "build.cjs"),
      'const fs = require("node:fs"); fs.mkdirSync("dist", { recursive: true }); fs.writeFileSync("dist/index.js", "");',
    );
    mkdirSync(join(dir, "dist"));
    writeFileSync(join(dir, "dist", STALE_EMIT), "");
    execFileSync("pnpm", ["pack", "--pack-destination", dir], { cwd: dir, encoding: "utf-8" });
    expect(readdirSync(join(dir, "dist"))).toEqual(["index.js"]);
    const tarball = readdirSync(dir).find((file) => file.endsWith(".tgz"))!;
    const listing = execFileSync("tar", ["-tzf", join(dir, tarball)], { encoding: "utf-8" });
    expect(listing).toContain("package/dist/index.js");
    expect(listing).not.toContain(STALE_EMIT);
    // Three pnpm start-ups in turn: the default 5 s is too tight on a busy runner.
  }, 60_000);
});
