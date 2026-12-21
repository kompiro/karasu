import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import * as core from "../../packages/core/src/index.js";
import {
  type Node,
  ROOT,
  SCRIPT_FILE,
  TEST_FILE,
  lineOf,
  literalString,
  parseFile,
  trackedFiles,
  walk,
} from "./source-ast.js";

// Where karasu is called from outside (the CLI, the LSP, the VS Code
// extension, karasu-nest), the principled twin of a core API is the default:
// `compileProject` resolves `import`s, `compile` reads one text and leaves
// them unresolved (#239, TPL-239). This fails on any import of a convenience
// twin into those packages' non-test source unless an
// `oxlint-disable(-next-line) no-restricted-imports -- <reason>` comment on
// the site says why one text is the whole input there.
//
// The twins are not a list kept here. They are read from core's public
// exports: every `X` that sits beside an `XProject` is the convenience side.
// A new `fooProject` makes `foo` banned in the same commit.
//
// The imports are read by oxlint's `no-restricted-imports` (a parser), with a
// config of its own, so an alias, a namespace import (`import * as core`), a
// re-export, `export *` and a multi-line import are all caught. A runtime
// `import()` or `require()` of core, which that rule does not read, is refused
// outright in these packages, as is a path into core's source. commander's
// pair (`parse` / `parseAsync`, #507) is read from the syntax tree: `.parse()`
// on a name bound to commander fails.
//
// What it does not see: a twin named some other way than `X` / `XProject`;
// a twin reached through another workspace package that re-exports it;
// commander's `parse()` on a `Command` that arrives as a parameter; the
// packages' `scripts/` folders (build steps); and the app (packages/app),
// whose share render and editor hooks take one text by design. The VS Code
// preview runs the app's viewer, which `mount-viewer.test.tsx` holds to
// `compileProject` with an `import` fixture.

const OXLINT = join(ROOT, "node_modules/.bin/oxlint");
const CONSUMERS = [
  "packages/cli/src",
  "packages/lsp/src",
  "packages/vscode/src",
  "packages/nest/src",
];
const CORE = "@karasu-tools/core";

/** Core's convenience APIs: each export with a `…Project` twin. */
const exported = new Set(Object.keys(core));
const CONVENIENCE = [...exported]
  .filter(
    (name) =>
      exported.has(`${name}Project`) &&
      typeof (core as Record<string, unknown>)[name] === "function",
  )
  .sort();

const MESSAGE =
  "A consumer of karasu uses the principled twin (`compileProject`, `buildAllViewsSvgProject`, …), which resolves imports (TPL-239). If this site really reads one text, say why in `// oxlint-disable-next-line no-restricted-imports -- <reason>`.";

const config = {
  plugins: [],
  categories: Object.fromEntries(
    ["correctness", "suspicious", "pedantic", "perf", "style", "restriction", "nursery"].map(
      (c) => [c, "off"],
    ),
  ),
  rules: {
    "no-restricted-imports": [
      "error",
      {
        paths: [{ name: CORE, importNames: CONVENIENCE, message: MESSAGE }],
        patterns: [
          {
            regex: "(^|/)core/src(/|$)",
            message: `Import core through ${CORE}, so the TPL-239 check can read which API it uses.`,
          },
        ],
      },
    ],
  },
};

const work = mkdtempSync(join(tmpdir(), "karasu-principled-api-"));
const configPath = join(work, "oxlintrc.json");
writeFileSync(configPath, JSON.stringify(config));
afterAll(() => rmSync(work, { recursive: true, force: true }));

interface OxlintReport {
  diagnostics: { message: string; filename: string; labels?: { span: { line: number } }[] }[];
  number_of_files: number;
}

function lint(cwd: string, targets: string[]): OxlintReport {
  const run = spawnSync(OXLINT, ["-c", configPath, "-f", "json", "--no-ignore", ...targets], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.error) throw run.error;
  try {
    return JSON.parse(run.stdout) as OxlintReport;
  } catch {
    throw new Error(
      `oxlint exited ${run.status} without a JSON report:\nstdout:\n${run.stdout}\nstderr:\n${run.stderr}`,
    );
  }
}

const DIRECTIVE = /^\s*(?:eslint|oxlint)-disable(?:-next-line|-line)?(?=\s|$)(.*)$/s;

/**
 * Problems with how a file reaches core that the import rule cannot read: a
 * runtime load of core, and a disable comment that could silence the rule
 * without a reason.
 */
