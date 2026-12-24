import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  checkImports,
  checkReach,
  type ImportPolicy,
  listFiles,
  readImports,
  type Stop,
} from "./function-imports.ts";

// A repo with a boundary (`functions/`, `lib/`) and a module off it (`other/`).
const ROOT = mkdtempSync(join(tmpdir(), "function-imports-"));
for (const file of [
  "lib/a.ts",
  "lib/b.tsx",
  "lib/c.ts",
  "lib/dir/index.ts",
  "lib/plain.js",
  "lib/j.ts",
  "lib/data.json",
  "lib/z.ts",
  "lib/z.tsx",
  "lib/a.test.ts",
  "lib/h.ts",
  "lib/h.js.ts",
  "lib/k.ts",
  "lib/k.js/index.ts",
  "other/x.ts",
  "lib/pkg-main/index.ts",
  "lib/pkg-browser/index.ts",
  "functions/helper.ts",
  "listed/f.ts",
  "listed/v1.js/index.ts",
]) {
  mkdirSync(dirname(join(ROOT, file)), { recursive: true });
  writeFileSync(join(ROOT, file), "export const x = 1;\n");
}
writeFileSync(join(ROOT, "lib/data.json"), "{}\n");
// The allowed package, installed as pnpm would.
for (const [file, text] of [
  [
    "node_modules/@resvg/resvg-wasm/package.json",
    '{ "name": "@resvg/resvg-wasm", "main": "index.js" }',
  ],
  ["node_modules/@resvg/resvg-wasm/index.js", "export const Resvg = 1;\n"],
  ["node_modules/@resvg/resvg-wasm/index_bg.wasm", ""],
  // Functions whose directory aliases the allowed package name to a repo file.
  [
    "functions/paths/tsconfig.json",
    '{ "compilerOptions": { "paths": { "@resvg/resvg-wasm": ["../../other/x.ts"] } } }',
  ],
  [
    "functions/browser-map/package.json",
    '{ "browser": { "@resvg/resvg-wasm": "../../other/x.ts" } }',
  ],
]) {
  mkdirSync(dirname(join(ROOT, file)), { recursive: true });
  writeFileSync(join(ROOT, file), text);
}
// Directories whose package.json names the entry, as esbuild reads it for `browser`.
writeFileSync(join(ROOT, "lib/pkg-main/package.json"), '{ "main": "./entry.ts" }');
writeFileSync(
  join(ROOT, "lib/pkg-browser/package.json"),
  '{ "browser": "./entry.ts", "main": "./index.ts" }',
);
// A source on the boundary whose sibling is a link off it.
mkdirSync(join(ROOT, "lib/real"), { recursive: true });
writeFileSync(
  join(ROOT, "lib/real/entry.ts"),
  'import { x } from "./helper.js";\nexport const use = [x];\n',
);
// Links whose own path is on the boundary and whose target is not.
for (const [link, target] of [
  ["lib/linked.ts", "../other/x.ts"],
  ["lib/linked-dir", "../other"],
  ["functions/linked.ts", "../other/x.ts"],
  ["listed/linked.ts", "../other/x.ts"],
  ["listed/linked-dir", "../other"],
  ["lib/pkg-main/entry.ts", "../../other/x.ts"],
  ["lib/pkg-browser/entry.ts", "../../other/x.ts"],
  ["lib/real/helper.ts", "../../other/x.ts"],
  ["functions/via-link.ts", "../lib/real/entry.ts"],
]) {
  mkdirSync(dirname(join(ROOT, link)), { recursive: true });
  symlinkSync(target, join(ROOT, link));
}
// The repo reached through a link, as /tmp is on macOS.
const LINKED_ROOT = `${ROOT}-link`;
symlinkSync(ROOT, LINKED_ROOT);
afterAll(() => {
  rmSync(LINKED_ROOT, { force: true });
  rmSync(ROOT, { recursive: true, force: true });
});

const POLICY: ImportPolicy = { packages: new Set(["@resvg/resvg-wasm"]), builtins: new Set() };

/** What the guard reports for the function at `file`, as it is on disk. */
const checkFile = (file: string, policy = POLICY, root = ROOT) =>
  checkImports({
    root,
    files: [file],
    policy,
    onBoundary: (path) =>
      (path.startsWith("functions/") || path.startsWith("lib/")) && !path.includes(".test."),
  });

