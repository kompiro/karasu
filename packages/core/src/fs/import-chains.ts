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
