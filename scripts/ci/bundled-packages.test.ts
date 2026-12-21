import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cssImportedPackages,
  esbuildModulePaths,
  noticedPackages,
  packageDirOf,
  packagesOfModules,
  rootOnlyDependencies,
} from "./bundled-packages.ts";

describe("packageDirOf (#4014)", () => {
  it("stops at the package inside pnpm's store, not at .pnpm", () => {
    expect(
      packageDirOf("../../node_modules/.pnpm/yaml@2.9.1/node_modules/yaml/dist/index.js"),
    ).toBe("../../node_modules/.pnpm/yaml@2.9.1/node_modules/yaml");
  });

  it("keeps a scope with its name", () => {
    expect(
      packageDirOf(
        "/r/node_modules/.pnpm/@radix-ui+react-id@1.1.6_react@19/node_modules/@radix-ui/react-id/dist/index.mjs",
      ),
    ).toBe(
      "/r/node_modules/.pnpm/@radix-ui+react-id@1.1.6_react@19/node_modules/@radix-ui/react-id",
    );
  });

  it("drops a virtual module's NUL prefix and query", () => {
    expect(packageDirOf("\0/r/node_modules/react/index.js?commonjs-proxy")).toBe(
      "/r/node_modules/react",
    );
  });

  it("returns null for the workspace's own sources", () => {
    expect(packageDirOf("../core/dist/index.js")).toBeNull();
    expect(packageDirOf("src/extension.ts")).toBeNull();
  });
});

describe("esbuildModulePaths (#4014)", () => {
  it("reads the module comments esbuild writes, and nothing else", () => {
    const code = [
      '"use strict";',
      "// src/extension.ts",
      "var a = 1; // not a path",
      "// ../../node_modules/.pnpm/semver@7.8.6/node_modules/semver/index.js",
      "// a comment in the source",
      "// ../../node_modules/@babel/parser/package.json",
    ].join("\n");
    expect(esbuildModulePaths(code)).toEqual([
      "src/extension.ts",
      "../../node_modules/.pnpm/semver@7.8.6/node_modules/semver/index.js",
      "../../node_modules/@babel/parser/package.json",
    ]);
  });
});

describe("noticedPackages (#4014)", () => {
  it("reads the headings, skipping the ones inside a license text", () => {
    const notices = [
      "# Third-Party Notices",
      "",
      "## @floating-ui/core@1.8.0",
      "",
      "```",
      "## Purpose",
      "## fake@1.0.0",
      "```",
      "",
      "## yaml@2.9.1",
      "",
    ].join("\n");
    expect(noticedPackages(notices)).toEqual([
      { name: "@floating-ui/core", version: "1.8.0" },
      { name: "yaml", version: "2.9.1" },
    ]);
  });

  it("throws on a file the generator did not write", () => {
    expect(() => noticedPackages("## yaml@2.9.1\n")).toThrow(/Third-Party Notices/);
  });
});

describe("packagesOfModules (#4014)", () => {
  let root: string;

  function writePackage(dir: string, manifest: object): void {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "package.json"), JSON.stringify(manifest));
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "karasu-bundled-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("names each third-party package once, at the version it ships, without workspace packages", () => {
    writePackage("node_modules/yaml", { name: "yaml", version: "2.9.1" });
    writePackage("node_modules/@karasu-tools/core", {
      name: "@karasu-tools/core",
      version: "0.1.0",
    });
    expect(
      packagesOfModules(
        [
          "node_modules/yaml/dist/a.js",
          "node_modules/yaml/dist/b.js",
          "node_modules/@karasu-tools/core/dist/index.js",
          "src/extension.ts",
        ],
        root,
      ),
    ).toEqual([{ name: "yaml", version: "2.9.1" }]);
  });

  it("throws when a module's package has no manifest to read", () => {
    mkdirSync(join(root, "node_modules/ghost"), { recursive: true });
    expect(() => packagesOfModules(["node_modules/ghost/index.js"], root)).toThrow(
      /no package.json/,
    );
  });
});

describe("cssImportedPackages (#4014)", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "karasu-css-"));
    mkdirSync(join(root, "node_modules/tw"), { recursive: true });
    mkdirSync(join(root, "node_modules/@scope/kit"), { recursive: true });
    mkdirSync(join(root, "node_modules/deep"), { recursive: true });
    // tw's stylesheet is its `style` export, which imports a third package.
    writeFileSync(
      join(root, "node_modules/tw/package.json"),
      JSON.stringify({ exports: { ".": { style: "./index.css", import: "./index.mjs" } } }),
    );
    writeFileSync(join(root, "node_modules/tw/index.css"), '@import "deep/base.css";');
    writeFileSync(join(root, "node_modules/deep/package.json"), "{}");
    writeFileSync(join(root, "node_modules/deep/base.css"), "* { margin: 0 }");
    // A plugin is code that writes CSS at build time; it has no stylesheet to read.
    writeFileSync(join(root, "node_modules/@scope/kit/package.json"), "{}");
    mkdirSync(join(root, "src/parts"), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("follows relative imports, and package stylesheets, to the packages a stylesheet pulls in", () => {
    writeFileSync(
      join(root, "src/index.css"),
      [
        '@import "tw";',
        '@import url("https://fonts.example/css?family=A");',
        '/* @import "ghost"; */',
        '@import "./parts/a.css" layer(components);',
      ].join("\n"),
    );
    writeFileSync(
      join(root, "src/parts/a.css"),
      '@plugin "@scope/kit/plugin";\n@import "../index.css";',
    );
    expect(cssImportedPackages(join(root, "src/index.css")).sort()).toEqual(
      [
        join(root, "node_modules/@scope/kit/package.json"),
        join(root, "node_modules/deep/package.json"),
        join(root, "node_modules/tw/package.json"),
      ].sort(),
    );
  });

  it("throws when an import resolves to nothing", () => {
    writeFileSync(join(root, "src/index.css"), '@import "missing";');
    expect(() => cssImportedPackages(join(root, "src/index.css"))).toThrow(/missing/);
    writeFileSync(join(root, "src/index.css"), '@import "./gone.css";');
    expect(() => cssImportedPackages(join(root, "src/index.css"))).toThrow(/gone\.css/);
    // A package import with no stylesheet to land on.
    writeFileSync(join(root, "src/index.css"), '@import "@scope/kit";');
    expect(() => cssImportedPackages(join(root, "src/index.css"))).toThrow(/no stylesheet/);
  });
});

describe("rootOnlyDependencies (#4014)", () => {
  const repoRoot = resolve(import.meta.dirname, "../..");

  it("keeps the root's dependencies that no bundled workspace package declares", () => {
    // nest declares @resvg/resvg-wasm too, but neither the CLI nor the
    // extension bundles nest.
    for (const pkg of ["packages/cli", "packages/vscode"]) {
      expect(rootOnlyDependencies(join(repoRoot, pkg), repoRoot)).toContain("@resvg/resvg-wasm");
    }
  });

  it("drops a root dependency a bundled workspace package declares", () => {
    expect(rootOnlyDependencies(join(repoRoot, "packages/nest"), repoRoot)).not.toContain(
      "@resvg/resvg-wasm",
    );
  });
});
