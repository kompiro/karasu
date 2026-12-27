/**
 * Canvas geometry for the layout pipelines (#2512): quadrant normalization,
 * row centering, total-dimension computation, the drill-down container
 * nesting, and the empty-canvas container fallback.
 */
import type { ViewSlice } from "../view/view-slice.js";
import { canvasScopeOf, withoutUnassignedSegment } from "../view/unassigned-system.js";
import type { LayoutNode, LayoutEdge, ContainerRect, DisplayMode, Rect } from "./layout-types.js";
import {
  CANVAS_LABEL_MARGIN,
  CONTAINER_PADDING,
  CONTAINER_LABEL_HEIGHT,
  GHOST_MARGIN,
  getLayoutConstants,
} from "./layout-constants.js";
import type { FrameSides } from "./layout-reservations.js";

/**
 * Move every edge point by (dx, dy) in place, each point object once. Trunk
 * siblings share one object for their common end (fan-in `toPoint`, fan-out
 * `fromPoint`), so moving per edge would move a shared end once per sibling and
 * pull it off its node (#2966, TPL-2958). Sharing the object is what keeps the
 * siblings together through later passes, so do not copy it per edge instead.
 */
export function translateEdgePoints(edges: readonly LayoutEdge[], dx: number, dy: number): void {
  const moved = new Set<{ x: number; y: number }>();
  const move = (p: { x: number; y: number }): void => {
    if (moved.has(p)) return;
    moved.add(p);
    p.x += dx;
    p.y += dy;
  };
  for (const edge of edges) {
    move(edge.fromPoint);
    move(edge.toPoint);
    for (const wp of edge.waypoints ?? []) move(wp);
  }
}

/** `labels` are the boxes the canvas has to hold besides (`drawLoops`); they are shifted too. */
export function normalizeCoordinates(
  containers: ContainerRect[],
  layoutNodes: Map<string, LayoutNode>,
  layoutEdges: LayoutEdge[],
  labels: readonly Rect[] = [],
): void {
  let minX = Infinity;
  let minY = Infinity;
  for (const c of containers) {
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
  }
  for (const [, node] of layoutNodes) {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
  }
  // Edge geometry can reach beyond the nodes/frames — e.g. a Group-by left
  // gutter or trunk lane (#1859) puts waypoints outside the content box. Fold
  // them into the min so the shift keeps every point non-negative (an
  // un-normalized waypoint would clip on the left). Skip-layer channel
  // waypoints stay inside the node columns, so ungrouped views are unaffected.
  for (const edge of layoutEdges) {
    for (const p of [edge.fromPoint, edge.toPoint, ...(edge.waypoints ?? [])]) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
    }
  }

  for (const label of labels) {
    minX = Math.min(minX, label.x - CANVAS_LABEL_MARGIN + CONTAINER_PADDING);
    minY = Math.min(minY, label.y - CANVAS_LABEL_MARGIN + CONTAINER_PADDING);
  }

  const shiftX = minX < CONTAINER_PADDING ? CONTAINER_PADDING - minX : 0;
  const shiftY = minY < CONTAINER_PADDING ? CONTAINER_PADDING - minY : 0;

  if (shiftX > 0 || shiftY > 0) {
    for (const c of containers) {
      c.x += shiftX;
      c.y += shiftY;
      // A widened frame's `coverage` is geometry of its own (#2179), not derived
      // from the recorded rect, so it has to be shifted with it. Miss this and
      // the strip stays behind: the outline is drawn in the wrong place, routing
      // treats the wrong rows as covered, and the false-containment guard reads
      // a frame that no longer matches the cards it is measured against.
      if (c.coverage) {
        for (const piece of c.coverage) {
          piece.x += shiftX;
          piece.y += shiftY;
        }
      }
    }
    for (const [, node] of layoutNodes) {
      node.x += shiftX;
      node.y += shiftY;
    }
    translateEdgePoints(layoutEdges, shiftX, shiftY);
    for (const label of labels) {
      label.x += shiftX;
      label.y += shiftY;
    }
  }

  // Assert non-negative coordinates after normalization (dev/test only).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nodeEnv = (globalThis as any).process?.env?.NODE_ENV;
  if (typeof nodeEnv === "string" && nodeEnv !== "production") {
    for (const c of containers) {
      if (c.x < 0) {
        throw new Error(`[layout] container "${c.id}" has negative x=${c.x} after normalization`);
      }
    }
    for (const [id, node] of layoutNodes) {
      if (node.x < 0) {
        throw new Error(`[layout] node "${id}" has negative x=${node.x} after normalization`);
      }
    }
  }
}

