import { nodePathIdentityKey } from "../parser/node-path.js";
import { markCyclicEdges } from "../parser/cyclic-dependencies.js";
import { holdsPath, settleEdgeTargets, targetReadings } from "../resolver/edge-target.js";
import type { KrsEdge, KrsFile, KrsNode, NodeIdPath } from "../types/ast.js";
import { giveEachPlaceItsEdges, type OnCopy } from "./edge-places.js";

/**
 * Whether two edges are the same edge for the cross-file union.
 *
 * The identity is the one `docs/spec/syntax.md` § multi-file import semantics
 * states — "Exact duplicates (same `from`, `to`, kind, label) are
 * deduplicated; otherwise both are kept". `kind` is load-bearing: dropping it
 * fuses `a -> b` and `a --> b` into whichever entry merged first, which is the
 * sync/async distinction disappearing rather than a duplicate being removed.
 * `to` is compared by its segments: the path `S.B` and the quoted id `"S.B"`
 * join to one string and can name two nodes (#3655).
 *
 * Every edge merge goes through here (#2780). The system reopen, the infra
 * body union and the named-import merge each once spelled the comparison
 * inline, and they had drifted to three different identities — the shape
 * TPL-1385 warns about, where a merge enumerating fields disagrees with the
 * spec once a field is left out.
 */
export function isSameEdge(a: KrsEdge, b: KrsEdge): boolean {
  // A merge compares every pair, so the fields most pairs differ in come first.
  return (
    a.from === b.from &&
    a.to === b.to &&
    a.kind === b.kind &&
    a.label === b.label &&
    nodePathIdentityKey(a.toPath ?? [a.to]) === nodePathIdentityKey(b.toPath ?? [b.to])
  );
}

/**
 * Whether an edge of `system` starts or ends at its child `id`. A whole path that
 * goes through the child ends there too, as the system's view draws it (#3655).
 */
export function touchesChild(edge: KrsEdge, system: KrsNode, id: string): boolean {
  if (edge.from === id) return true;
  if (edge.toPath === undefined) return edge.to === id;
  return edge.toPath[0] === system.id && edge.toPath[1] === id;
}

/**
 * Whether a named import of the child `id` brings this edge of `system`, the
 * model it was declared in. The end is the node the edge was settled on. An edge
 * no view draws there comes when one of its readings starts at the child, so the
 * importing file reports it instead of losing it (#3655).
 */
export function comesWithChild(
  edge: KrsEdge,
  system: KrsNode,
  id: string,
  isExternal: (child: KrsNode) => boolean,
): boolean {
  const startsAtChild = (path: NodeIdPath) => path[0] === system.id && path[1] === id;
  if (touchesChild(edge, system, id)) return true;
  if (edge.target) return startsAtChild(edge.target);
  // A service tagged `[external]` stands for another system, so a path through it
  // names that system's node, unless the service holds the rest of the path itself.
  const child = system.children.find((c) => c.id === id);
  const runsThroughChild = ([first, ...rest]: NodeIdPath) =>
    first === id && !(child && isExternal(child) && !holdsPath(child, rest));
  return targetReadings(edge).some((ref) => runsThroughChild(ref) || startsAtChild(ref));
}

/**
 * Re-derives what the per-file parse wrote on the edges. The merged edges are the
 * per-file edge objects, so each pass clears what it finds before it writes and
 * leaves no stale per-file verdict (#2791). A definition in several places gets
 * edges of its own in each first, or one place's target would serve them all (#4106).
 */
export function settleMergedEdges(file: KrsFile, onCopy: OnCopy): void {
  giveEachPlaceItsEdges(file, onCopy);
  settleEdgeTargets(file);
  dropRespelledEdges(file);
  markCyclicEdges(file);
}

/**
 * Drops an edge another file brought to a block that holds it in a different
 * spelling: `A -> B` and `A -> S.B` are one edge, and only the merged model
 * knows it. The rest of {@link isSameEdge} is compared as it is there, and the
 * block's own lines stay as written, however alike. Runs on settled edges.
 */
function dropRespelledEdges(file: KrsFile): void {
  const walk = (node: KrsNode): void => {
    const seen = new Set<string>();
    const kept = node.edges.filter((edge) => {
      if (!edge.target) return true;
      const key = JSON.stringify([edge.from, edge.target, edge.kind, edge.label ?? null]);
      const repeats = seen.has(key);
      seen.add(key);
      return !repeats || edge.loc.file === node.loc.file;
    });
    // A new list: the model of an imported file may hold the old one (TPL-3847).
    if (kept.length < node.edges.length) node.edges = kept;
    node.children.forEach(walk);
  };
  for (const roots of topLevelHomes(file).values()) roots.forEach(walk);
}

/** Appends a resolved style path unless the merged model already holds it. */
export function addStyleImport(mergedFile: KrsFile, styleImport: string): void {
  if (!mergedFile.styleImports.includes(styleImport)) mergedFile.styleImports.push(styleImport);
}

/**
 * The top-level list each root kind lives in. One enumeration, read by the
 * chain walk (which roots are candidates) and by materialization (where a
 * root lands), so a future top-level kind cannot reach one and miss the
 * other (TPL-1720).
 */
export function topLevelHomes(file: KrsFile): Map<string, KrsNode[]> {
  return new Map<string, KrsNode[]>([
    ["system", file.systems as KrsNode[]],
    ["service", file.services as KrsNode[]],
    ["client", file.clients as KrsNode[]],
    ["domain", file.domains as KrsNode[]],
    ["database", file.databases as KrsNode[]],
    ["queue", file.queues as KrsNode[]],
    ["storage", file.storages as KrsNode[]],
  ]);
}

/**
 * Whether `incoming` can have something to put into the lists of `held`, whose
 * body is the same or which has the only one. Copies of one definition share its
 * lists until something is added to them, and comparing those says nothing.
 */
export function bringsLists(held: KrsNode, incoming: KrsNode): boolean {
  return (
    (incoming.children.length > 0 && incoming.children !== held.children) ||
    (incoming.edges.length > 0 && incoming.edges !== held.edges) ||
    ((incoming.boundaries?.length ?? 0) > 0 && incoming.boundaries !== held.boundaries)
  );
}

/** An annotation's parameters say nothing without it, so the two move together. */
export function takeAnnotations(target: KrsNode, source: KrsNode): void {
  target.annotations = source.annotations;
  target.annotationParams = source.annotationParams;
}
