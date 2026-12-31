/**
 * Shared layer-layout logic used by both layout.ts and deploy-layout.ts.
 *
 * Extracted from deploy-layout.ts where it was originally implemented as
 * sortLayerByBarycenter. Both the architecture diagram and the deploy diagram
 * use the same Sugiyama-style barycenter heuristic to minimize edge crossings
 * within each layer.
 */

import type { EdgeDirection, ResolvedLayoutHints } from "../types/style.js";
import type { KrsEdge } from "../types/ast.js";
import { edgeDirectionsIn } from "./card-edge.js";

/**
 * Sort items within a layer by the barycenter heuristic to minimize edge crossings.
 *
 * For each item, the barycenter is the average X-center of its predecessors
 * in the previous layer (items that already have a recorded center X position).
 * Items with no predecessors in the previous layer get Infinity and are placed last,
 * preserving their relative insertion order (stable sort).
 */
export function sortByBarycenter<T extends { id: string }>(
  items: T[],
  predecessorsMap: Map<string, string[]>,
  centerX: Map<string, number>,
): T[] {
  const barycenter = new Map<string, number>();
  for (const item of items) {
    const preds = (predecessorsMap.get(item.id) ?? []).filter((p) => centerX.has(p));
    if (preds.length === 0) {
      barycenter.set(item.id, Infinity);
    } else {
      const avg = preds.reduce((sum, p) => sum + centerX.get(p)!, 0) / preds.length;
      barycenter.set(item.id, avg);
    }
  }
  return [...items].sort((a, b) => barycenter.get(a.id)! - barycenter.get(b.id)!);
}

/**
 * Default upper bound on the auto-balanced grid column count. Derived from
 * the "7±2" span-of-control heuristic: keep a single view graspable at a
 * glance instead of letting many siblings sprawl into one wide row that
 * forces a zoom-out (`docs/concepts.md` scoped-glance, resolution axis).
 */
export const GRID_COLUMN_CAP = 5;

/**
 * Resolve how many columns a layer of `n` sibling nodes should wrap into.
 *
 * When the author pins `grid-columns: N` (a positive integer hint) on the
 * container, that value wins outright — even above the cap, since it is a
 * deliberate choice. Otherwise:
 * - a small set (`n <= cap`) stays on a single row (`n` columns) — a handful
 *   of siblings reads fine across, and wrapping it would only add churn;
 * - a larger set auto-balances toward a square (`ceil(sqrt(n))`) capped at
 *   {@link GRID_COLUMN_CAP} so it grows downward rather than sideways.
 *
 * Examples (cap 5): 3 → 3 (one row), 9 → 3 (3×3), 10 → 4 (4×3), 25 → 5 (5×5).
 *
 * Always returns at least 1. Deterministic — no width or pixel input.
 */
export function gridColumnCount(n: number, hint?: number, cap: number = GRID_COLUMN_CAP): number {
  if (hint !== undefined && Number.isInteger(hint) && hint > 0) return hint;
  if (n <= 1) return 1;
  if (n <= cap) return n;
  return Math.min(Math.ceil(Math.sqrt(n)), cap);
}

/**
 * Wrap an ordered list of sibling items into grid rows, breaking to a new row
 * whenever **either** the per-row column count is reached **or** the
 * accumulated row width would exceed `maxWidth` (whichever comes first). The
 * width bound keeps a forced large `grid-columns` from overflowing the frame.
 *
 * Pure and deterministic: declaration order is preserved (row-major), and the
 * result depends only on the measured widths, `columnCount`, `maxWidth`, and
 * `gap`. Callers position the returned rows (baseline Y, centering) themselves,
 * so this helper is shared across the single-system, multi-system, deploy, and
 * org member-grid paths without each re-implementing the wrap rule.
 */
export function wrapLayerIntoRows<T>(
  items: readonly T[],
  widthOf: (item: T) => number,
  columnCount: number,
  maxWidth: number,
  gap: number,
): T[][] {
  const rows: T[][] = [];
  let current: T[] = [];
  let currentWidth = 0;
  for (const item of items) {
    const w = widthOf(item);
    const wouldOverflowWidth = current.length > 0 && currentWidth + gap + w > maxWidth;
    const reachedColumnCap = current.length >= columnCount;
    if (current.length > 0 && (reachedColumnCap || wouldOverflowWidth)) {
      rows.push(current);
      current = [];
      currentWidth = 0;
    }
    current.push(item);
    currentWidth += current.length === 1 ? w : gap + w;
  }
  if (current.length > 0) rows.push(current);
  return rows;
}

/**
 * Whether {@link wrapLayerIntoRows} broke any of these rows on the width bound.
 * It breaks on `reachedColumnCap || wouldOverflowWidth`, so a row that ends
 * short of the column count, other than the last, was cut by the width. `false`
 * means a wider bound returns the same rows.
 */
