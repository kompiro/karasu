/**
 * The band phase of the routing chain (#3881), split out of `layout-edges.ts`:
 * `runRoutingChain` routes the canvas's own edges, then hands the ghost band's
 * edges to {@link routeBandEdges}.
 */
import type { LayoutNode, LayoutEdge, ContainerRect, LayoutOptions, Rect } from "./layout-types.js";
import { applyMutualPairs } from "./mutual-pair.js";
import { routeOrthogonalEdges } from "./edge-routing-channels.js";
import { routeGroupedEdges, fanOutGutterPorts } from "./edge-routing-groups.js";
import { distributeGutterLanes } from "./edge-routing-gutter-lanes.js";
import { framePieces } from "./frame-geometry.js";
import { ObstacleIndex, type ObstacleQuery } from "./obstacle-index.js";
import { GHOST_MARGIN } from "./layout-constants.js";
import { distributePorts } from "./edge-routing-ports.js";
import { distributeChannelLanes, LANE_PITCH, type ChannelLimits } from "./edge-routing-lanes.js";
import {
  BBOX_PORT_FRAME,
  outlinePoint,
  seatPortsOnOutline,
  type PortResolver,
} from "./port-frame.js";
import { clearHeldPorts, type SeatPort } from "./band-ports.js";
import { clearBulges, bundleCanvasEdges, runsBehindBulge } from "./port-bulge.js";
import { routeCanvasLoops } from "./self-loop.js";
import {
  BAND_PHASE,
  dropRoutesOnHeld,
  growAroundBandRoutes,
  isPeripheralEdge,
  keepBesideClear,
  liftOffBorders,
  sharesStretch,
  stepOffBoxes,
  bandRoutingOf,
  type BandRouting,
} from "./band-routing.js";

/**
 * The cards of a side of the band that stacks them in two rows or more, as frames
 * the gutters run beyond (#4541). A gutter beside the focus frame meets the row
 * nearest to it for every card of a row further out.
 */
function farBandCards(nodes: ReadonlyMap<string, LayoutNode>): ContainerRect[] {
  const cards = [...nodes.values()].filter((n) => n.ghostBand !== undefined);
  return (["above", "below"] as const).flatMap((side) => {
    const own = cards.filter((n) => n.ghostBand === side);
    const stacked = own.some((a) => own.some((b) => a.y + a.height <= b.y));
    return stacked ? own.map((n) => ({ ...rectOf(n), id: n.id, label: "", ghost: false })) : [];
  });
}

const rectOf = ({ x, y, width, height }: Rect): Rect => ({ x, y, width, height });

/**
 * The second run of the chain (#3881): the ghost band's edges only, each pass
 * given the canvas's routed edges as fixed occupants (`BAND_PHASE`). The
 * band's frames join the obstacles here, with the per-endpoint exemption, so a
 * band edge does not cross a frame neither of its endpoints is in. Trunk
 * aggregation is left out: whether the band's lines share a spine is the hub
 * density question of #3804.
 */
