import { describe, expect, it } from "vitest";
import { compile } from "../index.js";
import type { LayoutEdge, LayoutNode } from "./layout-types.js";
import { clearBulges, runsBehindBulge } from "./port-bulge.js";
import type { ObstacleQuery } from "./obstacle-index.js";
import { BBOX_PORT_FRAME } from "./port-frame.js";
import { getShapePortFrame } from "../shapes/shape-registry.js";

/**
 * #4376: however many callers a card with a medallion has, and wherever they
 * stand, none of their edges runs behind the medallion. Read from the SVG that
 * is drawn (TPL-2385). The examples hold none of the crowded cases, which is
 * why `routing-corpus.test.ts` alone did not find them.
 */

const num = (tag: string, name: string): number =>
  Number(new RegExp(` ${name}="(-?[\\d.]+)"`).exec(tag)![1]);

/** `extra` stores beside the hub push it off centre, so the callers stand to one side. */
function model(hub: string, callers: number, extra: number, hubLast: boolean): string {
  const services = Array.from({ length: callers }, (_, i) => `service A${i}`);
  const others = Array.from(
    { length: extra },
    (_, i) => `database X${i} { label "Other store ${i}" }`,
  );
  return [
    "system S {",
    ...services,
    ...(hubLast ? [...others, hub] : [hub, ...others]),
    ...services.map((_, i) => `A${i} -> Hub`),
    ...others.map((_, i) => `A${i % callers} -> X${i}`),
    "}",
  ].join("\n");
}

/** The last segment of each edge that ends on `id`: `[fromX, fromY, tipX, tipY]`. */
function lastSegments(svg: string, id: string): number[][] {
  const groups = svg.matchAll(new RegExp(`<g[^>]*data-edge-to="${id}"[^>]*>([\\s\\S]*?)</g>`, "g"));
  return [...groups].map(([, body]) => {
    const line = [...body.matchAll(/<(?:line|polyline|path)\b[^>]*>/g)]
      .map((m) => m[0])
      .find((t) => t.includes("hitline"))!;
    // The hit line has no gap where another edge crosses. A routed edge is a polyline.
    return line.startsWith("<line")
      ? ["x1", "y1", "x2", "y2"].map((n) => num(line, n))
      : / (?:points|d)="([^"]*)"/
          .exec(line)![1]
          .match(/-?[\d.]+/g)!
          .map(Number)
          .slice(-4);
  });
}

const tipsAt = (svg: string, id: string) => lastSegments(svg, id).map((s) => s.slice(2));

/** The distance from the medallion's edge to each edge that ends on `id`; negative is behind it. */
function clearances(svg: string, id: string): number[] {
  const medallion = /<circle[^>]*>/.exec(svg.split(`data-node-id="${id}"`)[1])![0];
  const [cx, cy, r] = ["cx", "cy", "r"].map((n) => num(medallion, n));
  return lastSegments(svg, id).map(([ax, ay, bx, by]) => {
    const [dx, dy] = [bx - ax, by - ay];
    const t = ((cx - ax) * dx + (cy - ay) * dy) / (dx * dx + dy * dy);
    const at = Math.min(1, Math.max(0, t));
    return Math.hypot(ax + at * dx - cx, ay + at * dy - cy) - r;
  });
}

describe("no caller's edge runs behind a store's medallion (#4376)", () => {
  it.each([
    ["no chip", 'database Hub { label "DB" description "x" }'],
    ["a chip", 'database Hub [index] { label "DB" description "x" }'],
    ["a wide chip", 'storage Hub [analytics] { label "DB" }'],
    [
      "a wide card",
      'queue Hub [cache] { label "Jobs" description "Work that is waiting for a worker" }',
    ],
  ])("%s", (_name, hub) => {
    const behind: string[] = [];
    let measured = 0;
    for (let callers = 1; callers <= 7; callers++) {
      for (let extra = 0; extra <= 3; extra++) {
        for (const hubLast of [false, true]) {
          for (const gap of clearances(compile(model(hub, callers, extra, hubLast)).svg, "Hub")) {
            measured++;
            if (gap < -0.5) behind.push(`${callers} callers, ${extra} beside: ${gap.toFixed(1)}`);
          }
        }
      }
    }
    expect(behind).toEqual([]);
    expect(measured).toBe(224);
  });
});