export function rowsCutByWidth<T>(rows: readonly T[][], columnCount: number): boolean {
  return rows.slice(0, -1).some((row) => row.length < columnCount);
}

/**
 * Bucket items by their resolved `column` hint (`left` / unspecified-or-center / `right`),
 * preserving the relative input order within each bucket. Used to honor the
 * `.krs.style` `column` property in system view (see ADR-969).
 *
 * The middle bucket merges unspecified nodes and `column: center` nodes so
 * authors can pin only the extremes (`left` / `right`) and let the rest
 * settle in the middle without writing `center` explicitly.
 *
 * Returns the input array unchanged when no item has a `left` or `right`
 * hint, so call sites can safely route every layer through this helper
 * without measuring whether bucketing actually applies.
 */
function bucketByColumn<T extends { id: string }>(
  items: T[],
  layoutHints: Map<string, ResolvedLayoutHints>,
): T[] {
  const left: T[] = [];
  const middle: T[] = [];
  const right: T[] = [];
  for (const item of items) {
    const col = layoutHints.get(item.id)?.column;
    if (col === "left") left.push(item);
    else if (col === "right") right.push(item);
    else middle.push(item);
  }
  if (left.length === 0 && right.length === 0) return items;
  return [...left, ...middle, ...right];
}

/**
 * Apply per-edge `direction: left` / `direction: right` hints as a final
 * within-layer reordering pass. Runs after `bucketByColumn` and overrides
 * its placement for the involved source endpoint (per-edge hint > node
 * `column` hint, see ADR-1135).
 *
 * For each hinted edge whose `from` and `to` end up in the same layer,
 * the source is moved adjacent to the target — directly to the right
 * (`direction: right`) or directly to the left (`direction: left`).
 * Cross-layer hints are silent no-ops; the layered layout has no clean
 * projection for "horizontal" when source and target sit in different
 * rows.
 *
 * Conflicts on the same source are resolved by **declaration order with
 * last-wins**, matching the project-wide cascade convention
 * (ADR-1061). The final position therefore reflects the most
 * recently appended `.krs.style` rule, which lines up with the GUI
 * editor's append flow (#1076).
 *
 * Returns the input array unchanged when no hint applies, so call sites
 * can route every layer through this helper without measuring whether
 * any edge in scope carries a horizontal direction.
 */
export function applyEdgeDirectionWithinLayer(
  ordered: string[],
  edges: readonly KrsEdge[],
  edgeDirections: Map<string, EdgeDirection> | undefined,
  layerOf: Map<string, number>,
): string[] {
  if (!edgeDirections || edgeDirections.size === 0) return ordered;

  const inLayer = new Set(ordered);
  // Pre-flight: are any edges in scope?
  const applicable: Array<{ from: string; to: string; direction: "left" | "right" }> = [];
  const inScope = edges.filter(
    ({ from, to }) => inLayer.has(from) && inLayer.has(to) && layerOf.get(from) === layerOf.get(to),
  );
  const { directionOf, hinted } = edgeDirectionsIn(inScope, edgeDirections);
  for (const edge of hinted) {
    const dir = directionOf(edge);
    if (dir === "left" || dir === "right") {
      applicable.push({ from: edge.from, to: edge.to, direction: dir });
    }
  }
  if (applicable.length === 0) return ordered;

  let result = [...ordered];
  for (const hint of applicable) {
    const fromIdx = result.indexOf(hint.from);
    const toIdx = result.indexOf(hint.to);
    if (fromIdx < 0 || toIdx < 0) continue;
    // Remove source first so toIdx stays meaningful for the destination.
    result.splice(fromIdx, 1);
    const adjustedToIdx = fromIdx < toIdx ? toIdx - 1 : toIdx;
    // `direction: right` means the visual arrow flows rightward (mirrors
    // `up` / `down` where the value names the arrow flow direction). The
    // source therefore lands to the *left* of the target. `direction: left`
    // mirrors with the source on the *right*.
    const insertAt = hint.direction === "right" ? adjustedToIdx : adjustedToIdx + 1;
    result.splice(insertAt, 0, hint.from);
  }
  return result;
}

