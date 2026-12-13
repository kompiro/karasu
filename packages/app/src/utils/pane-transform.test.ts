import { describe, expect, it } from "vitest";
import { FITTED, keepDrawnSize, movedPastClick, shrinkToFit, zoomAt } from "./pane-transform.js";

const PANE = { width: 640, height: 600 };
const TALL = { width: 320, height: 6000 };
const SMALL = { width: 320, height: 200 };
const CENTRE = { x: 0, y: 0 };

describe("shrinkToFit", () => {
  it("takes the tighter of the two directions", () => {
    expect(shrinkToFit(TALL, PANE)).toBeCloseTo(0.1);
    expect(shrinkToFit({ width: 6400, height: 1200 }, PANE)).toBeCloseTo(0.1);
  });

  it("never enlarges, and reads an unmeasured pane or diagram as already fitting", () => {
    expect(shrinkToFit(SMALL, PANE)).toBe(1);
    expect(shrinkToFit(TALL, { width: 0, height: 0 })).toBe(1);
    expect(shrinkToFit({ width: 0, height: 0 }, PANE)).toBe(1);
  });
});

describe("zoomAt", () => {
  const zoomIn = (from = FITTED, shrink = 1, cursor = CENTRE) => {
    let t = from;
    for (let i = 0; i < 200; i++) t = zoomAt(t, 1.1, cursor, shrink);
    return t;
  };

  it("stops at five times the natural size, however far the pane shrank the diagram", () => {
    expect(zoomIn().scale).toBeCloseTo(5);
    expect(zoomIn(FITTED, 0.1).scale).toBeCloseTo(50);
  });

  it("stops at a tenth of the fitted size on the way out", () => {
    let t = FITTED;
    for (let i = 0; i < 100; i++) t = zoomAt(t, 0.9, CENTRE, 1);
    expect(t.scale).toBeCloseTo(0.1);
  });

  it("keeps the point under the cursor still", () => {
    const cursor = { x: 120, y: -80 };
    const before = { scale: 1.5, x: 30, y: 10 };
    const after = zoomAt(before, 1.1, cursor, 1);
    // The diagram point under the cursor, in layer coordinates.
    const under = (t: typeof before) => [(cursor.x - t.x) / t.scale, (cursor.y - t.y) / t.scale];
    expect(under(after)[0]).toBeCloseTo(under(before)[0]);
    expect(under(after)[1]).toBeCloseTo(under(before)[1]);
  });

  it("does not move the diagram once the limit is reached", () => {
    const cursor = { x: 120, y: -80 };
    const atLimit = zoomIn(FITTED, 1, cursor);
    expect(zoomAt(atLimit, 1.1, cursor, 1)).toEqual(atLimit);
  });

  it("does not shrink a diagram already past the limit on a step that zooms in", () => {
    const past = { scale: 8, x: 0, y: 0 };
    expect(zoomAt(past, 1.1, CENTRE, 1).scale).toBe(8);
    expect(zoomAt(past, 0.9, CENTRE, 1).scale).toBeCloseTo(7.2);
  });
});

describe("keepDrawnSize", () => {
  it("leaves the fitted state fitted", () => {
    expect(keepDrawnSize(FITTED, TALL, SMALL, PANE)).toBe(FITTED);
  });

  it("keeps a zoomed diagram's size against its natural size, and its pan", () => {
    // 8 × 0.1 of the natural size before; the small drawing is not shrunk.
    expect(keepDrawnSize({ scale: 8, x: 40, y: -20 }, TALL, SMALL, PANE)).toEqual({
      scale: expect.closeTo(0.8),
      x: 40,
      y: -20,
    });
    expect(keepDrawnSize({ scale: 0.8, x: 0, y: 0 }, SMALL, TALL, PANE).scale).toBeCloseTo(8);
  });

  it("goes back to fitted when the pan leaves nothing of the new drawing in the pane", () => {
    expect(keepDrawnSize({ scale: 8, x: 0, y: -2000 }, TALL, SMALL, PANE)).toBe(FITTED);
    expect(keepDrawnSize({ scale: 8, x: 900, y: 0 }, TALL, SMALL, PANE)).toBe(FITTED);
    // The same pan over the tall drawing still shows part of it.
    expect(keepDrawnSize({ scale: 8, x: 0, y: -2000 }, TALL, TALL, PANE).y).toBe(-2000);
  });
});

describe("movedPastClick", () => {
  it("allows three pixels in each direction", () => {
    expect(movedPastClick({ x: 10, y: 10 }, { x: 13, y: 7 })).toBe(false);
    expect(movedPastClick({ x: 10, y: 10 }, { x: 14, y: 10 })).toBe(true);
    expect(movedPastClick({ x: 10, y: 10 }, { x: 10, y: 6 })).toBe(true);
  });
});
