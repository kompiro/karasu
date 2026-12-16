import type { KrsEdge, KrsFile, KrsNode, NodeIdPath } from "../types/ast.js";
import {
  buildEdgeEndpointIndex,
  drawsEdgeTarget,
  edgeEndpointRef,
  isChildPath,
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
  /** The full path of the node a view draws the edge to ({@link drawsEdgeTarget}); absent when none does. */
  target?: NodeIdPath;
}

export function readEdgeTarget(
  index: EdgeEndpointIndex,
  container: KrsNode,
  edge: Pick<KrsEdge, "from" | "to" | "toPath">,
): EdgeTargetReading {
  const peers = index.peers(container);
  const isOwn = index.drawnChildIds(container).has(edge.from);
  const readings = targetReadings(edge).map((ref) => resolveEdgeEndpoint(index, container, ref));
  for (const resolution of readings) {
    const spelled = { from: edge.from, to: edge.to, toPath: resolution.ref };
    const drawn = resolution.matches.filter((m) => drawsEdgeTarget(index, container, spelled, m));
    if (drawn.length === 0) continue;
    const child = isOwn
      ? drawn.find((m) => isChildPath(m.path, index.pathOf(container)))
      : undefined;
    // An edge from a child ends on the child beside it, before a peer of the
    // block that shares its id.
    if (child && edge.from !== container.id) return { resolution, target: child.path };
    // A peer comes first; between domains of two other services the last one wins (#4053).
    const beyond = drawn.filter((m) => m !== child);
    const target =
      drawn.find((m) => peers.has(index.keyOf(m.path))) ??
      (container.kind === "domain" ? beyond.at(-1) : beyond[0]) ??
      drawn[0];
    return { resolution, target: target.path };
  }
  const resolution = readings.find((r) => r.matches.length > 0) ?? readings[0];
  return { resolution };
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

/** The child of the block at `containerPath` that `edge` ends on, if it ends on one. */
export function childEnd(edge: KrsEdge, containerPath: NodeIdPath): string | undefined {
  const { target } = edge;
  return target && isChildPath(target, containerPath) ? target[target.length - 1] : undefined;
}