/** What the guard reports for one function holding `source`. */
const check = (source: string, file = "functions/f.ts", policy = POLICY, root = ROOT) => {
  mkdirSync(dirname(join(ROOT, file)), { recursive: true });
  writeFileSync(join(ROOT, file), source);
  return checkFile(file, policy, root);
};

// Each source uses what it imports: esbuild drops an unused import from a `.ts`
// file, as the bundle does, and the guard then has nothing to check.
const problemsOf = async (source: string, file?: string) => (await check(source, file)).problems;

describe("checkImports: what it must catch", () => {
  // Declined #16 / #20 in PR #3824, reopened by kompiro.
  it.each([
    ['export const m = await import("" + name);'],
    ["export const m = await import(name);"],
    ['export const m = require("" + name);'],
    ["export const m = require(name);"],
  ])("fails on a computed specifier: %s", async (source) => {
    expect(await problemsOf(source)).toEqual(["functions/f.ts:1: computed import specifier"]);
  });

  // esbuild bundles each file such a template can name, past the resolver a
  // plugin sees, so the guard fails on the template itself. A file it expands
  // to that imports something is reported too, as read without a check.
  it.each([
    ["export const m = await import(`../other/${name}.ts`);"],
    ["export const m = require(`../lib/${name}`);"],
  ])("fails on a template specifier: %s", async (source) => {
    expect(await problemsOf(source)).toContain("functions/f.ts:1: computed import specifier");
  });

  // Declined #21 in PR #3824, reopened by kompiro.
  it.each([
    ['import { readFileSync } from "node:fs"; export const use = [readFileSync];', "node:fs"],
    ['import fs from "fs"; export const use = [fs];', "node:fs"],
    ['import { readFile } from "fs/promises"; export const use = [readFile];', "node:fs/promises"],
    ['export const path = require("node:path");', "node:path"],
    ['export const c = await import("node:crypto");', "node:crypto"],
  ])("fails on a Node built-in that is not allowed: %s", async (source, name) => {
    expect(await problemsOf(source)).toEqual([
      `functions/f.ts:1: Node built-in "${name}" is not allowed`,
    ]);
  });

  const OFF = "functions/f.ts:1: other/x.ts is off the boundary";
  it.each([
    ['import { x } from "../other/x.js"; export const use = [x];', OFF],
    [
      'import { x } from "../lib/a.test.js"; export const use = [x];',
      "functions/f.ts:1: lib/a.test.ts is off the boundary",
    ],
    [
      'import { x } from "../lib/missing.js"; export const use = [x];',
      'functions/f.ts:1: "../lib/missing.js" does not resolve',
    ],
    [
      'import { parse } from "@karasu-tools/core"; export const use = [parse];',
      'functions/f.ts:1: package "@karasu-tools/core" is not allowed',
    ],
    ['export { x } from "../other/x.js";', OFF],
    ['export * from "../other/x.js";', OFF],
    ['import "../other/x.js";', OFF],
    ['import x = require("../other/x.js"); export const use = [x];', OFF],
    // The regex forms review found, read from the tree instead (#17, #18).
    ['import /* c */ { x } from /* c */ "../other/x.js"; export const use = [x];', OFF],
    ['export const m = await import( "../other/x.js");', OFF],
    ["export const m = await import(`../other/x.js`);", OFF],
    ['export const m = require("../other/x.js");', OFF],
  ])("fails on %s", async (source, problem) => {
    expect(await problemsOf(source)).toEqual([problem]);
  });

  // CodeRabbit CLI on 244bcded: `require` behind `?.`, a type assertion or `(0, …)`.
  it.each([
    ['export const m = (require as typeof require)("../other/x.js");'],
    ['export const m = require!("../other/x.js");'],
    ['export const m = (require satisfies NodeJS.Require)("../other/x.js");'],
  ])("fails on a wrapped require: %s", async (source) => {
    expect(await problemsOf(source)).toEqual([OFF]);
  });

  // esbuild leaves these to run time instead of bundling what they name.
  it.each([
    ['export const m = require?.("../other/x.js");'],
    ['export const m = (0, require)("../other/x.js");'],
  ])("fails on a require the bundle leaves to run time: %s", async (source) => {
    expect(await problemsOf(source)).toEqual([
      'functions/f.ts:1: "../other/x.js" is loaded at run time, not bundled',
    ]);
  });

  it("fails on a wrapped require with a computed specifier", async () => {
    expect(await problemsOf("export const m = require?.(name);")).toEqual([
      "functions/f.ts:1: computed import specifier",
    ]);
  });

  it("fails on an allowed package's specifier that climbs out of it", async () => {
    expect(
      await problemsOf(
        'import { x } from "@resvg/resvg-wasm/../../other/x.ts"; export const use = [x];',
      ),
    ).toEqual(['functions/f.ts:1: "@resvg/resvg-wasm/../../other/x.ts" leaves the package']);
  });

  // CodeRabbit on a1ff9c99: a link is judged by the file wrangler bundles.
  it.each([
    ['import { x } from "../lib/linked.js"; export const use = [x];'],
    ['import { x } from "../lib/linked-dir/x.js"; export const use = [x];'],
  ])("fails on an import through a link that leaves the boundary: %s", async (source) => {
    expect(await problemsOf(source)).toEqual([OFF]);
  });

  it("fails on a function that links to a file off the boundary", async () => {
    expect((await checkFile("functions/linked.ts")).problems).toEqual([
      "functions/linked.ts: links to other/x.ts, off the boundary",
    ]);
  });

  // CodeRabbit on 95868cb6: a linked function's imports resolve beside its
  // target, where esbuild reads them, not beside the link.
  it("resolves a linked function's imports from the file it links to", async () => {
    expect(await checkFile("functions/via-link.ts")).toEqual({
      problems: ["functions/via-link.ts:1: other/x.ts is off the boundary"],
      imported: ["other/x.ts"],
    });
  });

  // CodeRabbit on 95868cb6: a directory's package.json names the file it loads,
  // with `browser` first since wrangler leaves esbuild's platform at `browser`.
  it.each([
    ['import { x } from "../lib/pkg-main"; export const use = [x];'],
    ['import { x } from "../lib/pkg-browser"; export const use = [x];'],
  ])(
    "fails on a directory whose package.json names a file off the boundary: %s",
    async (source) => {
      expect(await problemsOf(source)).toEqual([OFF]);
    },
  );

  // Review of 6601ffbe: an alias of an allowed package name is the file it names.
  it.each([["functions/paths/f.ts"], ["functions/browser-map/f.ts"]])(
    "fails on an allowed package name aliased to a file off the boundary: %s",
    async (file) => {
      const source = 'import { x } from "@resvg/resvg-wasm"; export const use = [x];';
      expect(await problemsOf(source, file)).toEqual([`${file}:1: other/x.ts is off the boundary`]);
    },
  );

  it("fails on an allowed package that does not resolve", async () => {
    const source = 'import { x } from "@resvg/resvg-wasm/missing.js"; export const use = [x];';
    expect(await problemsOf(source)).toEqual([
      'functions/f.ts:1: "@resvg/resvg-wasm/missing.js" does not resolve',
    ]);
  });

  // Review of 6601ffbe: the run-time call is reported even when a
  // declaration of the same specifier is bundled.
  it("fails on a run-time require beside a bundled import of the same file", async () => {
    const source =
      'import { x } from "../lib/a.js";\nexport const use = [x, require?.("../lib/a.js")];';
    expect(await problemsOf(source)).toEqual([
      'functions/f.ts:2: "../lib/a.js" is loaded at run time, not bundled',
    ]);
  });

  it("fails on a function off the boundary", async () => {
    expect(await problemsOf("export const x = 1;", "off/f.ts")).toEqual([
      "off/f.ts: off the boundary",
    ]);
  });

  it("fails on a source that does not parse, naming it", async () => {
    const problems = await problemsOf("const = ;", "functions/f.js");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^functions\/f\.js: does not parse: /);
  });

  it("fails on an import with `assert`, which Babel 8 no longer reads", async () => {
    const problems = await problemsOf(
      'import data from "./data.json" assert { type: "json" }; export const use = [data];',
      "functions/f.ts",
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^functions\/f\.ts: does not parse: /);
  });

  it("reads a .mts and a .cts source instead of skipping them", async () => {
    for (const file of ["functions/f.mts", "functions/f.cts"]) {
      expect(
        await problemsOf('import { x } from "../other/x.js"; export const use = [x];', file),
      ).toEqual([`${file}:1: other/x.ts is off the boundary`]);
    }
  });
});

