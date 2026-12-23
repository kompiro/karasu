import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { layout } from "./layout.js";
import { extractView } from "../view/view-extract.js";
import { Parser } from "../parser/parser.js";
import { declaredGroupOrderOf } from "./group-labels.js";
import { countPolylinePenetrations, type Rect, type Point } from "./edge-geometry.js";
import type { LayoutEdge, LayoutNode, LayoutResult } from "./layout-types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * ownerIndex is keyed by full node path (#2548). Every fixture system in this
 * file is `Shop`, so the hand-built axes prefix accordingly.
 */
function shopOwner(entries: ReadonlyArray<readonly [string, string]>): Map<string, string> {
  return new Map(entries.map(([id, team]) => [`Shop.${id}`, team]));
}

// A system with two teams (payments owns Billing/Wallet, catalog owns
// Search/Catalog) plus an un-owned infra store and an [external] service. The
// three Billing→{Catalog,ShopDB,Stripe} edges cross intermediate bands/frames.
const SYS = `
system Shop {
  service Billing { label "Billing" }
  service Wallet { label "Wallet" }
  service Search { label "Search" }
  service Catalog { label "Catalog" }
  database ShopDB { label "Shop DB" }
  service Stripe [external] { label "Stripe" }
  Billing -> Wallet "debit"
  Search -> Catalog "read"
  Billing -> Catalog "reserve"
  Billing -> ShopDB "persist"
  Billing -> Stripe "authorize"
}
organization Org {
  team "payments" { label "Payments" owns Billing owns Wallet }
  team "catalog" { label "Catalog" owns Search owns Catalog }
}
`;

const OWNER = shopOwner([
  ["Billing", "payments"],
  ["Wallet", "payments"],
  ["Search", "catalog"],
  ["Catalog", "catalog"],
]);

function layoutOf(
  krs: string,
  ownerIndex: Map<string, string>,
  groupBy?: "team",
  collapsedGroups?: ReadonlySet<string>,
): LayoutResult {
  const parsed = Parser.parse(krs);
  const slice = extractView(parsed.value.systems, []);
  return layout(slice, { ownerIndex, groupBy, collapsedGroups });
}

/**
 * The group boundary frames in a layout result, each as the rects it actually
 * covers. A boundary frame widened to reach an out-of-band member (#2179) is a
 * rectilinear polygon, and measuring its *bounding box* would both invent
 * penetrations across rows it does not enclose and hide the strip it does.
 */
function framesOf(res: LayoutResult): { id: string; pieces: Rect[] }[] {
  return res.containers
    .filter((c) => c.group)
    .map((c) => ({
      id: c.id,
      pieces: (c.coverage ?? [c]).map((r) => ({
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
      })),
    }));
}

/**
 * Frame ids enclosing a node — a **set**, because a boundary frame widened to
 * reach a shared member overlaps its neighbour there (#2179). One definition for
 * both axes: on the team axis the sets are all of size ≤ 1 and this reduces to
 * the disjoint-frames rule P2a relied on.
 */
function framesOfNode(n: LayoutNode, frames: { id: string; pieces: Rect[] }[]): Set<string> {
  const ids = new Set<string>();
  for (const f of frames) {
    const inside = f.pieces.some(
      (p) =>
        n.x >= p.x &&
        n.x + n.width <= p.x + p.width &&
        n.y >= p.y &&
        n.y + n.height <= p.y + p.height,
    );
    if (inside) ids.add(f.id);
  }
  return ids;
}

/**
 * Obstacles for one edge: every non-endpoint card, plus every piece of every
 * frame that encloses neither endpoint. Exempting a frame at *either* endpoint
 * is what makes an intra-boundary edge crossing an overlap region not a
 * penetration (#2179).
 */
function obstaclesForEdge(
  e: LayoutEdge,
  nodes: LayoutNode[],
  frames: { id: string; pieces: Rect[] }[],
  fFrom: Set<string>,
  fTo: Set<string>,
): Rect[] {
  return [
    ...nodes.filter((n) => n.id !== e.from && n.id !== e.to),
    ...frames.filter((f) => !fFrom.has(f.id) && !fTo.has(f.id)).flatMap((f) => f.pieces),
  ];
}

/**
 * TPL-1927 dual metric: penetrations of every edge polyline against the
 * obstacles it must never cross (all non-endpoint node cards + all non-endpoint
 * frames). Penetration must be 0.
 */
function totalPenetrations(res: LayoutResult): number {
  const frames = framesOf(res);
  const nodes = [...res.nodes.values()];
  let total = 0;
  for (const e of res.edges) {
    if (e.ghost || e.cyclic) continue;
    const fFrom = framesOfNode(res.nodes.get(e.from)!, frames);
    const fTo = framesOfNode(res.nodes.get(e.to)!, frames);
    const obstacles = obstaclesForEdge(e, nodes, frames, fFrom, fTo);
    const pts: Point[] = [e.fromPoint, ...(e.waypoints ?? []), e.toPoint];
    total += countPolylinePenetrations(pts, obstacles);
  }
  return total;
}

/**
 * Penetration count if every edge were drawn straight center-to-center on the
 * grouped node positions — reconstructs the pre-P2c-A defect to prove the
 * fixture exercises the router.
 */
function straightCenterPenetrations(res: LayoutResult): number {
  const frames = framesOf(res);
  const nodes = [...res.nodes.values()];
  const center = (n: LayoutNode): Point => ({
    x: n.x + n.width / 2,
    y: n.y + n.height / 2,
  });
  let total = 0;
  for (const e of res.edges) {
    if (e.ghost || e.cyclic) continue;
    const from = res.nodes.get(e.from)!;
    const to = res.nodes.get(e.to)!;
    const obstacles = obstaclesForEdge(
      e,
      nodes,
      frames,
      framesOfNode(from, frames),
      framesOfNode(to, frames),
    );
    total += countPolylinePenetrations([center(from), center(to)], obstacles);
  }
  return total;
}

/** Second half of the dual metric: geometric edge-crossing count (observed, not asserted to a fixed value). */
function totalCrossings(res: LayoutResult): number {
  const segs: [Point, Point][] = [];
  for (const e of res.edges) {
    const pts: Point[] = [e.fromPoint, ...(e.waypoints ?? []), e.toPoint];
    for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i], pts[i + 1]]);
  }
  let n = 0;
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      if (segmentsCross(segs[i][0], segs[i][1], segs[j][0], segs[j][1])) n++;
    }
  }
  return n;
}

/**
 * Whether two edges are siblings of one trunk: the same fan-in trunk (shared
 * spine and target entry) or the same fan-out trunk (#2885: shared source exit
 * and spine). Either way the shared pixels are the aggregation, not a defect.
 */
function sameTrunk(a: LayoutEdge, b: LayoutEdge): boolean {
  return (
    (a.trunkId !== undefined && a.trunkId === b.trunkId) ||
    (a.outTrunkId !== undefined && a.outTrunkId === b.outTrunkId)
  );
}

