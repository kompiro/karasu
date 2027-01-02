/**
 * Edge computation and routing orchestration for the layout pipelines
 * (#2512): regular + ghost edge assembly, initial anchor points, the shape
 * port resolver (#2422), and the shared routing candidate chain both
 * pipelines run (TPL-219).
 */
import type { DomainEdgeDetail, ViewSlice } from "../view/view-slice.js";
import { edgeKindKey } from "../view/edge-key.js";
import { routeOrthogonalEdges } from "./edge-routing-channels.js";
import {
  routeGroupedEdges,
  aggregateGroupTrunks,
  aggregateGroupSourceTrunks,
  fanOutGutterPorts,
} from "./edge-routing-groups.js";
import { distributeGutterLanes } from "./edge-routing-gutter-lanes.js";
import { framePieces } from "./frame-geometry.js";
import { ObstacleIndex, type ObstacleQuery } from "./obstacle-index.js";
import { finalLabelBoxes, routeBandEdges } from "./band-phase.js";

export { NO_BAND } from "./band-routing.js";
import type { BandRouting } from "./band-routing.js";
import { distributePorts } from "./edge-routing-ports.js";
import { channelLimitsOf, distributeChannelLanes } from "./edge-routing-lanes.js";
import { BBOX_PORT_FRAME, seatPortsOnOutline, type PortResolver } from "./port-frame.js";
import { clearBulges } from "./port-bulge.js";
import { routeCanvasLoops } from "./self-loop.js";
import { degradedTabsZone } from "./degraded-tabs.js";
import { getShapePortFrame } from "../shapes/shape-registry.js";
import { canvasScopeOf } from "../view/unassigned-system.js";
import { cardEdgeStyleKey, isSelfLoop, type CardEdge, type FrameEnd } from "./card-edge.js";
import type { GroupBand } from "./group-layout.js";
import type { LayoutNode, LayoutEdge, ContainerRect, LayoutOptions, Rect } from "./layout-types.js";