/**
 * Center each sub-row of placed nodes against the widest row. Rows are grouped
 * by their y (each wrapped grid row has a distinct baseline); within a row the
 * nodes keep their left-to-right order. Shared by the single- and multi-system
 * placement phases — the two originally sorted and summed in opposite orders,
 * which is equivalent: the row width is a sum (order-independent), and the
 * re-placement walks the ids sorted by x either way.
 */
export function centerRowsHorizontally(
  nodes: Map<string, LayoutNode>,
  childMaxWidth: number,
  nodeGap: number,
  /** SPIKE (#2611 stage 2): keep the row's own gaps (a reserved column) instead of re-packing at `nodeGap`. */
  preserveGaps = false,
): void {
  const rowGroups = new Map<number, string[]>();
  for (const [id, node] of nodes) {
    if (!rowGroups.has(node.y)) rowGroups.set(node.y, []);
    rowGroups.get(node.y)!.push(id);
  }
  for (const ids of rowGroups.values()) {
    ids.sort((a, b) => nodes.get(a)!.x - nodes.get(b)!.x);
    if (preserveGaps) {
      // Slide the row as a whole so a gap the placement widened for a
      // reserved column survives.
      const minX = nodes.get(ids[0])!.x;
      const maxRight = Math.max(...ids.map((id) => nodes.get(id)!.x + nodes.get(id)!.width));
      const offset = Math.max(0, (childMaxWidth - (maxRight - minX)) / 2);
      for (const id of ids) {
        const n = nodes.get(id)!;
        n.x = n.x - minX + offset;
      }
      continue;
    }
    const rowWidth = ids.reduce((sum, id) => {
      const n = nodes.get(id)!;
      return sum + n.width + nodeGap;
    }, -nodeGap);
    const offset = Math.max(0, (childMaxWidth - rowWidth) / 2);

    let xOffset = offset;
    for (const id of ids) {
      const n = nodes.get(id)!;
      n.x = xOffset;
      xOffset += n.width + nodeGap;
    }
  }
}

export function computeTotalDimensions(
  containers: ContainerRect[],
  layoutNodes: Map<string, LayoutNode>,
  layoutEdges: LayoutEdge[],
  displayMode?: DisplayMode,
  labels: readonly Rect[] = [],
): { width: number; height: number } {
  const { NODE_GAP } = getLayoutConstants(displayMode);
  let totalWidth = 0;
  let totalHeight = 0;
  for (const c of containers) {
    totalWidth = Math.max(totalWidth, c.x + c.width + CONTAINER_PADDING);
    totalHeight = Math.max(totalHeight, c.y + c.height + CONTAINER_PADDING);
  }
  for (const [, node] of layoutNodes) {
    totalWidth = Math.max(totalWidth, node.x + node.width + NODE_GAP);
    totalHeight = Math.max(totalHeight, node.y + node.height + NODE_GAP);
  }
  // Include edge geometry so a Group-by trunk lane or side gutter (#1859) that
  // extends past the content box is not clipped by the SVG viewport. `NODE_GAP`
  // is the margin (never larger than a node's own margin), so ungrouped views —
  // whose waypoints stay within the node columns — keep the same dimensions.
  for (const edge of layoutEdges) {
    for (const p of [edge.fromPoint, edge.toPoint, ...(edge.waypoints ?? [])]) {
      totalWidth = Math.max(totalWidth, p.x + NODE_GAP);
      totalHeight = Math.max(totalHeight, p.y + NODE_GAP);
    }
  }
  for (const label of labels) {
    totalWidth = Math.max(totalWidth, label.x + label.width + CANVAS_LABEL_MARGIN);
    totalHeight = Math.max(totalHeight, label.y + label.height + CANVAS_LABEL_MARGIN);
  }
  return { width: totalWidth, height: totalHeight };
}

export function buildContainersForEmpty(viewSlice: ViewSlice): ContainerRect[] {
  const containers: ContainerRect[] = [];
  const minW = 200;
  const minH = 80;

  if (viewSlice.containerNode && viewSlice.containerNode.kind !== "system") {
    containers.push({
      id: viewSlice.containerNode.id,
      label: viewSlice.containerNode.label ?? viewSlice.containerNode.id,
      x: viewSlice.ancestorChain.length * GHOST_MARGIN + GHOST_MARGIN,
      y: viewSlice.ancestorChain.length * GHOST_MARGIN + GHOST_MARGIN,
      width: minW,
      height: minH,
      ghost: false,
      path: canvasScopeOf(viewSlice),
    });
  }

  for (let i = viewSlice.ancestorChain.length - 1; i >= 0; i--) {
    const ancestor = viewSlice.ancestorChain[i];
    const inner = containers.length > 0 ? containers[containers.length - 1] : null;
    containers.push({
      id: ancestor.id,
      label: ancestor.label ?? ancestor.id,
      x: inner ? inner.x - GHOST_MARGIN : GHOST_MARGIN,
      y: inner ? inner.y - GHOST_MARGIN : GHOST_MARGIN,
      width: inner ? inner.width + GHOST_MARGIN * 2 : minW + GHOST_MARGIN * 2,
      height: inner ? inner.height + GHOST_MARGIN * 2 : minH + GHOST_MARGIN * 2,
      ghost: true,
      path: withoutUnassignedSegment(viewSlice.ancestorChain.slice(0, i + 1).map((n) => n.id)),
    });
  }

  containers.reverse();
  return containers;
}

