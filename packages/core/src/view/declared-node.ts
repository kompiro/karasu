import type { KrsFile, KrsNode, OrgNode } from "../types/ast.js";
import { rootPrefixIn } from "./unassigned-system.js";
import { findOrgNode } from "./org-view-extract.js";

/**
 * The full path of one node, and the tree it walks: a system or a top-level
 * node down (`model`), or an organization down (`org`). A consumer that names
 * one node hands this over, not the bare id, which several nodes may share
 * (#2935). The tree is part of it: an organization and a system may share an id.
 */
export interface DeclaredPath {
  tree: "model" | "org";
  segments: readonly string[];
}

/**
 * The candidates whose path agrees with `path` on the most trailing segments,
 * in candidate order; of those, only the shortest. None when no candidate ends
 * in the same id.
 *
 * It matches a path in the merged model against the paths of one file, or the
 * reverse. The two differ when an import places a node under another parent
 * (a top-level `service` into the importing system), so equality would lose it;
 * where one id is declared once, the answer is that declaration.
 */
export function closestPaths<T extends { path: readonly string[] }>(
  path: readonly string[],
  candidates: Iterable<T>,
): T[] {
  let best: T[] = [];
  let bestShared = 1;
  for (const candidate of candidates) {
    const shared = sharedSuffixLength(path, candidate.path);
    if (shared < bestShared) continue;
    const length = best[0]?.path.length ?? Infinity;
    if (shared > bestShared || candidate.path.length < length) {
      best = [candidate];
      bestShared = shared;
    } else if (candidate.path.length === length) {
      best.push(candidate);
    }
  }
  return best;
}

function sharedSuffixLength(a: readonly string[], b: readonly string[]): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

/**
 * Every logical node of the file with its full path, parents first. A
 * top-level node's path starts with its own id, after the prefix of a node that
 * has the id of a system (`rootPrefixOf`).
 */
export function* walkModelNodes(
  krsFile: KrsFile,
): Generator<{ node: KrsNode; path: readonly string[] }> {
  function* walk(
    node: KrsNode,
    parent: readonly string[],
  ): Generator<{
    node: KrsNode;
    path: readonly string[];
  }> {
    const path = [...parent, node.id];
    yield { node, path };
    for (const child of node.children) yield* walk(child, path);
  }
  const roots: KrsNode[] = [
    ...krsFile.systems,
    ...krsFile.services,
    ...krsFile.clients,
    ...krsFile.domains,
    ...krsFile.databases,
    ...krsFile.queues,
    ...krsFile.storages,
  ];
  const prefixOf = rootPrefixIn(krsFile);
  for (const root of roots) yield* walk(root, prefixOf(root));
}

/**
 * The node `path` names, in one parsed file: a team or member at exactly that
 * path, or the logical node closest to it ({@link closestPaths}; the first
 * declared where several are equally close).
 */
export function findDeclaredNode(
  krsFile: KrsFile,
  path: DeclaredPath,
): KrsNode | OrgNode | undefined {
  return path.tree === "org"
    ? findOrgNode(krsFile.organizations, path.segments)
    : closestPaths(path.segments, walkModelNodes(krsFile))[0]?.node;
}