export function computeLayoutEdges(
  viewSlice: ViewSlice,
  layoutNodes: Map<string, LayoutNode>,
  layers: Map<string, number>,
  containers: ContainerRect[],
  allEdges: CardEdge[],
  sideExternals: Map<string, "left" | "right"> | undefined,
  // Re-target a ghost edge's internal endpoint onto its group's collapse stub
  // when that member was folded away (#1874). The regular edges in `allEdges`
  // were already remapped by `collapseGroups`; the ghost-edge lists on the
  // ViewSlice still reference original member ids, so without this they miss in
  // `layoutNodes` and fall back to the main container border. The caller passes
  // the identity map outside group-by-team collapse, so the ghost loops are
  // unaffected when nothing folds.
  remapGhostEndpoint: (id: string) => string,
  // Boundary-frame boxes for in-place-expanded containers (#1921), so a
  // service-level edge whose endpoint was expanded anchors on the frame border
  // instead of dropping.
  expandedFrames: Map<string, { x: number; y: number; width: number; height: number }> | undefined,
  /** Of the entity view: from ghost key, or folded card's (#4541), to local entity id, or back. */
  ghostEntityEdges: readonly CardEdge[],
): LayoutEdge[] {
  const layoutEdges: LayoutEdge[] = [];
  // The service of this page is the frame. A card with its id is a child of it, so
  // that end of an edge is neither looked up nor re-targeted (#4345).
  const containerId = viewSlice.containerNode?.id;
  const endId = (id: string): string => (id === containerId ? id : remapGhostEndpoint(id));
  const cardAt = (id: string) => (id === containerId ? undefined : layoutNodes.get(id));
  const frameEndOf = (from: string, to: string): { frameEnd?: FrameEnd } => {
    const container = viewSlice.containerNode;
    if (!container || (from !== containerId && to !== containerId)) return {};
    return {
      frameEnd: {
        side: from === containerId ? "from" : "to",
        path: canvasScopeOf(viewSlice),
        sharesId: layoutNodes.has(container.id),
      },
    };
  };

  // Regular edges
  for (const edge of allEdges) {
    const le = computeEdgePoints(edge, layoutNodes, layers, sideExternals, expandedFrames);
    if (!le) continue;
    const domainEdges = listedDomainEdges(viewSlice.implicitEdgeDetails, edge);
    if (domainEdges) {
      le.domainEdges = domainEdges;
    }
    layoutEdges.push(le);
  }

  // Ghost system edges (outgoing).
  // NOTE: if two members of one collapsed group ever carried a ghost edge to the
  // same external target, remapping both `from` onto the shared stub would emit
  // two overlapping connectors. `collapseGroups` de-dupes its re-targeted edges
  // by (from,to,kind); this ghost path does not. It is unreachable today (view
  // extraction only puts container ids on the internal endpoint), so de-dup is
  // deferred rather than risk dropping legitimately parallel ghost edges here.
  for (const edge of viewSlice.ghostSystemEdges) {
    const toNode = layoutNodes.get(edge.to);
    if (!toNode) continue;

    const fromId = endId(edge.from);
    let fromPoint: { x: number; y: number };
    const fromNode = cardAt(fromId);
    if (fromNode) {
      fromPoint = {
        x: fromNode.x + fromNode.width,
        y: fromNode.y + fromNode.height / 2,
      };
    } else {
      const mainContainer = containers.find((c) => !c.ghost && c.ghostBand === undefined);
      if (!mainContainer) continue;
      fromPoint = {
        x: mainContainer.x + mainContainer.width,
        y: mainContainer.y + mainContainer.height / 2,
      };
    }

    const toPoint = {
      x: toNode.x,
      y: toNode.y + toNode.height / 2,
    };
    layoutEdges.push({
      from: fromId,
      to: edge.to,
      label: edge.label,
      ...edgeDetailOf(edge),
      fromPoint,
      toPoint,
      ghost: true,
      ...frameEndOf(fromId, edge.to),
    });
  }

  // Caller ghost system edges (incoming)
  for (const edge of viewSlice.callerGhostSystemEdges) {
    const fromNode = layoutNodes.get(edge.from);
    if (!fromNode) continue;

    const toId = endId(edge.to);
    const toNode = cardAt(toId);
    let toPoint: { x: number; y: number };
    if (toNode) {
      toPoint = { x: toNode.x, y: toNode.y + toNode.height / 2 };
    } else {
      const mainContainer = containers.find((c) => !c.ghost && c.ghostBand === undefined);
      if (!mainContainer) continue;
      toPoint = {
        x: mainContainer.x,
        y: mainContainer.y + mainContainer.height / 2,
      };
    }

    layoutEdges.push({
      from: edge.from,
      to: toId,
      label: edge.label,
      ...edgeDetailOf(edge),
      fromPoint: {
        x: fromNode.x + fromNode.width,
        y: fromNode.y + fromNode.height / 2,
      },
      toPoint,
      ghost: true,
      ...frameEndOf(edge.from, toId),
    });
  }

  // Ghost user edges
  for (const edge of viewSlice.ghostUserEdges) {
    const from = endId(edge.from);
    const to = endId(edge.to);
    const mainContainer = containers.find((c) => !c.ghost && c.ghostBand === undefined);
    const toUser = from === containerId;
    const ghostNode = layoutNodes.get(toUser ? to : from);
    if (!ghostNode || !mainContainer) continue;

    const y = ghostNode.y + ghostNode.height / 2;
    const atUser = { x: ghostNode.x + ghostNode.width, y };
    const atContainer = { x: mainContainer.x, y };

    layoutEdges.push({
      from,
      to,
      label: edge.label,
      ...edgeDetailOf(edge),
      // The arrow points at the user when the edge does.
      fromPoint: toUser ? atContainer : atUser,
      toPoint: toUser ? atUser : atContainer,
      ghost: true,
      ...frameEndOf(from, to),
    });
  }

  // Ghost domain edges. A team can `owns` a domain (docs/spec), so a collapsed
  // domain endpoint must re-anchor to its stub like the service ones (#1874).
  pushGhostEdges(viewSlice.ghostDomainEdges, layoutNodes, layoutEdges, remapGhostEndpoint);

  pushGhostEdges(ghostEntityEdges, layoutNodes, layoutEdges, remapGhostEndpoint);

  return layoutEdges;
}

