import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cssImportedPackages,
  esbuildModulePaths,
  formatPackage,
  noticedPackages,
  packageDirOf,
  packagesOfModules,
  postcssFrom,
  rootOnlyDependencies,
  viteChunksInMemory,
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
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "karasu-esbuild-"));
    for (const file of [
      "src/extension.ts",
      "node_modules/semver/index.js",
      "node_modules/dep/sub dir/x.js",
      "node_modules/@babel/parser/package.json",
    ]) {
      mkdirSync(join(root, file, ".."), { recursive: true });
      writeFileSync(join(root, file), "");
    }
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("reads each column-0 comment that names a file, spaces and all", () => {
    const code = [
      '"use strict";',
      "  // src/extension.ts (indented: a helper's comment)",
      "// src/extension.ts",
      "var a = 1; // not a path",
      "// node_modules/semver/index.js",
      "// a comment in the source",
      "// node_modules/dep/sub dir/x.js",
      "// node_modules/@babel/parser/package.json",
      "// src/extension.ts",
    ].join("\n");
    expect(esbuildModulePaths(code, root)).toEqual([
      "src/extension.ts",
      "node_modules/semver/index.js",
      "node_modules/dep/sub dir/x.js",
      "node_modules/@babel/parser/package.json",
    ]);
  });

  it("throws on a comment that names a package file which is not there", () => {
    expect(() => esbuildModulePaths("// node_modules/ghost/index.js\n", root)).toThrow(/ghost/);
  });
});

