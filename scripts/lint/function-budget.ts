/* eslint-disable no-console -- CLI entry point; stdout/stderr reporting is the whole job */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Node, ROOT, parseFile, walk } from "../ci/source-ast.js";

// Fails when a function in `packages/*/src` is longer than the cap, or than its
// pin (Issue #3927). The file budget (`max-lines`, #3344) counts whole files, so
// splitting a file can satisfy it while one function still fills the file.
//
// PINS live in function-budget.json, one `<file>::<function>` a line, for the
// functions that were already over the cap. A pin equals the function's current
// length: longer fails, and shorter fails too, because a pin left above a
// function that shrank is room for it to grow back.
//
// WHY NOT oxlint's `max-lines-per-function`: an override changes the limit for a
// whole file. Pinning `useHistoryNavigation` at 583 lines would let every other
// function in that file reach 583. It also has no name for `const f = () => {}`,
// so its report cannot be matched to a pin.
//
// ONLY OUTERMOST FUNCTIONS COUNT. A nested function's lines are lines of the
// function around it, so the outer limit already holds it.

/** `max` for every function; `pins` for those that were already longer. */
export interface Budget {
  max: number;
  pins: Record<string, number>;
}

export interface FunctionLength {
  /** `<file>::<name>`, the key of a pin. */
  key: string;
  line: number;
  lines: number;
}

const BUDGET_FILE = "scripts/lint/function-budget.json";

/** The files the file budget covers too (`.oxlintrc.json`, line-budget.test.ts). */
export function isBudgeted(path: string): boolean {
  return (
    /^packages\/[^/]+\/src\/.*\.(?:ts|tsx|mts|cts)$/.test(path) &&
    !/\.(?:test|spec|d|generated)\.[^./]+$/.test(path)
  );
}

const FUNCTION_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ObjectMethod",
  "ClassMethod",
  "ClassPrivateMethod",
]);

/** The identifier, string or private name a key or binding spells. */
function spelled(node: unknown): string | undefined {
  const n = node as Node | null | undefined;
  if (!n) return undefined;
  if (n.type === "Identifier") return n.name as string;
  if (n.type === "StringLiteral") return n.value as string;
  if (n.type === "PrivateName") return `#${spelled(n.id)}`;
  if (n.type === "MemberExpression") return spelled(n.property);
  return undefined;
}

/** What `node` adds to the name of a function at or inside it. */
function nameOf(node: Node): string | undefined {
  return spelled(node.id) ?? spelled(node.key) ?? spelled(node.left);
}

/** The outermost functions of a file, in source order. */
export function functionLengths(file: string): FunctionLength[] {
  const parents = new Map<Node, Node | null>();
  const found: FunctionLength[] = [];
  const taken = new Set<string>();
  walk(parseFile(file).program, (node, parent) => {
    parents.set(node, parent);
    if (!FUNCTION_TYPES.has(node.type)) return;
    const names: string[] = [];
    for (let at: Node | null = node; at; at = parents.get(at) ?? null) {
      if (at !== node && FUNCTION_TYPES.has(at.type)) return;
      const name = nameOf(at);
      // `const f = function f() {}` is one name, not `f.f`.
      if (name !== undefined && name !== names[0]) names.unshift(name);
    }
    const name = names.join(".") || "(anonymous)";
    // Overloaded names (a getter and its setter, two anonymous callbacks) are
    // told apart by their order in the file.
    let unique = name;
    for (let nth = 2; taken.has(unique); nth++) unique = `${name}#${nth}`;
    taken.add(unique);
    const loc = node.loc as unknown as { start: { line: number }; end: { line: number } };
    found.push({
      key: `${file}::${unique}`,
      line: loc.start.line,
      lines: loc.end.line - loc.start.line + 1,
    });
  });
  return found;
}

/** One message per function or pin that breaks the budget; empty when all hold. */
export function check(functions: readonly FunctionLength[], { max, pins }: Budget): string[] {
  const problems: string[] = [];
  const byKey = new Map(functions.map((f) => [f.key, f]));
  for (const { key, line, lines } of functions) {
    const pin = Object.hasOwn(pins, key) ? pins[key] : undefined;
    if (pin === undefined) {
      if (lines > max) {
        problems.push(
          `${key} (line ${line}) has ${lines} lines, over the cap of ${max}: split it. If you renamed or moved a pinned function, move its pin.`,
        );
      }
    } else if (lines > pin) {
      problems.push(
        `${key} (line ${line}) grew to ${lines} lines, past its pin of ${pin}: move code out of it.`,
      );
    } else if (lines <= max) {
      problems.push(
        `${key} (line ${line}) has ${lines} lines, within the cap of ${max}: remove its pin.`,
      );
    } else if (lines < pin) {
      problems.push(
        `${key} (line ${line}) shrank to ${lines} lines: lower its pin from ${pin} to ${lines}.`,
      );
    }
  }
  for (const key of Object.keys(pins)) {
    if (!byKey.has(key)) problems.push(`${key} is pinned but does not exist: remove its pin.`);
  }
  return problems;
}

/**
 * Reads the budget file. A limit that is not a line count would compare false
 * with every length, so the check would pass without checking.
 */
export function parseBudget(text: string): Budget {
  const { max, pins } = JSON.parse(text) as Partial<Budget>;
  const isLineCount = (value: unknown) => Number.isInteger(value) && (value as number) > 0;
  if (max === undefined || !isLineCount(max)) {
    throw new Error(`${BUDGET_FILE}: "max" must be a line count`);
  }
  if (typeof pins !== "object" || pins === null || Array.isArray(pins)) {
    throw new Error(`${BUDGET_FILE}: "pins" must map "<file>::<function>" to a line count`);
  }
  for (const [key, pin] of Object.entries(pins)) {
    if (!isLineCount(pin))
      throw new Error(`${BUDGET_FILE}: the pin of ${key} must be a line count`);
  }
  return { max, pins };
}

/**
 * The files git tracks, and the new ones it does not track yet: oxlint reads
 * those too, so `pnpm lint` has one answer before and after `git add`.
 */
function sourceFiles(): string[] {
  const args = ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "packages"];
  const stdout = execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
  return [...new Set(stdout.split("\0"))];
}

function main(): number {
  const budget = parseBudget(readFileSync(resolve(ROOT, BUDGET_FILE), "utf8"));
  const files = sourceFiles().filter((file) => isBudgeted(file) && existsSync(resolve(ROOT, file)));
  const problems = check(files.flatMap(functionLengths), budget);
  if (problems.length === 0) {
    console.log(`Function budget: ${files.length} files, all functions within ${BUDGET_FILE}.`);
    return 0;
  }
  console.error(`Function budget (${BUDGET_FILE}, .claude/rules/line-budget.md):`);
  for (const problem of problems) console.error(`  ${problem}`);
  return 1;
}

const isEntryPoint =
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  /function-budget\.ts$/.test(process.argv[1]);

if (isEntryPoint) process.exit(main());
