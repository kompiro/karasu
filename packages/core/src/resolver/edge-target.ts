import type { KrsEdge, KrsFile, KrsNode, NodeIdPath } from "../types/ast.js";
import type { DeclaredNodePath } from "../parser/reference-validation.js";
import {
  buildEdgeEndpointIndex,
  drawsEdgeTarget,
  edgeEndpointRef,
  resolveEdgeEndpoint,
  type EdgeEndpointIndex,
  type EdgeEndpointResolution,
} from "./edge-endpoint.js";

/**
 * Which node an edge ends on, decided once where a model is built (#3655).
 *
 * `A -> B` and `A -> Shop.B` are one edge, and a lone `"b.c"` is an id or a path
 * depending on what the model declares. A view, a diagnostic or an export that
 * works that out from the text again sooner or later misses one spelling, so all
 * of them read {@link KrsEdge.target}, which {@link settleEdgeTargets} writes.
 */

/** The readings of a target, in the order they are tried: a quoted `"b.c"` is one id first. */
export function targetReadings(edge: Pick<KrsEdge, "to" | "toPath">): NodeIdPath[] {
  if (edge.toPath !== undefined) return [edge.toPath];
  return edge.to.includes(".") ? [[edge.to], edgeEndpointRef(edge.to)] : [[edge.to]];
}

/** What the target of one edge names, at the block that declares the edge. */
export interface EdgeTargetReading {
  /** The reading that was taken, with every node it matches. */
  resolution: EdgeEndpointResolution;
  /** The full path of the node a view draws the edge to; absent when none does. */
  target?: NodeIdPath;
  /** Whether the spec lets an edge of this block reach the target ({@link drawsEdgeTarget}). */
  inReach: boolean;
}

export function readEdgeTarget(
  index: EdgeEndpointIndex,
  container: KrsNode,
  edge: Pick<KrsEdge, "from" | "to" | "toPath">,
): EdgeTargetReading {
  const peers = index.peers(container);
  const isOwn = index.childIds(container).has(edge.from);
  const readings = targetReadings(edge).map((ref) => resolveEdgeEndpoint(index, container, ref));
  for (const resolution of readings) {
    const spelled = { from: edge.from, to: edge.to, toPath: resolution.ref };
    const draws = (m: DeclaredNodePath) => drawsEdgeTarget(index, container, spelled, m);
    // An edge between two children of the block itself is drawn in its own view,
    // although the rule keeps the end out of reach (#4050).
    const inside = isOwn
      ? resolution.matches.find((m) => childOf(m.path, index.pathOf(container)) !== undefined)
      : undefined;
    // So the sibling comes before a peer of the block that shares its id.
    if (inside && edge.from !== container.id) {
      return { resolution, target: inside.path, inReach: resolution.matches.some(draws) };
    }
    // A peer comes first; between domains of two other services the last one wins (#4053).
    const reached =
      resolution.matches.find((m) => peers.has(index.keyOf(m.path)) && draws(m)) ??
      (container.kind === "domain"
        ? resolution.matches.filter(draws).at(-1)
        : resolution.matches.find(draws));
    if (reached) return { resolution, target: reached.path, inReach: true };
    if (inside) return { resolution, target: inside.path, inReach: false };
  }
  const resolution = readings.find((r) => r.matches.length > 0) ?? readings[0];
  return { resolution, inReach: false };
}

/**
 * Writes {@link KrsEdge.target} on every edge of `file`, clearing a stale one: a
 * file's own parse settles its edges against that file alone, and the
 * ImportResolver again against the merged model, as it does for `cyclic` (#2791).
 */
export function settleEdgeTargets(file: KrsFile): void {
  const index = buildEdgeEndpointIndex(file);
  const walk = (node: KrsNode): void => {
    for (const edge of node.edges) {
      const { target } = readEdgeTarget(index, node, edge);
      if (target) edge.target = target;
      else delete edge.target;
    }
    node.children.forEach(walk);
  };
  [
    ...file.systems,
    ...file.services,
    ...file.domains,
    ...file.clients,
    ...file.databases,
    ...file.queues,
    ...file.storages,
  ].forEach(walk);
}

/** Whether `path` leads from `node` down to a node it holds. */
export function holdsPath(node: KrsNode, path: NodeIdPath): boolean {
  if (path.length === 0) return true;
  return node.children.some((c) => c.id === path[0] && holdsPath(c, path.slice(1)));
}

/** The id at the end of `path` when it is a child of the block at `containerPath`. */
function childOf(path: NodeIdPath, containerPath: NodeIdPath): string | undefined {
  const isChild =
    path.length === containerPath.length + 1 && containerPath.every((s, i) => s === path[i]);
  return isChild ? path[path.length - 1] : undefined;
}

/** The child of the block at `containerPath` that `edge` ends on, if it ends on one. */
export function childEnd(edge: KrsEdge, containerPath: NodeIdPath): string | undefined {
  return edge.target && childOf(edge.target, containerPath);
}
