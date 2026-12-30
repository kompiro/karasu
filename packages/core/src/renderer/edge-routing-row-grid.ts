/**
 * The rows of cards and the free lanes between them, as the corridor routes of
 * the group router see them. Split out of `edge-routing-groups.ts` (#3928).
 */
import { GUTTER_GAP, TRUNK_LANE_GAP } from "./edge-routing-group-parts.js";
import type { LayoutNode } from "./layout-types.js";

/**
 * The rows of a canvas and, for each, the lane x's a vertical may run in:
 * inside every gap between two neighbouring cards, and in the room beside the
 * row's outer cards out to the content bounds — a narrow row in a wide canvas
 * has most of its free space there. Cut once per canvas and shared by every
 * edge, since none of it depends on the edge.
 */
export interface RowGrid {
  rows: ReturnType<typeof rowsOf>;
  /** Lane x's per row ordinal, ascending. */
  lanesByRow: number[][];
}

export function buildRowGrid(
  nodes: LayoutNode[],
  rowCard: (n: LayoutNode) => boolean = (n) => n.ghost !== true,
): RowGrid {
  const rows = rowsOf(nodes, rowCard);
  const real = nodes.filter(rowCard);
  const contentLeft = real.length > 0 ? Math.min(...real.map((n) => n.x)) : 0;
  const contentRight = real.length > 0 ? Math.max(...real.map((n) => n.x + n.width)) : 0;
  const half = GUTTER_GAP / 2;
  const lanesByRow = rows.map((row) => {
    const lanes: number[] = [];
    for (const g of row.gaps) lanes.push(...lanesAcross(g.left, g.right));
    for (let gx = row.left - half; gx >= contentLeft + half; gx -= TRUNK_LANE_GAP) lanes.push(gx);
    for (let gx = row.right + half; gx <= contentRight - half; gx += TRUNK_LANE_GAP) lanes.push(gx);
    return lanes.sort((a, b) => a - b);
  });
  return { rows, lanesByRow };
}

/**
 * The lanes a gap between two cards offers a vertical: one every
 * `TRUNK_LANE_GAP`, centred in the gap, and at least one however narrow.
 * Callers offer only gaps that clear `GUTTER_GAP` on both sides.
 */
function lanesAcross(left: number, right: number): number[] {
  const half = GUTTER_GAP / 2;
  const n = Math.max(1, Math.floor((right - left - 2 * half) / TRUNK_LANE_GAP) + 1);
  const centre = (left + right) / 2;
  return Array.from({ length: n }, (_, k) => centre + (k - (n - 1) / 2) * TRUNK_LANE_GAP);
}

/**
 * The lanes of every column no card stands in over the stretch `top..bottom`
 * (#3133): the x ranges, inside the content, that the cards reaching into the
 * stretch leave uncovered, each cut into lanes the way a row's gaps are. A
 * card above or below the stretch does not close a column, so a gap that rows
 * of different heights never line up on — the one beside a side column — is
 * one column here, where per-row gaps never find it. Beyond the content is
 * the gutters' room and is not offered.
 */
export function freeColumnLanes(
  nodes: LayoutNode[],
  top: number,
  bottom: number,
  rowCard: (n: LayoutNode) => boolean = (n) => n.ghost !== true,
): number[] {
  const real = nodes.filter(rowCard);
  if (real.length === 0) return [];
  const half = GUTTER_GAP / 2;
  const contentRight = Math.max(...real.map((n) => n.x + n.width));
  const spans = real
    .filter((n) => n.y < bottom - 1e-6 && n.y + n.height > top + 1e-6)
    .map((n) => ({ left: n.x, right: n.x + n.width }))
    .sort((a, b) => a.left - b.left);
  const lanes: number[] = [];
  let covered = Math.min(...real.map((n) => n.x));
  for (const s of [...spans, { left: contentRight, right: contentRight }]) {
    if (s.left - covered >= 2 * half) lanes.push(...lanesAcross(covered, s.left));
    covered = Math.max(covered, s.right);
  }
  return lanes;
}

/**
 * The lane nearest `x` that is not taken, ties going to the one nearer
 * `ideal`. Walks outward from `x` over the ascending lanes, so a row whose
 * near lanes are free costs a handful of comparisons however many lanes it
 * has.
 */
export function nearestFreeLane(
  lanes: readonly number[],
  x: number,
  ideal: number,
  taken: (lane: number) => boolean,
): number | undefined {
  let right = lanes.findIndex((lane) => lane >= x);
  if (right === -1) right = lanes.length;
  let left = right - 1;
  while (left >= 0 || right < lanes.length) {
    const dLeft = left >= 0 ? Math.abs(lanes[left] - x) : Infinity;
    const dRight = right < lanes.length ? Math.abs(lanes[right] - x) : Infinity;
    // Equidistant on both sides: the one nearer the ideal x goes first, which
    // is the tie-break the sorted-per-edge version applied.
    const takeLeft =
      dLeft < dRight ||
      (dLeft === dRight && Math.abs(lanes[left] - ideal) <= Math.abs(lanes[right] - ideal));
    const lane = takeLeft ? lanes[left--] : lanes[right++];
    if (!taken(lane)) return lane;
  }
  return undefined;
}

/** Rows of cards by y, each with its interior gaps, top to bottom. */
function rowsOf(
  nodes: LayoutNode[],
  rowCard: (n: LayoutNode) => boolean = (n) => n.ghost !== true,
): {
  y: number;
  bottom: number;
  left: number;
  right: number;
  gaps: { left: number; right: number }[];
}[] {
  const byY = new Map<number, LayoutNode[]>();
  for (const n of nodes) {
    if (!rowCard(n)) continue;
    const key = Math.round(n.y * 2) / 2;
    const row = byY.get(key);
    if (row) row.push(n);
    else byY.set(key, [n]);
  }
  const half = GUTTER_GAP / 2;
  return [...byY.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([y, cards]) => {
      cards.sort((a, b) => a.x - b.x);
      const gaps: { left: number; right: number }[] = [];
      for (let i = 0; i + 1 < cards.length; i++) {
        const left = cards[i].x + cards[i].width;
        const right = cards[i + 1].x;
        if (right - left >= 2 * half) gaps.push({ left, right });
      }
      return {
        y,
        bottom: Math.max(...cards.map((c) => c.y + c.height)),
        left: cards[0].x,
        right: cards[cards.length - 1].x + cards[cards.length - 1].width,
        gaps,
      };
    });
}

/**
 * The empty bands between consecutive rows of cards — the inter-row channels
 * the lane pass later spreads horizontal runs across.
 */
export function channelBandsOf(
  nodes: LayoutNode[],
  rowCard: (n: LayoutNode) => boolean = (n) => n.ghost !== true,
): { top: number; bottom: number }[] {
  const rows = rowsOf(nodes, rowCard);
  const bands: { top: number; bottom: number }[] = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    if (rows[i + 1].y > rows[i].bottom) bands.push({ top: rows[i].bottom, bottom: rows[i + 1].y });
  }
  return bands;
}
