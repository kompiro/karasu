/**
 * The edges inside one system frame of the root view, before they are routed. The
 * canvas of a lone system has `computeLayoutEdges` for its own (TPL-219).
 */
import { nodePathIdentityKey } from "../parser/node-path.js";
import type { DomainEdgeDetail } from "../view/view-slice.js";
import { edgeDiffStateOf, type CardEdge } from "./card-edge.js";
import { computeEdgePoints, listedDomainEdges } from "./layout-edges.js";
import type { ContainerRect, LayoutEdge, LayoutNode } from "./layout-types.js";

interface FrameEdgeInput {
  systemId: string;
  /**
   * The frame's own cards, by bare id. Endpoints resolve within the frame (#2917):
   * `from` / `to` are bare ids, and the root's merged Map is keyed by (system, id).
   */
  nodes: Map<string, LayoutNode>;
  layers: Map<string, number>;
  sideExternals: Map<string, "left" | "right">;
  /** The frames of the services expanded in place here, by bare id. */
  expandedRects: Map<string, ContainerRect> | undefined;
  /**
   * The constituents behind an aggregated implicit service edge, from *this* frame's
   * map (#2756): the slice-wide one would show two systems that both aggregate an
   * `Api`→`Store` pair each other's rows in the detail panel.
   */
  implicitEdgeDetails: ReadonlyMap<string, DomainEdgeDetail[]> | undefined;
  /**
   * The frame's own compare-mode states, stamped onto the edge: `edgeKey` is not
   * unique across frames, so the renderer cannot ask a shared keyed map which system
   * a line belongs to (#2756).
   */
  edgeDiffState: ReadonlyMap<string, string> | undefined;
}

/** Leaves out an edge with an end that is neither a card nor an expanded service here. */
export function layoutFrameEdges(edges: readonly CardEdge[], frame: FrameEdgeInput): LayoutEdge[] {
  const out: LayoutEdge[] = [];
  for (const edge of edges) {
    const le = computeEdgePoints(
      edge,
      frame.nodes,
      frame.layers,
      frame.sideExternals,
      frame.expandedRects,
    );
    if (!le) continue;
    const domainEdges = listedDomainEdges(frame.implicitEdgeDetails, edge);
    if (domainEdges) le.domainEdges = domainEdges;
    const diffState = edgeDiffStateOf(frame.edgeDiffState, edge);
    if (diffState !== undefined) le.diffState = diffState;
    // The keys of the two ends in the merged Map (#2934).
    le.fromKey = nodePathIdentityKey([frame.systemId, edge.from]);
    le.toKey = nodePathIdentityKey([frame.systemId, edge.to]);
    out.push(le);
  }
  return out;
}
