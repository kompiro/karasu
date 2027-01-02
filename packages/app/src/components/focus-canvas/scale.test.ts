import { describe, it, expect } from "vitest";
import { openingScale, scaleRange, stepScale, wheelScale, type Room } from "./scale.js";

const room = (width: number, height: number, scrollbar = 0): Room => ({ width, height, scrollbar });

describe("openingScale", () => {
  it("is the drawing's own size when that fits, and never larger", () => {
    expect(openingScale({ width: 600, height: 300 }, room(1230, 700))).toBe(1);
  });

  it("fits a wider drawing to the width", () => {
    expect(openingScale({ width: 1500, height: 300 }, room(1200, 700))).toBe(0.8);
  });

  it("stops at 0.75, where a label is 9 px", () => {
    expect(openingScale({ width: 1700, height: 300 }, room(590, 700))).toBe(0.75);
  });

  it("does not count the height", () => {
    expect(openingScale({ width: 1000, height: 5000 }, room(1230, 700))).toBe(1);
  });

  it("leaves room for the scrollbar of a tall drawing, and only of one", () => {
    expect(openingScale({ width: 1500, height: 2000 }, room(1200, 700, 15))).toBe(0.79);
    expect(openingScale({ width: 1500, height: 300 }, room(1200, 700, 15))).toBe(0.8);
  });

  it("is the drawing's own size before the pane is measured", () => {
    expect(openingScale({ width: 1500, height: 300 }, null)).toBe(1);
    expect(openingScale({ width: 1500, height: 300 }, room(0, 0))).toBe(1);
  });
});

describe("scaleRange", () => {
  it("starts where the whole drawing is in view, both ways", () => {
    expect(scaleRange({ width: 1500, height: 1400 }, room(1200, 700))).toEqual({
      min: 0.5,
      max: 2,
    });
    expect(scaleRange({ width: 2400, height: 700 }, room(1200, 700))).toEqual({ min: 0.5, max: 2 });
  });

  it("starts at the drawing's own size for one that fits", () => {
    expect(scaleRange({ width: 300, height: 200 }, room(1200, 700)).min).toBe(1);
  });
});

describe("a zoom of the reader's", () => {
  const range = { min: 0.5, max: 2 };

  it("goes by 1.25, and stops at the drawing's own size on its way past it", () => {
    expect(stepScale(1, "in", range)).toBe(1.25);
    expect(stepScale(1, "out", range)).toBe(0.8);
    expect(stepScale(0.9, "in", range)).toBe(1);
    expect(stepScale(1.1, "out", range)).toBe(1);
  });

  it("ends at both ends of the range", () => {
    expect(stepScale(1.9, "in", range)).toBe(2);
    expect(stepScale(0.55, "out", range)).toBe(0.5);
    expect(wheelScale(1.99, -100, range)).toBe(2);
    expect(wheelScale(0.51, 100, range)).toBe(0.5);
  });

  it("does not jump from a scale that a resize or an edit left outside the range", () => {
    expect(stepScale(0.4, "out", range)).toBe(0.4);
    expect(wheelScale(0.4, 100, range)).toBe(0.4);
    expect(stepScale(0.4, "in", range)).toBe(0.5);
  });

  it("takes a notch of a wheel for one step, and a pinch by how far it goes", () => {
    expect(wheelScale(1, -100, range)).toBe(wheelScale(1, -120, range));
    expect(wheelScale(1, -4, range)).toBeCloseTo(1.04, 2);
    expect(wheelScale(1, 4, range)).toBeCloseTo(0.96, 2);
  });
});
