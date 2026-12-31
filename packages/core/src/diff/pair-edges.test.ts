import { describe, expect, it } from "vitest";
import type { KrsEdge } from "../types/ast.js";
import { pairEdgesOneByOne } from "./pair-edges.js";

/** Edges that share their ends, kind and label, so that only the rest can tell them apart. */
const edge = (over: Partial<KrsEdge>): KrsEdge =>
  ({ from: "A", to: "B", kind: "sync", label: "x", ...over }) as KrsEdge;

const removedOf = (before: KrsEdge[], after: KrsEdge[]) =>
  pairEdgesOneByOne(before, after, new Map(), (e) => e)
    .filter(({ state }) => state === "removed")
    .map((e) => e.edge);

describe("pairEdgesOneByOne pairs equal edges first (#4497)", () => {
  const plain = edge({});
  it.each([
    ["a tag", edge({ tags: ["external"] })],
    ["a facet", edge({ facets: ["pci"] })],
    ["an author id", edge({ authorId: "main" })],
  ])("where %s tells them apart, in either order", (_, other) => {
    for (const before of [
      [plain, other],
      [other, plain],
    ]) {
      expect(removedOf(before, [{ ...plain }])).toEqual([other]);
      expect(removedOf(before, [{ ...other }])).toEqual([plain]);
    }
  });

  it("reads nothing from the mark of a cycle, which a compare does not draw", () => {
    const inCycle = edge({ cyclic: true, authorId: "main" });
    const other = edge({ authorId: "other" });
    for (const before of [
      [inCycle, other],
      [other, inCycle],
    ]) {
      expect(removedOf(before, [edge({ authorId: "main" })])).toEqual([other]);
    }
  });

  it("pairs by the shared identity what has no equal", () => {
    expect(removedOf([plain], [edge({ tags: ["external"] })])).toEqual([]);
    expect(removedOf([plain, plain], [plain])).toEqual([plain]);
  });
});