describe("an edge of the ghost band ends on the outline of a card with a medallion (#4376)", () => {
  it("when it moves off a port another edge uses", () => {
    const outside = ["X0", "X1", "X2"].map(
      (id, i) => `domain ${id} { ${i < 2 ? "-> D0 -> D1 " : ""}-> D2 }`,
    );
    const krs = `system S {
  service P { domain D0 {} domain D1 {} domain D2 { -> D0 -> D1 } }
  service Q { ${outside.join(" ")} }
}`;
    const { svg } = compile(krs, {
      viewPath: ["S", "P"],
      styleSource: "domain { shape: cylinder; }",
    });
    let onTop = 0;
    for (const id of ["D0", "D1", "D2"]) {
      const card = svg.split(`data-node-id="${id}"`)[1];
      const [frame, ring] = [/<rect[^>]*>/.exec(card)![0], /<circle[^>]*>/.exec(card)![0]];
      const [cx, cy, r] = ["cx", "cy", "r"].map((n) => num(ring, n));
      for (const [bx, by] of tipsAt(svg, id)) {
        if (by > num(frame, "y") + 1) continue;
        onTop++;
        const onRing = Math.abs(Math.hypot(bx - cx, by - cy) - r) < 0.5;
        expect(onRing || Math.abs(by - num(frame, "y")) < 0.5, `${id} at ${bx}`).toBe(true);
      }
    }
    expect(onTop).toBeGreaterThan(4);
  });
});

describe("runsBehindBulge, which rejects a band port's move (#4376)", () => {
  const card = { id: "Db", x: 0, y: 100, width: 160, height: 80 } as LayoutNode;
  const nodes = new Map([["Db", card]]);
  const frame = {
    ...BBOX_PORT_FRAME,
    top: { ...BBOX_PORT_FRAME.top, bulge: { at: 0.5, r: 13 } },
  };
  const edge = (from: [number, number], to: [number, number]) =>
    ({
      from: "Api",
      to: "Db",
      fromPoint: { x: from[0], y: from[1] },
      toPoint: { x: to[0], y: to[1] },
    }) as LayoutEdge;

  it.each([
    ["a flat edge from the right to the crown's left end", [400, 60], [74, 101.5], true],
    ["a steep edge to the same port", [100, 0], [74, 101.5], false],
    ["an edge to the shoulder it comes from", [400, 60], [130, 113], false],
    ["an edge to the bottom", [80, 300], [80, 180], false],
  ] as const)("%s", (_name, from, to, behind) => {
    const e = edge([...from], [...to]);
    expect(runsBehindBulge(e, nodes, () => ({ frame, keepOuts: [] }))).toBe(behind);
  });
});

it("moves a hidden edge without an edge beside it that shows and may not move (#4376)", () => {
  const { svg } = compile(`system S {
service A0 {} service A1 {} database D0 {} database D1 {} database D2 {} queue D3 {}
A0 -> D2 "l00"
D0 -> A0 "l10"
A1 -> D0 "l20"
A1 -> D0 "l21"
D3 -> D0 "l30"
D3 -> D0 "l40"
D3 -> D0 "l41"
D3 -> D0 "l50"
D3 -> D0 "l51"
D3 -> D1 "l60"
D3 -> D1 "l61"
}`);
  const gaps = clearances(svg, "D0");
  expect(gaps).toHaveLength(7);
  expect(Math.min(...gaps)).toBeGreaterThan(-0.5);
});

