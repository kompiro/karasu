import { describe, expect, it } from "vitest";
import { differences, fieldOf, normalize } from "./normalize.ts";

const same = (a: unknown, b: unknown) =>
  JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));

describe("normalize", () => {
  it("tells apart what the port must keep (TPL-2598)", () => {
    expect(same(0, -0)).toBe(false);
    expect(same(Number.POSITIVE_INFINITY, null)).toBe(false);
    expect(
      same(
        new Map([
          ["a", 1],
          ["b", 2],
        ]),
        new Map([
          ["b", 2],
          ["a", 1],
        ]),
      ),
    ).toBe(false);
    expect(same(new Set(["a", "b"]), new Set(["b", "a"]))).toBe(false);
    expect(same(new Map([["a", 1]]), { a: 1 })).toBe(false);
    expect(same(new Map(), {})).toBe(false);
    expect(same(["a", "b"], ["b", "a"])).toBe(false);
    expect(same([undefined], [null])).toBe(false);
    expect(same({ a: null }, {})).toBe(false);
    expect(same(JSON.parse('{"__proto__":1}'), {})).toBe(false);
    expect(same({ declarationLocs: new Map([["a", 1]]) }, { declarationLocs: {} })).toBe(false);
    const rule = (properties: object) => ({ properties, declarationLocs: {} });
    expect(same(rule({ a: "1", b: "2" }), rule({ b: "2", a: "1" }))).toBe(false);
    const params = (p: object) => ({ annotationParams: { deprecated: p } });
    expect(same(params({ a: "1", b: "2" }), params({ b: "2", a: "1" }))).toBe(false);
  });

  it("ignores what the port may change", () => {
    expect(same({ a: undefined, b: 1 }, { b: 1 })).toBe(true);
    expect(same({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    const shared = { x: 1 };
    expect(same([shared, shared], [{ x: 1 }, { x: 1 }])).toBe(true);
  });

  it("refuses a value it cannot compare", () => {
    expect(() => normalize({ a: () => 1 })).toThrow("function");
  });
});

describe("differences", () => {
  it("names the field without its index", () => {
    const found = differences(
      normalize({ tokens: [{ v: 1 }, { v: 2 }] }),
      normalize({ tokens: [{ v: 1 }, { v: 3 }] }),
    );
    expect(found).toEqual([".tokens[1].v: 2 -> 3"]);
    expect(found.map(fieldOf)).toEqual([".tokens[].v"]);
  });

  it("sees an extra and a missing element", () => {
    expect(differences([1], [1, 2])).toEqual(["[1]: (absent) -> 2"]);
    expect(differences({ a: 1 }, {})).toEqual([".a: 1 -> (absent)"]);
  });
});
