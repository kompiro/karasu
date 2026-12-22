import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import * as core from "../../packages/core/src/index.js";
import {
  CORE,
  type NotAConsumer,
  consumerRoots,
  convenienceTwins,
  principledApiProblems,
  reachesCore,
} from "./consumer-principled-api.js";
import { ROOT, SCRIPT_FILE, TEST_FILE, trackedFiles } from "./source-ast.js";

// Where karasu is called from outside, the principled twin of a core API is
// the default: `compileProject` resolves `import`s, `compile` reads one text
// and leaves them unresolved (#239, TPL-239). This fails on any import of a
// convenience twin into a consumer's non-test source, unless the name sits on
// an import of its own under
// `// oxlint-disable-next-line no-restricted-imports -- <reason>`.
//
// Nothing here is a hand-kept list:
// - the twins are read from core's exports: every function `X` beside an
//   `XProject` is the convenience side, so a new pair is banned in the commit
//   that adds it;
// - the consumers are every workspace package whose package.json names core
//   in `dependencies`, `devDependencies` or `peerDependencies` (the CLI bundles
//   core from `devDependencies`), plus `functions/` while it reaches core
//   or a consumer by any load form (`import`, `import type`, `export … from`,
//   `export * from`, `import()`, `require()`, an `import("…")` type), by name
//   or by path (a tsconfig `paths` alias read as TypeScript reads it; a
//   specifier that is no path, alias or installed package fails). A new
//   package that depends on core is scanned at once;
//   leaving it out takes an entry in NOT_CONSUMERS with a reason.
//
// `consumer-principled-api.ts` says how each form is read. The source read is
// every `.ts` / `.tsx` / `.js`-family file and the code of every `.astro` file
// (the frontmatter, and the `<script>` elements the browser runs: no `type`, an
// empty one or a JavaScript one, as Astro's compiler finds them). Core is
// reached by its package name, or by a `../` path to core's directory, its
// `src` or `src/index` (read as core itself, which is how docs-site's scripts
// reach it); a path further into core's source is refused outright. Refused
// besides a twin import:
// - core reached through a tsconfig `paths` alias, in any load form: oxlint
//   reads the specifier as written, so through an alias it can see neither a
//   twin nor an opt-out. Load core by its name instead;
// - a namespace import of core or `export *` from it (the check cannot see
//   which names are then used);
// - a runtime `import()` / `require()` of core for a twin, or one whose names
//   cannot be read. A lazy load of a principled name passes when the names
//   are destructured (`const { compileProject } = await import(core)`, also in
//   `.then`) or read as a member (`(await import(core)).compileProject`). A
//   cast, `!`, `satisfies` or parentheses around the load are not an await:
//   `(import(core) as X).then(({ compile }) => …)` reads `compile`. A load
//   whose value nobody reads (`void import(core)`) uses no name. A lazy twin
//   has no opt-out: import it statically under one;
// - an opt-out that names no rule, gives no reason, is not a next-line disable
//   on a one-name import of a twin, covers two core imports on one line, no
//   longer silences anything (oxlint runs
//   with `--report-unused-disable-directives`), or names
//   `no-restricted-imports` on a line whose core import was deleted: on a
//   line that imports nothing, or above another module's import that the
//   repo's own lint (`.oxlintrc.json`, run the same way) does not restrict
//   either. One the repo's lint still uses serves its rule and passes. What
//   an opt-out covers is what oxlint silences with it: a block disable runs
//   to the `enable` that closes it, so one closed before any core import is
//   not this check's;
// - commander's `.parse()` (#507) on a name that holds a `Command`: one
//   imported from commander, typed with its type, assigned or initialised
//   from one (fields `this.x` included), or returned by a function or method.
//
// What it does not see: a twin named some other way than `X` / `XProject`; a
// twin reached through another workspace package that re-exports it; a
// runtime load whose specifier is computed (`import(\`./${locale}.ts\`)`,
// `import(pathToFileURL(p).href)`), which is let through so ordinary lazy
// loading passes; and commander's `parse` reached through destructuring
// (`const { parse } = p`), `.call` / `.apply`, an untyped value from another
// module, or a name the file also uses for something else (names are matched
// per file, without scopes).

/** Workspace packages that depend on core and are not scanned, with why. */
const NOT_CONSUMERS: NotAConsumer[] = [];

const CONVENIENCE = convenienceTwins(core as Record<string, unknown>);

const sourceFiles = (roots: string[]) =>
  trackedFiles(roots).filter((f) => SCRIPT_FILE.test(f) && !TEST_FILE.test(f));

