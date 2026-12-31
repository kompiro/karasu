import type { DeployNode } from "../types/ast.js";
import type { LayoutResult, LayoutNode, ContainerRect, LayoutEdge } from "./layout-types.js";
import type { DeployContainer, DeployViewSlice } from "../view/deploy-view-extract.js";
import { sortByBarycenter, gridColumnCount } from "./layer-layout-logics.js";
import {
  CONTAINER_PADDING_BOTTOM,
  CONTAINER_PADDING_TOP,
  CONTAINER_PADDING_X,
  NODE_GAP,
  deployUnitDescription,
  layoutContainerUnits,
  measureDeployUnit,
} from "./deploy-unit-grid.js";
import { searchWidthBudget } from "./aspect-search.js";
import { NO_BAND, runRoutingChain } from "./layout-edges.js";
import { normalizeCoordinates } from "./layout-geometry.js";
import { routeCanvasLoops } from "./self-loop.js";
import { edgeOwnStyleKey } from "../view/edge-key.js";
const CONTAINER_GAP = 48;
const OUTER_PADDING = 40;
const ROW_GAP = 64; // vertical gap between layers (larger than CONTAINER_GAP to leave room for edges)
const MAX_LAYER_WIDTH = 1200; // wrap containers to a new sub-row when a layer exceeds this width
// English fallbacks for the synthetic container captions. Callers pass localized
// strings via `DeployBandLabels` (the app's EmptyStateLabels pass-through, per
// docs/spec/i18n.md); these apply only when no label is supplied (CLI/tests).
const UNCLASSIFIED_LABEL = "Unclassified";
const JOB_BAND_LABEL = "Scheduled jobs";

type Group = {
  id: string;
  label: string;
  units: DeployNode[];
  kindBand?: "job";
  /** `DeployContainer.nodeId`, handed through to `ContainerRect.realizedNodeId` (#2818). */
  realizedNodeId?: string;
  /** `DeployContainer.nodePath`, handed through the same way (#2935). */
  realizedNodePath?: readonly string[];
  describedBy?: readonly string[] | null;
};

/**
 * Assigns a layer number to each container using Longest Path Layering (BFS).
 * Containers with no incoming edges are placed at layer 0.
 * Back edges (cycles) are detected and skipped to prevent infinite loops.
 * Returns a map from container id to layer number.
 */
function assignLayers(
  containerIds: string[],
  edges: Array<{ from: string; to: string }>,
): Map<string, number> {
  const layer = new Map<string, number>();
  const inDegree = new Map<string, number>();
  const successors = new Map<string, string[]>();
  const containerSet = new Set(containerIds);

  for (const id of containerIds) {
    layer.set(id, 0);
    inDegree.set(id, 0);
    successors.set(id, []);
  }

  for (const edge of edges) {
    if (!containerSet.has(edge.from) || !containerSet.has(edge.to)) continue;
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
    successors.get(edge.from)!.push(edge.to);
  }

  // BFS from roots (in-degree = 0), updating layer to max(current, predecessor+1)
  const queue: string[] = [];
  for (const id of containerIds) {
    if ((inDegree.get(id) ?? 0) === 0) queue.push(id);
  }

  const processed = new Set<string>();
  while (queue.length > 0) {
    const node = queue.shift()!;
    if (processed.has(node)) continue;
    processed.add(node);

    for (const successor of successors.get(node) ?? []) {
      const newLayer = (layer.get(node) ?? 0) + 1;
      if (newLayer > (layer.get(successor) ?? 0)) {
        layer.set(successor, newLayer);
      }
      const deg = (inDegree.get(successor) ?? 1) - 1;
      inDegree.set(successor, deg);
      if (deg === 0) queue.push(successor);
    }
  }

  return layer;
}

/**
 * The containers each container has a line from, once each however many lines come from
 * one: a second line does not move the container it ends on (#4497).
 */
