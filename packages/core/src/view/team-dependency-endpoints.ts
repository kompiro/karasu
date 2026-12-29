// Which declared nodes the two ends of an edge stand for, as the team dependency
// derivation (`team-dependency-extract.ts`) reads them.

import type { KrsFile, KrsNode, NodeIdPath } from "../types/ast.js";
import type { IndexedNodePath } from "../parser/declared-node-paths.js";
import { nodePathRefId } from "../parser/node-path.js";
import { resolveEdgeEndpoint, type EdgeEndpointIndex } from "../resolver/edge-endpoint.js";
import { rootPrefixIn } from "./unassigned-system.js";

/** A node that can declare edges. */
interface EdgeContainer {
  node: KrsNode;
  /** What the keys of its tree start with before the path ({@link rootPrefixIn}). */
  rootPrefix: readonly string[];
}

/** Every node that can declare edges, with the tree it stands in. */
export function collectEdgeContainers(file: KrsFile): EdgeContainer[] {
  const containers: EdgeContainer[] = [];
  const prefixOf = rootPrefixIn(file);
  const walk = (node: KrsNode, rootPrefix: readonly string[]): void => {
    containers.push({ node, rootPrefix });
    for (const child of node.children) walk(child, rootPrefix);
  };
  for (const root of [...file.systems, ...topLevelRoots(file)]) walk(root, prefixOf(root));
  return containers;
}

/**
 * The nodes declared outside any `system`, in one place.
 *
 * Every walk over the model needs this list, and it was spelled out per walk.
 * A seventh ownable top-level collection added to `KrsFile` would then reach
 * some walks and not others — no type error, no failing test, just a kind that
 * derives dependencies but never reports an overlap.
 */
export function topLevelRoots(file: KrsFile): KrsNode[] {
  return [
    ...file.services,
    ...file.clients,
    ...file.domains,
    ...file.databases,
    ...file.queues,
    ...file.storages,
  ];
}

/**
 * The declared nodes one endpoint reference names.
 *
 * `peers(C)` narrows a reference to what the declaring block can reach, which
 * is the precise answer whenever it applies — it is what tells two same-named
 * nodes in two systems apart. But it deliberately does **not** cover every
 * placement that renders: `docs/spec/syntax.md` § Endpoint scope exempts two,
 * of which `domain` -> `domain` at any distance is the one that matters here.
 * A cross-service domain edge is exactly where a dependency is usually
 * recorded, and it is outside `peers(C)` by construction (the peer set is the
 * declaring service's children), so reading `inScope` alone would derive almost
 * nothing on a real model.
 *
 * So: the scope-narrowed set when it accepts the reference, otherwise the
 * suffix match **confined to the top-level root the edge was declared under**.
 *
 * That confinement keeps the fallback from becoming a second, laxer reach
 * rule. A bare id broadcasts to every node with that id, so an unbounded
 * fallback pairs `Da -> Db` in one system with a same-named `Db` in another
 * and derives a coordination partner no view draws — the checker/view drift
 * TPL-2032 / TPL-2577 name — while inflating the provenance count of a single
 * authored edge on the way. Every placement the scope rule exempts (a
 * `domain` -> `domain` edge, a service-anchored one) lives under one root by
 * construction, so nothing that legitimately renders is lost, and reaching
 * into another system still takes the anchored spelling the branch above
 * already accepts.
 *
 * Whether an out-of-scope edge *draws* is a separate question, owned by
 * `edge-endpoint-not-at-scope`. A dependency the author declared is a fact
 * about the model whether or not a view has somewhere to put it.
 *
 * `system Web` and a top-level `service Web` are two roots of one id, and a path
 * below them does not say which one it is in. Only the key does (#4441): a bare
 * id means the declaring block's own tree, and a qualified one the system's.
 */
export function endpointNodes(
  index: EdgeEndpointIndex,
  { node, rootPrefix }: EdgeContainer,
  ref: NodeIdPath,
): readonly IndexedNodePath[] {
  const root = index.pathOf(node)[0];
  const isAt = (m: IndexedNodePath, prefix: readonly string[]) =>
    m.key === nodePathRefId([...prefix, ...m.path]);
  const { inScope, matches } = resolveEdgeEndpoint(index, node, ref);
  // A match of length 1 is a root itself, which `peers(C)` tells apart by its kind.
  const reached = inScope.filter((m) =>
    ref.length > 1 ? isAt(m, []) : m.path.length === 1 || m.path[0] !== root || isAt(m, rootPrefix),
  );
  if (reached.length > 0) return reached;
  return matches.filter((m) => m.path[0] === root && isAt(m, rootPrefix));
}

/** The children of the declaring block that stand at `path`, its own full path and one id. */
export function childNodes(
  index: EdgeEndpointIndex,
  { rootPrefix }: EdgeContainer,
  path: NodeIdPath,
): readonly IndexedNodePath[] {
  const key = nodePathRefId([...rootPrefix, ...path]);
  return (index.declared.get(path[path.length - 1]) ?? []).filter((d) => d.key === key);
}