const work = mkdtempSync(join(tmpdir(), "karasu-principled-api-test-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

let probeCount = 0;
/** Check one probe file and return the lines it was refused on. */
function refusedLines(text: string, name = "probe.ts", tsconfig?: string): number[] {
  const dir = join(work, `p${probeCount++}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), text);
  if (tsconfig !== undefined) writeFileSync(join(dir, "tsconfig.json"), tsconfig);
  // Stands in for the repo's lint: it restricts one other module.
  writeFileSync(
    join(dir, "repo-oxlintrc.json"),
    JSON.stringify({
      rules: { "no-restricted-imports": ["error", { paths: [{ name: "react/jsx-runtime" }] }] },
    }),
  );
  return principledApiProblems(dir, [name], CONVENIENCE, join(dir, "repo-oxlintrc.json"))
    .map((p) => Number(/:(\d+):/.exec(p)?.[1]))
    .sort((a, b) => a - b);
}

describe("consumers of karasu import the principled core API (TPL-239)", () => {
  it("reads the twins from core's exports and the consumers from the workspace", () => {
    // Not vacuous: #239's own pair is among the twins, and the consumers
    // include every package that calls karasu from outside.
    expect(CONVENIENCE).toContain("compile");
    expect(CONVENIENCE).toContain("buildAllViewsSvg");
    const roots = consumerRoots(NOT_CONSUMERS);
    for (const dir of ["app", "cli", "lsp", "nest", "vscode"]) {
      expect(roots).toContain(`packages/${dir}`);
    }
    expect(roots).not.toContain("packages/core");
    expect(NOT_CONSUMERS.filter((e) => e.reason.trim() === "")).toEqual([]);
  });

  it("refuses every form of reaching a twin", () => {
    const lines = [
      `import { compile } from "${CORE}";`,
      `import { compile as c2 } from "${CORE}";`,
      `import * as k from "${CORE}";`,
      `export { buildAllViewsSvg } from "${CORE}";`,
      `export * from "${CORE}";`,
      `import type { compile as t1 } from "${CORE}";`,
      `import { type buildAllViewsSvg as t2 } from "${CORE}";`,
      `import { x } from "../../core/src/compile/compile.js";`,
      `import {`,
      `  compileProject,`,
      `  compile as c3,`,
      `} from "${CORE}";`,
      `export * as ns from "${CORE}";`,
      `const a = await import("${CORE}");`,
      `const b = require("${CORE}");`,
      `import c = require("${CORE}");`,
      `const d = await import(name);`,
      `const e = await import("./sibling.js");`,
      `import { compileProject as ok } from "${CORE}";`,
      `export { compile as c5 } from "../../../core/src/index.ts";`,
      `export { compileProject as ok2 } from "../../../core/src/index.ts";`,
      `import * as k2 from "../../core/src/index.js";`,
      `import { compile as c6 } from "../../core";`,
      `import { buildAllViewsSvg as b6 } from "../../../core/src/";`,
      `import { compileProject as ok3 } from "../../core";`,
    ];
    // 14, 15: a runtime load whose names cannot be read; 17: a computed
    // specifier, let through.
    expect(refusedLines(lines.join("\n"))).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 11, 13, 14, 15, 16, 20, 22, 23, 24,
    ]);
  });

  it("judges a runtime load of core by the names it reads, and lets a computed specifier through", () => {
    const lines = [
      `const { compileProject } = await import("${CORE}");`,
      `const { compile } = await import("${CORE}");`,
      `const run = (await import("${CORE}")).compileProject;`,
      `const bad = (await import("${CORE}")).buildAllViewsSvg;`,
      `import("${CORE}").then(({ compileProject: cp }) => cp);`,
      `import("${CORE}").then(({ compile: c }) => c);`,
      `import("${CORE}").then((m) => m.compile);`,
      `const { compile: r } = require("${CORE}");`,
      `const { ...rest } = await import("${CORE}");`,
      `const lazy = await import("../../core/src/compile/compile.js");`,
      `export const loadCatalog = (l: string) => import(\`./\${l}.ts\`);`,
      `const url = await import(pathToFileURL(p).href);`,
      `const chunk = await import("./chunk.js");`,
      `(import("${CORE}")!).then(({ compile: n }) => n);`,
      `(import("${CORE}") as Promise<unknown>).then(({ compile: a }) => a);`,
      `(import("${CORE}") satisfies Promise<unknown>).then(({ compileProject: s }) => s);`,
      `void import("${CORE}");`,
      `const { compile: w } = (await import("${CORE}")) satisfies object;`,
    ];
    // 10 is reported by both readers. 14 and 15: a wrapper is not an await,
    // so `then` is the method and the callback names the twin. 17 reads no
    // name.
    expect(refusedLines(lines.join("\n"))).toEqual([2, 4, 6, 7, 8, 9, 10, 10, 14, 15, 18]);
  });

  it("takes an opt-out only as a reasoned next-line disable on a one-name twin import that it still silences", () => {
    const lines = [
      `// oxlint-disable-next-line no-restricted-imports -- one text by design`,
      `import { compile } from "${CORE}";`,
      `// oxlint-disable-next-line no-restricted-imports`,
      `import { buildAllViewsSvg } from "${CORE}";`,
      `// oxlint-disable-next-line no-restricted-imports -- one text by design`,
      `import { compile as c2, buildAllViewsSvg as b2 } from "${CORE}";`,
      `/* oxlint-disable no-restricted-imports -- a block */`,
      `import { compile as c3 } from "${CORE}";`,
      `// oxlint-disable-next-line no-restricted-imports -- left behind`,
      `import { compileProject } from "${CORE}";`,
      `// oxlint-disable-next-line no-console -- another rule`,
      `console.log(1);`,
      `import {`,
      `  compileProject as cp2,`,
      `  // oxlint-disable-next-line no-restricted-imports -- inside a multi-name import`,
      `  compile as c4,`,
      `} from "${CORE}";`,
      `// oxlint-disable-next-line no-restricted-imports -- the repo's rule for another module`,
      `import { jsx } from "react/jsx-runtime";`,
      `// oxlint-disable-next-line no-restricted-imports -- its import was deleted`,
      `const afterDeletion = 1;`,
      `// oxlint-disable-next-line -- no rule named`,
      `import { buildAllViewsSvg as b3 } from "${CORE}";`,
      `// oxlint-disable-next-line -- another rule's blanket, on no core import`,
      `const other = 1;`,
      `// oxlint-disable-next-line no-restricted-imports -- its core import was deleted, another moved up`,
      `import { decodeShare } from "./inline-share.js";`,
    ];
    // 3: no reason; 5: two names under one reason; 7: a block disable; 9:
    // silences nothing, and sits above no twin; 15: inside a multi-name
    // import; 20: sits on no import; 22: names no rule; 26: above another
    // module's import that neither this check nor the repo's lint restricts.
    // 18 serves the repo's own rule for another module, and 24 another rule:
    // neither is refused.
    expect(refusedLines(lines.join("\n"))).toEqual([3, 5, 7, 9, 9, 15, 20, 22, 26]);
  });

  it("matches an opt-out to the core imports oxlint silences with it", () => {
    const lines = [
      `// oxlint-disable-next-line no-restricted-imports -- one reason for two`,
      `import { compile } from "${CORE}"; import { buildAllViewsSvg } from "${CORE}";`,
      `/* oxlint-disable no-restricted-imports -- the repo's rule for another module */`,
      `import { jsx } from "react/jsx-runtime";`,
      `/* oxlint-enable no-restricted-imports */`,
      `// oxlint-disable-next-line no-restricted-imports -- one text by design`,
      `import { compile as c2 } from "${CORE}";`,
      `/* oxlint-disable no-restricted-imports -- closed, but around a twin */`,
      `import { buildAllViewsSvg as b2 } from "${CORE}";`,
      `/* oxlint-enable no-restricted-imports */`,
      `/* oxlint-disable no-restricted-imports -- an enable with no rule does not close it */`,
      `/* oxlint-enable */`,
      `import { compile as c3 } from "${CORE}";`,
    ];
    // 1: one next-line opt-out silences both imports on its line. 3 is closed
    // before the next core import, so 6 is that import's own; 8 is closed
    // too, but covers a twin; 11 stays open past an enable that names no
    // rule (oxlint closes a rule's disable only by an enable of that rule).
    expect(refusedLines(lines.join("\n"))).toEqual([1, 8, 11]);
  });

  it("refuses core reached through a tsconfig alias, in every load form", () => {
    const tsconfig = JSON.stringify({
      compilerOptions: {
        paths: {
          "@core": ["../core/src/index.ts"],
          "@core/*": ["../core/src/*"],
          "@app/*": ["./app/*"],
        },
      },
    });
    const lines = [
      `import { compile } from "@core";`,
      `import { compileProject } from "@core";`,
      `export { buildAllViewsSvg } from "@core";`,
      `import { x } from "@core/compile/compile.js";`,
      `const { compile: c } = await import("@core");`,
      `const r = require("@core/compile/compile.js");`,
      `import k = require("@core");`,
      `// oxlint-disable-next-line no-restricted-imports -- an opt-out cannot work through an alias`,
      `import { compile as c2 } from "@core";`,
      `import { thing } from "@app/x.js";`,
    ];
    // oxlint reads the specifier as written, so the tree pass refuses each
    // alias to core (2 too: load core by its name), and 8 silences nothing.
    expect(refusedLines(lines.join("\n"), "probe.ts", tsconfig)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
  });

  it("reads the scripts of an .astro file, an empty type included", () => {
    const lines = [
      `---`,
      `const example = "<script>import('${CORE}')</script>";`,
      `---`,
      `<script type="">const { compile } = await import("${CORE}");</script>`,
      `<script type="application/ld+json">{ "compile": "${CORE}" }</script>`,
    ];
    expect(refusedLines(lines.join("\n"), "probe.astro")).toEqual([4]);
  });

  it("refuses commander's parse() on each way a name can hold a Command", () => {
    const lines = [
      `import { program, Command as Cmd, type Command } from "commander";`,
      `program.parse(process.argv);`,
      `const sub = new Cmd("x");`,
      `sub.option("-a").parse();`,
      `let later;`,
      `later = program;`,
      `later.parse();`,
      `const mk = () => new Cmd("y");`,
      `mk().parse();`,
      `function typed(p: Command) { p["parse"](); }`,
      `class Holder { p = program; run() { this.p.parse(); } make(): Command { return new Cmd(); } go() { this.make().parse(); } }`,
      `program.parseAsync(process.argv);`,
      `JSON.parse("{}");`,
    ];
    expect(refusedLines(lines.join("\n"))).toEqual([2, 4, 7, 9, 10, 11, 11]);
  });

  it("takes functions/ in when any form of load reaches core or a consumer", () => {
    const dir = join(work, `discovery${probeCount++}`);
    mkdirSync(join(dir, "functions"), { recursive: true });
    mkdirSync(join(dir, "app"), { recursive: true });
    writeFileSync(join(dir, "app", "package.json"), JSON.stringify({ name: "@probe/app" }));
    writeFileSync(join(dir, "app", "x.ts"), `export const a = 1;`);
    // The packages the probes name, installed where a load from functions/ finds them.
    for (const name of ["zod", "@probe/app"]) {
      mkdirSync(join(dir, "node_modules", name), { recursive: true });
    }
    // An alias into the consumer, read from functions/'s tsconfig.
    writeFileSync(
      join(dir, "functions", "tsconfig.json"),
      `{ "compilerOptions": { "paths": { "@app/*": ["../app/*"], "@core": ["../core/src/index.ts"], "@local": ["./local.ts", "../core/src/index.ts"] } } }`,
    );
    writeFileSync(join(dir, "functions", "local.ts"), `export const l = 1;`);
    const roots = [relative(ROOT, join(dir, "app"))];
    const forms = {
      staticImport: `import { a } from "../app/x.js";`,
      typeImport: `import type { A } from "../app/x.js";`,
      reExport: `export { a } from "../app/x.js";`,
      starReExport: `export * from "../app/x.js";`,
      dynamicImport: `export const f = () => import("../app/x.js");`,
      requireCall: `const m = require("../app/x.js");`,
      importType: `export type T = import("../app/x.js").A;`,
      consumerByName: `import { a } from "@probe/app/x";`,
      consumerByAlias: `import { a } from "@app/x.js";`,
      coreByAlias: `export const f = () => import("@core");`,
      coreByName: `export const f = () => import("${CORE}");`,
      coreSubpath: `import icon from "${CORE}/icons/a.svg";`,
      coreByPath: `export * from "../../core/src/index.js";`,
      coreSource: `const c = require("../../core/src/compile/compile.js");`,
      nothing: `import { z } from "zod"; export const g = () => import(name);`,
      // TypeScript stops at the first substitution that exists: not core.
      aliasToLocalFirst: `import { l } from "@local";`,
    };
    const reached = Object.fromEntries(
      Object.entries(forms).map(([name, text]) => {
        const file = join(dir, "functions", `${name}.ts`);
        writeFileSync(file, text);
        return [name, reachesCore([file], roots)];
      }),
    );
    expect(reached).toEqual({
      ...Object.fromEntries(Object.keys(forms).map((k) => [k, true])),
      nothing: false,
      aliasToLocalFirst: false,
    });
  });

  it("finds none in the consumers' source", () => {
    const roots = consumerRoots(NOT_CONSUMERS);
    const functions = sourceFiles(["functions"]);
    const scanned = reachesCore(functions, roots) ? [...roots, "functions"] : roots;
    const files = sourceFiles(scanned);
    expect(principledApiProblems(ROOT, files, CONVENIENCE)).toEqual([]);
    // A whole-repo scan that also has TypeScript open each package's
    // tsconfig (to read its `paths`): room for a slow CI runner.
  }, 30_000);
});