/**
 * The edge property block's payload, spread onto a LayoutEdge (#2543, #2544).
 * Ghost renderings reduce an edge (they drop `canonicalId` and `tags`), but the
 * prose and the facet membership are the *content* of the edge rather than its
 * addressing, and on a cross-service service view the ghost form is the only
 * place that edge is drawn — dropping either there would make the accepted
 * vocabulary invisible on exactly the view it was written for (TPL-1503).
 * `kind` is content for the same reason: without it a sync and an async edge of
 * one pair share the pair's last style (#4055), and `styleKey` tells two edges of one
 * pair and kind apart (#4493).
 */
export function edgeDetailOf(
  edge: CardEdge,
): Pick<LayoutEdge, "kind" | "styleKey" | "description" | "links" | "facets" | "implicit"> {
  return {
    kind: edge.kind,
    styleKey: cardEdgeStyleKey(edge),
    ...(edge.tags?.includes("implicit") ? { implicit: true } : {}),
    ...(edge.description !== undefined ? { description: edge.description } : {}),
    ...(edge.links !== undefined && edge.links.length > 0 ? { links: edge.links } : {}),
    ...(edge.facets !== undefined && edge.facets.length > 0 ? { facets: edge.facets } : {}),
  };
}

/** What tells a line that stands for several relations from one of them (#4539). */
function mergedLineOf(
  edge: CardEdge,
): Pick<LayoutEdge, "syntheticLabel" | "foldedRelations" | "mergedStyleKey"> {
  return {
    ...(edge.syntheticLabel ? { syntheticLabel: true } : {}),
    ...(edge.foldedRelations ? { foldedRelations: edge.foldedRelations } : {}),
    ...(edge.mergedStyleKey !== undefined ? { mergedStyleKey: edge.mergedStyleKey } : {}),
  };
}

/**
 * Append muted (top/bottom-anchored) ghost edges to `layoutEdges`. Shared by the
 * ghost-domain and ghost-entity edge lists; both are laid out identically (a
 * short vertical connector between the main content and the ghost row below).
 * Endpoints missing from `layoutNodes` are skipped.
 */
function pushGhostEdges(
  edges: readonly CardEdge[],
  layoutNodes: Map<string, LayoutNode>,
  layoutEdges: LayoutEdge[],
  remapGhostEndpoint: (id: string) => string,
): void {
  for (const edge of edges) {
    const from = remapGhostEndpoint(edge.from);
    const to = remapGhostEndpoint(edge.to);
    const fromNode = layoutNodes.get(from);
    const toNode = layoutNodes.get(to);
    if (!fromNode || !toNode) continue;

    const fromIsAbove = fromNode.y + fromNode.height / 2 < toNode.y + toNode.height / 2;
    layoutEdges.push({
      from,
      to,
      label: edge.label,
      ...edgeDetailOf(edge),
      fromPoint: {
        x: fromNode.x + fromNode.width / 2,
        y: fromIsAbove ? fromNode.y + fromNode.height : fromNode.y,
      },
      toPoint: {
        x: toNode.x + toNode.width / 2,
        y: fromIsAbove ? toNode.y : toNode.y + toNode.height,
      },
      ...mergedLineOf(edge),
      ghost: true,
      // Both lists this serves are band relations: the chain routes them (#2823).
      band: true,
    });
  }
}