export function routeBandEdges(
  nodes: Map<string, LayoutNode>,
  edges: LayoutEdge[],
  groupFrames: ContainerRect[],
  opts: {
    expandedFrames: Map<string, ContainerRect> | undefined;
    ports: PortResolver | undefined;
    band: BandRouting;
  },
  limits: ChannelLimits,
  grouped: boolean,
): void {
  const band = edges.filter((e) => BAND_PHASE.routes(e));
  if (band.length === 0) return;
  const { expandedFrames, ports } = opts;
  const occupants = edges.filter((e) => !isPeripheralEdge(e));
  const held = occupants.filter((e) => !BAND_PHASE.routes(e));
  // A frame title is a frame no node is in, so no band edge is exempt from it.
  const titles = opts.band.titles.map((r, i) => ({
    id: `title#${i}`,
    label: "",
    ghost: false,
    ...r,
  }));
  const obstacleIndex = ObstacleIndex.build(
    [...nodes.values()],
    [...groupFrames, ...opts.band.frames, ...titles],
    expandedFrames,
  );
  // A band edge leaves the focus frame, so its gutters run outside it and the
  // band: those frames are the content edge they are measured from.
  const outside: ContainerRect[] = [
    ...groupFrames,
    ...opts.band.frames,
    ...opts.band.inner,
    ...farBandCards(nodes),
  ];
  const obstaclesFor = (edge: LayoutEdge): ObstacleQuery =>
    obstacleIndex.forEdge(edge.from, edge.to);
  distributePorts(nodes, band, ports);
  const seat: SeatPort = (n, side, at) => {
    const horizontal = side === "top" || side === "bottom";
    const t = horizontal ? (at - n.x) / n.width : (at - n.y) / n.height;
    return outlinePoint(n, side, t, ports?.(n)?.frame);
  };
  clearHeldPorts(nodes, band, held, undefined, seat);
  routeOrthogonalEdges(nodes, band, obstaclesFor);
  dropRoutesOnHeld(band, held);
  routeGroupedEdges(
    nodes,
    occupants,
    outside,
    obstacleIndex,
    expandedFrames,
    grouped,
    limits,
    BAND_PHASE,
  );
  distributeGutterLanes(nodes, occupants, outside, limits, BAND_PHASE);
  fanOutGutterPorts(nodes, band, obstacleIndex, expandedFrames, ports);
  // A band frame bounds the channels next to it, as a card row does, and so does
  // the top and bottom border of each frame the band edges leave: a lane on a
  // border would read as the border.
  const borders = opts.band.inner.flatMap((c) => [
    { x: c.x, y: c.y - 1, width: c.width, height: 2 },
    { x: c.x, y: c.y + c.height - 1, width: c.width, height: 2 },
  ]);
  const channelFrames = [
    ...[...groupFrames, ...opts.band.frames].flatMap(framePieces),
    ...borders,
    ...opts.band.titles,
  ];
  distributeChannelLanes(nodes, occupants, channelFrames, limits, BAND_PHASE);
  if (ports) {
    seatPortsOnOutline(nodes, band, ports, obstaclesFor);
    clearBulges(nodes, band, ports, obstaclesFor);
  }
  const pts = (e: LayoutEdge) => [e.fromPoint, ...(e.waypoints ?? []), e.toPoint];
  const sound = (e: LayoutEdge) =>
    obstaclesFor(e).polylineClear(pts(e)) &&
    !sharesStretch(e, occupants) &&
    !runsBehindBulge(e, nodes, ports);
  clearHeldPorts(nodes, band, held, sound, seat);
  liftOffBorders(band, [...opts.band.inner, ...opts.band.frames], LANE_PITCH, sound, occupants);
  // The labels the canvas draws stay readable (#3889): a band run through one
  // steps a lane or more aside.
  stepOffBoxes(
    band,
    opts.band.labels(
      edges.filter((e) => e.band !== true),
      ports,
    ),
    [...opts.band.inner, ...opts.band.frames],
    LANE_PITCH,
    sound,
    nodes,
    occupants,
    (node, at) => {
      const frame = ports?.(node);
      if (!frame) return true;
      if (frame.frame !== BBOX_PORT_FRAME) return false;
      return !frame.keepOuts.some(
        (r) => at.x >= r.x && at.x <= r.x + r.width && at.y >= r.y && at.y <= r.y + r.height,
      );
    },
  );
  // A route that went round the band stays inside the frame that holds it.
  const before = opts.band.outer && { ...opts.band.outer };
  growAroundBandRoutes(opts.band.outer, band, GHOST_MARGIN);
  if (before) keepBesideClear(before, opts.band, nodes, edges);
}

const copyEdges = (edges: readonly LayoutEdge[]): LayoutEdge[] =>
  edges.map((e) => ({ ...e, waypoints: e.waypoints && [...e.waypoints] }));

/**
 * The boxes of the labels on a canvas whose edges are all routed, measured on
 * copies split into their mutual pairs, as the renderer will draw them.
 */
export function finalLabelBoxes(
  nodes: Map<string, LayoutNode>,
  edges: readonly LayoutEdge[],
  containers: ContainerRect[],
  options: LayoutOptions,
): Rect[] {
  if (!options.canvasLabelBoxes) return [];
  const drawn = copyEdges(edges);
  const crossingMarks = applyMutualPairs(drawn, options);
  const result = { nodes, edges: drawn, containers, width: 0, height: 0, crossingMarks };
  return options.canvasLabelBoxes(result).map((box) => ({ ...box }));
}

/**
 * The boxes of the labels the canvas draws (#3889), for the band phase: the
 * canvas's routed edges are copied, marked as parallel bundles, their loops
 * routed (#4098) and their mutual pairs split as the canvas will draw them
 * (#1185, #3027), and the renderer's label pass is run on them. The band's lines
 * are not that pass's obstacles (#2360), so a canvas label stays where these
 * boxes put it, with three exceptions: a mutual pair's split also keeps clear of
 * the band's crossings, so a pair the band crosses may split, and label,
 * elsewhere; a loop goes to another corner when a band line takes its own; and
 * a band label an author positioned is an obstacle the canvas's labels go round.
 */
function canvasLabelsOf(
  nodes: Map<string, LayoutNode>,
  containers: ContainerRect[],
  options: LayoutOptions,
  expandedFrames: Map<string, ContainerRect> | undefined,
): BandRouting["labels"] {
  const boxesOf = options.canvasLabelBoxes;
  if (!boxesOf) return () => [];
  return (canvas, ports) => {
    const edges = copyEdges(canvas);
    bundleCanvasEdges(nodes, edges, ports, expandedFrames);
    routeCanvasLoops(nodes, edges, containers, ports, expandedFrames);
    const crossingMarks = applyMutualPairs(edges, options);
    return boxesOf({ nodes, edges, containers, width: 0, height: 0, crossingMarks });
  };
}

/** The band routing inputs of a single-system canvas, with its labels (#3889). */
export function bandRoutingFor(
  containers: ContainerRect[],
  nodes: Map<string, LayoutNode>,
  options: LayoutOptions,
  expandedFrames: Map<string, ContainerRect> | undefined,
): BandRouting {
  return bandRoutingOf(containers, canvasLabelsOf(nodes, containers, options, expandedFrames));
}
