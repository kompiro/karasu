import { lstatSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { type ParserPlugin, parse } from "@babel/parser";
import { describe, expect, it } from "vitest";
import { ROOT, trackedFiles } from "../ci/workflow-yaml";

// `tier.ts check`, `tier.ts classify` and `checkPr` refuse to give a tier from a
// copy that is not the base's (`tier-self-check.test.ts`). A script that imports the
// functions behind them (`classifyChange`, `labelTier`, ...) would give one without
// asking (TPL-3286 #7). So what each non-test file takes from `tier.ts` is pinned
// here: a new importer, or a new name, fails until it is reviewed and listed.
//
// The imports are read from the syntax tree, in any spelling: static, side-effect,
// re-export, `import()`, `require()` and `import x = require()`. A type-only import
// runs nothing. Code outside those files (a workflow's inline script, a shell script)
// is covered by the second pin: every line that names `tier.ts`, or the Low PR merger that judges with it. Out of reach: a
// name put together at run time, and a copy of the code itself.

const TIER = "scripts/review/tier.ts";

/** What may be taken from `tier.ts`, and why it gives no tier by a side door. */
const ALLOWED: Record<string, string[]> = {
  // Asks for the base's copy itself.
  "scripts/review/low-pr-merger.ts": ["checkPr"],
  // The list of authors.
  "scripts/review/decision-agreement.ts": ["TRUSTED_AUTHORS"],
  // Git answers about commits.
  "scripts/coderabbit/await-review.ts": ["gitFacts"],
};

/** Every line of code, in any tracked file but prose and tests, that names a judging script. */
const NAMED: Record<string, string[]> = {
  // The reviewed judging step (`review-tier-policy.test.ts` pins the whole script).
  ".github/workflows/review-tier.yml": [
    'if git cat-file -e "origin/$BASE:$dir/tier.ts" 2>/dev/null; then',
    'node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "$dir/tier.ts" check --pr "$PR"',
  ],
  ".github/workflows/low-pr-merger.yml": [
    "run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/review/low-pr-merger.ts judge",
    "run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/review/low-pr-merger.ts notify",
  ],
  "scripts/review/await-low-merge.ts": [
    'import { checkTier, gh, restGitHub } from "./low-pr-merger.ts";',
  ],
  "scripts/coderabbit/await-review.ts": ['import { gitFacts } from "../review/tier.ts";'],
  "scripts/lint/design-doc-refs.ts": [
    `"scripts/review/tier.test.ts": "the tier classifier's tests take Design Doc paths as input",`,
  ],
  "scripts/review/decision-agreement.ts": ['import { TRUSTED_AUTHORS } from "./tier.ts";'],
  "scripts/review/low-pr-merger-notice.ts": [
    '"`tier.ts check` does not pass on this head: the change is not Low, the local review record " +',
  ],
  "scripts/review/low-pr-merger.ts": [
    'import { checkPr } from "./tier.ts";',
    'console.error("usage: low-pr-merger.ts [judge | notify]");',
  ],
  "scripts/review/test-changes.ts": ['import type { ChangedFile, Hunk } from "./tier.ts";'],
};

/** `source` with its escapes read, so `./\\u0074ier.ts` is seen as the name it is. */
const decoded = (source: string): string =>
  source.replace(/\\(?:u\{0*([\da-f]{1,6})\}|u([\da-f]{4})|x([\da-f]{2}))/gi, (text, a, b, c) => {
    const code = Number.parseInt(a ?? b ?? c, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : text;
  });

/** The lines of `source` that name the classifier outside a comment line. */
const naming = (source: string): string[] =>
  source
    .split("\n")
    .map((line) => line.trim())
    .filter(
      (line) =>
        !/^(?:\/\/|\/?\*|#(?!!))/.test(line) &&
        /\b(?:tier|low-pr-merger)\.(?:test\.)?[cm]?[jt]s\b|(?:review|\.)\/(?:tier|low-pr-merger)(?![\w-])/.test(
          decoded(line),
        ),
    );

type Node = { type: string; [key: string]: unknown };
const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && typeof (value as Node).type === "string";

function walk(value: unknown, visit: (node: Node) => void): void {
  if (Array.isArray(value)) for (const item of value) walk(item, visit);
  else if (isNode(value)) {
    visit(value);
    for (const child of Object.values(value)) walk(child, visit);
  }
}

const nameOf = (node: unknown): string => {
  const { name, value } = node as { name?: string; value?: string };
  return name ?? value ?? "?";
};

const literal = (node: unknown): string | undefined => {
  if (!isNode(node)) return undefined;
  if (node.type === "StringLiteral") return node.value as string;
  const quasis = node.quasis as { value: { cooked: string } }[] | undefined;
  return node.type === "TemplateLiteral" && quasis?.length === 1
    ? quasis[0].value.cooked
    : undefined;
};

/** The values `file` takes from `tier.ts`; `*` for the whole module. */
function taken(file: string, source: string): string[] {
  const plugins: ParserPlugin[] = ["decorators"];
  if (/\.[cm]?tsx?$/.test(file)) plugins.push("typescript");
  if (/x$|\.[cm]?js$/.test(file)) plugins.push("jsx");
  const names = new Set<string>();
  const isTier = (specifier: string | undefined) =>
    specifier !== undefined &&
    specifier.startsWith(".") &&
    join(dirname(file), specifier).replace(/\.[jt]s$/, "") === TIER.replace(/\.ts$/, "");
  walk(parse(source, { sourceType: "unambiguous", plugins }).program, (node) => {
    if (node.type === "ImportDeclaration" || node.type === "ExportNamedDeclaration") {
      if (!isTier(literal(node.source))) return;
      if (node.importKind === "type" || node.exportKind === "type") return;
      const specifiers = node.specifiers as Node[];
      if (specifiers.length === 0) names.add("*");
      for (const s of specifiers) {
        if (s.importKind === "type" || s.exportKind === "type") continue;
        if (s.type === "ImportSpecifier") names.add(nameOf(s.imported));
        else if (s.type === "ExportSpecifier") names.add(nameOf(s.local));
        else names.add("*");
      }
    } else if (node.type === "ExportAllDeclaration") {
      if (isTier(literal(node.source)) && node.exportKind !== "type") names.add("*");
    } else if (node.type === "TSImportEqualsDeclaration") {
      const reference = node.moduleReference as Node;
      if (node.importKind !== "type" && isTier(literal(reference.expression))) names.add("*");
    } else if (node.type === "ImportExpression") {
      if (isTier(literal(node.source))) names.add("*");
    } else if (node.type === "CallExpression") {
      const callee = node.callee as Node;
      const loads = callee.type === "Import" || nameOf(callee) === "require";
      if (loads && isTier(literal((node.arguments as Node[])[0]))) names.add("*");
    }
  });
  return [...names].sort();
}

describe("only reviewed scripts import the classifier (TPL-3286 #7)", () => {
  it("takes nothing from tier.ts but what is listed", () => {
    const found = trackedFiles()
      .filter(
        (file) => /\.[cm]?[jt]sx?$/.test(file) && !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file),
      )
      // A literal specifier of `tier.ts` holds its name, whatever surrounds it.
      .map((file) => [file, readFileSync(resolve(ROOT, file), "utf-8")] as const)
      .filter(([, source]) => /tier/.test(decoded(source)))
      .map(([file, source]) => [file, taken(file, source)] as const)
      .filter(([, names]) => names.length > 0);
    expect(Object.fromEntries(found)).toEqual(ALLOWED);
  });

  it("names a judging script nowhere but in the listed lines", () => {
    const files = trackedFiles().filter(
      (file) =>
        file !== TIER &&
        !/\.md$|\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file) &&
        // Not a link to a directory.
        lstatSync(resolve(ROOT, file)).isFile(),
    );
    const found = files
      .map((file) => [file, naming(readFileSync(resolve(ROOT, file), "utf-8"))] as const)
      .filter(([, lines]) => lines.length > 0);
    expect(
      Object.fromEntries(found),
      "a line that names tier.ts or low-pr-merger.ts is new or changed: check that it gives no tier, then list it in NAMED",
    ).toEqual(NAMED);
  });

  it.each([
    ["run: node -e \"import('./scripts/review/tier.ts')\"", 1],
    ["const t = await import(`${dir}/tier.mts`);", 1],
    ["cd scripts/review && node ./tier check", 1],
    ['import { classifyChange } from "./\\u0074ier.ts";', 1],
    ["import('./\\x74\\u{69}er.ts')", 1],
    ['const label = "\\x0a//tier.ts";', 1],
    ["// \\x0atier.ts", 0],
    ["# tier.ts is the classifier", 0],
    ["the review tier", 0],
  ])("reads `%s` as %i naming line(s)", (line, count) => {
    expect(naming(line)).toHaveLength(count);
  });

  it.each([
    ['import { classifyChange as c } from "./tier.ts";', ["classifyChange"]],
    ['import { checkPr } from /* a */ "./tier";', ["checkPr"]],
    ['import * as tier from "./tier.js";', ["*"]],
    ['import "./tier.ts";', ["*"]],
    ['export { labelTier } from "./tier.ts";', ["labelTier"]],
    ['export * from "./tier.ts";', ["*"]],
    ['const { classifyChange } = await import("./tier.ts");', ["*"]],
    ["const t = await import(`./tier.ts`);", ["*"]],
    ['const t = require("./tier.ts");', ["*"]],
    ['import t = require("./tier.ts");', ["*"]],
    ['import type { Tier } from "./tier.ts";', []],
    ['import { type Tier } from "./tier.ts";', []],
    ['import { x } from "../tools/tier.ts";', []],
  ])("reads `%s`", (source, names) => {
    expect(taken("scripts/review/x.ts", source)).toEqual(names);
  });
});
