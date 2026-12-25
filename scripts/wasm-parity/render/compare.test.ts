import { describe, expect, it } from "vitest";
import { differences } from "./compare.ts";
import { decode, encode } from "./encode.ts";

const diff = (a: unknown, b: unknown) => differences(encode(a), encode(b));

describe("the comparison of rendering results", () => {
  it("accepts numbers one rounding step apart and no more", () => {
    expect(diff({ x: 1.23 }, { x: 1.24 })).toEqual([]);
    expect(diff({ x: 1.23 }, { x: 1.28 })).toEqual([".x: 1.23 -> 1.28"]);
    expect(diff({ x: 0 }, { x: -0 })).toEqual([]);
    expect(diff({ x: 0 }, { x: NaN })).toHaveLength(1);
  });

  it("compares order, text, presence and the kind of container exactly", () => {
    expect(diff([1, 2], [2, 1])).toHaveLength(2);
    expect(diff(new Map([["a", 1]]), new Map([["b", 1]]))).toHaveLength(1);
    expect(diff(new Map(), new Set())).toHaveLength(1);
    expect(diff({ a: "x" }, {})).toEqual(['.a: "x" -> (absent)']);
    expect(diff({ a: undefined }, {})).toEqual([]);
    expect(diff([1], [1, 2])).toEqual(["[1]: (absent) -> 2"]);
  });

  it("gives back what was encoded", () => {
    const value = {
      m: new Map([[1, new Set(["a"])]]),
      n: [undefined, -0, Infinity, NaN],
    };
    expect(decode(JSON.parse(JSON.stringify(encode(value))))).toEqual(value);
  });
});
