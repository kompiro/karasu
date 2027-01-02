import type { EdgeDiffMeta, NodeDiffMeta } from "./view-diff.js";

/** Diff state per card id and per edge key, as the renderers stamp it. */
export interface DiffStateMaps {
  nodeDiffState: Map<string, string>;
  edgeDiffState: Map<string, string>;
}

/**
 * Flatten diff metadata maps into the plain `Map<id, state>` shape the
 * renderers consume for `data-diff-state` stamping.
 */
export function toDiffStateMaps(diffed: {
  nodes: Map<string, NodeDiffMeta>;
  edges: Map<string, EdgeDiffMeta>;
}): DiffStateMaps {
  const nodeDiffState = new Map<string, string>();
  for (const [id, meta] of diffed.nodes) nodeDiffState.set(id, meta.state);
  const edgeDiffState = new Map<string, string>();
  for (const [key, meta] of diffed.edges) edgeDiffState.set(key, meta.state);
  return { nodeDiffState, edgeDiffState };
}
