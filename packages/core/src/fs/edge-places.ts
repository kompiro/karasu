import type { KrsEdge, KrsFile, KrsNode } from "../types/ast.js";

/** Carries what the resolver records of a block over to a copy of it. */
export type OnCopy = (copy: KrsNode, source: KrsNode) => void;

/**
 * Gives each place of a definition its own edges, before their targets are
 * settled (#4106).
 *
 * An import can put one definition into several systems. The places then share
 * its blocks, or at least its edge objects, and {@link KrsEdge.target} is written
 * on the edge: a shared edge would end where the last place read it, and the
 * view of every other place would find no end for it, and report nothing.
 *
 * The first place keeps the objects. Each later place gets a copy of every edge
 * it reaches again and of the blocks that lead to it; a block without an edge
 * below it stays shared. Nothing is written into a block: it may still be
 * another file's (TPL-3847). Run after everything that looks a block up by the
 * object (`NodeArrival.declarationKey`, `gatherDeclared`).
 */
export function giveEachPlaceItsEdges(file: KrsFile, onCopy: OnCopy): void {
  const seenNodes = new WeakSet<KrsNode>();
  const seenEdges = new WeakSet<KrsEdge>();
  const edgesBelow = new WeakMap<KrsNode, boolean>();
  const holdsEdges = (node: KrsNode): boolean => {
    let holds = edgesBelow.get(node);
    if (holds === undefined) {
      holds = node.edges.length > 0 || node.children.some(holdsEdges);
      edgesBelow.set(node, holds);
    }
    return holds;
  };
  const ownEdge = (edge: KrsEdge): KrsEdge => {
    if (seenEdges.has(edge)) return { ...edge };
    seenEdges.add(edge);
    return edge;
  };
  const place = <N extends KrsNode>(node: N): N => {
    if (seenNodes.has(node) && !holdsEdges(node)) return node;
    seenNodes.add(node);
    const edges = node.edges.map(ownEdge);
    const children = node.children.map(place);
    const kept = sameItems(edges, node.edges) && sameItems(children, node.children);
    if (kept) return node;
    const copy = { ...node, edges, children };
    onCopy(copy, node);
    return copy;
  };
  const placeAll = <N extends KrsNode>(roots: N[]): N[] => {
    const placed = roots.map(place);
    return sameItems(placed, roots) ? roots : placed;
  };
  file.systems = placeAll(file.systems);
  file.services = placeAll(file.services);
  file.domains = placeAll(file.domains);
  file.clients = placeAll(file.clients);
  file.databases = placeAll(file.databases);
  file.queues = placeAll(file.queues);
  file.storages = placeAll(file.storages);
}

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.every((item, i) => item === b[i]);
}