/**
 * Resolves what each node's outline offers an edge (#2422): the shape's port
 * frame, plus the keep-outs its own chrome claims — the corner lane of #2420
 * and the 縮退 tab row of #2179.
 *
 * Returns undefined without a `shapeForNode` hook, and in icon mode, for the
 * same reason the content insets stand down there: the card being drawn is a
 * plain frame, so the bounding box *is* the outline and every existing
 * diagram keeps its geometry.
 */
export function portResolver(options: LayoutOptions): PortResolver | undefined {
  const { shapeForNode, chipZoneFor, displayMode } = options;
  if (!shapeForNode || displayMode === "icon") return undefined;
  return (node) => {
    // `LayoutNode.annotations` already carries the effective (inherited) set —
    // the same value `measureNode` resolved the shape from.
    const shapeName = shapeForNode(node.id, node.annotations ?? [], node.path ?? node.sourcePath);
    const frameFn = shapeName ? getShapePortFrame(shapeName) : undefined;
    // A zero-area zone — a card with no chip and no buttons still reports its
    // empty lane — blocks nothing, and dropping it here is what lets the
    // single-anchor shortcut in `distributePorts` stay reachable.
    const keepOuts = [chipZoneFor?.(node), degradedTabsZone(node)].filter(
      (r): r is Rect => !!r && r.width > 0 && r.height > 0,
    );
    if (!frameFn && keepOuts.length === 0) return undefined;
    return { frame: frameFn?.(node.width, node.height) ?? BBOX_PORT_FRAME, keepOuts };
  };
}

export function computeEdgePoints(
  edge: CardEdge,
  layoutNodes: Map<string, LayoutNode>,
  layers: Map<string, number>,
  sideExternals?: Map<string, "left" | "right">,
  /**
   * Boundary-frame boxes for containers expanded in place (#1921), keyed by the
   * expanded service id. An edge authored at the service level whose endpoint is
   * an expanded container has no node to anchor to (the service was replaced by
   * its domain children), so it anchors on the frame border here instead of
   * being silently dropped — mirroring the ghost-edge container fallback.
   */
  expandedFrames?: Map<string, { x: number; y: number; width: number; height: number }>,
): LayoutEdge | null {
  const fromNode = layoutNodes.get(edge.from) ?? expandedFrames?.get(edge.from);
  const toNode = layoutNodes.get(edge.to) ?? expandedFrames?.get(edge.to);
  if (!fromNode || !toNode) return null;

  const fromPoint = {
    x: fromNode.x + fromNode.width / 2,
    y: fromNode.y + fromNode.height,
  };
  const toPoint = {
    x: toNode.x + toNode.width / 2,
    y: toNode.y,
  };

  // Side-placed external endpoints (#1728): anchor on the external's *inner*
  // side so the connector runs horizontally and the arrowhead points inward —
  // a left-side external is entered from its right edge, a right-side external
  // from its left edge. The opposite endpoint anchors on the side that faces
  // the external. This overrides the layer-based vertical anchoring below
  // (external is still on a deeper tier index, which would otherwise pick a
  // top/bottom anchor).
  const toSide = sideExternals?.get(edge.to);
  const fromSide = sideExternals?.get(edge.from);
  if (toSide || fromSide) {
    // Set horizontal inner-side anchors and fall through to the shared return
    // below so any future LayoutEdge field is picked up in one place.
    if (toSide === "left") {
      toPoint.x = toNode.x + toNode.width;
      fromPoint.x = fromNode.x;
    } else if (toSide === "right") {
      toPoint.x = toNode.x;
      fromPoint.x = fromNode.x + fromNode.width;
    } else if (fromSide === "left") {
      fromPoint.x = fromNode.x + fromNode.width;
      toPoint.x = toNode.x;
    } else if (fromSide === "right") {
      fromPoint.x = fromNode.x;
      toPoint.x = toNode.x + toNode.width;
    }
    toPoint.y = toNode.y + toNode.height / 2;
    fromPoint.y = fromNode.y + fromNode.height / 2;
    // Skip layer-based adjustments below.
  } else {
    const fromLayer = layers.get(edge.from) ?? 0;
    const toLayer = layers.get(edge.to) ?? 0;
    // A layer the width budget wrapped onto several rows (#3494) has cards of
    // one layer on different rows. Those are anchored top and bottom like an
    // edge between layers: side anchors would run the straight line through
    // both of its own cards, and the target card would hide the arrowhead.
    const sameRow =
      fromNode.y < toNode.y + toNode.height && toNode.y < fromNode.y + fromNode.height;
    if (fromLayer === toLayer && sameRow) {
      // Same row: horizontal edge
      if (fromNode.x < toNode.x) {
        fromPoint.x = fromNode.x + fromNode.width;
        fromPoint.y = fromNode.y + fromNode.height / 2;
        toPoint.x = toNode.x;
        toPoint.y = toNode.y + toNode.height / 2;
      } else {
        fromPoint.x = fromNode.x;
        fromPoint.y = fromNode.y + fromNode.height / 2;
        toPoint.x = toNode.x + toNode.width;
        toPoint.y = toNode.y + toNode.height / 2;
      }
    } else if (fromLayer > toLayer || (fromLayer === toLayer && fromNode.y > toNode.y)) {
      // Reverse edge, or up to a card of the same layer on an earlier row
      fromPoint.y = fromNode.y;
      toPoint.y = toNode.y + toNode.height;
    }
  } // end of else branch (layer-based adjustments)

  return {
    from: edge.from,
    to: edge.to,
    ...(edge.writtenTo !== undefined ? { writtenTo: edge.writtenTo } : {}),
    label: edge.label,
    fromPoint,
    toPoint,
    cyclic: edge.cyclic,
    ...(edge.canonicalId !== undefined ? { canonicalId: edge.canonicalId } : {}),
    ...mergedLineOf(edge),
    ...edgeDetailOf(edge),
  };
}

