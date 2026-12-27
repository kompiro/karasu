import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bundledContent } from "../scripts/stage-reference.ts";
import { REFERENCE_TOPICS } from "../src/reference-topics.ts";
import { BUILTIN_ICON_SOURCES } from "../../core/src/shapes/builtin-icons.generated.ts";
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
 * `karasu serve` from the tarball npm users install (#3017, TPL-1024 /
 * TPL-1681). The workspace tests import `serve()` from `src/`, where the
 * monorepo's `packages/app/dist` is always in reach, so they cannot see a
 * package that ships without the app. This one packs through the real
 * `prepack`, unpacks the tarball elsewhere and runs its bundle.
 *
 * It also checks the tarball's notices against its bundles (#3137, #4014,
 * TPL-3137): every third-party package inside `dist/index.js` and the
 * preview app, read from the bundles, is named at its version, and the
 * tarball ships no script those checks did not read.
 *
 * The package's dependencies resolve through a symlink to the workspace's
 * `node_modules`, so the test needs no network.
 */
const CLI_ROOT = resolve(import.meta.dirname, "..");
const REPO_ROOT = resolve(CLI_ROOT, "../..");
const APP_ROOT = resolve(REPO_ROOT, "packages/app");

let work: string;
let entries: string[];
let server: ChildProcess | undefined;
let port: number;

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, () => {
      const address = probe.address();
      probe.close(() =>
        typeof address === "object" && address !== null
          ? resolvePort(address.port)
          : reject(new Error("no port")),
      );
    });
  });
}

function startServe(bundle: string, dir: string, listenPort: number): Promise<ChildProcess> {
  return new Promise((resolveChild, reject) => {
    const child = spawn(process.execPath, [bundle, "serve", dir, "-p", String(listenPort)], {
      stdio: ["ignore", "pipe", "pipe"],
      // The bundle skips its entry point under Vitest (`src/index.ts`), and a
      // child inherits the variable from this test run.
      env: { ...process.env, VITEST: undefined },
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`karasu serve did not start.\nstdout: ${stdout}\nstderr: ${stderr}`));
    }, 15_000);
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      // The banner's last line; matched on its start so rewording what is
      // watched (#3258 added .krs.style) does not read as a failed start.
      if (stdout.includes("Watching for ")) {
        clearTimeout(timer);
        // `serve` warns right after the banner when it found no app; an
        // unrelated runtime warning on stderr is not this test's concern.
        setTimeout(() => {
          if (!stderr.includes("preview app")) {
            resolveChild(child);
            return;
          }
          child.kill();
          reject(new Error(`karasu serve found no preview app.\nstderr: ${stderr}`));
        }, 100);
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`karasu serve exited with ${code}.\nstderr: ${stderr}`));
    });
  });
}

/** The packages in `packages` that the notices at `noticesPath` do not name at that version. */
function missingFrom(noticesPath: string, packages: readonly PackageId[]): string[] {
  const noticed = new Set(
    noticedPackages(readFileSync(join(work, noticesPath), "utf8")).map(formatPackage),
  );
  if (noticed.size === 0) throw new Error(`${noticesPath} names no package.`);
  return [...new Set(packages.map(formatPackage))].filter((id) => !noticed.has(id));
}

async function get(path: string): Promise<{ status: number; body: string }> {
  const res = await fetch(`http://localhost:${port}${path}`);
  return { status: res.status, body: await res.text() };
}

beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), "karasu-pack-"));
  execFileSync("pnpm", ["pack", "--pack-destination", work], {
    cwd: CLI_ROOT,
    stdio: "pipe",
    // Vitest sets NODE_ENV to `test`, and `prepack`'s Vite build would ship
    // React's development code from it; a release packs with it unset.
    env: { ...process.env, NODE_ENV: undefined },
  });
  const tarball = readdirSync(work).find((name) => name.endsWith(".tgz"));
  if (tarball === undefined) throw new Error(`pnpm pack wrote no tarball into ${work}`);
  entries = execFileSync("tar", ["tzf", join(work, tarball)], { encoding: "utf8" })
    .split("\n")
    .filter((entry) => entry !== "");
  execFileSync("tar", ["xzf", join(work, tarball), "-C", work]);
  symlinkSync(join(CLI_ROOT, "node_modules"), join(work, "package/node_modules"), "dir");

  const project = join(work, "project");
  mkdirSync(project);
  writeFileSync(join(project, "index.krs"), "system A { service B {} }\n");
  port = await freePort();
  server = await startServe(join(work, "package/dist/index.js"), project, port);
});

afterAll(() => {
  server?.kill();
  if (work !== undefined) rmSync(work, { recursive: true, force: true });
});

