import type { KrsFile, KrsNode, NodeIdPath } from "../types/ast.js";
import { rootPrefixIn, UNASSIGNED_SYSTEM_ID } from "../view/unassigned-system.js";
import { nodePathRefId, resolveNodePathBySuffix } from "./node-path.js";

/** One declared node, addressable by its full path (#2088). */
export interface DeclaredNodePath {
  kind: KrsNode["kind"] | "system";
  /** As a reference names it: a top-level node's starts at its own id. */
  path: NodeIdPath;
}

/** A {@link DeclaredNodePath} with its key in an index by path, which two nodes of one `path` do not share (#4357). */
export interface IndexedNodePath extends DeclaredNodePath {
  key: string;
}

/** A shared, lazily built {@link collectDeclaredNodePaths} result. */
export type DeclaredNodePaths = () => Map<string, IndexedNodePath[]>;

/**
 * One declared-path walk shared by the checks that run back to back on the
 * same file.
 *
 * The walk is O(nodes), and every node-reference check wants the identical
 * map, so the parse path — including the LSP's re-parse on each keystroke —
 * used to rebuild it once per check. Lazy on purpose: each of those checks
 * can bail on its own guard before it looks at a single node (no
 * organization, no deploy block, unresolved imports), and an eager walk in
 * the caller would trade one waste for another.
 */
export function declaredNodePathsOnce(file: KrsFile): DeclaredNodePaths {
  let cached: Map<string, IndexedNodePath[]> | undefined;
  return () => (cached ??= collectDeclaredNodePaths(file));
}

/**
 * Every declared node, keyed by its id (the last path segment), each entry
 * carrying the node's kind and full path. Insertion order is declaration
 * order, which downstream winner selection relies on.
 *
 * One walk over every top-level bucket, systems always included and tagged
 * `kind: "system"` — the two reference sites differ only in whether a system
 * itself is a legal target, and they filter at resolution time. Splitting
 * the walk per consumer is how the two ends of a check drift apart
 * (ADR-2442; node ids are unique only among siblings, so a set built by
 * walking and then deleting system ids would also delete a same-named
 * service somewhere else).
 *
 * `owns` keeps systems in its resolution pool even though a team cannot own
 * one, so that `owns <systemId>` reads as the kind refusal it is
 * (`invalid-owns`) rather than as a claim that the system does not exist
 * (#2442). `contains` excludes them for its own reason — a `boundary`
 * groups nodes *within* a system.
 *
 * Derived from the (merged) tree rather than from `nodePathIndex`, which is
 * built per file and only travels across a wildcard import (#2082 /
 * TPL-2032).
 */
export function collectDeclaredNodePaths(file: KrsFile): Map<string, IndexedNodePath[]> {
  const index = new Map<string, IndexedNodePath[]>();
  const add = (entry: IndexedNodePath): void => {
    const id = entry.path[entry.path.length - 1];
    const entries = index.get(id);
    if (entries === undefined) {
      index.set(id, [entry]);
    } else {
      entries.push(entry);
    }
  };
  const prefixOf = rootPrefixIn(file);
  const walk = (
    nodes: readonly KrsNode[],
    parent: NodeIdPath,
    rootPrefix?: readonly string[],
  ): void => {
    for (const node of nodes) {
      const path = [...parent, node.id];
      const prefix = rootPrefix ?? prefixOf(node);
      add({ kind: node.kind, path, key: nodePathRefId([...prefix, ...path]) });
      walk(node.children, path, prefix);
    }
  };
  for (const system of file.systems) {
    add({ kind: "system", path: [system.id], key: nodePathRefId([system.id]) });
    walk(system.children, [system.id], []);
  }
  walk(file.services, []);
  walk(file.clients, []);
  walk(file.domains, []);
  walk(file.databases, []);
  walk(file.queues, []);
  walk(file.storages, []);
  return index;
}

/**
 * Resolve one reference against the declared-node multimap by the suffix
 * rule (#2088): candidates are the nodes whose id equals the ref's last
 * segment, narrowed to those whose full path ends with the ref. Bare id =
 * length-1 suffix = every node with that id (broadcast preserved).
 */
export function resolveDeclaredRef<T extends DeclaredNodePath>(
  declared: Map<string, T[]>,
  ref: NodeIdPath,
  opts?: { excludeSystems?: boolean },
): T[] {
  const candidates = declared.get(ref[ref.length - 1]) ?? [];
  const pool =
    opts?.excludeSystems === true ? candidates.filter((c) => c.kind !== "system") : candidates;
  return resolveNodePathBySuffix(ref, pool);
}

/**
 * The keys an `owns` that names no declared node keeps its claim under: the ref as
 * written. None for a ref that starts at the pseudo-system, which no reference
 * resolves through (ADR-4357): it would read as the key of the node it is said not
 * to find (#4441).
 */
export function unresolvedRefKeys(ref: NodeIdPath): string[] {
  return ref[0] === UNASSIGNED_SYSTEM_ID ? [] : [nodePathRefId(ref)];
}