function predecessorsOf(
  containerIds: string[],
  edges: ReadonlyArray<{ from: string; to: string }>,
): Map<string, string[]> {
  const predecessors = new Map<string, Set<string>>(containerIds.map((id) => [id, new Set()]));
  for (const { from, to } of edges) {
    if (predecessors.has(from)) predecessors.get(to)?.add(from);
  }
  return new Map([...predecessors].map(([id, from]) => [id, [...from]]));
}

/**
 * Compute ghost edge connection points between two containers.
 * - Different layers (different Y): connect bottom-center → top-center (or top → bottom for reverse)
 * - Same layer (same Y): connect right/left edges at mid-height
 */
function ghostEdgePoints(
  from: ContainerRect,
  to: ContainerRect,
): { fromPoint: { x: number; y: number }; toPoint: { x: number; y: number } } {
  if (from.y < to.y) {
    return {
      fromPoint: { x: from.x + from.width / 2, y: from.y + from.height },
      toPoint: { x: to.x + to.width / 2, y: to.y },
    };
  } else if (from.y > to.y) {
    return {
      fromPoint: { x: from.x + from.width / 2, y: from.y },
      toPoint: { x: to.x + to.width / 2, y: to.y + to.height },
    };
  } else {
    if (from.x < to.x) {
      return {
        fromPoint: { x: from.x + from.width, y: from.y + from.height / 2 },
        toPoint: { x: to.x, y: to.y + to.height / 2 },
      };
    } else {
      return {
        fromPoint: { x: from.x, y: from.y + from.height / 2 },
        toPoint: { x: to.x + to.width, y: to.y + to.height / 2 },
      };
    }
  }
}

/**
 * Place an ordered list of containers as one horizontal block, wrapping into
 * grid sub-rows at the balanced-grid column cap or when `MAX_LAYER_WIDTH` would
 * be exceeded (whichever comes first). Mutates `containers` / `layoutNodes` /
 * `containerCenterX` in place and returns the block's bottom Y and right edge.
 *
 * `widthBound` reports whether the budget decided anything here. It is read in
 * two places, the unit grid inside each container and the wrap of the containers
 * themselves, so both have to report: `false` means a wider budget places this
 * block identically (#2792).
 *
 * Shared by both the DAG layers and the job band so the band grids identically
 * (one source of truth for the wrap rule; balanced-grid #1748 lives here too).
 * Callers sort `groups` beforehand (e.g. barycenter) — this only positions.
 */
