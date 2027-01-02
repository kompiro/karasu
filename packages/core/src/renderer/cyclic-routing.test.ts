/**
 * Edges of a dependency cycle are routed like any other edge (#4385). They used
 * to stay the straight line between two cards, through whatever stood between.
 */
import { describe, expect, it } from "vitest";
import { compile } from "../compile/compile.js";
import { Parser } from "../parser/parser.js";
import type { KrsNode } from "../types/ast.js";
import { extractView } from "../view/view-extract.js";
import { bundleEnd } from "./edge-bundle-key.js";
import type { Point } from "./edge-geometry.js";
import { corpusViews, layoutView, type CorpusView } from "./fixtures/layout-corpus.js";
import { endpointsOf, pointsOf, totalPenetrations } from "./fixtures/routing-metrics.js";
import { layout } from "./layout.js";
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

/** Draws from 0 to n - 1, the same on every run (a linear congruential step). */
function random(seed: number): (n: number) => number {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * n);
  };
}

type Mark = (index: number) => boolean;

/** `view` laid out with `cyclic` set by `mark` instead of by the parser. */
function laidOutWith(view: CorpusView, mark: Mark, groupBy?: "team"): LayoutResult {
  const file = Parser.parse(view.src).value;
  let index = 0;
  const walk = (node: KrsNode) => {
    for (const edge of node.edges) {
      if (mark(index++)) edge.cyclic = true;
      else delete edge.cyclic;
    }
    node.children.forEach(walk);
  };
  file.systems.forEach(walk);
  return layout(extractView(file.systems, view.path), {
    ownerIndex: file.ownerTeamKeys,
    boundaryMembership: file.boundaryMembership,
    groupBy,
  });
}

/** Dense views of many rows, whose long edges need columns, gutters and trunks. */
function layeredViews(): CorpusView[] {
  const pick = random(4386);
  return Array.from({ length: 200 }, (_, k) => {
    const n = 6 + pick(11);
    const ids = Array.from({ length: n }, (_id, i) => `N${i}`);
    const edges = new Set<string>();
    for (let i = 1; i < n; i++) {
      for (let j = pick(5); j >= 0; j--) edges.add(`N${pick(i)} -> N${i}`);
    }
    // A page of domains and a system of services in teams, by turns.
    const body = (kind: string) => [...ids.map((id) => `${kind} ${id} {}`), ...edges].join("\n");
    const teams = [0, 1, 2].map(
      (t) =>
        `team T${t} {\n${ids
          .filter((_id, i) => i % 3 === t)
          .map((id) => `owns ${id}`)
          .join("\n")}\n}`,
    );
    return k % 2 === 0
      ? {
          name: `layered ${k}`,
          src: `system S {\nservice V {\n${body("domain")}\n}\n}`,
          path: ["S", "V"],
        }
      : {
          name: `layered ${k}`,
          src: `system S {\n${body("service")}\n}\norganization O {\n${teams.join("\n")}\n}`,
          path: [],
        };
  });
}

