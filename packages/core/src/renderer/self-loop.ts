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
 * frame's border is in the way there. Loops are nested around one corner only
 * when no other is left: the inner one's label then reads as the outer one's. No
 * other edge moves for a loop. An expanded service's frame gets the same loop as
 * a card.
 */
import { segmentCrossesRect, type Point } from "./edge-geometry.js";
import { drawnFrame } from "./frame-geometry.js";
import { rectsOverlap } from "./label-geometry.js";
import { CONTAINER_LABEL_HEIGHT } from "./layout-constants.js";
import type { ContainerRect, LayoutEdge, LayoutNode, Rect } from "./layout-types.js";
import { isSelfLoop } from "./card-edge.js";
import { outlinePoint, type Side } from "./port-frame.js";
import type { ShapePortFrame } from "../shapes/shape-registry.js";
import { CHAR_WIDTH, estimateTextWidth } from "./rendering-constants.js";

/** How far a loop reaches out of the card: room for the largest built-in arrowhead (20px). */
export const LOOP_REACH = 24;
/** What a further loop around a corner that already has one adds to the reach. */
export const LOOP_STEP = 12;
/** Where the loop leaves the top or bottom side, measured from the corner. */
const EXIT_INSET = 24;
/** Where it comes back on the left or right side, measured from the corner. */
const ENTRY_INSET = 15;
/** What each further loop adds along the side it comes back on: the width of an arrowhead. */
const ENTRY_STEP = 20;
/** Room kept between a loop and what it avoids. */
const CLEARANCE = 4;
/** Half the width of the largest built-in arrowhead: what a line takes beside it at its end. */
const ARROW_HALF = 10;
/** How far apart two arrowheads on one side end: only their back corners may touch. */
const ARROW_GAP = 18;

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

/** What a corner costs per card or frame title in the way of the loop. */
const CARD_COST = 10_000;
/** Per line the loop would cross. */
const LINE_COST = 100;
/** Per loop already around the corner. */
const LOOP_COST = 20;
/** Per line that ends so near that an arrowhead would lie on it. */
const NEAR_COST = 5;
/** Per frame border the loop would cross. */
const BORDER_COST = 1;

/**
 * Routes the loops of a canvas. An edge of the multi-system root names its card
 * by `fromKey`; `expandedFrames` answers a service expanded in place, by the same key.
 */
export function routeCanvasLoops(
  nodes: ReadonlyMap<string, LayoutNode>,
  edges: readonly LayoutEdge[],
  containers: readonly ContainerRect[],
  ports: ((node: LayoutNode) => { frame: ShapePortFrame } | undefined) | undefined,
  expandedFrames: ReadonlyMap<string, ContainerRect> | undefined,
): void {
  routeSelfLoops(edges, nodes.values(), containers, (edge) => {
    const node = nodes.get(edge.fromKey ?? edge.from);
    if (node) return { rect: node, frame: ports?.(node)?.frame };
    const rect = expandedFrames?.get(edge.fromKey ?? edge.from);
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
  /** Beside its two ends, what its arrowhead and that of a line ending there take. */
  ends: Rect[];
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
  const [dx, dy] = [right ? 1 : -1, top ? -1 : 1];
  const far = { x: outX + dx * CLEARANCE, y: outY + dy * CLEARANCE };
  return {
    points: [from, { x: from.x, y: outY }, { x: outX, y: outY }, { x: outX, y: to.y }, to],
    strips: [
      strip({ x: from.x - dx * CLEARANCE, y: cornerY }, far),
      strip({ x: cornerX, y: to.y - dy * CLEARANCE }, far),
    ],
    ends: [
      strip({ x: from.x - dx * ARROW_HALF, y: cornerY }, far),
      strip({ x: cornerX, y: to.y - dy * ARROW_GAP }, far),
    ],
  };
}

/**
 * What the arrowhead of a routed loop covers. The middle of its card's side
 * is where the edge to the neighbour leaves, with its label right beside.
 */
export function loopArrowBox(edge: LayoutEdge, strokeWidth: number): Rect {
  const { toPoint: tip } = edge;
  const bend = edge.waypoints?.at(-1) ?? tip;
  // An arrowhead is 8 strokes long and wide: a thick one reaches past the bend.
  const size = 8 * strokeWidth;
  const width = Math.max(size, Math.abs(tip.x - bend.x));
  return {
    x: bend.x < tip.x ? tip.x - width : tip.x,
    y: tip.y - size / 2,
    width,
    height: size,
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
      // The loops already around this corner are the ones this one goes around.
      const others = lines.filter((l) => l.corner !== key && crosses(l.points, loop.ends));
      const crossed = others.filter((l) => crosses(l.points, loop.strips)).length;
      const cost =
        CARD_COST * (cardRects.filter(blocked).length + titles.filter(blocked).length) +
        LINE_COST * crossed +
        NEAR_COST * (others.length - crossed) +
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
