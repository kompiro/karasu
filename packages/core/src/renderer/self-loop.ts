/**
 * An edge from a card to itself (#4098).
 *
 * A straight line between two sides of one card runs behind the card, which is
 * painted on top. Such an edge is drawn as a loop around a corner instead: it
 * leaves the top (or bottom) side next to the corner and comes back on the
 * right (or left) side. The middle of a side is where the edges to the
 * neighbours of a row leave, so a loop beside it would cross them.
 *
 * Runs after every other line has its route, so that a loop can pick a corner
 * nothing uses: the top right one, unless a card, a line, another loop or a
 * frame's border is in the way there. Two loops nested around one corner would
 * run through each other's arrowheads, and the inner one's label would read as
 * the outer one's. No other edge moves for a loop. An expanded service's frame
 * gets the same loop as a card.
 */
import { segmentCrossesRect, type Point } from "./edge-geometry.js";
import { drawnFrame } from "./frame-geometry.js";
import { rectsOverlap } from "./label-geometry.js";
import { CONTAINER_LABEL_HEIGHT } from "./layout-constants.js";
import type { ContainerRect, LayoutEdge, LayoutNode, Rect } from "./layout-types.js";
import { isSelfLoop } from "./card-edge.js";
import { outlinePoint, type PortResolver, type Side } from "./port-frame.js";
import type { ShapePortFrame } from "../shapes/shape-registry.js";
import { CHAR_WIDTH, estimateTextWidth } from "./rendering-constants.js";

/** How far a loop reaches out of the card: room for the largest built-in arrowhead (20px). */
export const LOOP_REACH = 24;
/** What a further loop around a corner that already has one adds to the reach. */
export const LOOP_STEP = 12;
/** Where the loop leaves the top or bottom side, measured from the corner. */
const EXIT_INSET = 24;
/** Where it comes back on the left or right side, measured from the corner. */
const ENTRY_INSET = 18;
/** What each further loop adds along the side it comes back on. */
const ENTRY_STEP = 8;
/** Room kept between a loop and what it avoids. */
const CLEARANCE = 4;

interface Corner {
  v: "top" | "bottom";
  h: "left" | "right";
}

/** The corners in the order they are preferred. */
const CORNERS: readonly Corner[] = [
  { v: "top", h: "right" },
  { v: "bottom", h: "right" },
  { v: "top", h: "left" },
  { v: "bottom", h: "left" },
];

/** What a corner costs per card or frame title, per line, per loop around it, and per frame border. */
const CARD_COST = 10_000;
const LINE_COST = 100;
const LOOP_COST = 10;
const BORDER_COST = 1;

/**
 * Routes the loops of a canvas. An edge of the multi-system root names its card
 * by `fromKey`; `expandedFrames` answers a service expanded in place.
 */
export function routeCanvasLoops(
  nodes: ReadonlyMap<string, LayoutNode>,
  edges: readonly LayoutEdge[],
  containers: readonly ContainerRect[],
  ports: PortResolver | undefined,
  expandedFrames: ReadonlyMap<string, ContainerRect> | undefined,
): void {
  routeSelfLoops(edges, nodes.values(), containers, (edge) => {
    const node = nodes.get(edge.fromKey ?? edge.from);
    if (node) return { rect: node, frame: ports?.(node)?.frame };
    const rect = expandedFrames?.get(edge.from);
    return rect && { rect };
  });
}

/** The card, or the frame of an expanded service, that a loop is drawn on. */
export interface LoopBox {
  rect: Rect;
  /** The outline of the card's shape; a plain box without one. */
  frame?: ShapePortFrame;
}

interface Loop {
  points: Point[];
  /** The two strips outside the card that the loop runs through. */
  strips: Rect[];
}

