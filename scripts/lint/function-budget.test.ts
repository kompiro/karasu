import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { check, functionLengths, isBudgeted, parseBudget } from "./function-budget.js";

const dir = mkdtempSync(join(tmpdir(), "function-budget-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let files = 0;
/** `[name, lines]` of each function the budget sees in `source`. */
function measure(source: string): Array<[string, number]> {
  const file = join(dir, `source-${++files}.tsx`);
  writeFileSync(file, source);
  return functionLengths(file).map(({ key, lines }) => [key.slice(`${file}::`.length), lines]);
}

describe("functionLengths", () => {
  it("counts from the first line of the function to its closing brace", () => {
    expect(measure("\nexport function f() {\n  // comment\n\n  return 1;\n}\n")).toEqual([
      ["f", 5],
    ]);
  });

  it.each([
    ["an arrow function by its variable", "const f = () => 1;", "f"],
    ["a wrapped function by its variable", "const F = memo(forwardRef(() => null));", "F"],
    ["a class method", "class A { m() {} }", "A.m"],
    ["a private method", "class A { #m() {} }", "A.#m"],
    ["a class field", "class A { m = () => {}; }", "A.m"],
    ["an object method", "const o = { m() {} };", "o.m"],
    ["a function under a quoted key", 'const o = { "a-b": () => {} };', "o.a-b"],
    ["an assigned function", "exports.f = function () {};", "f"],
    ["a default export without a name", "export default () => {};", "(anonymous)"],
    ["a function run in place", "(() => {})();", "(anonymous)"],
  ])("names %s", (_, source, name) => {
    expect(measure(source)).toEqual([[name, 1]]);
  });

  it("counts a nested function as lines of the outer one only", () => {
    expect(measure("function f() {\n  const g = () => {\n  };\n  class A { m() {} }\n}")).toEqual([
      ["f", 5],
    ]);
  });

  it("numbers functions that share a name", () => {
    expect(measure("class A { get v() { return 1; }\n set v(x) {} }")).toEqual([
      ["A.v", 1],
      ["A.v#2", 1],
    ]);
  });

  it("keeps keys apart when a name already ends in a number", () => {
    const accessors = "get m() { return 1; } set m(x) {}";
    const names = (source: string) => measure(source).map(([name]) => name);
    expect(names(`class A { "m#2"() {} ${accessors} }`)).toEqual(["A.m#2", "A.m", "A.m#3"]);
    expect(names(`class A { ${accessors} "m#2"() {} }`)).toEqual(["A.m", "A.m#2", "A.m#2#2"]);
  });

  it("is not switched off by a disable comment", () => {
    expect(measure("/* oxlint-disable */\nfunction f() {\n}")).toEqual([["f", 2]]);
  });
});

describe("check", () => {
  const run = (lines: number, pins: Record<string, number>) =>
    check([{ key: "a.ts::f", line: 1, lines }], { max: 150, pins });

  it("passes a function at the cap, and a pinned one at its pin", () => {
    expect(run(150, {})).toEqual([]);
    expect(run(200, { "a.ts::f": 200 })).toEqual([]);
  });

  it.each([
    ["a new function over the cap", 151, {}, "over the cap of 150"],
    ["a function past its pin", 201, { "a.ts::f": 200 }, "grew to 201 lines"],
    ["a pin above its function", 199, { "a.ts::f": 200 }, "lower its pin from 200 to 199"],
    ["a pin on a function within the cap", 150, { "a.ts::f": 200 }, "remove its pin"],
  ])("fails %s", (_, lines, pins, message) => {
    expect(run(lines, pins)).toEqual([expect.stringContaining(message)]);
  });

  it("holds a second function of a pinned file to the cap", () => {
    const functions = [
      { key: "a.ts::f", line: 1, lines: 583 },
      { key: "a.ts::g", line: 600, lines: 151 },
    ];
    expect(check(functions, { max: 150, pins: { "a.ts::f": 583 } })).toEqual([
      expect.stringContaining("a.ts::g (line 600) has 151 lines, over the cap"),
    ]);
  });

  it("fails a pin that names no function", () => {
    expect(check([], { max: 150, pins: { "a.ts::gone": 200 } })).toEqual([
      expect.stringContaining("a.ts::gone is pinned but does not exist"),
    ]);
  });
});

describe("parseBudget", () => {
  it("reads the cap and the pins", () => {
    const budget = { max: 150, pins: { "a.ts::f": 200 } };
    expect(parseBudget(JSON.stringify(budget))).toEqual(budget);
  });

  it.each([
    ["a misspelled cap", { maxx: 150, pins: {} }],
    ["a cap that is not a number", { max: "150", pins: {} }],
    ["no pins", { max: 150 }],
    ["a pin that is not a number", { max: 150, pins: { "a.ts::f": "TODO" } }],
  ])("rejects %s", (_, budget) => {
    expect(() => parseBudget(JSON.stringify(budget))).toThrow("function-budget.json");
  });
});

describe("isBudgeted", () => {
  it.each(["ts", "tsx", "mts", "cts"])("reads package sources ending in .%s", (ext) => {
    expect(isBudgeted(`packages/app/src/a/b.${ext}`)).toBe(true);
  });

  it.each([
    "packages/app/src/a.test.ts",
    "packages/app/src/a.spec.tsx",
    "packages/app/src/a.d.ts",
    "packages/core/src/builtins/examples.generated.ts",
    "packages/app/scripts/a.ts",
    "scripts/lint/a.ts",
  ])("skips %s", (path) => {
    expect(isBudgeted(path)).toBe(false);
  });
});