/** A node's placement inside its container's local coordinate space. */
export interface PlacedNode {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Input for the layered placement both layout pipelines share (#2514).
 *
 * Per layer, in order: barycenter sort (only where the kind-tier layout is not
 * forcing declaration order, per Q11 of the layout design doc), the author's
 * column buckets, per-edge direction hints, then a wrap into rows bounded by
 * the balanced-grid column count and the row-width budget. Rows stack downward
 * inside the layer; layers stack by `LAYER_GAP` below the previous layer's
 * bottom, with `GROUP_FRAME_TITLE_GAP` reserved above a band's first layer.
 *
 * The two pipelines used to carry separate copies of this: the multi-system
 * one wrapped one `NODE_GAP` earlier (it compared a running x that already
 * included the leading gap) and computed each layer's y by rescanning every
 * placed node, while only it ran the barycenter pass. The scan and the running
 * baseline agree by construction (rows only ever move downward), so what
 * converges here is the wrap threshold and the crossing-minimisation pass
 * (TPL-219).
 */
interface PlaceNodesInput {
  /** Layer indices in ascending order. */
  sortedLayers: readonly number[];
  /** Node ids per layer, in declaration order. */
  nodesByLayer: ReadonlyMap<number, string[]>;
  /** Intra-canvas edges, for the direction hints and the barycenter predecessors. */
  edges: readonly KrsEdge[];
  edgeDirections: Map<string, EdgeDirection> | undefined;
  /** Resolved layer index per node, for `applyEdgeDirectionWithinLayer`. */
  layers: Map<string, number>;
  /** Non-null when the kind tiers (or group bands) fixed the layering. */
  forcedLayers: Map<string, number> | null;
  layoutHints: Map<string, ResolvedLayoutHints> | undefined;
  /** The container's own `grid-columns` hint, when it declared one. */
  gridHint: number | undefined;
  /** Layers that start a group band, which reserve room for the frame title. */
  groupStartLayer: ReadonlyMap<number, string>;
  gaps: { layerGap: number; nodeGap: number; maxLayerWidth: number; groupTitleGap: number };
  /**
   * Row-width budget picked by the canvas-level search (#2593). Defaults to
   * `gaps.maxLayerWidth`, which is the search's floor — and is the *only* way
   * the budget reaches this function, which is what makes `widthBound` a sound
   * "widening cannot change this" signal.
   */
  widthBudget?: number;
  /**
   * Extra vertical room to open above a row, by row ordinal (#2608): the
   * capacity the inter-row channel there was measured to need beyond the
   * default gap. Ordinals count every row this function lays down, sub-rows
   * included, in placement order — the same count `rows` reports back — so
   * a caller can key a reservation on what it measured. The ordinal one past
   * the last row is the room below it (#3132). Absent, or 0 for a row, leaves
   * the default gaps, and the placement is byte-identical.
   */
  extraGapBeforeRow?: ReadonlyMap<number, number>;
  /**
   * Extra horizontal room to open inside a row (#2611): the capacity the
   * columns crossing that row were measured to need beyond the gaps the cards
   * happen to leave. The horizontal counterpart of `extraGapBeforeRow`, and
   * keyed the same way — by the row ordinal this function reports back — but
   * within the row it names a **card id** rather than a card ordinal, because
   * an ordinal is the output of the ordering pass and would point at a
   * different card as soon as `sortByBarycenter` moves one (TPL-2611). The
   * width is inserted before that card. Only a gap between two cards can be
   * widened: a row's outer edges are the caller's to leave alone, because the
   * centring that follows reads the cards and would undo them.
   *
   * A reservation whose card is no longer in that row is silently dropped and
   * the row keeps its default gaps — never worse (ADR-968). Applied *after*
   * `wrapLayerIntoRows` has decided the rows, so the reserved width cannot
   * change which cards share a row: the rows of the pass that measured the
   * reservation are the rows it is applied to.
   */
  extraGapBeforeCard?: ReadonlyMap<number, ReadonlyMap<string, number>>;
  measure: (nodeId: string) => { width: number; height: number };
}

/**
 * Place layered nodes into wrapped, stacked rows.
 *
 * Pure: the only state it touches is built inside, so the canvas-level aspect
 * search in `layout()` can call it once per candidate row-width budget and
 * throw away the runs that lose (#2593). Measurement stays with the caller: it
 * owns the owner chips and the measure context that decide a card's size.
 */
export function placeNodesInLayers(input: PlaceNodesInput): {
  placements: Map<string, PlacedNode>;
  childMaxWidth: number;
  childMaxHeight: number;
  /**
   * Whether any row break came from the width budget rather than from the
   * column count (#2593). The budget reaches this function only through
   * `wrapLayerIntoRows`'s width bound, so `false` means a wider budget
   * produces the identical placement — which is what lets the canvas search
   * stop after one run.
   */
  widthBound: boolean;
  /**
   * Node ids per row in placement order, sub-rows included — the ordinal
   * `extraGapBeforeRow` is keyed on (#2608). Reported rather than re-derived
   * from y so the reservation and the placement count rows the same way.
   */
  rows: string[][];
} {
  const widthBudget = input.widthBudget ?? input.gaps.maxLayerWidth;
  const { sortedLayers, nodesByLayer, edges, edgeDirections, layers } = input;
  const { forcedLayers, layoutHints, gridHint, groupStartLayer, gaps, measure } = input;
  const { extraGapBeforeRow, extraGapBeforeCard } = input;
  const { layerGap, nodeGap, groupTitleGap } = gaps;

  // Predecessors within this canvas, for the barycenter pass.
  const idSet = new Set<string>();
  for (const ids of nodesByLayer.values()) for (const id of ids) idSet.add(id);
  const predecessorsMap = new Map<string, string[]>();
  for (const id of idSet) predecessorsMap.set(id, []);
  for (const edge of edges) {
    if (idSet.has(edge.from) && idSet.has(edge.to)) predecessorsMap.get(edge.to)!.push(edge.from);
  }

  const placements = new Map<string, PlacedNode>();
  const nodeCenterX = new Map<string, number>();
  let childMaxWidth = 0;
  let childMaxHeight = 0;
  let widthBound = false;
  let layerBaselineY = nodeGap;
  const placedRows: string[][] = [];

  for (let layerOrder = 0; layerOrder < sortedLayers.length; layerOrder++) {
    const layerIdx = sortedLayers[layerOrder];
    if (groupStartLayer.has(layerIdx)) layerBaselineY += groupTitleGap;

    const rawLayer = nodesByLayer.get(layerIdx)!.map((id) => ({ id }));
    // Barycenter minimises crossings, but only where declaration order is not
    // load-bearing: the forced kind-tier layout owns its within-layer order.
    const sorted =
      forcedLayers !== null || layerOrder === 0
        ? rawLayer
        : sortByBarycenter(rawLayer, predecessorsMap, nodeCenterX);
    // `column` buckets whatever order the layer arrived in: declaration order
    // on the kind tiers, barycenter elsewhere (ADR-969). It used to run on the
    // kind tiers only, so a system view of plain services and every drill-down
    // silently dropped the hint (found by column-hint-override.test.ts).
    const bucketed =
      layoutHints && layoutHints.size > 0 ? bucketByColumn(sorted, layoutHints) : sorted;
    const nodesInLayer = applyEdgeDirectionWithinLayer(
      bucketed.map((item) => item.id),
      edges as KrsEdge[],
      edgeDirections,
      layers,
    );

    const dimsById = new Map<string, { width: number; height: number }>();
    for (const nid of nodesInLayer) dimsById.set(nid, measure(nid));
    const columnCount = gridColumnCount(nodesInLayer.length, gridHint);
    const rows = wrapLayerIntoRows(
      nodesInLayer,
      (nid) => dimsById.get(nid)!.width,
      columnCount,
      widthBudget,
      nodeGap,
    );
    if (rowsCutByWidth(rows, columnCount)) widthBound = true;

    let rowY = layerBaselineY;
    let layerBottom = layerBaselineY;
    for (const row of rows) {
      // A reserved channel opens above this row: the row and everything
      // below it move down, and nothing else about the placement changes.
      const ordinal = placedRows.length;
      rowY += extraGapBeforeRow?.get(ordinal) ?? 0;
      placedRows.push(row);
      const columnGaps = extraGapBeforeCard?.get(ordinal);
      let xOffset = nodeGap;
      // How much of `xOffset` is reserved column, so the barycenter of the
      // layers below can be told without it. Feeding a reservation into
      // `sortByBarycenter` would let it reorder a later layer, and the rows
      // that came out of *that* order are not the rows the reservation was
      // measured on — the key would be pointing at a card that has moved
      // (TPL-2611: the decision that makes the key must not be fed the
      // feedback). Every card's own position still includes the reservation;
      // only the ordering input is kept at what the first pass saw.
      let reserved = 0;
      let rowMaxHeight = 0;
      for (const nid of row) {
        const columnGap = columnGaps?.get(nid) ?? 0;
        xOffset += columnGap;
        reserved += columnGap;
        const dims = dimsById.get(nid)!;
        placements.set(nid, { x: xOffset, y: rowY, width: dims.width, height: dims.height });
        nodeCenterX.set(nid, xOffset + dims.width / 2 - reserved);
        xOffset += dims.width + nodeGap;
        childMaxWidth = Math.max(childMaxWidth, xOffset);
        rowMaxHeight = Math.max(rowMaxHeight, dims.height);
      }
      layerBottom = rowY + rowMaxHeight;
      childMaxHeight = Math.max(childMaxHeight, layerBottom + nodeGap);
      rowY = layerBottom + nodeGap; // sub-row gap within the layer
    }
    layerBaselineY = layerBottom + layerGap;
  }
  // A channel reserved below the last row (#3132) opens the gap between that
  // row and the frame drawn around the placement.
  childMaxHeight += extraGapBeforeRow?.get(placedRows.length) ?? 0;

  return { placements, childMaxWidth, childMaxHeight, widthBound, rows: placedRows };
}
