import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
//   through the app. A new package that depends on core is scanned at once;
//   leaving it out takes an entry in NOT_CONSUMERS with a reason.
//
// `consumer-principled-api.ts` says how each form is read. Refused besides a
// twin import: a namespace import of core or `export *` from it (the check
// cannot see which names are then used), a runtime `import()` / `require()`
// of core, a path into core's source other than its entry file (the entry is
// read as core itself, which is how docs-site's scripts reach it), an opt-out
// without a reason, an opt-out that is not a next-line disable on a one-name
// import of a twin, an opt-out that no longer silences anything (oxlint runs
// with `--report-unused-disable-directives`), and commander's `.parse()`
// (#507) on a
// name that holds a `Command`: one imported from commander, typed with its
// type, assigned or initialised from one (fields `this.x` included), or
// returned by a function or method.
//
// What it does not see: a twin named some other way than `X` / `XProject`; a
// twin reached through another workspace package that re-exports it; and
// commander's `parse` reached through destructuring (`const { parse } = p`),
// `.call` / `.apply`, an untyped value from another module, or a name the
// file also uses for something else (names are matched per file, without
// scopes).

/** Workspace packages that depend on core and are not scanned, with why. */
const NOT_CONSUMERS: NotAConsumer[] = [];

const CONVENIENCE = convenienceTwins(core as Record<string, unknown>);

const sourceFiles = (roots: string[]) =>
  trackedFiles(roots).filter((f) => SCRIPT_FILE.test(f) && !TEST_FILE.test(f));

const work = mkdtempSync(join(tmpdir(), "karasu-principled-api-test-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

let probeCount = 0;
/** Check one probe file and return the lines it was refused on. */
function refusedLines(text: string): number[] {
  const dir = join(work, `p${probeCount++}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "probe.ts"), text);
  return principledApiProblems(dir, ["probe.ts"], CONVENIENCE)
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
    ];
    expect(refusedLines(lines.join("\n"))).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 11, 13, 14, 15, 16, 17, 20, 22,
    ]);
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
    ];
    // 3: no reason; 5: two names under one reason; 7: a block disable; 9:
    // silences nothing, and sits above no twin; 15: inside a multi-name
    // import. 18 serves the repo's own rule for another module and is not
    // judged here.
    expect(refusedLines(lines.join("\n"))).toEqual([3, 5, 7, 9, 9, 15]);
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

  it("finds none in the consumers' source", () => {
    const roots = consumerRoots(NOT_CONSUMERS);
    const functions = sourceFiles(["functions"]);
    const scanned = reachesCore(functions, roots) ? [...roots, "functions"] : roots;
    const files = sourceFiles(scanned);
    expect(principledApiProblems(ROOT, files, CONVENIENCE)).toEqual([]);
  });
});
