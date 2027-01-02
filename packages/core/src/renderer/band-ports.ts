// The ports of the ghost band's edges, kept off the ones the canvas's edges
// already use (#3881).

import type { Point } from "./edge-geometry.js";
import type { LayoutEdge, LayoutNode } from "./layout-types.js";

const CARD_SIDES = ["top", "bottom", "left", "right"] as const;
type CardSide = (typeof CARD_SIDES)[number];

/** The port of `side` at canvas coordinate `at` along it, or the nearest one the outline takes. */
export type SeatPort = (node: LayoutNode, side: CardSide, at: number) => Point;

/** A port on the bounding box, which is the outline of a rectangle. */
const boxPort: SeatPort = (n, side, at) =>
  side === "top" || side === "bottom"
    ? { x: at, y: side === "top" ? n.y : n.y + n.height }
    : { x: side === "left" ? n.x : n.x + n.width, y: at };

/** How close two ports on one side may sit before a band port moves off a held one. */
const PORT_CLEARANCE = 12;

/**
 * Move each band edge's port off any port a held (canvas) edge already uses on
 * the same side of the same card, to the middle of the widest free stretch of
 * that side (#3881). Runs once after `distributePorts` spread the band's own
 * ports, and once more after the band's routes are built, since the candidate
 * passes re-anchor what they reroute: then the stub square to the side moves
 * with its port, so the route stays orthogonal.
 */
export function clearHeldPorts(
  nodes: ReadonlyMap<string, LayoutNode>,
  band: readonly LayoutEdge[],
  held: readonly LayoutEdge[],
  /** Whether the edge's route is still sound after a move; a move that is not is undone. */
  accept: (edge: LayoutEdge) => boolean = () => true,
  seat: SeatPort = boxPort,
): void {
  const along = (side: CardSide, p: { x: number; y: number }) =>
    side === "top" || side === "bottom" ? p.x : p.y;
  // A port is on a side when it is where the outline puts one: the top border of
  // a card with a medallion is inside its box.
  const sideOf = (n: LayoutNode, p: { x: number; y: number }): CardSide | undefined =>
    CARD_SIDES.find((side) => {
      const on = seat(n, side, along(side, p));
      return Math.abs(on.x - p.x) < 0.5 && Math.abs(on.y - p.y) < 0.5;
    });
  // Every port in use per card side: the held ones first, band ones as they settle.
  const used = new Map<string, number[]>();
  const key = (id: string, side: CardSide) => `${id}\u0000${side}`;
  const note = (id: string, p: { x: number; y: number }) => {
    const n = nodes.get(id);
    const side = n && sideOf(n, p);
    if (!n || !side) return;
    const k = key(id, side);
    used.set(k, [...(used.get(k) ?? []), along(side, p)]);
  };
  for (const e of held) {
    note(e.from, e.fromPoint);
    note(e.to, e.toPoint);
  }
  const heldCards = new Set([...used.keys()]);
  for (const e of band) {
    for (const end of ["from", "to"] as const) {
      const id = end === "from" ? e.from : e.to;
      const p = end === "from" ? e.fromPoint : e.toPoint;
      const n = nodes.get(id);
      const side = n && sideOf(n, p);
      if (!n || !side || !heldCards.has(key(id, side))) continue;
      const k = key(id, side);
      const taken = used.get(k)!;
      const at = along(side, p);
      if (!taken.some((t) => Math.abs(t - at) < PORT_CLEARANCE)) {
        taken.push(at);
        continue;
      }
      const lo = side === "top" || side === "bottom" ? n.x : n.y;
      const hi = lo + (side === "top" || side === "bottom" ? n.width : n.height);
      const stops = [lo, ...[...taken].sort((x, y) => x - y), hi];
      // The middle of every free stretch, widest first.
      const mids = stops
        .slice(0, -1)
        .map((t, i) => ({ mid: (t + stops[i + 1]) / 2, gap: stops[i + 1] - t }))
        .filter((g) => g.gap >= 2 * PORT_CLEARANCE)
        .sort((x, y) => y.gap - x.gap)
        .map((g) => along(side, seat(n, side, g.mid)))
        // The nearest place the outline takes a port may be one that is in use.
        .filter((mid) => !taken.some((t) => Math.abs(t - mid) < PORT_CLEARANCE));
      const before = { from: e.fromPoint, to: e.toPoint, wps: e.waypoints?.map((w) => ({ ...w })) };
      const place = (mid: number) => {
        const moved = seat(n, side, mid);
        // A routed edge's stub off this side moves with its port, so it stays square.
        const wps = e.waypoints;
        const stub = wps && wps.length > 0 ? (end === "from" ? 0 : wps.length - 1) : undefined;
        if (stub !== undefined) {
          const w = wps![stub];
          const across = side === "top" || side === "bottom" ? w.x === p.x : w.y === p.y;
          if (across) {
            wps![stub] =
              side === "top" || side === "bottom" ? { x: moved.x, y: w.y } : { x: w.x, y: moved.y };
          }
        }
        if (end === "from") e.fromPoint = moved;
        else e.toPoint = moved;
      };
      // A fresh copy each time: the next `place` edits the waypoints in place.
      const restore = () => {
        e.fromPoint = before.from;
        e.toPoint = before.to;
        e.waypoints = before.wps?.map((w) => ({ ...w }));
      };
      // A move is kept only where the route it leaves behind is still sound.
      const settled = mids.find((mid) => {
        place(mid);
        if (accept(e)) return true;
        restore();
        return false;
      });
      taken.push(settled ?? at);
    }
  }
}