function sideDoors(file: string): string[] {
  const problems: string[] = [];
  const { program, comments } = parseFile(file);
  // commander's twin pair is `parse` / `parseAsync` (#507): `parse` does not
  // await an async action, so its rejection escapes the exit code. A name
  // bound to commander (imported from it, or a variable made from one) must
  // not call `.parse`.
  const commander = new Set<string>();
  walk(program, (n) => {
    if (n.type === "ImportDeclaration" && (n.source as Node).value === "commander") {
      for (const specifier of n.specifiers as Node[])
        commander.add((specifier.local as Node).name as string);
    }
  });
  const rootName = (node: Node): string | undefined => {
    let current = node;
    for (;;) {
      if (current.type === "Identifier") return current.name as string;
      if (current.type === "MemberExpression" || current.type === "OptionalMemberExpression") {
        current = current.object as Node;
      } else if (current.type === "CallExpression" || current.type === "OptionalCallExpression") {
        current = current.callee as Node;
      } else if (current.type === "NewExpression") {
        current = current.callee as Node;
      } else if (current.type === "TSNonNullExpression" || current.type === "TSAsExpression") {
        current = current.expression as Node;
      } else return undefined;
    }
  };
  walk(program, (n) => {
    if (n.type === "VariableDeclarator" && (n.id as Node).type === "Identifier" && n.init) {
      const root = rootName(n.init as Node);
      if (root !== undefined && commander.has(root)) commander.add((n.id as Node).name as string);
    }
  });
  walk(program, (n) => {
    if (n.type === "CallExpression" || n.type === "OptionalCallExpression") {
      const callee = n.callee as Node;
      if (
        (callee.type === "MemberExpression" || callee.type === "OptionalMemberExpression") &&
        !callee.computed &&
        (callee.property as Node).name === "parse"
      ) {
        const root = rootName(callee.object as Node);
        if (root !== undefined && commander.has(root)) {
          problems.push(`${file}:${lineOf(n)}: commander's parse(), not parseAsync()`);
        }
      }
    }
    if (
      n.type === "ImportExpression" ||
      (n.type === "CallExpression" &&
        (n.callee as Node).type === "Identifier" &&
        (n.callee as Node).name === "require")
    ) {
      const argument = n.type === "ImportExpression" ? n.source : (n.arguments as Node[])[0];
      const specifier = literalString(argument);
      if (
        specifier === undefined ||
        specifier === CORE ||
        /(^|\/)core\/src(\/|$)/.test(specifier)
      ) {
        problems.push(
          `${file}:${lineOf(n)}: a runtime load of ${specifier ?? "a computed module"}`,
        );
      }
    }
    if (n.type === "TSImportEqualsDeclaration") {
      const reference = n.moduleReference as Node;
      if (
        reference.type === "TSExternalModuleReference" &&
        literalString(reference.expression) === CORE
      ) {
        problems.push(`${file}:${lineOf(n)}: import = require() of ${CORE}`);
      }
    }
  });
  for (const comment of comments) {
    const match = DIRECTIVE.exec(comment.value as string);
    if (!match) continue;
    const [rules, ...reason] = match[1].split(/\s--\s/);
    const names = rules.split(/[\s,]+/).filter((r) => r !== "");
    const silences =
      names.length === 0 || names.some((r) => /(^|\/)no-restricted-imports$/.test(r));
    if (silences && reason.join(" -- ").trim() === "") {
      problems.push(
        `${file}:${lineOf(comment)}: a disable comment that can silence no-restricted-imports gives no reason after " -- "`,
      );
    }
  }
  return problems;
}

describe("consumers of karasu import the principled core API (TPL-239)", () => {
  it("reads the twins from core's exports", () => {
    // Not vacuous: #239's own pair is among them.
    expect(CONVENIENCE).toContain("compile");
    expect(CONVENIENCE).toContain("buildAllViewsSvg");
  });

  it("reports every form of importing a twin in a probe file", () => {
    const probe = join(work, "probe");
    rmSync(probe, { recursive: true, force: true });
    mkdirSync(probe, { recursive: true });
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
      `// oxlint-disable-next-line no-restricted-imports -- one text by design`,
      `import { compile as c4 } from "${CORE}";`,
      `import { compileProject as ok } from "${CORE}";`,
    ];
    writeFileSync(join(probe, "probe.ts"), lines.join("\n"));
    const hitLines = lint(probe, ["probe.ts"])
      .diagnostics.map((d) => d.labels?.[0]?.span.line ?? 0)
      .sort((a, b) => a - b);
    expect(hitLines).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 11, 13]);

    writeFileSync(
      join(probe, "doors.ts"),
      [
        `const a = await import("${CORE}");`,
        `const b = require("${CORE}");`,
        `import c = require("${CORE}");`,
        `const d = await import(name);`,
        `// oxlint-disable-next-line no-restricted-imports`,
        `/* eslint-disable */`,
        `// oxlint-disable-next-line no-console -- not this rule`,
        `// oxlint-disable-line typescript/no-explicit-any, no-restricted-imports -- one text by design`,
        `const e = await import("./sibling.js");`,
        `import { program, Command as Cmd } from "commander";`,
        `program.parse(process.argv);`,
        `const sub = new Cmd("x");`,
        `sub.option("-a").parse();`,
        `program.parseAsync(process.argv);`,
        `JSON.parse("{}");`,
      ].join("\n"),
    );
    expect(sideDoors(join(probe, "doors.ts")).map((p) => Number(/:(\d+):/.exec(p)?.[1]))).toEqual([
      1, 2, 3, 4, 11, 13, 5, 6,
    ]);
  });

  it("finds none in the consumer packages' source", () => {
    const files = trackedFiles(CONSUMERS).filter((f) => SCRIPT_FILE.test(f) && !TEST_FILE.test(f));
    // Every file was read: a run that skipped files would also report nothing.
    const report = lint(ROOT, files);
    expect(report.number_of_files).toBe(files.length);
    expect(
      report.diagnostics.map((d) => `${d.filename}:${d.labels?.[0]?.span.line}: ${d.message}`),
    ).toEqual([]);
    expect(files.flatMap(sideDoors)).toEqual([]);
  });
});
