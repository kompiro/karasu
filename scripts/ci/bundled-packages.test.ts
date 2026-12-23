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
  type CssReaders,
  cssImportedPackages,
  cssReadersFrom,
  esbuildModulePaths,
  formatPackage,
  noticedPackages,
  packageDirOf,
  packagesOfModules,
  rootOnlyDependencies,
  stylesheetToRead,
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
      // A bundle written with CRLF line ends.
      "// node_modules/semver/index.js\r",
    ].join("\n");
    expect(esbuildModulePaths(code, root)).toEqual([
      "src/extension.ts",
      "node_modules/semver/index.js",
      "node_modules/dep/sub dir/x.js",
      "node_modules/@babel/parser/package.json",
    ]);
  });

  it("reads no line inside a template literal or a block comment", () => {
    const code = [
      "// src/extension.ts",
      "var help = `usage:",
      "// node_modules/ghost/index.js",
      "// node_modules/semver/index.js",
      "`;",
      "/*",
      "// node_modules/ghost/index.js",
      "*/",
    ].join("\n");
    expect(esbuildModulePaths(code, root)).toEqual(["src/extension.ts"]);
  });

  it.each([
    "@dec class A { @dec m() {} }",
    "class A { accessor x = 1; }",
    'import defer * as ns from "x";',
    'import source mod from "x";',
  ])("reads a bundle that keeps the syntax esbuild prints as it is: %s", (syntax) => {
    const code = `// src/extension.ts\n${syntax}\n`;
    expect(esbuildModulePaths(code, root)).toEqual(["src/extension.ts"]);
  });

  it("throws on a bundle it cannot parse", () => {
    expect(() => esbuildModulePaths("// src/extension.ts\nvar = ;\n", root)).toThrow(
      /Unexpected token/,
    );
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

  it("reads no entry frame that a license text spells inside its fence", () => {
    const notices = [
      "# Third-Party Notices",
      "",
      "## a@1.0.0",
      "",
      "License: MIT",
      "",
      "```",
      "Bundled:",
      "",
      "## x@1.0.0",
      "",
      "License: MIT",
      "",
      "```",
      "",
      "## b@2.0.0",
      "",
      "License: MIT",
      "",
      "```",
      "b's license",
      "```",
      "",
    ].join("\n");
    expect(noticedPackages(notices).map(({ name }) => name)).toEqual(["a", "b"]);
  });

  it("needs the whole frame, `License: ` line included, to close a fence or open an entry", () => {
    const notices = [
      "# Third-Party Notices",
      "",
      "## a@1.0.0",
      "",
      "License: MIT",
      "",
      "```",
      "Example:",
      "```",
      "",
      "## x@1.0.0",
      "",
      "is a heading in the license text, not an entry.",
      "```",
      "",
      "## b@2.0.0",
      "",
      "License: MIT",
      "",
    ].join("\n");
    expect(noticedPackages(notices).map(({ name }) => name)).toEqual(["a", "b"]);
  });

  it("throws when the notices end inside a fence", () => {
    const notices = [
      "# Third-Party Notices",
      "",
      "## a@1.0.0",
      "",
      "License: MIT",
      "",
      "```",
      "text",
    ];
    expect(() => noticedPackages(notices.join("\n"))).toThrow(/inside a code fence/);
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
  // Vite from packages/app, linked into a fixture project, so the at-rules
  // resolve with the same resolver a build of the fixture would use.
  const vite = realpathSync(resolve(import.meta.dirname, "../../packages/app/node_modules/vite"));
  let root: string;
  let readers: CssReaders;

  /** Write `content` at `path` under the fixture, making its directories. */
  function put(path: string, content: string): void {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  }

  /** A package `name` under `node_modules`, with `manifest` merged into its package.json. */
  function pkg(name: string, manifest: object, files: Record<string, string> = {}): void {
    put(
      `node_modules/${name}/package.json`,
      JSON.stringify({ name, version: "1.0.0", ...manifest }),
    );
    for (const [file, content] of Object.entries(files)) {
      put(`node_modules/${name}/${file}`, content);
    }
  }

  const manifest = (name: string): string => join(root, "node_modules", name, "package.json");
  const read = async (path: string): Promise<string[]> =>
    [...new Set(await cssImportedPackages(join(root, path), readers))].sort();

  beforeEach(async () => {
    // Real path: the resolver returns real paths.
    root = realpathSync(mkdtempSync(join(tmpdir(), "karasu-css-")));
    put("package.json", JSON.stringify({ name: "fx", type: "module" }));
    mkdirSync(join(root, "node_modules"));
    symlinkSync(vite, join(root, "node_modules/vite"), "dir");
    put(
      "vite.config.mjs",
      `export default { resolve: { alias: [{ find: /^@\\//, replacement: ${JSON.stringify(`${root}/src/`)} }] } };`,
    );
    // tw's stylesheet is its `style` export, which imports a third package.
    pkg(
      "tw",
      { exports: { ".": { style: "./index.css", import: "./index.mjs" } } },
      { "index.css": '@import "deep/base.css";' },
    );
    pkg("deep", {}, { "base.css": "* { margin: 0 }" });
    readers = await cssReadersFrom(root, "vite.config.mjs");
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("follows imports, and package stylesheets, to the packages a stylesheet pulls in", async () => {
    put(
      "src/index.css",
      [
        '@import "tw";',
        '@import url("https://fonts.example/css?family=A");',
        '/* @import "ghost"; */',
        '@import "./parts/a.css" layer(components);',
      ].join("\n"),
    );
    put("src/parts/a.css", '@import "../index.css";');
    expect(await read("src/index.css")).toEqual([manifest("deep"), manifest("tw")].sort());
  });

  it("resolves what the build resolves: a bare sibling, no extension, an alias, `default` and `*` exports", async () => {
    pkg("def", { exports: { ".": { default: "./main.css" } } }, { "main.css": "a {}" });
    pkg("wild", { exports: { "./*": "./dist/*" } }, { "dist/theme.css": "b {}" });
    put(
      "src/index.css",
      [
        // Vite's CSS resolver tries a bare name beside the importer first.
        '@import "tokens.css";',
        // It adds `.css`.
        '@import "./plain";',
        '@import "@/aliased.css";',
        '@import "def";',
        '@import "wild/theme.css";',
      ].join("\n"),
    );
    put("src/tokens.css", '@import "tw";');
    put("src/plain.css", "c {}");
    put("src/aliased.css", "d {}");
    expect(await read("src/index.css")).toEqual(
      [manifest("deep"), manifest("def"), manifest("tw"), manifest("wild")].sort(),
    );
  });

  it("resolves a package stylesheet's imports beside the package's real directory, as under pnpm", async () => {
    // pnpm links node_modules/tw2 to its store directory; tw2's own dependency
    // `inner` sits only beside that directory, not beside the link.
    const store = "node_modules/.pnpm/tw2@1.0.0/node_modules";
    put(`${store}/tw2/package.json`, JSON.stringify({ name: "tw2", style: "./index.css" }));
    put(`${store}/tw2/index.css`, '@import "inner/base.css";');
    put(`${store}/inner/package.json`, JSON.stringify({ name: "inner", version: "1.0.0" }));
    put(`${store}/inner/base.css`, "* { margin: 0 }");
    symlinkSync(join(root, store, "tw2"), join(root, "node_modules/tw2"), "dir");
    put("src/index.css", '@import "tw2";');
    expect(await read("src/index.css")).toEqual(
      [join(root, store, "inner/package.json"), join(root, store, "tw2/package.json")].sort(),
    );
  });

  it("counts the package a relative path into node_modules lands in", async () => {
    pkg("prism", {}, { "themes/prism.css": "pre { color: red }" });
    put("src/index.css", '@import "../node_modules/prism/themes/prism.css";');
    expect(await read("src/index.css")).toEqual([manifest("prism")]);
  });

  it("throws on a Sass import, which it cannot follow", async () => {
    put("src/index.scss", '@use "tw/theme";');
    await expect(read("src/index.scss")).rejects.toThrow(/@use is a Sass import/);
  });

  it("counts the package of a @plugin or @config module without reading it", async () => {
    pkg("kit", {}, { "plugin.js": 'module.exports = "@import \\"ghost\\";";' });
    pkg("cfg", {}, { "tailwind.config.js": "module.exports = {};" });
    put(
      "src/index.css",
      [
        '@plugin "kit/plugin";',
        '@config "cfg/tailwind.config.js";',
        // A local plugin is JavaScript: it is not read as a stylesheet.
        '@plugin "./typography.js";',
      ].join("\n"),
    );
    put("src/typography.js", 'module.exports = { handler() { return "}"; } };\n');
    expect(await read("src/index.css")).toEqual([manifest("cfg"), manifest("kit")].sort());
  });

  it("reads only real at-rules, in every URL spelling", async () => {
    pkg("dep", {}, { "theme.css": "a { color: red }" });
    pkg("hex", {}, { "theme.css": "a { color: blue }" });
    put("local.css", "@import url(deep/base.css);");
    put(
      "src/index.css",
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
        // A comment inside url(), and a CSS hex escape (\\68 is "h").
        '@import url(/* theme */ "\\68 ex/theme.css");',
      ].join("\n"),
    );
    expect(await read("src/index.css")).toEqual(
      [manifest("deep"), manifest("dep"), manifest("hex"), manifest("tw")].sort(),
    );
  });

  it("throws on an at-rule whose URL it cannot read", async () => {
    put("src/index.css", "@import theme;");
    await expect(read("src/index.css")).rejects.toThrow(/Cannot read the URL/);
  });

  it("throws when an import resolves to nothing", async () => {
    put("src/index.css", '@import "missing";');
    await expect(read("src/index.css")).rejects.toThrow(/missing/);
    put("src/index.css", '@import "./gone.css";');
    await expect(read("src/index.css")).rejects.toThrow(/gone\.css/);
    put("src/index.css", '@plugin "./gone.js";');
    await expect(read("src/index.css")).rejects.toThrow(/gone\.js/);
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

  it("follows the imports of every stylesheet type Vite processes, not only .css", async () => {
    mkdirSync(join(root, "node_modules/theme"), { recursive: true });
    writeFileSync(
      join(root, "node_modules/theme/package.json"),
      JSON.stringify({ name: "theme", version: "3.0.0" }),
    );
    writeFileSync(join(root, "node_modules/theme/t.css"), "a { color: red }");
    writeFileSync(join(root, "src/look.pcss"), '@import "theme/t.css";');
    writeFileSync(join(root, "src/main.js"), 'import "./look.pcss";\nconsole.log(1);');
    const chunks = await viteChunksInMemory(root, "vite.config.mjs");
    const packages = chunks.flatMap((chunk) => packagesOfModules(chunk.modules, root));
    expect(packages.map(formatPackage)).toEqual(["theme@3.0.0"]);
  });
});

describe("stylesheetToRead", () => {
  const readers = { isStylesheet: (id: string) => /\.css(?:$|\?)/.test(id) };

  it("reads a stylesheet the build processes, without its query", () => {
    expect(stylesheetToRead("/app/src/index.css", readers)).toBe("/app/src/index.css");
    expect(stylesheetToRead("/app/src/a.css?inline", readers)).toBe("/app/src/a.css");
    expect(stylesheetToRead("/app/src/a.css?used&lang.css", readers)).toBe("/app/src/a.css");
  });

  it("skips a script and a stylesheet imported as raw text", () => {
    expect(stylesheetToRead("/app/src/main.ts", readers)).toBeNull();
    expect(stylesheetToRead("/app/src/a.css?raw", readers)).toBeNull();
    expect(stylesheetToRead("/app/src/a.css?import&raw", readers)).toBeNull();
  });
});
