import { readFileSync } from "node:fs";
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
// re-export, `import()` and `require()`. A type-only import runs nothing. Out of
// reach: a specifier computed at run time, and a copy of the code itself.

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
      .filter(([, source]) => /tier/.test(source))
      .map(([file, source]) => [file, taken(file, source)] as const)
      .filter(([, names]) => names.length > 0);
    expect(Object.fromEntries(found)).toEqual(ALLOWED);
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
    ['import type { Tier } from "./tier.ts";', []],
    ['import { type Tier } from "./tier.ts";', []],
    ['import { x } from "../tools/tier.ts";', []],
  ])("reads `%s`", (source, names) => {
    expect(taken("scripts/review/x.ts", source)).toEqual(names);
  });
});