/**
 * The shared routing candidate chain (#2362, ADR-1859 AC-5 superseded), run by
 * the single-system pipeline and, per system frame, by the multi-system root
 * (#2363). One function so the two paths cannot drift on pass order or
 * arguments (TPL-219). The grouping axis (none / team / boundary) and routing
 * capability are independent axes, so instead of forking on the band stack
 * both routers run, in priority order, in every mode:
 *
 *   straight (left alone when already clear)
 *     → interior channel-L  (edge-routing-channels.ts, ADR-968)
 *     → side gutter / mixed (edge-routing-groups.ts, #1859 P2c-A + #1954)
 *
 * Each pass skips an edge that a previous one routed (`waypoints` set) or that
 * needs no routing, so the chain is "cheapest clear candidate wins". The
 * grouped passes degrade to node-cards-only when `groupFrames` is empty, which
 * is what lets an ungrouped canvas gain gutter routing without a second
 * implementation. The ungrouped result is held by the TPL-1927 dual metric
 * (`routing-parity.test.ts`) instead of by the old byte-identity gate.
 */
export function runRoutingChain(
  nodes: Map<string, LayoutNode>,
  edges: LayoutEdge[],
  groupFrames: ContainerRect[],
  // Every capability is a *required* field: a pipeline that lacks one states
  // `undefined` at its call site (self-documenting, greppable), and adding a
  // capability produces a compile error at every caller until each pipeline
  // states its answer — the drift class this chain exists to close (TPL-219).
  opts: {
    /**
     * Boundary-frame rects of containers expanded in place (#1921/#1923),
     * keyed by expanded service id.
     */
    expandedFrames: Map<string, ContainerRect> | undefined;
    /**
     * The Group-by band stack, or null when ungrouped — gates trunk
     * aggregation (#1859 P2c-B, rejected for ungrouped canvases in #2364) and
     * `groupBackward` dashing. Taken as the stack rather than a boolean so
     * the meaning of "grouped" lives here, not at each call site.
     */
    groupBands: Map<string, GroupBand> | null;
    /**
     * Shape port frames + chrome keep-outs (#2420/#2422). When absent,
     * `distributePorts` runs port-less and no outline seating happens — the
     * multi-system path passes none today (#2515).
     */
    ports: PortResolver | undefined;
    /**
     * The drill-down frame that encloses every card (#3132). Its title strip
     * and bottom border bound the channels above the first row and below the
     * last, so their lanes stay inside it. `undefined` where no single frame
     * encloses the canvas.
     */
    enclosure: Rect | undefined;
    /**
     * The ghost band (#2823, #3881): its frames are obstacles with the
     * per-endpoint exemption, like a group frame, and every other frame's
     * title is an obstacle to the band's edges. Kept out of `groupFrames`,
     * which also decides gutters, lanes and trunks, where a band frame must
     * not count as a group. Required so every pipeline states it (`NO_BAND`
     * where there is no band).
     */
    band: BandRouting;
  },
): void {
  const { expandedFrames, ports } = opts;
  const limits = channelLimitsOf(opts.enclosure);
  const grouped = opts.groupBands !== null;
  // Index the canvas's obstacles once for the whole chain (#2790).
  //
  // Every pass below asks the same question, "does this candidate cross a card
  // that is not one of my endpoints, or a frame that encloses neither?", and
  // used to answer it by rebuilding that set as an array per edge and walking
  // it per segment. Nodes and frames do not move while the chain runs, so one
  // index serves all five passes, including the frame-membership map the
  // per-endpoint exemption is keyed on; `layout()` calls the chain again for
  // each placement it tries, and each of those builds its own index.
  //
  // Built from the whole canvas, never from the subset a particular candidate
  // would touch: the obstacle set an edge is tested against must not depend on
  // which route shape is being tried (TPL-1954).
  // The canvas's own edges first, exactly as on a canvas without a ghost band
  // (#3881): the band's edges are routed afterwards, around what these hold.
  const canvas = edges.filter((e) => e.band !== true);
  const obstacleIndex = ObstacleIndex.build([...nodes.values()], groupFrames, expandedFrames);
  const obstaclesFor = (edge: LayoutEdge): ObstacleQuery =>
    obstacleIndex.forEdge(edge.from, edge.to);
  // Distribute ports across each node side that hosts ≥ 2 edges, so labels
  // separate horizontally / vertically instead of stacking, and put every
  // port on the shape's drawn outline rather than its bounding box (#2422).
  // Must run before channel routing so the orthogonal pass uses the new
  // ports. See ADR-968 and Issue #996.
  distributePorts(nodes, canvas, ports);
  // Candidate 1: interior channel-L. Frames become obstacles (per-endpoint
  // exemption) so the near route cannot be bent through a frame it is not in.
  routeOrthogonalEdges(nodes, canvas, obstaclesFor);
  // Candidate 2: side gutter, then mixed channel, for whatever is still
  // blocked. `groupBackward` dashing stays band-gated — "against the flow" is
  // only defined where there is a band stack.
  routeGroupedEdges(nodes, canvas, groupFrames, obstacleIndex, expandedFrames, grouped, limits);
  // Merge edges sharing an infra/external target onto one trunk lane per
  // target so distinct targets' spines no longer overlap (#1859 P2c-B).
  // Grouped only: trunk lanes live in the right gutter, so on an ungrouped
  // canvas they pull fan-in edges back out to the canvas edge and undo the
  // interior corridors (#2365) those edges would otherwise take. Measured and
  // rejected in #2364.
  if (grouped) {
    aggregateGroupTrunks(nodes, canvas, groupFrames, obstacleIndex, expandedFrames, limits);
    // The mirror (#2885): edges leaving one source share one spine that sheds a
    // branch at each target's row. After the fan-in pass, which claims a shared
    // target first; grouped only, for the same reason.
    aggregateGroupSourceTrunks(nodes, canvas, groupFrames, obstacleIndex, expandedFrames, limits);
  }
  // Give the remaining non-trunked gutter corridors distinct lanes so two
  // single-incoming edges no longer share a collinear vertical segment
  // (#1927), except that corridors sharing an end take one lane as a bundle
  // (#2958): only the lane x changes, so unlike the trunk passes above this
  // runs on ungrouped canvases too. Then fan out the anchors of edges leaving
  // *or entering* one node/frame on the same side. Both are waypoint-driven,
  // so every route shape the chain can produce takes part in the overlap
  // passes (TPL-1954) in both modes.
  distributeGutterLanes(nodes, canvas, groupFrames, limits);
  fanOutGutterPorts(nodes, canvas, obstacleIndex, expandedFrames, ports);
  // Stagger the horizontal runs that share an inter-row channel across
  // distinct lanes at a fixed pitch (#2608). Keyed on the channel rather than
  // on the route shape, so every route's runs take part (TPL-1954); the room
  // the lanes need is reserved by `layout()`'s second placement pass. Frames
  // bound a channel the same way cards do, so a lane never lands in the
  // padding of a frame the edge is not in.
  distributeChannelLanes(nodes, canvas, groupFrames.flatMap(framePieces), limits);
  // Seat every endpoint on the shape's drawn outline, now that the chain has
  // settled which route each edge takes (#2422). The candidate passes
  // re-anchor what they reroute, so this is where the guarantee is finally
  // made — moving inward always, and along the side only when the polyline
  // stays clear.
  if (ports) {
    // The same obstacle set the chain checks against: every card but the two
    // this edge terminates on, plus the frames it does not belong to, which is
    // exactly what the shared index answers.
    seatPortsOnOutline(nodes, canvas, ports, obstaclesFor);
    clearBulges(nodes, canvas, ports, obstaclesFor);
  }
  routeBandEdges(nodes, edges, groupFrames, opts, limits, grouped);
}

