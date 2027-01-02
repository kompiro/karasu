import type { KrsFile, KrsNode } from "../types/ast.js";
import { topLevelHomes } from "./merge-identity.js";

/** One candidate chain of an imported file: the nodes, and their id path. */
export interface ImportChain {
  path: string[];
  chain: KrsNode[];
}

/**
 * Every node chain in an imported file, `[root, …, node]`, with its id
 * path — the candidate pool a multi-segment entry resolves against.
 *
 * Built at most once per import statement: it is a property of the file,
 * not of the entry, and the walk is O(nodes in the file).
 */
export function importChainsOnce(importedFile: KrsFile): () => ImportChain[] {
  let cached: ImportChain[] | undefined;
  return () => {
    if (cached) return cached;
    const candidates: ImportChain[] = [];
    const walk = (node: KrsNode, prefix: readonly KrsNode[]): void => {
      const chain = [...prefix, node];
      candidates.push({ path: chain.map((n) => n.id), chain });
      for (const child of node.children) walk(child, chain);
    };
    for (const roots of topLevelHomes(importedFile).values()) {
      for (const root of roots) walk(root, []);
    }
    cached = candidates;
    return cached;
  };
}

/**
 * Where a path that matches no chain stops matching: narrowing right to left,
 * the segment that left no candidate, and the one before it, which still had
 * some.
 */
export function firstUnmatchedSegment(
  path: readonly string[],
  candidates: readonly ImportChain[],
): { failedAt: number; lastResolvedId?: string } {
  let pool = candidates.filter((c) => c.path[c.path.length - 1] === path[path.length - 1]);
  if (pool.length > 0) {
    for (let i = path.length - 2; i >= 0; i--) {
      pool = pool.filter((c) => {
        const offset = c.path.length - (path.length - i);
        return offset >= 0 && c.path[offset] === path[i];
      });
      if (pool.length === 0) return { failedAt: i, lastResolvedId: path[i + 1] };
    }
  }
  return { failedAt: path.length - 1 };
}