/**
 * The drill-down frames around a placed canvas (#3440): the focused container
 * and its ghost ancestors, built innermost first and returned outermost first.
 * Shifts the cards in `layoutNodes` in place to make room for the nesting and
 * for the frame-side reservations in `extraFrameSides` (#3154).
 * `childMaxWidth` / `childMaxHeight` are the placed content's extent before
 * that shift.
 */
export function nestContainers(
  viewSlice: ViewSlice,
  layoutNodes: Map<string, LayoutNode>,
  childMaxWidth: number,
  childMaxHeight: number,
  scopePath: readonly string[],
  extraFrameSides: FrameSides | undefined,
): { containers: ContainerRect[]; focusFrame: ContainerRect | undefined } {
  // Build containers (innermost first: focused container, then ancestors)
  const hasContainer =
    viewSlice.ancestorChain.length > 0 || viewSlice.containerNode?.kind !== "system";

  // Calculate the offset needed for nesting
  const containerCount = viewSlice.ancestorChain.length + (hasContainer ? 1 : 0);
  const totalNestOffset =
    containerCount * GHOST_MARGIN + (hasContainer ? CONTAINER_LABEL_HEIGHT : 0);

  // Offset all child nodes for nesting
  if (totalNestOffset > 0) {
    for (const [, node] of layoutNodes) {
      node.x += totalNestOffset;
      node.y += totalNestOffset;
    }
    childMaxWidth += totalNestOffset;
    childMaxHeight += totalNestOffset;
  }
  if (extraFrameSides && hasContainer && viewSlice.containerNode) {
    for (const [, node] of layoutNodes) node.x += extraFrameSides.left;
    childMaxWidth += extraFrameSides.left + extraFrameSides.right;
  }

  // Build container rects
  const containers: ContainerRect[] = [];
  /** The drill-down frame around the canvas's cards, when there is one (#3132). */
  let focusFrame: ContainerRect | undefined;

  if (hasContainer && viewSlice.containerNode) {
    // Focused container wraps child nodes
    const containerX = totalNestOffset - CONTAINER_PADDING;
    const containerY = totalNestOffset - CONTAINER_LABEL_HEIGHT - CONTAINER_PADDING / 2;
    const containerW = childMaxWidth - totalNestOffset + CONTAINER_PADDING * 2;
    const containerH =
      childMaxHeight - totalNestOffset + CONTAINER_LABEL_HEIGHT + CONTAINER_PADDING;
    focusFrame = {
      id: viewSlice.containerNode.id,
      label: viewSlice.containerNode.label ?? viewSlice.containerNode.id,
      x: containerX,
      y: containerY,
      width: Math.max(containerW, 200),
      height: Math.max(containerH, 100),
      ghost: false,
      path: scopePath,
    };
    containers.push(focusFrame);
  }

  // Ghost ancestor containers (inner to outer)
  for (let i = viewSlice.ancestorChain.length - 1; i >= 0; i--) {
    const ancestor = viewSlice.ancestorChain[i];
    const depth = viewSlice.ancestorChain.length - i; // 1 for immediate parent
    const margin = depth * GHOST_MARGIN;
    const innerContainer = containers.length > 0 ? containers[containers.length - 1] : null;

    let gx: number, gy: number, gw: number, gh: number;
    if (innerContainer) {
      gx = innerContainer.x - GHOST_MARGIN;
      gy = innerContainer.y - GHOST_MARGIN;
      gw = innerContainer.width + GHOST_MARGIN * 2;
      gh = innerContainer.height + GHOST_MARGIN * 2;
    } else {
      gx = margin;
      gy = margin;
      gw = childMaxWidth + CONTAINER_PADDING;
      gh = childMaxHeight + CONTAINER_PADDING;
    }

    containers.push({
      id: ancestor.id,
      label: ancestor.label ?? ancestor.id,
      x: gx,
      y: gy,
      width: gw,
      height: gh,
      ghost: true,
      path: withoutUnassignedSegment(viewSlice.ancestorChain.slice(0, i + 1).map((n) => n.id)),
    });
  }

  // Reverse so outermost is first
  containers.reverse();
  return { containers, focusFrame };
}