describe("the karasu tarball and its notices (TPL-1681, TPL-3137, #4014)", () => {
  /** The preview app's chunks, built again in memory (#4014). */
  let appChunks: BuiltChunk[];

  beforeAll(async () => {
    appChunks = await viteChunksInMemory(APP_ROOT, "vite.serve.config.ts");
  });

  it("ships the bundle, the preview app and both notices", () => {
    expect(entries).toContain("package/dist/index.js");
    expect(entries).toContain("package/dist/app/index.html");
    expect(entries).toContain("package/dist/app/favicon.svg");
    expect(entries).toContain("package/THIRD_PARTY_NOTICES.md");
    expect(entries).toContain("package/dist/app/THIRD_PARTY_NOTICES.md");
    expect(entries.some((entry) => entry.startsWith("package/dist/app/assets/"))).toBe(true);
  });

  it("lists the dependencies of the workspace packages the bundle carries (#3137, TPL-3137)", () => {
    // core is bundled from source, so its dependency smol-toml ships inside
    // dist/index.js. The private workspace root shares the name `karasu`;
    // its dependencies must not leak in.
    const notices = readFileSync(join(work, "package/THIRD_PARTY_NOTICES.md"), "utf8");
    expect(notices).toMatch(/^## smol-toml@/m);
    const rootOnly = rootOnlyDependencies(CLI_ROOT, REPO_ROOT);
    expect(
      rootOnly,
      "the root no longer has a dependency the CLI cannot reach, so this check holds for any notices: pin another or drop it",
    ).toContain("@resvg/resvg-wasm");
    const leaked = noticedPackages(notices).filter(({ name }) => rootOnly.includes(name));
    expect(leaked.map(formatPackage)).toEqual([]);
    const appNotices = readFileSync(join(work, "package/dist/app/THIRD_PARTY_NOTICES.md"), "utf8");
    expect(appNotices).toMatch(/^## smol-toml@/m);
  });

  // The packages are read from the bundles, not listed here, so a dependency
  // that enters a bundle later is checked too (#4014, TPL-3137).
  it("ships no script but the bundles checked below", () => {
    // A script outside this set (a worker, a second entry) would carry
    // packages no test reads.
    const scripts = entries.filter((entry) => SCRIPT_FILE.test(entry)).sort();
    const checked = [
      "package/dist/index.js",
      ...appChunks.map((chunk) => `package/dist/app/${chunk.fileName}`),
    ].sort();
    expect(scripts).toEqual(checked);
  });

  it("names every package bundled into dist/index.js at its version", () => {
    const modules = esbuildModulePaths(
      readFileSync(join(work, "package/dist/index.js"), "utf8"),
      CLI_ROOT,
    );
    // The entry's own comment shows that the bundle still carries module
    // comments (it is not minified) and that they are relative to CLI_ROOT,
    // where `build` runs.
    expect(modules).toContain("src/index.ts");
    const packages = packagesOfModules(modules, CLI_ROOT);
    expect(packages.length).toBeGreaterThan(0);
    expect(missingFrom("package/THIRD_PARTY_NOTICES.md", packages)).toEqual([]);
  });

  it("names every package bundled into the preview app at its version", () => {
    const packages: PackageId[] = [];
    for (const chunk of appChunks) {
      // The modules describe the shipped file only if the build gives the same bytes.
      expect(
        Buffer.from(chunk.code).equals(
          readFileSync(join(work, "package/dist/app", chunk.fileName)),
        ),
        `building vite.serve.config.ts again gave a ${chunk.fileName} that differs from the tarball's`,
      ).toBe(true);
      packages.push(...packagesOfModules(chunk.modules, APP_ROOT));
    }
    expect(packages.length).toBeGreaterThan(0);
    expect(missingFrom("package/dist/app/THIRD_PARTY_NOTICES.md", packages)).toEqual([]);
  });

  it("ships no sourcemaps and none of the files that serve Pages only", () => {
    const unwanted = entries.filter((entry) =>
      /\.map$|\/fonts\/|\/_redirects$|\/_routes\.json$|karasu-logo-1200w\.png$/.test(entry),
    );
    expect(unwanted).toEqual([]);
  });

  it("ships no Monaco editor, which serve mode never shows (#3138)", () => {
    // The files Monaco always emits: its worker and the icon font.
    const monaco = entries.filter((entry) =>
      /\/editor\.worker-[^/]*\.js$|\/codicon-[^/]*\.ttf$/.test(entry),
    );
    expect(monaco).toEqual([]);
  });
});

describe("karasu serve from the tarball (#3017)", () => {
  it("serves the preview app at /", async () => {
    const { status, body } = await get("/");
    expect(status).toBe(200);
    expect(body).toContain('<div id="root">');
  });

  it("serves every script and stylesheet the page references", async () => {
    const { body } = await get("/");
    const assets = [...body.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    expect(assets.length).toBeGreaterThan(0);
    const statuses = await Promise.all(
      assets.map(async (asset) => [asset, (await get(asset as string)).status]),
    );
    expect(statuses).toEqual(assets.map((asset) => [asset, 200]));
  });

  it("lists the project's .krs files", async () => {
    const { status, body } = await get("/api/files");
    expect(status).toBe(200);
    expect(JSON.parse(body)).toEqual({ files: ["index"] });
  });

  // The packaged app reads the whole directory from here to resolve imports (#3258).
  it("hands the app the project's files with their content", async () => {
    const { status, body } = await get("/api/project");
    expect(status).toBe(200);
    expect(JSON.parse(body)).toEqual({
      files: [{ path: "index.krs", content: "system A { service B {} }\n" }],
    });
  });
});

describe("karasu reference from the tarball (#3015, TPL-1024)", () => {
  const env = { ...process.env, VITEST: undefined };

  it.each(REFERENCE_TOPICS.map((t) => [t.topic, t.source]))(
    "prints %s as this commit has it",
    (topic, source) => {
      const result = spawnSync(
        process.execPath,
        [join(work, "package/dist/index.js"), "reference", topic],
        { encoding: "utf8", env },
      );
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      const expected = bundledContent(source, readFileSync(join(REPO_ROOT, source), "utf8"));
      expect(result.stdout === expected, `${topic} differs from ${source}`).toBe(true);
    },
  );

  it("ends quietly when the reader stops early", () => {
    const result = spawnSync(
      "bash",
      [
        "-c",
        'set -o pipefail; "$0" "$1" reference syntax | head -n 1',
        process.execPath,
        join(work, "package/dist/index.js"),
      ],
      { encoding: "utf8", env },
    );
    expect(result.stderr).toBe("");
    expect(result.stdout).toBe("# .krs Syntax Reference\n");
    expect(result.status).toBe(0);
  });
});

/**
 * The markup of an icon's `krs-pictogram` group, with `{{color}}` matching any
 * colour. Throws when an icon has no such group, so an icon added in another
 * shape fails here instead of being skipped.
 */
function pictogramPattern(name: string, svg: string): RegExp {
  const inner = /<g class="krs-pictogram"[^>]*>([\s\S]*)<\/g>\s*<text class="krs-label"/.exec(
    svg,
  )?.[1];
  if (inner === undefined) throw new Error(`icon "${name}" has no krs-pictogram group`);
  const escaped = inner.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(escaped.replaceAll("\\{\\{color\\}\\}", '[^"]*'));
}

// The built-in icons are core's to register (#2802): a host that bundles core
// must carry them without registering anything itself. The workspace tests
// import core from `src/`, so only the bundle can show that esbuild kept the
// registration that runs on import (TPL-2802). Every name in the generated
// manifest is drawn, so an icon added later is checked here too.
describe("karasu render from the tarball draws every built-in icon (TPL-2802)", () => {
  it("resolves each url() name with no style-unknown-icon warning", () => {
    const project = join(work, "icons");
    mkdirSync(project);
    const ids = BUILTIN_ICON_SOURCES.map((_, i) => `Icon${i}`);
    writeFileSync(
      join(project, "index.krs"),
      `@import "./icons.krs.style"\n\nsystem A {\n${ids.map((id) => `  service ${id}\n`).join("")}}\n`,
    );
    writeFileSync(
      join(project, "icons.krs.style"),
      BUILTIN_ICON_SOURCES.map(({ name }, i) => `#${ids[i]} {\n  shape: url("${name}");\n}\n`).join(
        "",
      ),
    );
    const result = spawnSync(
      process.execPath,
      [
        join(work, "package/dist/index.js"),
        "render",
        join(project, "index.krs"),
        "--view",
        "system",
      ],
      { encoding: "utf8", env: { ...process.env, VITEST: undefined } },
    );
    expect(result.status).toBe(0);
    expect(result.stderr).not.toMatch(/style-unknown-icon|names no registered icon/);
    // Each icon's whole pictogram, as the renderer inlines it (its colour
    // filled in): present only when that icon, not the box fallback, was drawn.
    const missing = BUILTIN_ICON_SOURCES.filter(
      ({ name, svg }) => !pictogramPattern(name, svg).test(result.stdout),
    ).map(({ name }) => name);
    expect(missing).toEqual([]);
  });
});