describe("noticedPackages (#4014)", () => {
  it("reads the entries, and no heading inside a license text", () => {
    const notices = [
      "# Third-Party Notices",
      "",
      "## @floating-ui/core@1.8.0",
      "",
      "License: MIT",
      "",
      "```",
      "## Purpose",
      "## fake@1.0.0",
      "```",
      "",
      "## yaml@2.9.1",
      "",
      "License: ISC",
      "",
    ].join("\n");
    expect(noticedPackages(notices)).toEqual([
      { name: "@floating-ui/core", version: "1.8.0" },
      { name: "yaml", version: "2.9.1" },
    ]);
  });

  it("keeps reading after a license text with a stray code fence", () => {
    const notices = [
      "# Third-Party Notices",
      "",
      "## a@1.0.0",
      "",
      "License: MIT",
      "",
      "```",
      "Use it like this:",
      "```",
      "a()",
      "```",
      "",
      "## b@2.0.0",
      "",
      "License: MIT",
      "",
    ].join("\n");
    expect(noticedPackages(notices).map(({ name }) => name)).toEqual(["a", "b"]);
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
    // Real path, so expected manifests compare with the real paths returned.
    root = realpathSync(mkdtempSync(join(tmpdir(), "karasu-css-")));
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

  // PostCSS as packages/app's Vite carries it; `root` stands for the Vite root.
  const parser = postcssFrom(resolve(import.meta.dirname, "../../packages/app"));
  const read = (path: string): string[] => cssImportedPackages(join(root, path), { root, parser });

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
      '@plugin "@scope/kit/plugin";\n@plugin "./typography.js";\n@import "../index.css";',
    );
    // A local plugin is JavaScript: it is not read as a stylesheet.
    writeFileSync(
      join(root, "src/parts/typography.js"),
      'module.exports = { handler() { return "}"; } };\n',
    );
    expect(read("src/index.css").sort()).toEqual(
      [
        join(root, "node_modules/@scope/kit/package.json"),
        join(root, "node_modules/deep/package.json"),
        join(root, "node_modules/tw/package.json"),
      ].sort(),
    );
  });

  it("resolves a package stylesheet's imports beside the package's real directory, as under pnpm", () => {
    // pnpm links node_modules/tw to its store directory; tw's own dependency
    // `inner` sits only beside that directory, not beside the link.
    const store = join(root, "node_modules/.pnpm/tw@1.0.0/node_modules");
    mkdirSync(join(store, "tw"), { recursive: true });
    mkdirSync(join(store, "inner"), { recursive: true });
    writeFileSync(join(store, "tw/package.json"), JSON.stringify({ style: "./index.css" }));
    writeFileSync(join(store, "tw/index.css"), '@import "inner/base.css";');
    writeFileSync(join(store, "inner/package.json"), "{}");
    writeFileSync(join(store, "inner/base.css"), "* { margin: 0 }");
    mkdirSync(join(root, "app/node_modules"), { recursive: true });
    symlinkSync(join(store, "tw"), join(root, "app/node_modules/tw"), "dir");
    mkdirSync(join(root, "app/src"), { recursive: true });
    writeFileSync(join(root, "app/src/index.css"), '@import "tw";');
    expect(read("app/src/index.css").sort()).toEqual(
      [join(store, "inner/package.json"), join(store, "tw/package.json")].sort(),
    );
  });

  it("counts the package a relative path into node_modules lands in", () => {
    mkdirSync(join(root, "node_modules/.pnpm/prism@1.0.0/node_modules/prism/themes"), {
      recursive: true,
    });
    writeFileSync(
      join(root, "node_modules/.pnpm/prism@1.0.0/node_modules/prism/package.json"),
      "{}",
    );
    writeFileSync(
      join(root, "node_modules/.pnpm/prism@1.0.0/node_modules/prism/themes/prism.css"),
      "pre { color: red }",
    );
    writeFileSync(
      join(root, "src/index.css"),
      '@import "../node_modules/.pnpm/prism@1.0.0/node_modules/prism/themes/prism.css";',
    );
    expect(read("src/index.css")).toEqual([
      join(root, "node_modules/.pnpm/prism@1.0.0/node_modules/prism/package.json"),
    ]);
  });

  it("reads only real at-rules, in every URL spelling", () => {
    mkdirSync(join(root, "node_modules/dep"), { recursive: true });
    writeFileSync(join(root, "node_modules/dep/package.json"), "{}");
    writeFileSync(join(root, "node_modules/dep/theme.css"), "a { color: red }");
    writeFileSync(join(root, "local.css"), "@import url(deep/base.css);");
    writeFileSync(
      join(root, "src/index.css"),
      [
        // A string that spells an at-rule is not one.
        `a::before { content: '@import "ghost"'; }`,
        // Unquoted url() is followed like the quoted form.
        "@import url(../node_modules/dep/theme.css);",
        // Protocol-relative is remote, like https:.
        '@import url("//fonts.example/theme.css");',
        // `/` is the Vite root, not the file system's.
        '@import "/local.css" screen;',
        "@IMPORT 'tw' layer(base);",
      ].join("\n"),
    );
    expect([...new Set(read("src/index.css"))].sort()).toEqual(
      [
        join(root, "node_modules/deep/package.json"),
        join(root, "node_modules/dep/package.json"),
        join(root, "node_modules/tw/package.json"),
      ].sort(),
    );
  });

  it("throws on an at-rule whose URL it cannot read", () => {
    writeFileSync(join(root, "src/index.css"), "@import theme;");
    expect(() => read("src/index.css")).toThrow(/Cannot read the URL/);
  });

  it("throws when an import resolves to nothing", () => {
    writeFileSync(join(root, "src/index.css"), '@import "missing";');
    expect(() => read("src/index.css")).toThrow(/missing/);
    writeFileSync(join(root, "src/index.css"), '@import "./gone.css";');
    expect(() => read("src/index.css")).toThrow(/gone\.css/);
    // A package import with no stylesheet to land on.
    writeFileSync(join(root, "src/index.css"), '@import "@scope/kit";');
    expect(() => read("src/index.css")).toThrow(/no stylesheet/);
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

describe("viteChunksInMemory (#4014)", () => {
  // Vite from packages/app, linked into a fixture project that splits into an
  // entry chunk and a lazy chunk which imports a package.
  const vite = realpathSync(resolve(import.meta.dirname, "../../packages/app/node_modules/vite"));
  let root: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "karasu-vite-")));
    mkdirSync(join(root, "src"));
    mkdirSync(join(root, "node_modules/dep"), { recursive: true });
    symlinkSync(vite, join(root, "node_modules/vite"), "dir");
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "fx", type: "module" }));
    writeFileSync(
      join(root, "node_modules/dep/package.json"),
      JSON.stringify({ name: "dep", version: "1.2.3", main: "index.js" }),
    );
    writeFileSync(
      join(root, "node_modules/dep/index.js"),
      "export function d(x) { return x.repeat(2); }",
    );
    writeFileSync(
      join(root, "vite.config.mjs"),
      'export default { build: { rollupOptions: { input: "src/main.js" } } };',
    );
    writeFileSync(join(root, "src/main.js"), 'import("./lazy.js").then((m) => console.log(m.l));');
    writeFileSync(
      join(root, "src/lazy.js"),
      'import { d } from "dep";\nexport const l = d(location.hash);',
    );
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("names the chunks as a build run from the package's directory does", async () => {
    // The reference: `vite build` in the fixture, as `build:serve` runs in packages/app.
    execFileSync(process.execPath, [join(vite, "bin/vite.js"), "build", "--logLevel", "silent"], {
      cwd: root,
    });
    const written = readdirSync(join(root, "dist/assets")).sort();
    expect(written.length).toBe(2);
    // This test runs from another directory, where rolldown names the entry
    // chunk differently unless the build moves into the package.
    expect(process.cwd()).not.toBe(root);
    const chunks = await viteChunksInMemory(root, "vite.config.mjs");
    expect(chunks.map((chunk) => chunk.fileName.replace(/^assets\//, "")).sort()).toEqual(written);
    for (const chunk of chunks) {
      expect(Buffer.from(chunk.code).equals(readFileSync(join(root, "dist", chunk.fileName)))).toBe(
        true,
      );
    }
    const packages = chunks.flatMap((chunk) => packagesOfModules(chunk.modules, root));
    expect(packages.map(formatPackage)).toEqual(["dep@1.2.3"]);
  });
});