function placeGroupBlock(
  groups: Group[],
  startX: number,
  startY: number,
  layoutNodes: Map<string, LayoutNode>,
  containers: ContainerRect[],
  containerCenterX: Map<string, number>,
  // Row-width budget for this block, chosen by the canvas-level search (#2593).
  // Required, not defaulted: a default would let a band added later fall back
  // to the fixed budget with nothing reporting it (TPL-219).
  widthBudget: number,
  // The unclassified row keys its nodes by the bare unit id (units there have no
  // `realizes`, so they appear once); classified/banded containers prefix with
  // the container id because a multi-`realizes` unit can appear in several.
  bareNodeKeys = false,
): { bottomY: number; maxRight: number; widthBound: boolean } {
  const columnCount = gridColumnCount(groups.length);
  let colInRow = 0;
  let currentX = startX;
  let subRowY = startY;
  let subRowMaxHeight = 0;
  let maxRight = startX;
  let widthBound = false;

  // The key a placement is stored under, below. Declared once so the grid is
  // sized on exactly what the placement loop will key (#2713): sizing counted
  // entries while `layoutNodes` coalesced them left a container holding a cell
  // for a unit that is never drawn. Two same-id units are a
  // `duplicate-node-in-deploy` error, but the mismatch belongs to whoever grids
  // and keys the same list, not to the producers upstream of it — closing it
  // here means the next producer of same-id units cannot reopen it (TPL-2552).
  const nodeKeyOf = (group: Group, unit: DeployNode): string =>
    bareNodeKeys ? unit.id : `${group.id}::${unit.id}`;

  for (const group of groups) {
    const griddedKeys = new Set<string>();
    const griddedUnits = group.units.filter((unit) => {
      const key = nodeKeyOf(group, unit);
      if (griddedKeys.has(key)) return false;
      griddedKeys.add(key);
      return true;
    });
    const grid = layoutContainerUnits(griddedUnits, group.label, widthBudget);
    const containerW = grid.width;
    const containerH = grid.height;
    if (grid.widthBound) widthBound = true;

    const reachedColumnCap = colInRow >= columnCount;
    const overflowsBudget = currentX + containerW > startX + widthBudget;
    if (currentX > startX && (reachedColumnCap || overflowsBudget)) {
      if (!reachedColumnCap) widthBound = true;
      subRowY += subRowMaxHeight + CONTAINER_GAP;
      currentX = startX;
      subRowMaxHeight = 0;
      colInRow = 0;
    }

    containers.push({
      id: group.id,
      label: group.label,
      x: currentX,
      y: subRowY,
      width: containerW,
      height: containerH,
      ghost: false,
      kindBand: group.kindBand,
      realizedNodeId: group.realizedNodeId,
      realizedNodePath: group.realizedNodePath,
      describedBy: group.describedBy,
    });

    let unitY = subRowY + CONTAINER_PADDING_TOP;
    for (const row of grid.rows) {
      let unitX = currentX + CONTAINER_PADDING_X;
      let rowHeight = 0;
      for (const unit of row) {
        const dims = measureDeployUnit(unit);
        // Key is "${containerId}::${unit.id}" so the same unit can appear in multiple
        // containers at different positions without overwriting its layout entry.
        const nodeKey = nodeKeyOf(group, unit);
        layoutNodes.set(nodeKey, {
          kind: unit.kind,
          id: unit.id,
          label: unit.label ?? unit.id,
          properties: {
            description: deployUnitDescription(unit),
            links: [],
          },
          descriptionSummary: undefined,
          linkCount: 0,
          hasChildren: false,
          hasDescription: !!deployUnitDescription(unit),
          x: unitX,
          y: unitY,
          width: dims.width,
          height: dims.height,
        });
        unitX += dims.width + NODE_GAP;
        rowHeight = Math.max(rowHeight, dims.height);
      }
      unitY += rowHeight + NODE_GAP;
    }

    containerCenterX.set(group.id, currentX + containerW / 2);
    subRowMaxHeight = Math.max(subRowMaxHeight, containerH);
    currentX += containerW + CONTAINER_GAP;
    colInRow += 1;
    maxRight = Math.max(maxRight, currentX - CONTAINER_GAP);
  }

  return { bottomY: subRowY + subRowMaxHeight, maxRight, widthBound };
}

/**
 * Layout a deploy diagram using a layered DAG layout (Longest Path Layering).
 *
 * Containers are grouped into layers based on service dependency edges (ghost edges).
 * Within each layer containers are arranged horizontally; layers are stacked vertically.
 * Containers within each layer are sorted by the barycenter heuristic to minimize edge crossings.
 * Job-only containers are pulled out of the DAG into a dedicated job band below it (#1738).
 * Unclassified units (no realizes) are placed in a separate row at the bottom.
 */
/** Localized captions for the synthetic deploy containers (#1738). */
interface DeployBandLabels {
  /** Caption for the job band wrapper. */
  jobBand?: string;
  /** Caption for the unclassified (no-`realizes`) container. */
  unclassified?: string;
}

function groupOfContainer(c: DeployContainer): Group {
  return {
    id: c.serviceId,
    label: c.serviceLabel,
    units: c.units,
    kindBand: c.kindBand,
    realizedNodeId: c.nodeId,
    realizedNodePath: c.nodePath,
    // Domains that share a frame have one bare id. It answers for the style while no
    // other node has it, which is what a set `nodeId` says.
    describedBy: c.describedBy ?? (c.nodeId === undefined ? null : undefined),
  };
}