describe("clearBulges, when two callers hold each other's ports (#4376)", () => {
  it("clears both edges, each on the side it comes from", () => {
    const frame = getShapePortFrame("cylinder")!(160, 80);
    const card = { id: "Db", x: 0, y: 100, width: 160, height: 80 } as LayoutNode;
    const edge = (from: string, x: number, tipX: number) =>
      ({ from, to: "Db", fromPoint: { x, y: 60 }, toPoint: { x: tipX, y: 113 } }) as LayoutEdge;
    const left = edge("Left", -260, 130);
    const right = edge("Right", 420, 30);
    const nodes = new Map([["Db", card]]);
    const resolve = () => ({ frame, keepOuts: [] });
    const behind = () => [left, right].map((e) => runsBehindBulge(e, nodes, resolve));
    expect(behind()).toEqual([true, true]);
    const free = { polylineClear: () => true } as unknown as ObstacleQuery;
    clearBulges(nodes, [left, right], resolve, () => free);
    expect(behind()).toEqual([false, false]);
    expect(left.toPoint.x).toBeLessThan(right.toPoint.x);
  });
});

describe("parallel edges end on the medallion's outline, not beside it (#4376)", () => {
  it("and a wide bundle from one side does not run behind it", () => {
    for (const count of [2, 3, 4, 5, 6]) {
      for (const extra of [1, 2, 3]) {
        const calls = Array.from({ length: count }, (_, i) => `Api -> Hub "call ${i}"`);
        const others = Array.from({ length: extra }, (_, i) => `X${i}`);
        const { svg } = compile(`system S { service Api {} database Hub {}
${others.map((id) => `database ${id} {}\nApi -> ${id}`).join("\n")}
${calls.join("\n")}
Hub -> Api }`);
        const gaps = clearances(svg, "Hub");
        expect(gaps).toHaveLength(count);
        expect(Math.min(...gaps), `${count} edges, ${extra} beside`).toBeGreaterThan(-0.5);
      }
    }
  });

  it.each([2, 3, 4, 5])("%i cyclic edges into a queue", (count) => {
    const calls = Array.from({ length: count }, (_, i) => `Api -> Hub "call ${i}"`);
    const { svg } = compile(`system S { service Api {} queue Hub {} ${calls.join("\n")}
Hub -> Api }`);
    const card = svg.split('data-node-id="Hub"')[1];
    const [cx, cy, r] = ["cx", "cy", "r"].map((n) => num(/<circle[^>]*>/.exec(card)![0], n));
    const [left, top, width] = ["x", "y", "width"].map((n) => num(/<rect[^>]*>/.exec(card)![0], n));
    const tips = tipsAt(svg, "Hub");
    expect(tips).toHaveLength(count);
    for (const [x, y] of tips) {
      const onRing = Math.abs(Math.hypot(x - cx, y - cy) - r) < 0.5;
      const onBorder =
        Math.abs(y - top) < 0.5 && Math.abs(x - cx) > r && x > left + 7.5 && x < left + width - 7.5;
      expect(onRing || onBorder, `the end at ${x - cx}, ${y - cy}`).toBe(true);
    }
    const xs = tips.map(([x]) => x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThan(6);
  });
});

describe("an end on the service's frame is not moved onto a card with the service's id (#4345)", () => {
  /** The edges of the service `Order`, on its own page, where a lower domain has the id `domain`. */
  const frameEdges = (domain: string, inShop: string, inOrder: string, inFront: string) => {
    const { svg } = compile(
      `system Shop { ${inShop}
service Order { domain ${domain} {} domain Pay { Pay -> ${domain} } ${inOrder} } }
system Web { service Front { ${inFront} } }`,
      { viewPath: ["Shop", "Order"], styleSource: "domain { shape: cylinder; }" },
    );
    return [...svg.matchAll(/<line[^>]*hitline[^>]*>/g)]
      .map(([line]) => ["x1", "y1", "x2", "y2"].map((n) => num(line, n)))
      .filter(([x1, , x2]) => x1 !== x2);
  };
  const twice = (edge: string) => `${edge} "a"\n${edge} "b"\n`;

  it.each([
    ["a user's", `user Buyer {}\n${twice("Buyer -> Order")}`, "", ""],
    ["an outgoing", "", twice("Order -> Web.Front"), ""],
    ["an incoming", "", "", twice("Front -> Shop.Order")],
  ])("%s pair of parallel edges", (_name, inShop, inOrder, inFront) => {
    const shared = frameEdges("Order", inShop, inOrder, inFront);
    expect(shared).toHaveLength(2);
    expect(shared).toEqual(frameEdges("Item", inShop, inOrder, inFront));
  });
});
