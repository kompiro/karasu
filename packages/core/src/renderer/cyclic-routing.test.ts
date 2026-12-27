/**
 * Edges of a dependency cycle are routed like any other edge (#4385). They used
 * to stay the straight line between two cards, through whatever stood between.
 */
import { describe, expect, it } from "vitest";
import { compile } from "../compile/compile.js";
import type { Point } from "./edge-geometry.js";
import { layoutView } from "./fixtures/layout-corpus.js";
import { endpointsOf, pointsOf, totalPenetrations } from "./fixtures/routing-metrics.js";
import type { LayoutEdge, LayoutResult } from "./layout-types.js";

const MUTUAL = `system Shop {
  service Cart {}
  service Orders {}
  service Payments {}
  Orders -> Payments "charge"
  Payments -> Orders "confirm"
  Orders -> Cart "read"
}
organization Org {
  team Store { owns Cart
    owns Orders }
  team Money { owns Payments }
}`;

const TRIANGLE = `system Shop {
  service A {}
  service B {}
  service C {}
  A -> B
  B -> C
  C -> A
}`;

const cyclicOf = (res: LayoutResult): LayoutEdge[] => res.edges.filter((e) => e.cyclic);

type Seg = [Point, Point];
const segmentsOf = (e: LayoutEdge): Seg[] => {
  const pts = pointsOf(e);
  return pts.slice(1).map((p, i) => [pts[i], p]);
};

/** The length two axis-aligned segments share, 0 when they are not on one line. */
function shared([a, b]: Seg, [c, d]: Seg): number {
  for (const [along, across] of [
    ["x", "y"],
    ["y", "x"],
  ] as const) {
    if ([b, c, d].some((p) => Math.abs(p[across] - a[across]) > 1)) continue;
    const lo = Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along]));
    const hi = Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along]));
    return Math.max(0, hi - lo);
  }
  return 0;
}

/** Pairs of edges drawn on one line, but for those a trunk merges on purpose. */
function stackedPairs(res: LayoutResult): string[] {
  const out: string[] = [];
  res.edges.forEach((a, i) => {
    for (const b of res.edges.slice(i + 1)) {
      if (a.trunkId !== undefined && a.trunkId === b.trunkId) continue;
      if (a.outTrunkId !== undefined && a.outTrunkId === b.outTrunkId) continue;
      if (segmentsOf(a).some((s) => segmentsOf(b).some((t) => shared(s, t) > 6))) {
        out.push(`${a.from}->${a.to} / ${b.from}->${b.to}`);
      }
    }
  });
  return out;
}

describe("the edges of a dependency cycle (#4385)", () => {
  it("go around a card in between when grouped by team, each on its own line", () => {
    const res = layoutView(MUTUAL, [], { groupBy: "team" });
    const [orders, cart, payments] = ["Orders", "Cart", "Payments"].map((id) => res.nodes.get(id)!);
    // The model exercises the case: Cart stands between the two in one column.
    expect(orders.y).toBeLessThan(cart.y);
    expect(cart.y).toBeLessThan(payments.y);
    expect(cart.x).toBe(orders.x);

    expect(cyclicOf(res)).toHaveLength(2);
    expect(totalPenetrations(res)).toBe(0);
    expect(stackedPairs(res)).toEqual([]);
  });

  it("go around a card in between without grouping", () => {
    const res = layoutView(TRIANGLE);
    const back = res.edges.find((e) => e.from === "C" && e.to === "A")!;
    const [c, a] = endpointsOf(res, back);
    const b = res.nodes.get("B")!;
    expect(a!.x).toBeLessThan(b.x);
    expect(b.x).toBeLessThan(c!.x);

    expect(cyclicOf(res)).toHaveLength(3);
    expect(totalPenetrations(res)).toBe(0);
    expect(stackedPairs(res)).toEqual([]);
  });

  it("are two lines when two neighbours call each other", () => {
    const res = layoutView(`system S {
  service A {}
  service B {}
  A -> B "ask"
  B -> A "answer"
}`);
    expect(cyclicOf(res)).toHaveLength(2);
    expect(stackedPairs(res)).toEqual([]);
  });

  it("go around the cards of a service's own page", () => {
    const res = layoutView(
      `system S {
  service V {
    domain A {}
    domain B {}
    domain C {}
    A -> B
    B -> C
    C -> A
  }
}`,
      ["S", "V"],
    );
    expect(cyclicOf(res)).toHaveLength(3);
    expect(totalPenetrations(res)).toBe(0);
    expect(stackedPairs(res)).toEqual([]);
  });

  it("keep their colour, and are not dashed when they run against the group flow", () => {
    const res = layoutView(MUTUAL, [], { groupBy: "team" });
    expect(cyclicOf(res).filter((e) => e.groupBackward)).toEqual([]);
    const { svg } = compile(MUTUAL, { diagramType: "system", groupBy: "team" });
    const lines = svg.match(/<(?:line|polyline|path)[^>]*class="krs-edge--cyclic"[^>]*>/g) ?? [];
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).toContain('stroke="#EF4444"');
      expect(line).not.toContain("stroke-dasharray");
    }
  });

  it("clear every card of random models without grouping", () => {
    // A linear congruential step: the models are the same on every run.
    let state = 4385;
    const pick = (n: number) => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return Math.floor((state / 2147483648) * n);
    };
    let cyclic = 0;
    const through: string[] = [];
    for (let k = 0; k < 60; k++) {
      const n = 4 + pick(5);
      const edges = new Set<string>();
      for (let i = 0; i < n * 1.5; i++) {
        const [a, b] = [pick(n), pick(n)];
        if (a !== b) edges.add(`S${a} -> S${b}`);
      }
      const services = Array.from({ length: n }, (_, i) => `service S${i} {}`);
      const src = `system Shop {\n${[...services, ...edges].join("\n")}\n}`;
      const res = layoutView(src);
      cyclic += cyclicOf(res).length;
      if (totalPenetrations(res) > 0) through.push(src);
    }
    expect(through).toEqual([]);
    expect(cyclic).toBeGreaterThan(100);
  });
});