/**
 * Lay the deploy canvas out for one candidate row-width budget. Pure — every
 * map and array it touches is built inside — so the search can call it once
 * per candidate and keep only the winning run (#2593).
 */
function layoutDeployForBudget(
  slice: DeployViewSlice,
  labels: DeployBandLabels | undefined,
  widthBudget: number,
): LayoutResult {
  const jobBandLabel = labels?.jobBand ?? JOB_BAND_LABEL;
  const unclassifiedLabel = labels?.unclassified ?? UNCLASSIFIED_LABEL;
  const layoutNodes = new Map<string, LayoutNode>();
  const containers: ContainerRect[] = [];

  const classifiedGroups = slice.containers.map(groupOfContainer);

  // Job-only containers leave the dependency DAG and cluster into a dedicated
  // job band below it (#1738). Their DAG position is accidental (the depth of
  // the domain they realize), so banding them turns scattered jobs into one
  // operational group. compute / mixed containers stay on the DAG.
  const dagGroups = classifiedGroups.filter((g) => g.kindBand !== "job");
  const jobBandGroups = classifiedGroups.filter((g) => g.kindBand === "job");

  const hasUnclassified = slice.unclassifiedUnits.length > 0;

  if (classifiedGroups.length === 0 && !hasUnclassified) {
    return { nodes: new Map(), edges: [], containers: [], width: 0, height: 0, widthBound: false };
  }

  // --- Layer assignment (DAG groups only) ---
  const classifiedIds = dagGroups.map((g) => g.id);
  const layerMap = assignLayers(classifiedIds, slice.ghostEdges);

  // Group containers by layer number
  const layerBuckets = new Map<number, Group[]>();
  for (const group of dagGroups) {
    const l = layerMap.get(group.id) ?? 0;
    if (!layerBuckets.has(l)) layerBuckets.set(l, []);
    layerBuckets.get(l)!.push(group);
  }

  const sortedLayerNums = [...layerBuckets.keys()].sort((a, b) => a - b);

  // Build predecessors map for barycenter heuristic:
  const predecessorsMap = predecessorsOf(classifiedIds, slice.ghostEdges);

  // Tracks the X-center of each placed container (used by barycenter sort for subsequent layers)
  const containerCenterX = new Map<string, number>();

  // --- Place containers layer by layer ---
  let currentY = OUTER_PADDING;
  let totalWidth = 0;
  let widthBound = false;

  for (let layerOrder = 0; layerOrder < sortedLayerNums.length; layerOrder++) {
    const layerIdx = sortedLayerNums[layerOrder];
    // Sort by barycenter for all layers after the first
    const layerGroups =
      layerOrder === 0
        ? layerBuckets.get(layerIdx)!
        : sortByBarycenter(layerBuckets.get(layerIdx)!, predecessorsMap, containerCenterX);

    const block = placeGroupBlock(
      layerGroups,
      OUTER_PADDING,
      currentY,
      layoutNodes,
      containers,
      containerCenterX,
      widthBudget,
    );
    if (block.widthBound) widthBound = true;
    totalWidth = Math.max(totalWidth, block.maxRight + OUTER_PADDING);
    currentY = block.bottomY + ROW_GAP;
  }

  // --- Job band: job-only containers, clustered below the DAG (#1738) ---
  // Pulled out of the dependency DAG and grouped under a labelled ghost wrapper
  // so scheduled jobs read as one operational group. The band reuses the same
  // placeGroupBlock wrapping as the DAG layers, so it grids identically. Ghost
  // wrapper containers render before non-ghost ones, so the wrapper sits behind
  // its member containers (z-order). Ghost edges to/from these containers route
  // across the band for free (the containers keep their real ids).
  if (jobBandGroups.length > 0) {
    const bandTop = currentY;
    // Indent content so the wrapper has left/right padding and its caption (at
    // the wrapper's top-left) does not collide with the first container label.
    const contentTop = bandTop + CONTAINER_PADDING_TOP;
    const block = placeGroupBlock(
      jobBandGroups,
      OUTER_PADDING + CONTAINER_PADDING_X,
      contentTop,
      layoutNodes,
      containers,
      containerCenterX,
      widthBudget,
    );

    if (block.widthBound) widthBound = true;

    const bandWidth = block.maxRight - OUTER_PADDING + CONTAINER_PADDING_X;
    const bandHeight = block.bottomY - bandTop + CONTAINER_PADDING_BOTTOM;
    containers.push({
      id: "__job_band__",
      label: jobBandLabel,
      x: OUTER_PADDING,
      y: bandTop,
      width: bandWidth,
      height: bandHeight,
      ghost: true,
      kindBand: "job",
    });

    totalWidth = Math.max(totalWidth, OUTER_PADDING + bandWidth + OUTER_PADDING);
    currentY = bandTop + bandHeight + ROW_GAP;
  }

  // --- Unclassified units: single container, bottom row ---
  // Reuses placeGroupBlock (one group = one container) with bare node keys, so
  // the container-push + unit-placement logic lives in one place.
  // gridColumnCount(1) is 1, so the single container never wraps; its units do
  // now flow through the unit grid, so this row's contents changed with #2593.
  if (hasUnclassified) {
    const block = placeGroupBlock(
      [{ id: "__unclassified__", label: unclassifiedLabel, units: slice.unclassifiedUnits }],
      OUTER_PADDING,
      currentY,
      layoutNodes,
      containers,
      containerCenterX,
      widthBudget,
      true, // bareNodeKeys: unclassified units key by bare id
    );
    if (block.widthBound) widthBound = true;
    totalWidth = Math.max(totalWidth, block.maxRight + OUTER_PADDING);
    currentY = block.bottomY + OUTER_PADDING;
  } else {
    // Replace last ROW_GAP with OUTER_PADDING
    currentY = currentY - ROW_GAP + OUTER_PADDING;
  }

  // --- Ghost edges ---
  const containerById = new Map(containers.map((c) => [c.id, c]));
  const layoutEdges: LayoutEdge[] = [];

  for (const edge of slice.ghostEdges) {
    const fromContainer = containerById.get(edge.from);
    const toContainer = containerById.get(edge.to);
    if (!fromContainer || !toContainer) continue;

    const points = ghostEdgePoints(fromContainer, toContainer);
    layoutEdges.push({
      from: edge.from,
      to: edge.to,
      label: edge.label,
      kind: edge.kind,
      ...(edge.modelEdge === undefined ? {} : { styleKey: edgeOwnStyleKey(edge.modelEdge) }),
      ...points,
      ...(edge.diffState === undefined ? {} : { diffState: edge.diffState }),
    });
  }

  routeDeployEdges(containers, layoutEdges);

  // A gutter route runs outside the containers, so the canvas has to reach
  // around it: fold any point left of the margin back in, then size the
  // canvas from the containers and the routed edges. A view whose edges all
  // stay inside keeps the exact dimensions it had (`totalWidth` / `currentY`
  // are the same maxima, computed the old way).
  normalizeCoordinates(containers, layoutNodes, layoutEdges);
  let width = totalWidth;
  let height = currentY;
  for (const c of containers) {
    width = Math.max(width, c.x + c.width + OUTER_PADDING);
    height = Math.max(height, c.y + c.height + OUTER_PADDING);
  }
  for (const e of layoutEdges) {
    for (const p of [e.fromPoint, e.toPoint, ...(e.waypoints ?? [])]) {
      width = Math.max(width, p.x + OUTER_PADDING);
      height = Math.max(height, p.y + OUTER_PADDING);
    }
  }

  return {
    nodes: layoutNodes,
    edges: layoutEdges,
    containers,
    width,
    height,
    widthBound,
    // The Map key (`<container>::<unit>`) is the card's identity here: one unit
    // realized by two containers is two cards, and `data-node-id` must tell
    // them apart (#735 / #1666). Logical views leave this unset (#2917).
    nodeIdentity: "key",
  };
}