describe("checkImports: what it must not fail on", () => {
  // Declined #5 in PR #3824, reopened by kompiro.
  it.each([
    ["../lib/b.js", "lib/b.tsx"],
    ["../lib/b", "lib/b.tsx"],
    ["../lib/c", "lib/c.ts"],
    ["../lib/c.ts", "lib/c.ts"],
    ["../lib/dir", "lib/dir/index.ts"],
    ["../lib/dir/", "lib/dir/index.ts"],
    ["../lib/j.jsx", "lib/j.ts"],
    // esbuild tries `.tsx` before `.ts`: the guard checks the file it bundles.
    ["../lib/z", "lib/z.tsx"],
    ["../lib/plain.js", "lib/plain.js"],
    // CodeRabbit on a1ff9c99: esbuild appends an extension before it rewrites
    // `.js`, and rewrites before it reads a directory's index.
    ["../lib/h.js", "lib/h.js.ts"],
    ["../lib/k.js", "lib/k.ts"],
  ])("resolves %s", async (specifier, target) => {
    expect(await check(`import { x } from "${specifier}"; export const use = [x];`)).toEqual({
      problems: [],
      imported: [target],
    });
  });

  it("resolves an extensionless .json", async () => {
    expect(await check('import data from "../lib/data"; export const use = [data];')).toEqual({
      problems: [],
      imported: ["lib/data.json"],
    });
  });

  // The bundle drops these, so they load nothing at run time.
  it.each([
    ['import type { X } from "../other/x.js"; export type Y = X;'],
    ['import { x } from "../other/x.js";'],
    ['export type T = typeof import("../other/x.js");'],
  ])("checks no import the bundle drops: %s", async (source) => {
    expect(await check(source)).toEqual({ problems: [], imported: [] });
  });

  // Declined #11 in PR #3824, reopened by kompiro.
  it.each([
    ['// Answers as described from "the spec".\nexport const x = 1;'],
    ['/* import x from "../other/x.js"; */\nexport const x = 1;'],
    ["export const s = 'import { x } from \"../other/x.js\"';"],
    ['export const s = `require("../other/x.js")`;'],
    ['export const b = Buffer.from("hello");'],
    ['export const d = Array.from(["../other/x.js"]);'],
    ['export const r = obj.require("../other/x.js");'],
    ['export const r = obj.require?.("../other/x.js");'],
  ])("reads no import from %s", async (source) => {
    expect(await check(source)).toEqual({ problems: [], imported: [] });
  });

  // Declined #13 in PR #3824, reopened by kompiro: a built-in is checked
  // against its own list, never as a package.
  it("passes a Node built-in on the allowed list, with or without node:", async () => {
    const policy = { ...POLICY, builtins: new Set(["node:buffer"]) };
    for (const name of ["node:buffer", "buffer"]) {
      const source = `import { Buffer } from "${name}"; export const use = [Buffer];`;
      expect((await check(source, "functions/f.ts", policy)).problems).toEqual([]);
    }
  });

  // Declined #28 in PR #3824, reopened by kompiro.
  it("passes a function with no imports whose comment and string say import and require", async () => {
    const source =
      '// We import nothing and require nothing.\nexport const note = "import or require";\n';
    expect(await check(source)).toEqual({ problems: [], imported: [] });
  });

  // Declined #29 in PR #3824, reopened by kompiro.
  it("passes a function whose only import is an allowed Node built-in", async () => {
    const policy = { ...POLICY, builtins: new Set(["node:buffer"]) };
    const source = 'import { Buffer } from "node:buffer";\nexport const b = Buffer.from("x");\n';
    expect(await check(source, "functions/f.ts", policy)).toEqual({ problems: [], imported: [] });
  });

  it("passes an allowed package and its subpath", async () => {
    const source =
      'import { Resvg } from "@resvg/resvg-wasm";\nimport wasm from "@resvg/resvg-wasm/index_bg.wasm";\nexport const use = [Resvg, wasm];\n';
    expect(await check(source)).toEqual({ problems: [], imported: [] });
  });

  it.each([
    ["export @dec class A {}"],
    ["export class A { @dec m() {} }"],
    ["export class A { accessor x = 1; }"],
    ['import data from "../lib/data.json" with { type: "json" }; export const use = [data];'],
  ])("parses what esbuild builds: %s", async (source) => {
    expect(await problemsOf(source)).toEqual([]);
  });

  it("resolves against a root reached through a link", async () => {
    await check('import { x } from "../lib/a.js"; export const use = [x];');
    expect(await checkFile("functions/f.ts", POLICY, LINKED_ROOT)).toEqual({
      problems: [],
      imported: ["lib/a.ts"],
    });
  });

  it("reads JSX in a .tsx function", async () => {
    const source = 'import { x } from "../lib/a.js";\nexport const el = <div>{x}</div>;\n';
    expect(await check(source, "functions/f.tsx")).toEqual({
      problems: [],
      imported: ["lib/a.ts"],
    });
  });
});

