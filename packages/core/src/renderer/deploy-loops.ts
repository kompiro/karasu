/**
 * An edge from a deploy container to itself (#4497): the loop that a card of the
 * system view has (`self-loop.ts`), as a straight line would run across the frame.
 */
import type { ResolvedStyles } from "../types/style.js";
import { isSelfLoop } from "./card-edge.js";
import { resolvedEdgeStyle } from "./edge-line-key.js";
import { buildLabelInputs, labelBox } from "./label-placement.js";
import type { ContainerRect, LayoutEdge, LayoutNode, Rect } from "./layout-types.js";
import { routeCanvasLoops } from "./self-loop.js";

/**
 * Routes the loops of a deploy canvas, after every other line, and marks them: its edges
 * are drawn muted (`ghost`), which elsewhere says that an edge is no loop.
 */
export function routeDeployLoops(
  boxes: ReadonlyMap<string, LayoutNode>,
  edges: readonly LayoutEdge[],
  containers: readonly ContainerRect[],
): void {
  const bands = containers.filter((c) => c.ghost);
  routeCanvasLoops(boxes, edges, bands, undefined, undefined);
  for (const edge of edges) if (isSelfLoop(edge)) edge.loop = true;
}

/**
 * The boxes of the labels of the loops, which the canvas has to hold: such a label is
 * centred on a corner of its container, so a long one would be cut off (#4098).
 */
export function loopLabelBoxes(edges: readonly LayoutEdge[], styles: ResolvedStyles): Rect[] {
  // The label pass leaves muted edges out, and they keep the anchor that it starts from.
  const loops = edges.filter(isSelfLoop).map((edge) => ({ ...edge, ghost: false }));
  const { inputs } = buildLabelInputs(loops, new Map(), (edge) => resolvedEdgeStyle(styles, edge));
  return inputs.map(({ anchor, width, fontSize }) => labelBox(anchor, width, fontSize));
}