/**
 * Route the container edges through the shared routing chain (#2609).
 *
 * Until now the deploy view never ran the chain: each edge went straight from
 * the centre of one container side to the centre of another, so every edge
 * into a container landed on one point (12 of dify's 16 deploy edges ended at
 * exactly the same coordinate) and an edge pierced whatever container lay
 * between its endpoints. The system view has had ports, channels and gutters
 * since ADR-968; this is the `runRoutingChain` parity gap of TPL-219.
 *
 * The routable boxes are the containers themselves. Each non-ghost container
 * becomes a node-shaped box, so every pass sees the same obstacle set the
 * system view sees — all boxes but the two the edge terminates on. Units sit
 * inside their container's box and add nothing; the job band wrapper encloses
 * real containers and is not an obstacle. No port resolver: a container is a
 * plain rectangle, so its bounding box is its outline.
 *
 * Deploy edges render in the muted ghost group, and the chain skips ghost
 * edges, so the flag goes on *after* routing. Here `ghost` is a style, not a
 * routing gate — the explicit opt-in #2609 asked for.
 */
function routeDeployEdges(containers: ContainerRect[], edges: LayoutEdge[]): void {
  const boxes = new Map<string, LayoutNode>();
  for (const c of containers) {
    if (c.ghost) continue;
    boxes.set(c.id, {
      kind: "service",
      id: c.id,
      label: c.label,
      properties: { description: undefined, links: [] },
      descriptionSummary: undefined,
      linkCount: 0,
      hasChildren: true,
      hasDescription: false,
      x: c.x,
      y: c.y,
      width: c.width,
      height: c.height,
    });
  }
  runRoutingChain(boxes, edges, [], {
    // No in-place expansion on the deploy view.
    expandedFrames: undefined,
    // No band stack: no trunks or backward dashing, as on an ungrouped canvas.
    groupBands: null,
    // Containers are rectangles; the bounding box is the outline.
    ports: undefined,
    // The containers are the cards here; no frame encloses them all.
    enclosure: undefined,
    band: NO_BAND,
  });
  // An edge from a container to itself is a loop, as on a card of the system view: a
  // straight line would run across the frame, and a second one on top of it (#4497).
  const bands = containers.filter((c) => c.ghost);
  routeCanvasLoops(boxes, edges, bands, undefined, undefined);
  for (const e of edges) e.ghost = true;
}