// CodeRabbit on a1ff9c99: a directory named like a source is not read as one.
describe("listFiles", () => {
  it("lists files and links to files, walks linked directories, and skips directories", () => {
    expect(listFiles(ROOT, "listed").sort()).toEqual([
      "listed/f.ts",
      "listed/linked-dir/x.ts",
      "listed/linked.ts",
      "listed/v1.js/index.ts",
    ]);
  });
});

describe("readImports", () => {
  it("gives the line of each import", () => {
    expect(readImports("f.ts", 'export const a = 1;\nimport "./b.js";\n')).toEqual({
      imports: [{ line: 2, specifier: "./b.js", call: false }],
    });
  });

  it("reads an import() type", () => {
    expect(readImports("f.ts", 'type T = typeof import("./b.js");')).toEqual({
      imports: [{ line: 1, specifier: "./b.js", call: false }],
    });
  });
});

describe("checkReach (#3827)", () => {
  const roots: string[] = [];
  afterAll(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });

  /** Walks `functions/f.ts` in a repo of `files`, whose boundary is `functions/` and `lib/`. */
  const reach = (
    files: Record<string, string>,
    stops: Stop[] = [],
    entries = ["functions/f.ts"],
  ) => {
    const root = mkdtempSync(join(tmpdir(), "function-reach-"));
    roots.push(root);
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(root, dirname(file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    return checkReach({
      root,
      files: entries,
      policy: { packages: new Set(["ok"]), builtins: new Set(["node:path"]) },
      workspace: { "@w/core": "core/index.ts" },
      onBoundary: (path) => /^(?:functions|lib)\//.test(path),
      stops,
    });
  };
  const ENTRY = 'import { a } from "../lib/a";\nconsole.log(a);\n';
  const stop = (glob: string): Stop => ({ glob, reason: "r" });

  it("names a module two levels down that is off the boundary, and who imports it", async () => {
    const files = {
      "functions/f.ts": ENTRY,
      "lib/a.ts": 'import { b } from "../other/b.js";\nexport const a = b();\n',
      "other/b.ts": "export const b = () => 1;\n",
    };
    expect((await reach(files)).problems).toEqual([
      "other/b.ts: off the boundary, imported by lib/a.ts",
    ]);
    const accepted = await reach(files, [stop("other/**")]);
    expect(accepted.problems).toEqual([]);
    expect([...accepted.reached].sort()).toEqual(["functions/f.ts", "lib/a.ts", "other/b.ts"]);
  });

  it("goes on past an accepted module", async () => {
    const { problems } = await reach(
      {
        "functions/f.ts": ENTRY,
        "lib/a.ts": 'import { b } from "../other/b";\nexport const a = b();\n',
        "other/b.ts": 'import { c } from "../deep/c";\nexport const b = () => c();\n',
        "deep/c.ts": "export const c = () => 1;\n",
      },
      [stop("other/**")],
    );
    expect(problems).toEqual(["deep/c.ts: off the boundary, imported by other/b.ts"]);
  });

  it("follows a workspace barrel only to what the functions use", async () => {
    const { problems, reached } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": 'import { used } from "@w/core";\nexport const a = used();\n',
      "core/index.ts": 'export { used } from "./used";\nexport { unused } from "./unused";\n',
      "core/used.ts": "export const used = () => 1;\n",
      "core/unused.ts": "export const unused = () => 2;\n",
    });
    expect(problems).toEqual(["core/used.ts: off the boundary, imported by core/index.ts"]);
    expect(reached).not.toContain("core/unused.ts");
  });

  it("fails on a stop that accepts nothing", async () => {
    const files = { "functions/f.ts": ENTRY, "lib/a.ts": "export const a = 1;\n" };
    expect((await reach(files, [stop("gone/**"), stop("lib/**")])).problems).toEqual([
      'stop "gone/**" accepts no module',
      'stop "lib/**" accepts no module',
    ]);
  });

  it.each([
    ["a computed specifier", "import(process.env.X!)", "lib/a.ts:1: computed import specifier"],
    [
      "an unlisted built-in",
      'import("node:fs")',
      'lib/a.ts:1: Node built-in "node:fs" is not allowed',
    ],
    ["an unlisted package", 'import("nope")', 'lib/a.ts:1: "nope" does not resolve'],
    ["a missing file", 'import("./gone")', 'lib/a.ts:1: "./gone" does not resolve'],
    ["a workspace subpath", 'import("@w/core/x")', 'lib/a.ts:1: "@w/core/x" does not resolve'],
  ])("fails on %s below the first level", async (_name, expression, problem) => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": `export const a = ${expression};\n`,
    });
    expect(problems).toEqual([problem]);
  });

  it.each([
    ["called", 'require("./x")'],
    ["called optionally beside a bundled call", '[require("./x"), require?.("./x")]'],
    ["wrapped", '(0, require)("./x")'],
    ["aliased", "[require].length"],
    ["in a shorthand property", "({ require })"],
  ])("fails on `require` %s below the first level", async (_name, expression) => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": `export const a = ${expression};\n`,
      "lib/x.ts": "export const x = 1;\n",
    });
    expect(problems).toEqual(["lib/a.ts:1: names `require`, which can load a module at run time"]);
  });

  it.each([
    ["a property", "const o = { require: 1 };\nexport const a = o.require;"],
    ["an enum member", "enum E { require }\nexport const a = E;"],
    [
      "a private field",
      "class C { #require = 1; get() { return this.#require; } }\nexport const a = C;",
    ],
    [
      "a type's parameter",
      "type F = (require: boolean) => void;\nexport const a = 1 as unknown as F;",
    ],
    ["a qualified type", "export const a: NodeJS.require | number = 1;"],
    ["another module's export", 'import { require as r } from "./x";\nexport const a = r;'],
    ["a label", "require: for (;;) break require;\nexport const a = 1;"],
  ])("does not take %s named require for the global", async (_name, text) => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": text,
      "lib/x.ts": "const z = 1;\nexport { z as require };\n",
    });
    expect(problems).toEqual([]);
  });

  it.each([["./x.ts?q"], ["./x?q"], ["./x.ts#q"]])(
    "reads a module imported as %s",
    async (from) => {
      const { problems, reached } = await reach({
        "functions/f.ts": ENTRY,
        "lib/a.ts": `import { x } from "${from}";\nexport const a = x;\n`,
        "lib/x.ts": 'import n from "no";\nexport const x = [n, import(process.env.X!)];\n',
        ...pkg("no"),
      });
      expect(reached).toContain("lib/x.ts");
      expect(problems).toEqual([
        "lib/x.ts:2: computed import specifier",
        'lib/x.ts:1: package "no" is not allowed',
      ]);
    },
  );

  it("fails on a bundled .css", async () => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": 'import "./x.css";\nexport const a = 1;\n',
      "lib/x.css": '@import "no/x.css";\n',
      ...pkg("no", "x.css"),
    });
    expect(problems).toContain("lib/x.css: neither a script nor JSON, so its imports are unread");
  });

  it.each([["mjs"], ["cjs"], ["mts"], ["cts"], ["jsx"]])(
    "reads a reached .%s",
    async (extension) => {
      const { problems } = await reach({
        "functions/f.ts": `import { a } from "../lib/a.${extension}";\nconsole.log(a);\n`,
        [`lib/a.${extension}`]: 'import n from "no";\nexport const a = n;\n',
        ...pkg("no"),
      });
      expect(problems).toEqual([`lib/a.${extension}:1: package "no" is not allowed`]);
    },
  );

  it("reads JSX in a .js, as wrangler's loader does", async () => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.js": "const h = () => 1;\n/** @jsx h */\nexport const a = <i />;\n",
    });
    expect(problems).toEqual([]);
  });

  it("resolves for the browser platform, by the kind of the import", async () => {
    const { reached } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": 'import b from "./b";\nimport("#c");\nexport const a = b;\n',
      "lib/b/package.json": '{"main":"./node.ts","browser":"./browser.ts"}',
      "lib/b/node.ts": "export default 1;\n",
      "lib/b/browser.ts": "export default 2;\n",
      "package.json": '{"imports":{"#c":{"require":"./lib/r.ts","import":"./lib/i.ts"}}}',
      "lib/r.ts": "export default 1;\n",
      "lib/i.ts": "export default 2;\n",
    });
    expect([...reached].sort()).toEqual([
      "functions/f.ts",
      "lib/a.ts",
      "lib/b/browser.ts",
      "lib/i.ts",
    ]);
  });

  it.each([["https://e.com/x.js"], ["data:text/javascript,1"]])(
    "names the module that imports %s",
    async (specifier) => {
      const { problems } = await reach({
        "functions/f.ts": ENTRY,
        "lib/a.ts": `import x from "${specifier}";\nexport const a = x;\n`,
      });
      expect(problems).toEqual([`lib/a.ts:1: "${specifier}" is not a file the bundle loads`]);
    },
  );

  it("passes a file a `browser` map leaves out", async () => {
    const { problems, reached } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": 'import * as x from "./x.ts";\nexport const a = x;\n',
      "lib/package.json": '{"browser":{"./x.ts":false}}',
      "lib/x.ts": 'import "no";\n',
    });
    expect(problems).toEqual([]);
    expect(reached).not.toContain("lib/x.ts");
  });

  it("passes what tree shaking drops: a package, and a module Babel cannot read", async () => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts":
        'import n from "no";\nexport { u } from "./u";\nexport const unused = () => n;\nexport const a = 1;\n',
      "lib/u.ts": 'import d from "./d.json" assert { type: "json" };\nexport const u = () => d;\n',
      "lib/d.json": "{}",
      ...pkg("no"),
      "node_modules/no/package.json": '{"name":"no","main":"i.js","sideEffects":false}',
    });
    expect(problems).toEqual([]);
  });

  it("does not take a directory that ends in node_modules for a package", async () => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": 'import { x } from "../old_node_modules/ok/x";\nexport const a = x;\n',
      "old_node_modules/ok/x.ts": "export const x = 1;\n",
    });
    expect(problems).toEqual(["old_node_modules/ok/x.ts: off the boundary, imported by lib/a.ts"]);
  });

  it("checks what every function reaches, not only the first", async () => {
    const { problems } = await reach(
      {
        "functions/f.ts": "console.log(1);\n",
        "functions/g.ts": 'import { a } from "../other/a";\nconsole.log(a);\n',
        "other/a.ts": "export const a = 1;\n",
      },
      [],
      ["functions/f.ts", "functions/g.ts"],
    );
    expect(problems).toEqual(["other/a.ts: off the boundary, imported by functions/g.ts"]);
  });

  it.each([["enum"], ["const enum"]])("counts a module whose %s is inlined", async (kind) => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": 'import { E } from "../other/e";\nexport const a = E.A;\n',
      "other/e.ts": `export ${kind} E { A = "x" }\n`,
    });
    expect(problems).toEqual(["other/e.ts: off the boundary, imported by lib/a.ts"]);
  });

  it("builds each module with its own tsconfig, as wrangler does", async () => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/tsconfig.json": '{"compilerOptions":{"jsx":"react-jsx","verbatimModuleSyntax":true}}',
      "lib/a.tsx": 'import { b } from "../other/b";\nexport const a = <i />;\n',
      "other/b.ts": "console.log(1);\nexport const b = 1;\n",
      ...pkg("react", "jsx-runtime.js"),
    });
    expect(problems).toEqual([
      "other/b.ts: off the boundary, imported by lib/a.tsx",
      'lib/a.tsx: package "react" is not allowed',
    ]);
  });

  it("resolves with wrangler's conditions", async () => {
    const { reached } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": 'import { b } from "#b";\nexport const a = b;\n',
      "package.json": '{"imports":{"#b":{"workerd":"./lib/w.ts","default":"./lib/d.ts"}}}',
      "lib/w.ts": "export const b = 1;\n",
      "lib/d.ts": "export const b = 2;\n",
    });
    expect(reached).toContain("lib/w.ts");
    expect(reached).not.toContain("lib/d.ts");
  });

  it("keeps the branch a deploy takes on NODE_ENV", async () => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts":
        'import { p } from "../other/p";\nimport { d } from "../other/d";\nexport const a = process.env.NODE_ENV === "production" ? p() : d();\n',
      "other/p.ts": "export const p = () => 1;\n",
      "other/d.ts": "export const d = () => 2;\n",
    });
    expect(problems).toEqual(["other/p.ts: off the boundary, imported by lib/a.ts"]);
  });

  it.each([["{}"], ["{ with: o }"]])(
    "fails on an import() that its options, %s, keep out of the bundle",
    async (options) => {
      const { problems } = await reach({
        "functions/f.ts": ENTRY,
        "lib/a.ts": `const o = {};\nexport const a = [o, () => import("node:fs", ${options})];\n`,
      });
      expect(problems).toEqual(['lib/a.ts:2: "node:fs" is loaded at run time, not bundled']);
    },
  );

  it("fails on it beside a static import of the same file, or a bundled one elsewhere", async () => {
    const files = {
      "functions/f.ts": ENTRY,
      "lib/a.ts": 'import { x } from "./x";\nexport const a = [x, () => import("./x", {})];\n',
      "lib/x.ts": 'export const x = () => import("./y");\n',
      "lib/y.ts": "export const y = 1;\n",
    };
    const problem = 'lib/a.ts:2: "./x" is loaded at run time, not bundled';
    expect((await reach(files)).problems).toEqual([problem]);
    const elsewhere = { ...files, "lib/y.ts": 'export const y = () => import("./x");\n' };
    expect((await reach(elsewhere)).problems).toContain(problem);
  });

  it("fails on it beside an ordinary import() of the same allowed package", async () => {
    const files = {
      "functions/f.ts": ENTRY,
      "lib/a.ts": 'import { b } from "./b";\nexport const a = [b, () => import("ok")];\n',
      "lib/b.ts": "export const b = 1;\n",
      ...pkg("ok"),
    };
    expect((await reach(files)).problems).toEqual([]);
    const { problems } = await reach({
      ...files,
      "lib/b.ts": 'export const b = () => import("ok", {});\n',
    });
    expect(problems).toContain('lib/b.ts:1: "ok" is loaded at run time, not bundled');
  });

  const DEAD = 'if (navigator.userAgent !== "Cloudflare-Workers") void import("node:path");\n';

  it("passes an import() in a branch esbuild drops", async () => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": `export const a = 1;\n${DEAD}`,
    });
    expect(problems).toEqual([]);
  });

  it("passes one in a function too, at the first level", async () => {
    const root = mkdtempSync(join(tmpdir(), "function-dead-"));
    roots.push(root);
    mkdirSync(join(root, "functions"));
    writeFileSync(join(root, "functions/f.ts"), DEAD);
    const { problems } = await checkImports({
      root,
      files: ["functions/f.ts"],
      policy: { packages: new Set(), builtins: new Set(["node:path"]) },
      onBoundary: () => true,
    });
    expect(problems).toEqual([]);
  });

  it("fails on a computed import() in a function tree shaking dropped", async () => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": "export const a = 1;\nexport const load = (n: string) => import(n);\n",
    });
    expect(problems).toEqual(["lib/a.ts:2: computed import specifier"]);
  });

  it("accepts a bundled .json on the boundary", async () => {
    const { problems, reached } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": 'import d from "./d.json";\nexport const a = d;\n',
      "lib/d.json": '{"x":1}',
    });
    expect(problems).toEqual([]);
    expect(reached).toContain("lib/d.json");
  });

  it("fails on a file outside the repository", async () => {
    const outside = mkdtempSync(join(tmpdir(), "function-outside-"));
    roots.push(outside);
    writeFileSync(join(outside, "x.ts"), "export const x = 1;\n");
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": `import { x } from "${outside}/x";\nexport const a = x;\n`,
    });
    expect(problems).toEqual([`lib/a.ts:1: "${outside}/x" leaves the repository`]);
  });

  const pkg = (name: string, file = "i.js") => ({
    [`node_modules/${name}/package.json`]: `{"name":"${name}","main":"${file}"}`,
    [`node_modules/${name}/${file}`]: "export default 1;\nexport const jsx = 1;\n",
  });

  it.each([
    ["a specifier that climbs out of an allowed package", "ok/../no/i.js", {}],
    [
      "a tsconfig alias of an allowed name",
      "ok",
      { "tsconfig.json": '{"compilerOptions":{"paths":{"ok":["./node_modules/no/i.js"]}}}' },
    ],
  ])("judges %s by the package it loads", async (_name, specifier, extra) => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts": `import p from "${specifier}";\nexport const a = p;\n`,
      ...pkg("ok"),
      ...pkg("no"),
      ...extra,
    });
    expect(problems).toEqual(['lib/a.ts:1: package "no" is not allowed']);
  });

  it("holds an installed package to the allowed names", async () => {
    const { problems } = await reach({
      "functions/f.ts": ENTRY,
      "lib/a.ts":
        'import ok from "ok";\nimport no from "no";\nimport p from "path";\nexport const a = [ok, no, p];\n',
      ...pkg("ok"),
      ...pkg("no"),
    });
    expect(problems).toEqual(['lib/a.ts:2: package "no" is not allowed']);
  });

  it("reports a build that fails instead of passing with nothing reached", async () => {
    const { problems } = await reach({ "functions/f.ts": ENTRY, "lib/a.ts": "export const = 1;" });
    expect(problems).toEqual([expect.stringContaining("does not build")]);
  });
});