/**
 * Draws the loops of a canvas (#4098), after everything else on it is placed and
 * routed. Shared by both pipelines (TPL-219).
 *
 * Returns the boxes of the labels on a canvas with a loop, for the canvas to be
 * sized by: a loop's label is centred on a corner of its card, so beside the
 * outermost card a long one would be cut off.
 */
export function drawLoops(
  nodes: Map<string, LayoutNode>,
  edges: LayoutEdge[],
  containers: ContainerRect[],
  options: LayoutOptions,
  expandedFrames?: ReadonlyMap<string, ContainerRect>,
): Rect[] {
  if (!edges.some(isSelfLoop)) return [];
  routeCanvasLoops(nodes, edges, containers, portResolver(options), expandedFrames);
  return finalLabelBoxes(nodes, edges, containers, options);
}

/**
 * The constituent domain edges the edge detail panel lists for `edge`, or
 * nothing. Only a line that stands for domain edges lists them: a derived
 * service edge (`implicit`) or an aggregate (`N domain edges`), the edges whose
 * compare identity leaves the label out (`edgeDiffKey`). An authored domain
 * edge between two expanded services is itself, not a stand-in. One row is not
 * listed either: a single passthrough's row repeats the line. In a compare, a
 * single passthrough whose domain edge changed has two rows, the old one and
 * the new one, and they are listed (#4179).
 */
export function listedDomainEdges(
  details: ReadonlyMap<string, DomainEdgeDetail[]> | undefined,
  edge: Pick<CardEdge, "from" | "to" | "kind" | "writtenTo" | "tags" | "syntheticLabel">,
): DomainEdgeDetail[] | undefined {
  if (edge.writtenTo !== undefined) return undefined;
  if (!edge.syntheticLabel && edge.tags?.includes("implicit") !== true) return undefined;
  const rows = details?.get(edgeKindKey(edge));
  return rows !== undefined && rows.length > 1 ? rows : undefined;
}