/**
 * Lay out the deploy diagram, choosing the row-width budget whose canvas holds
 * the least empty space (Issue #2593).
 *
 * Deploy containers are wide, so the fixed `MAX_LAYER_WIDTH` fits only two per
 * row on a real compose file; every further container grows the canvas
 * downward and the diagram ends up a ribbon several screens tall. The search
 * re-runs the whole layout over the candidate budgets and keeps the smallest
 * canvas that stays inside the aspect band — the same objective `layout()`
 * uses, since both call `searchWidthBudget`. The floor candidate is today's
 * constant, so a deploy view that already fits is untouched.
 */
export function layoutDeploy(slice: DeployViewSlice, labels?: DeployBandLabels): LayoutResult {
  const found = searchWidthBudget(
    (budget) => layoutDeployForBudget(slice, labels, budget),
    (result) => ({
      width: result.width,
      height: result.height,
      // The budget reaches this placement through two wraps (see
      // `placeGroupBlock`), and `widthBound` covers both (#2792).
      exhausted: result.widthBound === false,
    }),
    { floor: MAX_LAYER_WIDTH },
  );
  // Report which candidate won rather than accepting one as input: ADR-2521
  // rejected canvas-dimension flags on the shared helpers, and a caller that
  // could pin the budget would be exactly that. Tests assert the floor keeps
  // an already-landscape canvas by reading this back.
  found.result.widthBudget = found.budget;
  return found.result;
}
