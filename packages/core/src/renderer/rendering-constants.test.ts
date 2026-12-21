import { describe, expect, it } from "vitest";
import { estimateTextWidth } from "./rendering-constants.js";

describe("estimateTextWidth", () => {
  it("counts a Latin character as 0.8 and a CJK one as 1.5 of charWidth", () => {
    expect(estimateTextWidth("ab", 10)).toBe(16);
    expect(estimateTextWidth("あい", 10)).toBe(30);
  });

  it("counts a CJK character as cjkWidth when it is given, and leaves Latin alone", () => {
    expect(estimateTextWidth("aあ", 10, 12)).toBe(8 + 12);
  });
});
