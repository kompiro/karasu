import { describe, expect, it } from "vitest";
import { renderArrowMarkers } from "./arrow-markers.js";

// A page is handed the lines of the whole model, and most of them look alike (#4272).
describe("renderArrowMarkers", () => {
  const fillsAndSizes = (markers: string[]) =>
    markers.map((m) => [/fill="([^"]+)"/.exec(m)![1], /markerWidth="([^"]+)"/.exec(m)![1]]);

  it("draws one arrowhead per color and width, in the order each is first seen", () => {
    const markers = renderArrowMarkers([
      { color: "#222222", strokeWidth: 2 },
      { color: "#111111", strokeWidth: 1 },
      { color: "#222222", strokeWidth: 2 },
      { color: "#222222", strokeWidth: 1 },
      { color: "#111111", strokeWidth: 1 },
    ]);
    expect(fillsAndSizes(markers)).toEqual([
      ["#222222", "16"],
      ["#111111", "8"],
      ["#222222", "8"],
    ]);
  });

  it("builds an arrowhead only for a look it has not seen", () => {
    // The color is read to compare every line, and read again to build an arrowhead.
    let reads = 0;
    const line = {
      strokeWidth: 1,
      get color() {
        reads++;
        return "#111111";
      },
    };
    renderArrowMarkers([line]);
    const readsForOne = reads;
    reads = 0;
    renderArrowMarkers([line, line, line]);
    expect(reads).toBe(readsForOne + 2);
  });
});