/**
 * #1927 metric: count pairs of *distinct* edges whose vertical segments are
 * collinear (share an x) and whose y-ranges overlap on a sub-segment of positive
 * length — i.e. two corridors drawn as one indistinguishable line. Must be 0.
 *
 * Trunk siblings (`sameTrunk`) intentionally share one spine — that is the
 * aggregation (marked by a count in P2c-C / #2883), a *connection* not a false
 * overlap — so they are excluded.
 */
function collinearVerticalOverlaps(res: LayoutResult): number {
  interface VSeg {
    edge: LayoutEdge;
    x: number;
    lo: number;
    hi: number;
  }
  const verticals: VSeg[] = [];
  for (const e of res.edges) {
    if (e.ghost || e.cyclic) continue;
    const pts: Point[] = [e.fromPoint, ...(e.waypoints ?? []), e.toPoint];
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i];
      const q = pts[i + 1];
      if (p.x === q.x && p.y !== q.y) {
        verticals.push({
          edge: e,
          x: p.x,
          lo: Math.min(p.y, q.y),
          hi: Math.max(p.y, q.y),
        });
      }
    }
  }
  let n = 0;
  for (let i = 0; i < verticals.length; i++) {
    for (let j = i + 1; j < verticals.length; j++) {
      const a = verticals[i];
      const b = verticals[j];
      if (a.edge === b.edge) continue;
      // Trunk siblings share one spine by design (aggregation merge, not a defect).
      if (sameTrunk(a.edge, b.edge)) continue;
      if (a.x !== b.x) continue;
      // Positive-length overlap (touching endpoints do not count as overlap).
      if (Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > 0) n++;
    }
  }
  return n;
}

/**
 * #1927 source-exit metric: count pairs of *distinct* edges whose *horizontal*
 * segments are collinear (share a y) and overlap on a sub-segment of positive
 * length — e.g. two gutter edges leaving one node on the same mid-edge port, whose
 * stubs run as one line before branching. Must be 0 after source fan-out. Trunk
 * siblings share a target-entry stub by design, so they are excluded.
 */
function collinearHorizontalOverlaps(res: LayoutResult): number {
  interface HSeg {
    edge: LayoutEdge;
    y: number;
    lo: number;
    hi: number;
  }
  const horizontals: HSeg[] = [];
  for (const e of res.edges) {
    if (e.ghost || e.cyclic) continue;
    const pts: Point[] = [e.fromPoint, ...(e.waypoints ?? []), e.toPoint];
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i];
      const q = pts[i + 1];
      if (p.y === q.y && p.x !== q.x) {
        horizontals.push({
          edge: e,
          y: p.y,
          lo: Math.min(p.x, q.x),
          hi: Math.max(p.x, q.x),
        });
      }
    }
  }
  let n = 0;
  for (let i = 0; i < horizontals.length; i++) {
    for (let j = i + 1; j < horizontals.length; j++) {
      const a = horizontals[i];
      const b = horizontals[j];
      if (a.edge === b.edge) continue;
      if (sameTrunk(a.edge, b.edge)) continue;
      if (a.y !== b.y) continue;
      if (Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > 0) n++;
    }
  }
  return n;
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, r: Point) =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  const o1 = o(a, b, c),
    o2 = o(a, b, d),
    o3 = o(c, d, a),
    o4 = o(c, d, b);
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
}

const edge = (res: LayoutResult, from: string, to: string): LayoutEdge =>
  res.edges.find((e) => e.from === from && e.to === to)!;

describe("routeGroupedEdges (#1859, P2c-A)", () => {
  it("routes so no edge crosses a node or frame interior — penetration == 0 (AC-1, TPL-1927)", () => {
    const grouped = layoutOf(SYS, OWNER, "team");
    // The same grouped node positions with straight center-to-center edges
    // penetrate (this is the defect P2c-A fixes; measured 11). Proving it here
    // guards that the fixture actually exercises the router.
    expect(straightCenterPenetrations(grouped)).toBeGreaterThan(0);
    // Grouped + routed: zero penetrations.
    expect(totalPenetrations(grouped)).toBe(0);
    // Dual metric: crossings are also measured (TPL-1927 — do not judge
    // readability on crossings alone). P2c-A does not minimise them; P2c-C marks
    // them. Just assert the metric is computable and finite.
    expect(Number.isFinite(totalCrossings(grouped))).toBe(true);
  });

  it("leaves clear intra-band edges straight (no gutter detour)", () => {
    const res = layoutOf(SYS, OWNER, "team");
    // Billing→Wallet and Search→Catalog are adjacent within their band; nothing
    // between them, so they keep the plain top/bottom anchors (no waypoints).
    expect(edge(res, "Billing", "Wallet").waypoints ?? []).toHaveLength(0);
    expect(edge(res, "Search", "Catalog").waypoints ?? []).toHaveLength(0);
  });

  it("reroutes cross-band edges through a side gutter (orthogonal waypoints)", () => {
    const res = layoutOf(SYS, OWNER, "team");
    for (const [from, to] of [
      ["Billing", "Catalog"],
      ["Billing", "ShopDB"],
      ["Billing", "Stripe"],
    ] as const) {
      const e = edge(res, from, to);
      expect(e.waypoints).toHaveLength(2);
      // Both waypoints share the gutter x (a vertical corridor), and it sits
      // outside every node card — on whichever side is cheaper (#2610), so
      // either gutter satisfies this.
      expect(e.waypoints![0].x).toBe(e.waypoints![1].x);
      const nodes = [...res.nodes.values()];
      const maxRight = Math.max(...nodes.map((n) => n.x + n.width));
      const minLeft = Math.min(...nodes.map((n) => n.x));
      const x = e.waypoints![0].x;
      expect(x > maxRight || x < minLeft).toBe(true);
    }
  });

  it("dashes against-flow (backward) edges and only those (AC-4)", () => {
    // Search (catalog band, below) → Wallet (payments band, above) runs against
    // the top-to-bottom flow with no return path (acyclic).
    const withBack = SYS.replace(
      'Search -> Catalog "read"',
      'Search -> Catalog "read"\n  Search -> Wallet "notify"',
    );
    const res = layoutOf(withBack, OWNER, "team");
    expect(edge(res, "Search", "Wallet").groupBackward).toBe(true);
    // Forward edges are not flagged.
    expect(edge(res, "Billing", "Wallet").groupBackward).toBeFalsy();
    expect(edge(res, "Billing", "ShopDB").groupBackward).toBeFalsy();
  });

  it("keeps penetration == 0 with a single team (degenerate)", () => {
    const oneTeam = shopOwner([
      ["Billing", "payments"],
      ["Wallet", "payments"],
    ]);
    const res = layoutOf(SYS, oneTeam, "team");
    expect(totalPenetrations(res)).toBe(0);
  });
});