/** The ids of the trunks and lanes that bundle a marked edge with an unmarked one. */
function mixedBundles(res: LayoutResult): string[] {
  const marks = new Map<string, Set<boolean>>();
  for (const e of res.edges) {
    for (const id of [e.trunkId, e.outTrunkId]) {
      if (id !== undefined) marks.set(id, (marks.get(id) ?? new Set()).add(e.cyclic === true));
    }
  }
  return [...marks].filter(([, kinds]) => kinds.size > 1).map(([id]) => id);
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

  it("go around the cards of a service's own page, where they are not marked (#4404)", () => {
    const res = layoutView(
      `system S {
  service V {
    domain A { -> B }
    domain B { -> C }
    domain C { -> A }
  }
}`,
      ["S", "V"],
    );
    expect(res.edges).toHaveLength(3);
    expect(cyclicOf(res)).toEqual([]);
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

  it("share a line with one another, never with an edge outside the cycle", () => {
    const res = layoutView(
      `system Shop {
  service Cart {}
  service Orders {}
  service Payments {}
  service Ledger {}
  Orders -> Payments "charge"
  Payments -> Orders "confirm"
  Orders -> Cart "read"
  Orders --> Payments "event"
  Cart -> Payments "price"
  Orders -> Ledger "book"
}
organization Org {
  team Store { owns Cart
    owns Orders }
  team Money { owns Payments }
  team Books { owns Ledger }
}`,
      [],
      { groupBy: "team" },
    );
    // The two plain edges into Payments still share theirs.
    expect(res.edges.some((e) => e.trunkId ?? e.outTrunkId)).toBe(true);
    expect(mixedBundles(res)).toEqual([]);
    expect(stackedPairs(res)).toEqual([]);
    expect(totalPenetrations(res)).toBe(0);
  });

  it("leave a card on a line of their own beside its other edges' shared line", () => {
    const src = `system Shop {
  service S0 {}
  service S1 {}
  service S4 {}
  service S3 {}
  service S2 {}
  service S5 {}
  S0 -> S1
  S0 -> S2
  S0 -> S3
  S0 -> S4
  S1 -> S0
  S2 -> S1
  S3 -> S2
  S2 -> S0
  S5 -> S3
}
organization Org {
  team T0 { owns S0 }
  team T1 { owns S4 }
  team T2 { owns S2
    owns S3
    owns S5 }
  team T3 { owns S1 }
}`;
    // S0 calls S1 and S2 in the cycle, S3 and S4 outside it.
    const inCycle = [0, 1, 4, 5, 7];
    const res = laidOutWith({ name: "", src, path: [] }, (i) => inCycle.includes(i), "team");
    const trunkOf = (to: string) =>
      res.edges.find((e) => e.from === "S0" && e.to === to)!.outTrunkId;
    expect(trunkOf("S1")).toBeDefined();
    expect(trunkOf("S2")).toBe(trunkOf("S1"));
    expect(trunkOf("S3")).toBeDefined();
    expect(trunkOf("S4")).toBe(trunkOf("S3"));
    expect(trunkOf("S3")).not.toBe(trunkOf("S1"));
    expect(stackedPairs(res)).toEqual([]);
  });

  it("keep their place beside a card's other shared line when the lines are reordered", () => {
    const calls = ["S1", "S2", "S3", "S4"].map((id) => `${id} -> S0`);
    const spineOf = (order: number[]) => {
      const src = `system Shop {
  service S0 {}
  service S1 {}
  service S2 {}
  service S3 {}
  service S4 {}
  service S5 {}
  ${order.map((i) => calls[i]).join("\n  ")}
  S3 -> S2
  S4 -> S1
  S2 -> S3
  S3 -> S5
}
organization Org {
  team T0 { owns S1
    owns S2
    owns S3
    owns S4
    owns S5 }
  team T1 { owns S0 }
}`;
      // S1 and S2 call S0 in the cycle, S3 and S4 outside it.
      const res = laidOutWith({ name: "", src, path: [] }, (i) => order[i] < 2, "team");
      return Object.fromEntries(
        res.edges
          .filter((e) => e.to === "S0")
          .map((e) => [`${e.from} ${e.trunkId}`, e.waypoints?.[0].x]),
      );
    };
    const declared = spineOf([0, 1, 2, 3]);
    expect(Object.keys(declared).sort()).toEqual([
      "S1 S0#cyclic",
      "S2 S0#cyclic",
      "S3 S0",
      "S4 S0",
    ]);
    expect(spineOf([2, 3, 0, 1])).toEqual(declared);
  });

  it("are not taken for the edges of a card whose id looks like the key of a cycle", () => {
    const ends = ["S0", "S0#", "S0#cyclic", "S0##cyclic"];
    const keys = ends.flatMap((id) =>
      [true, undefined].map((cyclic) => bundleEnd({ cyclic } as LayoutEdge, id)),
    );
    expect(new Set(keys).size).toBe(ends.length * 2);
  });

  describe.each([undefined, "team"] as const)(
    "on examples and dense views, grouped by %s",
    (groupBy) => {
      const views = [...corpusViews(), ...layeredViews()];

      it("take the routes they would take without the mark", () => {
        // With every line marked the bundles stay as they are: only the mark
        // differs. Views with a derived line, which takes no mark, are left out.
        const drawn = (res: LayoutResult) =>
          JSON.stringify([
            [...res.nodes.values()].map((n) => [n.x, n.y]),
            res.containers.map((c) => [c.x, c.y, c.width, c.height]),
            res.edges.map(pointsOf),
          ]);
        const all = views
          .map((v) => ({ name: v.name, v, marked: laidOutWith(v, () => true, groupBy) }))
          .filter(({ marked }) => marked.edges.length > 0 && marked.edges.every((e) => e.cyclic));
        expect(all.length).toBeGreaterThan(80);
        const differ = all.filter(
          ({ v, marked }) => drawn(marked) !== drawn(laidOutWith(v, () => false, groupBy)),
        );
        expect(differ.map(({ name }) => name)).toEqual([]);
      });

      it("never share a line with an unmarked edge", () => {
        const mixed = views.filter(
          (v) => mixedBundles(laidOutWith(v, (i) => i % 2 === 0, groupBy)).length > 0,
        );
        expect(mixed.map((v) => v.name)).toEqual([]);
      });
    },
  );

  it("clear every card of random models without grouping", () => {
    const pick = random(4385);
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