/** The `n`th loop (from 0) around one corner of `box`. */
function loopAt(box: LoopBox, corner: Corner, n: number): Loop {
  const { rect, frame } = box;
  const right = corner.h === "right";
  const top = corner.v === "top";
  const reach = LOOP_REACH + n * LOOP_STEP;
  // Kept to its own half of each side, so loops on two corners of a small card
  // do not meet.
  const exit = Math.min(EXIT_INSET + n * LOOP_STEP, rect.width / 2);
  const entry = Math.min(ENTRY_INSET + n * ENTRY_STEP, rect.height / 2);
  const seat = (side: Side, inset: number, fromEnd: boolean, length: number): Point =>
    outlinePoint(rect, side, fromEnd ? 1 - inset / length : inset / length, frame);
  const from = seat(corner.v, exit, right, rect.width);
  const to = seat(corner.h, entry, !top, rect.height);
  const cornerX = right ? rect.x + rect.width : rect.x;
  const cornerY = top ? rect.y : rect.y + rect.height;
  const outX = cornerX + (right ? reach : -reach);
  const outY = cornerY + (top ? -reach : reach);
  const strip = (a: Point, b: Point): Rect => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  });
  const grown = { x: right ? CLEARANCE : -CLEARANCE, y: top ? -CLEARANCE : CLEARANCE };
  const far = { x: outX + grown.x, y: outY + grown.y };
  return {
    points: [from, { x: from.x, y: outY }, { x: outX, y: outY }, { x: outX, y: to.y }, to],
    strips: [
      strip({ x: from.x - grown.x, y: cornerY }, far),
      strip({ x: cornerX, y: to.y - grown.y }, far),
    ],
  };
}

/** Where a frame writes its title: the strip along its top, as wide as the text. */
function titleBox(frame: ContainerRect): Rect {
  return {
    x: frame.x,
    y: frame.y,
    width: Math.min(
      frame.width,
      estimateTextWidth(frame.label, CHAR_WIDTH) + CONTAINER_LABEL_HEIGHT,
    ),
    height: CONTAINER_LABEL_HEIGHT,
  };
}

const crosses = (line: readonly Point[], strips: readonly Rect[]): boolean =>
  strips.some((s) => line.some((p, i) => i > 0 && segmentCrossesRect(line[i - 1], p, s)));

/**
 * Routes every edge of `edges` that ends on the card it starts from. `boxOf`
 * answers the card, or the expanded frame, such an edge belongs to.
 */
export function routeSelfLoops(
  edges: readonly LayoutEdge[],
  cards: Iterable<Rect>,
  frames: readonly ContainerRect[],
  boxOf: (edge: LayoutEdge) => LoopBox | undefined,
): void {
  const loops = edges.filter(isSelfLoop);
  if (loops.length === 0) return;
  const cardRects = [...cards];
  const titles = frames.map(titleBox);
  const borders = frames.map((f) => ({ frame: f, outline: drawnFrame(f).outline }));
  const lines: { points: Point[]; corner?: string }[] = edges
    .filter((e) => !isSelfLoop(e))
    .map((e) => ({ points: [e.fromPoint, ...(e.waypoints ?? []), e.toPoint] }));
  const taken = new Map<string, number>();

  for (const edge of loops) {
    const box = boxOf(edge);
    if (!box) continue;
    const at = `${box.rect.x},${box.rect.y}`;
    let best: { loop: Loop; key: string; cost: number } | undefined;
    for (const corner of CORNERS) {
      const key = `${at}#${corner.v}-${corner.h}`;
      const around = taken.get(key) ?? 0;
      const loop = loopAt(box, corner, around);
      const blocked = (r: Rect) =>
        r !== box.rect && loop.strips.some((strip) => rectsOverlap(strip, r));
      const cost =
        CARD_COST * (cardRects.filter(blocked).length + titles.filter(blocked).length) +
        // The loops already around this corner are the ones this one goes around.
        LINE_COST * lines.filter((l) => l.corner !== key && crosses(l.points, loop.strips)).length +
        LOOP_COST * around +
        BORDER_COST *
          borders.filter((b) => b.frame !== box.rect && crosses(b.outline, loop.strips)).length;
      if (!best || cost < best.cost) best = { loop, key, cost };
      if (cost === 0) break;
    }
    if (!best) continue;
    const { points } = best.loop;
    edge.fromPoint = points[0];
    edge.waypoints = points.slice(1, -1);
    edge.toPoint = points[points.length - 1];
    taken.set(best.key, (taken.get(best.key) ?? 0) + 1);
    lines.push({ points, corner: best.key });
  }
}