// Three single-service teams stacked over a shared infra store (DB) and external
// service (EXT), so DB and EXT each have two *far* (gutter-routed) incoming
// edges → each forms an aggregation trunk.
const TRUNKS = `
system Shop {
  service A { label "A" }
  service B { label "B" }
  service C { label "C" }
  database DB { label "DB" }
  service EXT [external] { label "EXT" }
  A -> DB "w"
  B -> DB "w"
  A -> EXT "call"
  B -> EXT "call"
}
organization Org {
  team "alpha" { label "Alpha" owns A }
  team "beta" { label "Beta" owns B }
  team "gamma" { label "Gamma" owns C }
}`;

const TRUNKS_OWNER = shopOwner([
  ["A", "alpha"],
  ["B", "beta"],
  ["C", "gamma"],
]);

describe("aggregateGroupTrunks (#1859, P2c-B)", () => {
  it("merges edges to a shared target onto one trunk lane and tags trunkId (AC-2)", () => {
    const res = layoutOf(TRUNKS, TRUNKS_OWNER, "team");
    for (const [from, to] of [
      ["A", "DB"],
      ["B", "DB"],
    ] as const) {
      const e = edge(res, from, to);
      expect(e.trunkId).toBe("DB");
      expect(e.waypoints).toHaveLength(2);
    }
    // Both DB edges share one vertical spine x and enter the target at one point.
    const aDb = edge(res, "A", "DB");
    const bDb = edge(res, "B", "DB");
    expect(aDb.waypoints![0].x).toBe(bDb.waypoints![0].x); // same trunk lane
    expect(aDb.toPoint).toEqual(bDb.toPoint); // one shared target entry
    // The elbow where each stub meets the spine is that edge's merge point.
    expect(aDb.waypoints![0].y).toBe(aDb.fromPoint.y);
    expect(bDb.waypoints![0].y).toBe(bDb.fromPoint.y);
    // A trunked edge must not stay flagged `groupBackward`: it co-renders on the
    // shared spine, so a dash would stripe only its half of that spine.
    expect(aDb.groupBackward).toBeFalsy();
    expect(bDb.groupBackward).toBeFalsy();
  });

  it("gives distinct shared targets distinct trunk lanes (no spine overlap)", () => {
    const res = layoutOf(TRUNKS, TRUNKS_OWNER, "team");
    const dbLane = edge(res, "A", "DB").waypoints![0].x;
    const extLane = edge(res, "A", "EXT").waypoints![0].x;
    expect(edge(res, "B", "EXT").trunkId).toBe("EXT");
    expect(dbLane).not.toBe(extLane);
  });

  it("keeps penetration == 0 after trunking (AC-1 preserved)", () => {
    const res = layoutOf(TRUNKS, TRUNKS_OWNER, "team");
    expect(totalPenetrations(res)).toBe(0);
  });

  it("keeps every trunk spine inside the layout width (no viewport clipping)", () => {
    // computeTotalDimensions must account for trunk-lane waypoints, else lane ≥ 1
    // spines render past the SVG width and get clipped.
    const res = layoutOf(TRUNKS, TRUNKS_OWNER, "team");
    for (const e of res.edges) {
      for (const wp of [e.fromPoint, e.toPoint, ...(e.waypoints ?? [])]) {
        // Both axes: computeTotalDimensions folds edge y as well as x, so a
        // downward trunk vertical must stay inside the height too.
        expect(wp.x).toBeLessThanOrEqual(res.width);
        expect(wp.x).toBeGreaterThanOrEqual(0);
        expect(wp.y).toBeLessThanOrEqual(res.height);
        expect(wp.y).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("bundles the gutter edges leaving one source onto one fan-out spine (#2885)", () => {
    // Billing → {Catalog, ShopDB, Stripe} are three gutter edges from one source
    // (each target has only one incoming, so no fan-in trunk claims them). They
    // used to take a lane each (#1927); they now share one spine that sheds a
    // branch at each target's row, so the corridors that each held one edge
    // collapse into one.
    const res = layoutOf(SYS, OWNER, "team");
    const out = [
      edge(res, "Billing", "Catalog"),
      edge(res, "Billing", "ShopDB"),
      edge(res, "Billing", "Stripe"),
    ];
    for (const e of out) {
      expect(e.trunkId).toBeUndefined();
      expect(e.outTrunkId).toBe("Billing");
      expect(e.waypoints).toHaveLength(2);
    }
    expect(new Set(out.map((e) => e.waypoints![0].x)).size).toBe(1);
    // The spine is shared by design; everything else stays apart.
    expect(collinearVerticalOverlaps(res)).toBe(0);
    expect(collinearHorizontalOverlaps(res)).toBe(0);
    expect(totalPenetrations(res)).toBe(0);
  });

  it("leaves a fan-out trunk's source through one exit, and branches at each target's row (#2885)", () => {
    // The mirror of the fan-in trunk's shared entry: the siblings share the
    // source's port and the stub to the spine, and part at their own target.
    const res = layoutOf(SYS, OWNER, "team");
    const out = [
      edge(res, "Billing", "Catalog"),
      edge(res, "Billing", "ShopDB"),
      edge(res, "Billing", "Stripe"),
    ];
    const from = res.nodes.get("Billing")!;
    const exits = new Set(out.map((e) => `${e.fromPoint.x},${e.fromPoint.y}`));
    expect(exits.size).toBe(1);
    for (const e of out) {
      // The stub to the spine is horizontal, and the exit sits on Billing's side.
      expect(e.waypoints![0].y).toBe(e.fromPoint.y);
      expect([from.x, from.x + from.width]).toContain(e.fromPoint.x);
      expect(e.fromPoint.y).toBeGreaterThan(from.y);
      expect(e.fromPoint.y).toBeLessThan(from.y + from.height);
      // The branch is horizontal too, into the edge's own target.
      expect(e.waypoints![1].y).toBe(e.toPoint.y);
    }
    expect(new Set(out.map((e) => e.toPoint.y)).size).toBe(3);
  });

  it("leaves a lone gutter edge on its mid-edge port (no needless fan-out)", () => {
    // Only Billing → Stripe leaves Billing to the far right on its own here (the
    // single-source case): the port stays at mid-height, no churn.
    const oneFar = `
system Shop {
  service Billing { label "Billing" }
  service Wallet { label "Wallet" }
  service Search { label "Search" }
  service Catalog { label "Catalog" }
  service Stripe [external] { label "Stripe" }
  Billing -> Wallet "debit"
  Search -> Catalog "read"
  Billing -> Stripe "authorize"
}
organization Org {
  team "payments" { label "Payments" owns Billing owns Wallet }
  team "catalog" { label "Catalog" owns Search owns Catalog }
}`;
    const res = layoutOf(oneFar, OWNER, "team");
    const e = edge(res, "Billing", "Stripe");
    const from = res.nodes.get("Billing")!;
    expect(e.waypoints).toHaveLength(2);
    expect(e.fromPoint.y).toBe(from.y + from.height / 2); // untouched mid-edge port
    expect(totalPenetrations(res)).toBe(0);
  });

  it("fans out incoming edges too — a node's entry anchors don't overlap outgoing stubs (#1927 entry-side)", () => {
    // Checkout both sends to platform (order placed → Notifications) and receives
    // from it (route ← Gateway). Collapsing `platform` re-targets both onto the
    // stub, so `route` now *enters* Checkout on its right gutter alongside its
    // outgoing edges — without entry-side fan-out the incoming stub sits on top of
    // an outgoing stub at Checkout's mid-edge port.
    const BIDIR = `
system Shop {
  service Checkout { label "Checkout" }
  service Billing { label "Billing" }
  service Search { label "Search" }
  service Inventory { label "Inventory" }
  service Gateway { label "API Gateway" }
  service Notifications { label "Notifications" }
  database OrderDB { label "Order DB" }
  Gateway -> Search "route"
  Gateway -> Checkout "route"
  Checkout -> Billing "charge"
  Checkout -> Inventory "reserve"
  Search -> Inventory "read"
  Checkout -> OrderDB "persist"
  Checkout -> Notifications "order placed"
}
organization Org {
  team "payments" { label "Payments" owns Checkout owns Billing }
  team "catalog" { label "Catalog" owns Search owns Inventory }
  team "platform" { label "Platform" owns Gateway owns Notifications }
}`;
    const owner = shopOwner([
      ["Checkout", "payments"],
      ["Billing", "payments"],
      ["Search", "catalog"],
      ["Inventory", "catalog"],
      ["Gateway", "platform"],
      ["Notifications", "platform"],
    ]);
    const res = layoutOf(BIDIR, owner, "team", new Set(["platform"]));
    // No two distinct edges share a collinear horizontal (stub) segment anywhere,
    // and the vertical corridors and penetration guard still hold with a collapse.
    expect(collinearHorizontalOverlaps(res)).toBe(0);
    expect(collinearVerticalOverlaps(res)).toBe(0);
    expect(totalPenetrations(res)).toBe(0);
    // Find a node that carries BOTH an incoming and an outgoing gutter edge on
    // the same side — that is the entry-vs-exit collision this pass fixes — and
    // assert their anchors are at distinct y (trunk shared-entries excluded, since
    // those legitimately merge at one point).
    let sawMixedNode = false;
    for (const n of res.nodes.values()) {
      // Anchors per side of n (#2610 routes on either gutter): a y may repeat
      // across the two sides, never within one.
      const attachYs = new Map<"left" | "right", number[]>([
        ["left", []],
        ["right", []],
      ]);
      let hasIn = false;
      let hasOut = false;
      // Every fan-out sibling but the first, whose exit the first already counts.
      const sharedExit = new Set(
        res.edges.filter(
          (e, i, all) => e.outTrunkId && all.findIndex((o) => o.outTrunkId === e.outTrunkId) !== i,
        ),
      );
      for (const e of res.edges) {
        if (e.ghost || e.cyclic || !e.waypoints || e.waypoints.length !== 2) continue;
        if (e.waypoints[0].x !== e.waypoints[1].x) continue;
        const cx = e.waypoints[0].x;
        if (!(cx >= n.x + n.width || cx <= n.x)) continue; // gutter side of n
        const side = cx >= n.x + n.width ? "right" : "left";
        // A fan-out trunk's siblings share one exit (#2885), so it counts once.
        if (e.from === n.id && !(e.outTrunkId && e.outTrunkId === n.id && sharedExit.has(e))) {
          attachYs.get(side)!.push(e.fromPoint.y);
          hasOut = true;
        }
        if (e.to === n.id && !e.trunkId) {
          attachYs.get(side)!.push(e.toPoint.y);
          hasIn = true;
        }
      }
      // Distinct anchors ⇒ no two stubs collinear at this node's edge.
      for (const ys of attachYs.values()) expect(new Set(ys).size).toBe(ys.length);
      if (hasIn && hasOut) sawMixedNode = true;
    }
    // Guard that the collapsed fixture actually exercises the entry-vs-exit case.
    expect(sawMixedNode).toBe(true);
  });

  it("fans out a collapsed stub whose team name contains a space (no id-key mis-parse)", () => {
    // A team named with a space collapses to `__group_collapsed_<name>__` — an id
    // that contains a space. Grouping attachments by a delimited string key would
    // mis-split it and skip the node, leaving its stubs overlapping.
    const spaced = `
system Shop {
  service Checkout { label "Checkout" }
  service Billing { label "Billing" }
  service Search { label "Search" }
  service Inventory { label "Inventory" }
  service Gateway { label "API Gateway" }
  service Notifications { label "Notifications" }
  Gateway -> Search "route"
  Gateway -> Checkout "route"
  Checkout -> Billing "charge"
  Checkout -> Inventory "reserve"
  Search -> Inventory "read"
  Checkout -> Notifications "order placed"
}
organization Org {
  team "payments" { owns Checkout owns Billing }
  team "catalog" { owns Search owns Inventory }
  team "Data Platform" { owns Gateway owns Notifications }
}`;
    const owner = shopOwner([
      ["Checkout", "payments"],
      ["Billing", "payments"],
      ["Search", "catalog"],
      ["Inventory", "catalog"],
      ["Gateway", "Data Platform"],
      ["Notifications", "Data Platform"],
    ]);
    const res = layoutOf(spaced, owner, "team", new Set(["Data Platform"]));
    // The collapsed stub (space in its id) still gets its incoming/outgoing stubs
    // fanned apart — no collinear overlap anywhere.
    expect(collinearHorizontalOverlaps(res)).toBe(0);
    expect(collinearVerticalOverlaps(res)).toBe(0);
    expect(totalPenetrations(res)).toBe(0);
  });

  it("claims a shared target for the fan-in trunk first, and puts the fan-out spine beyond it (#1927 AC-3, #2885)", () => {
    // Adding Wallet → ShopDB makes ShopDB fan-in (Billing + Wallet) → a trunk,
    // while Billing → {Catalog, Stripe} stay single-incoming gutter edges from
    // one source — so they form a fan-out trunk beside the fan-in one.
    const mixed = SYS.replace(
      'Billing -> ShopDB "persist"',
      'Billing -> ShopDB "persist"\n  Wallet -> ShopDB "persist"',
    );
    const res = layoutOf(mixed, OWNER, "team");
    // A shared target is the stronger claim: Billing → ShopDB joins the fan-in
    // trunk and is not also bundled at its source.
    const bDb = edge(res, "Billing", "ShopDB");
    expect(bDb.trunkId).toBe("ShopDB");
    expect(bDb.outTrunkId).toBeUndefined();
    const out = [edge(res, "Billing", "Catalog"), edge(res, "Billing", "Stripe")];
    for (const e of out) {
      expect(e.trunkId).toBeUndefined();
      expect(e.outTrunkId).toBe("Billing");
    }
    // The two kinds never share an x: every fan-out spine lies beyond every
    // fan-in spine.
    const inXs = res.edges.filter((e) => e.trunkId).map((e) => e.waypoints![0].x);
    const outXs = res.edges.filter((e) => e.outTrunkId).map((e) => e.waypoints![0].x);
    expect(inXs.length).toBeGreaterThanOrEqual(1);
    expect(Math.min(...outXs)).toBeGreaterThan(Math.max(...inXs));
    expect(collinearVerticalOverlaps(res)).toBe(0);
    expect(totalPenetrations(res)).toBe(0);
  });

  it("does not trunk a target with only one incoming edge", () => {
    // Only A → DB (single incoming); no trunk should form.
    const single = `
system Shop {
  service A { label "A" }
  service B { label "B" }
  service C { label "C" }
  database DB { label "DB" }
  A -> DB "w"
}
organization Org {
  team "alpha" { label "Alpha" owns A }
  team "beta" { label "Beta" owns B }
  team "gamma" { label "Gamma" owns C }
}`;
    const res = layoutOf(single, TRUNKS_OWNER, "team");
    expect(edge(res, "A", "DB").trunkId).toBeUndefined();
    expect(totalPenetrations(res)).toBe(0);
  });
});

/**
 * Every strict-interior right-angle crossing between two *different* edges,
 * as {x, y}. This is the set P2c-C must mark with a hop (TPL-1927:
 * assert every crossing carries a mark, not that the crossing count is zero).
 */
function rightAngleCrossings(res: LayoutResult): Point[] {
  const EPS = 1e-6;
  interface Seg {
    a: number;
    b: number;
    fixed: number;
    edge: number;
    horizontal: boolean;
  }
  const segs: Seg[] = [];
  res.edges.forEach((e, edgeIdx) => {
    if (e.ghost || e.cyclic) return;
    const pts: Point[] = [e.fromPoint, ...(e.waypoints ?? []), e.toPoint];
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i];
      const q = pts[i + 1];
      if (Math.abs(p.y - q.y) < EPS && Math.abs(p.x - q.x) >= EPS) {
        segs.push({
          a: Math.min(p.x, q.x),
          b: Math.max(p.x, q.x),
          fixed: p.y,
          edge: edgeIdx,
          horizontal: true,
        });
      } else if (Math.abs(p.x - q.x) < EPS && Math.abs(p.y - q.y) >= EPS) {
        segs.push({
          a: Math.min(p.y, q.y),
          b: Math.max(p.y, q.y),
          fixed: p.x,
          edge: edgeIdx,
          horizontal: false,
        });
      }
    }
  });
  const out: Point[] = [];
  for (const h of segs.filter((s) => s.horizontal)) {
    for (const v of segs.filter((s) => !s.horizontal)) {
      if (h.edge === v.edge) continue;
      if (
        v.fixed > h.a + EPS &&
        v.fixed < h.b - EPS &&
        h.fixed > v.a + EPS &&
        h.fixed < v.b - EPS
      ) {
        out.push({ x: v.fixed, y: h.fixed });
      }
    }
  }
  return out;
}

describe("computeCrossingMarks (#1859, P2c-C)", () => {
  it("sets crossingMarks for a single-system layout whether grouped or not (#1956)", () => {
    // #1956 extended marks to the ungrouped view, so both branches populate it
    // (grouped adds junction dots; ungrouped is hops-only).
    expect(layoutOf(TRUNKS, TRUNKS_OWNER, "team").crossingMarks).toBeDefined();
    expect(layoutOf(TRUNKS, TRUNKS_OWNER).crossingMarks).toBeDefined();
  });

  it("marks a junction dot only at real trunk merges, not at the trunk head (AC-2)", () => {
    const res = layoutOf(TRUNKS, TRUNKS_OWNER, "team");
    const junctions = res.crossingMarks!.junctions;
    // Group trunked edges by spine (trunkId @ elbow x). Each spine's *topmost*
    // stub is the head (an L-corner, no dot); every lower stub is a T-merge (dot).
    const spines = new Map<string, number[]>();
    for (const e of res.edges.filter((x) => x.trunkId !== undefined)) {
      const wp0 = e.waypoints![0];
      const key = `${e.trunkId}@${wp0.x}`;
      const ys = spines.get(key);
      if (ys) ys.push(wp0.y);
      else spines.set(key, [wp0.y]);
    }
    const merges: Point[] = [];
    const heads: Point[] = [];
    for (const [key, ys] of spines) {
      const x = Number(key.split("@")[1]);
      const minY = Math.min(...ys);
      for (const y of ys) (y > minY ? merges : heads).push({ x, y });
    }
    expect(spines.size).toBeGreaterThanOrEqual(1);
    expect(merges.length).toBeGreaterThanOrEqual(1);
    // Every real merge is dotted; no trunk head is.
    expect(merges.every((m) => junctions.some((j) => j.x === m.x && j.y === m.y))).toBe(true);
    expect(heads.some((h) => junctions.some((j) => j.x === h.x && j.y === h.y))).toBe(false);
  });

  it("draws a hop over every right-angle crossing — none can be misread as a connection (AC-3, TPL-1927)", () => {
    const res = layoutOf(TRUNKS, TRUNKS_OWNER, "team");
    const hops = res.crossingMarks!.hops;
    const crossings = rightAngleCrossings(res);
    // Dual metric: crossings are *observed* (not asserted to zero); each must be
    // covered by a hop arc so the crossing reads as "not connected".
    const uncovered = crossings.filter(
      (c) =>
        !hops.some(
          (m) =>
            Math.abs(m.y - c.y) < 1e-6 &&
            c.x >= m.x - m.halfWidth - 1e-6 &&
            c.x <= m.x + m.halfWidth + 1e-6,
        ),
    );
    expect(uncovered).toEqual([]);
    // And no hop is invented where there is no crossing.
    expect(hops.length).toBeLessThanOrEqual(crossings.length);
  });
});

// Real-sample regression for #1954. The synthetic `SYS`/`TRUNKS` fixtures above
// never exercised a target flanked on both sides in the infra tier, nor an actor
// whose straight edge pierces the client row — so the TPL-1927 fence
// (penetration 0) was passing while `examples/en/getting-started` still leaked
// penetrations in the Group-by view. This fixture pins the real example.
const GETTING_STARTED = readFileSync(
  resolve(__dirname, "../../../../examples/en/getting-started/index.krs"),
  "utf8",
);

function layoutGettingStarted(groupBy?: "team"): LayoutResult {
  const parsed = Parser.parse(GETTING_STARTED);
  const slice = extractView(parsed.value.systems, []);
  return layout(slice, { ownerIndex: parsed.value.ownerIndex, groupBy });
}

describe("mixed channel routing on examples/en/getting-started (#1954)", () => {
  it("routes with zero node/frame penetration and zero collinear overlap (AC-1, TPL-1927, #1927)", () => {
    const grouped = layoutGettingStarted("team");
    // The same grouped positions with straight center-to-center edges penetrate
    // (the defect this fixes) — proves the fixture actually drives the router.
    expect(straightCenterPenetrations(grouped)).toBeGreaterThan(0);
    // Dual fence: no edge pierces a node/frame, AND no two edges render as one
    // collinear line (a false connection). A naive top/bottom-port fallback hits
    // penetration 0 but reintroduces overlaps; mixed routing + the generalized
    // lane/fan-out passes hold both to 0.
    expect(totalPenetrations(grouped)).toBe(0);
    expect(collinearVerticalOverlaps(grouped)).toBe(0);
    expect(collinearHorizontalOverlaps(grouped)).toBe(0);
  });

  it("mixed-routes the two edges that a plain side gutter cannot clear", () => {
    const res = layoutGettingStarted("team");
    // ECommerce -> OrderEvents: target OrderEvents is flanked by ECommerceDB /
    // MediaStorage in the infra tier, so it is entered via a top channel stub.
    // Seller -> ECommerce: source Seller is blocked by the actor row, so it exits
    // via a bottom channel stub. Both become multi-waypoint mixed routes (a plain
    // 2-waypoint side gutter route could not clear either).
    const eco = edge(res, "ECommerce", "OrderEvents");
    const seller = edge(res, "Seller", "ECommerce");
    expect((eco.waypoints ?? []).length).toBeGreaterThan(2);
    expect((seller.waypoints ?? []).length).toBeGreaterThan(2);
    // Neither is left straight-through (the pre-fix state was 0 waypoints).
    expect(eco.waypoints).toBeDefined();
    expect(seller.waypoints).toBeDefined();
  });

  it("does not group or mixed-route the ungrouped (Group by: none) view (AC-5)", () => {
    // AC-5: the ungrouped pipeline is untouched — no group frames, so the grouped
    // routing (and its mixed-route fallback) never runs. The two edges that get
    // mixed routes when grouped are NOT rerouted here.
    const ungrouped = layoutGettingStarted();
    expect(ungrouped.containers.some((c) => c.group)).toBe(false);
    for (const [from, to] of [
      ["ECommerce", "OrderEvents"],
      ["Seller", "ECommerce"],
    ] as const) {
      // The grouped mixed route bends through 3 gutter/channel waypoints; the
      // ungrouped pipeline does not produce that shape for these edges.
      expect((edge(ungrouped, from, to).waypoints ?? []).length).toBeLessThan(3);
    }
  });
});

// Re-measure after #2176 moved placement: the co-membership band order and the
// seam bias both change which rows nodes occupy, and P2c routes around the
// frames those rows produce. Sharing members must not cost the router its
// guarantee (TPL-1927).
const SHARED = `
system Shop {
  service Checkout { label "Checkout" }
  service Ledger { label "Ledger" }
  service Wallet { label "Wallet" }
  service CardVault { label "Card vault" }
  service Reporting { label "Reporting" }
  database LedgerDB { label "Ledger DB" }
  Checkout -> CardVault "tokenize"
  Checkout -> Ledger "record"
  Checkout -> Wallet "debit"
  Ledger -> LedgerDB "persist"
  Reporting -> LedgerDB "read"
}
boundary payments {
  label "Payments"
  contains Checkout
  contains Ledger
  contains Wallet
}
boundary pci {
  label "PCI scope"
  contains Ledger
  contains CardVault
}
boundary audit {
  label "Audit"
  contains Reporting
  contains Ledger
}
`;

describe("P2c routing after seam placement (#2176, TPL-1927)", () => {
  const boundaryLayout = (krs: string): LayoutResult => {
    const parsed = Parser.parse(krs).value;
    const slice = extractView(parsed.systems, []);
    return layout(slice, {
      boundaryMembership: parsed.boundaryMembership,
      declaredGroupOrder: declaredGroupOrderOf(parsed, "boundary"),
      groupBy: "boundary",
    });
  };

  it("keeps penetration == 0 with boundaries that share members (AC-1)", () => {
    const res = boundaryLayout(SHARED);
    // The fixture still exercises the router: drawn straight, these edges would
    // cut through the intermediate bands and frames.
    expect(straightCenterPenetrations(res)).toBeGreaterThan(0);
    expect(totalPenetrations(res)).toBe(0);
    // Dual metric — crossings are observed, not asserted to a fixed value.
    expect(Number.isFinite(totalCrossings(res))).toBe(true);
  });

  it("encloses a card in more than one frame only where it is a member of both", () => {
    // Before #2179 this asserted "at most one frame per card", which held
    // because a frame was its own band's bounding box. Widening a frame to reach
    // a shared member makes multi-enclosure the intended reading — but only for
    // cards that really are shared. A frame enclosing a card it does not contain
    // is 縮退規則 4, and stays forbidden.
    const parsed = Parser.parse(SHARED).value;
    const res = boundaryLayout(SHARED);
    const frames = framesOf(res).filter((f) => f.id.startsWith("__group_"));
    for (const n of res.nodes.values()) {
      // boundaryMembership is path-keyed (#2548); this canvas is `Shop`.
      const declared = parsed.boundaryMembership.get(`Shop.${n.id}`) ?? [];
      // Reported as a pair list so a failure names the frame and the card it
      // swallowed, rather than just "expected true".
      const enclosing = [...framesOfNode(n, frames)].map((id) => id.replace(/^__group_|__$/g, ""));
      expect(enclosing.filter((groupId) => !declared.includes(groupId))).toEqual([]);
    }
  });

  it("draws every node exactly once (TPL-1738)", () => {
    const res = boundaryLayout(SHARED);
    expect(res.nodes.size).toBe(6);
  });

  it("has no collinear horizontal overlap between distinct edges (#1927)", () => {
    expect(collinearHorizontalOverlaps(boundaryLayout(SHARED))).toBe(0);
  });

  // Re-measure after #2179 widened the frames themselves. The strips are new
  // obstacle geometry, and a card enclosed by two frames is exempt from both —
  // either could have moved the numbers, so the dual metric is taken again on
  // the same fixture rather than assumed to carry over.
  it("keeps penetration == 0 once frames are widened (TPL-1927)", () => {
    const res = boundaryLayout(SHARED);
    const widened = res.containers.filter((c) => c.group && c.coverage !== undefined);
    // Guard the guard: with no widened frame this case would just repeat the
    // one above and quietly stop measuring what it is named for.
    expect(widened.length).toBeGreaterThan(0);
    expect(totalPenetrations(res)).toBe(0);
    expect(collinearVerticalOverlaps(res)).toBe(0);
    expect(collinearHorizontalOverlaps(res)).toBe(0);
  });

  it("does not count an intra-boundary edge through an overlap as a penetration", () => {
    // The overlap of two boundary frames is inside both of them. An edge between
    // two members of one boundary is exempt from that boundary's frame over its
    // whole coverage, so passing through the shared region is not a penetration
    // — the redefinition #2179 owed TPL-1927.
    const res = boundaryLayout(SHARED);
    const frames = framesOf(res).filter((f) => f.id.startsWith("__group_"));
    const shared = res.nodes.get("Ledger")!;
    // Ledger is the shared card; whichever frames reach it, they are exempt for
    // its own edges, which is what keeps the count at zero above.
    expect(framesOfNode(shared, frames).size).toBeGreaterThanOrEqual(1);
    expect(totalPenetrations(res)).toBe(0);
  });
});

describe("gutter side by capacity (#2610)", () => {
  // Five sources in one band and one target two bands down, with a full-width
  // band between them so every edge needs a gutter. Under right-first they all
  // piled onto the right; priced by occupancy and length they spread.
  const FAN = `
system Shop {
  service A { label "A" }
  service B { label "B" }
  service C { label "C" }
  service D { label "D" }
  service E { label "E" }
  service Wall1 { label "Wall 1" }
  service Wall2 { label "Wall 2" }
  service Wall3 { label "Wall 3" }
  database Store { label "Store" }
  A -> Store
  B -> Store
  C -> Store
  D -> Store
  E -> Store
  A -> Wall1
}
organization Org {
  team "src" { label "Sources" owns A owns B owns C owns D owns E }
  team "wall" { label "Wall" owns Wall1 owns Wall2 owns Wall3 }
}
`;
  const FAN_OWNER = shopOwner([
    ["A", "src"],
    ["B", "src"],
    ["C", "src"],
    ["D", "src"],
    ["E", "src"],
    ["Wall1", "wall"],
    ["Wall2", "wall"],
    ["Wall3", "wall"],
  ]);
  // Which gutter an edge's vertical corridor runs in: the pair of consecutive
  // waypoints sharing an x, for a plain or a mixed route. Null for an interior
  // L (its waypoints share a y) and for a straight edge.
  const sideOf = (res: LayoutResult, e: LayoutEdge): "left" | "right" | null => {
    const wps = e.waypoints ?? [];
    const corridor = wps.findIndex(
      (w, i) => i + 1 < wps.length && w.x === wps[i + 1].x && w.y !== wps[i + 1].y,
    );
    if (corridor === -1) return null;
    const nodes = [...res.nodes.values()];
    const maxRight = Math.max(...nodes.map((n) => n.x + n.width));
    const minLeft = Math.min(...nodes.map((n) => n.x));
    const x = wps[corridor].x;
    return x > maxRight ? "right" : x < minLeft ? "left" : null;
  };

  it("spreads a fan-in over both gutters instead of piling it on the right", () => {
    const res = layoutOf(FAN, FAN_OWNER, "team");
    const sides = ["A", "B", "C", "D", "E"].map((from) => sideOf(res, edge(res, from, "Store")));
    expect(sides).toContain("left");
    expect(sides).toContain("right");
    expect(totalPenetrations(res)).toBe(0);
    expect(collinearVerticalOverlaps(res)).toBe(0);
    expect(collinearHorizontalOverlaps(res)).toBe(0);
  });

  it("keeps the right gutter when both sides are equally free and equally far", () => {
    // One centred source, one centred target, one wall between: the two
    // candidates cost the same, and the tie keeps the side the pass always had.
    const SINGLE = `
system Shop {
  service A { label "A" }
  service Wall { label "Wall" }
  database Store { label "Store" }
  A -> Store
}
organization Org {
  team "src" { label "Sources" owns A }
  team "wall" { label "Wall" owns Wall }
}
`;
    const res = layoutOf(
      SINGLE,
      shopOwner([
        ["A", "src"],
        ["Wall", "wall"],
      ]),
      "team",
    );
    expect(sideOf(res, edge(res, "A", "Store"))).toBe("right");
  });

  it("orders parallel edges between one pair by kind, whichever was declared first", () => {
    // Two edges A -> Store (sync, async) share every geometric key and the ids;
    // the kind tie-break has to be antisymmetric or the sort — and with it the
    // corridor each gets — would depend on declaration order.
    const pair = (first: string, second: string) =>
      FAN.replace("  A -> Store\n", `  A ${first} Store\n  A ${second} Store\n`);
    // Compared as a set of polylines: the bundle nudge (ADR-1185) offsets the
    // pair by declaration index on purpose, so which kind sits on which side
    // may swap, but the two routes themselves must be the same two routes.
    const routes = (res: LayoutResult) =>
      res.edges
        .filter((e) => e.from === "A" && e.to === "Store")
        .map((e) => JSON.stringify([e.fromPoint, ...(e.waypoints ?? []), e.toPoint]))
        .sort();
    const a = layoutOf(pair("->", "-->"), FAN_OWNER, "team");
    const b = layoutOf(pair("-->", "->"), FAN_OWNER, "team");
    expect(routes(a)).toHaveLength(2);
    expect(routes(a)).toEqual(routes(b));
  });

  it("does not depend on the order the edges were declared in", () => {
    const reversed = FAN.replace(
      /  A -> Store\n  B -> Store\n  C -> Store\n  D -> Store\n  E -> Store\n/,
      "  E -> Store\n  D -> Store\n  C -> Store\n  B -> Store\n  A -> Store\n",
    );
    expect(reversed).not.toBe(FAN);
    const a = layoutOf(FAN, FAN_OWNER, "team");
    const b = layoutOf(reversed, FAN_OWNER, "team");
    const routes = (res: LayoutResult) =>
      ["A", "B", "C", "D", "E"].map((from) => {
        const e = edge(res, from, "Store");
        return [e.fromPoint, ...(e.waypoints ?? []), e.toPoint];
      });
    expect(routes(a)).toEqual(routes(b));
  });
});

describe("trunk ends survive the normalization shift (#2966)", () => {
  // Trunk siblings share one point object for their common end, and a left
  // gutter lane pushes the canvas negative, so `normalizeCoordinates` has to
  // shift it. Shifting per edge moved the shared end once per sibling. Each
  // fixture puts a FAN-style fan-in (which takes the left gutter) above a
  // trunk, so the case does not depend on the examples. (Some team-mode canvases
  // of the examples have a shift and trunk marks, but no trunk siblings sharing
  // one end point when the shift runs, so the corpus does not reproduce the
  // shared-end case; #4014.)
  const FAN_PART = `
  service S1 { label "S1" }
  service S2 { label "S2" }
  service S3 { label "S3" }
  service S4 { label "S4" }
  service S5 { label "S5" }
  service W1 { label "W1" }
  service W2 { label "W2" }
  service W3 { label "W3" }
  database Store { label "Store" }
  S1 -> Store
  S2 -> Store
  S3 -> Store
  S4 -> Store
  S5 -> Store
  S1 -> W1`;
  const TEAMS = `
organization Org {
  team "src" { label "Sources" owns S1 owns S2 owns S3 owns S4 owns S5 }
  team "wall" { label "Wall" owns W1 owns W2 owns W3 }
  team "alpha" { label "Alpha" owns A }
  team "beta" { label "Beta" owns B }
  team "gamma" { label "Gamma" owns C }
}`;
  const OWNER_2966 = shopOwner([
    ...["S1", "S2", "S3", "S4", "S5"].map((id) => [id, "src"] as const),
    ...["W1", "W2", "W3"].map((id) => [id, "wall"] as const),
    ["A", "alpha"],
    ["B", "beta"],
    ["C", "gamma"],
  ]);
  const FAN_IN = `
system Shop {${FAN_PART}
  service A { label "A" }
  service B { label "B" }
  service C { label "C" }
  database DB { label "DB" }
  service EXT [external] { label "EXT" }
  A -> DB "w"
  B -> DB "w"
  A -> EXT "call"
  B -> EXT "call"
}${TEAMS}`;
  const FAN_OUT = `
system Shop {${FAN_PART}
  service A { label "A" }
  service B { label "B" }
  service C { label "C" }
  database DB { label "DB" }
  DB -> A
  DB -> B
}${TEAMS}`;

  // The shift only happens when some route runs left of every card.
  const usesLeftGutter = (res: LayoutResult): boolean => {
    const minLeft = Math.min(...[...res.nodes.values()].map((n) => n.x));
    return res.edges.some((e) => (e.waypoints ?? []).some((w) => w.x < minLeft));
  };
  // A trunk end sits on its node's right side.
  const onRightSide = (res: LayoutResult, p: Point, id: string): void => {
    const n = res.nodes.get(id)!;
    expect(p.x).toBe(n.x + n.width);
    expect(p.y).toBeGreaterThanOrEqual(n.y);
    expect(p.y).toBeLessThanOrEqual(n.y + n.height);
  };

  it("keeps a fan-in trunk's shared entry on its target", () => {
    const res = layoutOf(FAN_IN, OWNER_2966, "team");
    expect(usesLeftGutter(res)).toBe(true);
    for (const target of ["DB", "EXT"]) {
      const siblings = [edge(res, "A", target), edge(res, "B", target)];
      for (const e of siblings) {
        expect(e.trunkId).toBe(target);
        onRightSide(res, e.toPoint, target);
      }
      expect(siblings[0].toPoint).toBe(siblings[1].toPoint);
    }
  });

  it("keeps a fan-out trunk's shared exit on its source", () => {
    const res = layoutOf(FAN_OUT, OWNER_2966, "team");
    expect(usesLeftGutter(res)).toBe(true);
    const siblings = [edge(res, "DB", "A"), edge(res, "DB", "B")];
    for (const e of siblings) {
      expect(e.outTrunkId).toBe("DB");
      onRightSide(res, e.fromPoint, "DB");
    }
    expect(siblings[0].fromPoint).toBe(siblings[1].fromPoint);
  });
});

describe("layer-spanning edges reach the interior (#2611)", () => {
  /**
   * Eight sources fanning into three shared targets, with five mid-layer cards
   * in between. Every S→T edge crosses two rows, and the mid row's cards cover
   * the columns beside the sources — so the mid-height side stub an interior
   * corridor used to require is blocked, and before #2611 ten of these edges
   * ran out to a gutter with free columns sitting unused between the cards.
   */
  const CROWDED = (() => {
    const services = Array.from(
      { length: 8 },
      (_s, i) => `  service S${i} { label "Service ${i}" }`,
    );
    const mid = Array.from({ length: 5 }, (_m, i) => `  service M${i} { label "Mid ${i}" }`);
    const targets = Array.from({ length: 3 }, (_t, i) => `  service T${i} { label "Target ${i}" }`);
    const edges = [
      ...services.flatMap((_s, i) => targets.map((_t, j) => `  S${i} -> T${j}`)),
      ...mid.map((_m, i) => `  S${i} -> M${i}`),
      ...mid.map((_m, i) => `  M${i} -> T${i % 3}`),
    ];
    return `system Crowded {\n${[...services, ...mid, ...targets, ...edges].join("\n")}\n}`;
  })();

  /** Routes split by where their first vertical run sits: inside the content, or beyond it. */
  function corridors(res: LayoutResult): {
    interior: number;
    gutter: number;
    straight: number;
  } {
    const nodes = [...res.nodes.values()].filter((n) => !n.ghost);
    const minLeft = Math.min(...nodes.map((n) => n.x));
    const maxRight = Math.max(...nodes.map((n) => n.x + n.width));
    let interior = 0;
    let gutter = 0;
    let straight = 0;
    for (const e of res.edges) {
      const pts: Point[] = [e.fromPoint, ...(e.waypoints ?? []), e.toPoint];
      const at = pts.findIndex(
        (p, i) => i + 1 < pts.length && p.x === pts[i + 1].x && p.y !== pts[i + 1].y,
      );
      if (at === -1) straight++;
      else if (pts[at].x < minLeft || pts[at].x > maxRight) gutter++;
      else interior++;
    }
    return { interior, gutter, straight };
  }

  it("takes the columns between the cards instead of running out to a gutter", () => {
    // Measured: main routed 18 of these through the interior and sent 10 out
    // to a gutter. Pinned as a bound rather than an equality so a later pass
    // that shortens a route further does not have to edit this line.
    const res = layoutOf(CROWDED, new Map());
    const { interior, gutter } = corridors(res);
    expect(interior).toBeGreaterThanOrEqual(24);
    expect(gutter).toBeLessThanOrEqual(4);
  });

  it("does not pay for the columns with width — the canvas gets narrower", () => {
    // The columns were already there; using them keeps the gutter lanes from
    // stacking outside the content, which is what made the canvas wide.
    // Measured on main: 1628. The reservation opens at most one column in a
    // row that has none, so this stays a saving rather than a cost.
    expect(layoutOf(CROWDED, new Map()).width).toBeLessThanOrEqual(1500);
  });

  it("keeps penetration and collinear overlap at zero on both axes (TPL-1927)", () => {
    const res = layoutOf(CROWDED, new Map());
    expect(totalPenetrations(res)).toBe(0);
    expect(collinearVerticalOverlaps(res)).toBe(0);
    expect(collinearHorizontalOverlaps(res)).toBe(0);
  });

  it("re-places at most once, however crowded the view is (ADR-2598)", () => {
    expect(layoutOf(CROWDED, new Map()).placementPasses).toBeLessThanOrEqual(2);
  });

  it("is deterministic — the same model gives the same points twice", () => {
    const once = layoutOf(CROWDED, new Map());
    const twice = layoutOf(CROWDED, new Map());
    expect(twice.edges.map((e) => [e.fromPoint, e.waypoints, e.toPoint])).toEqual(
      once.edges.map((e) => [e.fromPoint, e.waypoints, e.toPoint]),
    );
  });

  it("leaves a diagram that needs no routing exactly where it was (never worse)", () => {
    const PLAIN = `
system Shop {
  service A { label "A" }
  service B { label "B" }
  A -> B
}
`;
    const res = layoutOf(PLAIN, new Map());
    expect(res.edges[0].waypoints ?? []).toHaveLength(0);
    expect(res.placementPasses).toBe(1);
  });
});
