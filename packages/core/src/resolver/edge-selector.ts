import type { KrsEdge } from "../types/ast.js";
import type { StyleSelector } from "../types/style.js";

/** Whether `selector` names `edge`. `cyclicTag` lets `edge[cyclic]` match one that closes a cycle. */
export function edgeSelectorMatches(
  edge: KrsEdge,
  selector: StyleSelector,
  cyclicTag: boolean,
): boolean {
  // Edge selectors require the explicit `edge` type; tag-only selectors
  // (nodeType === undefined) never match edges.
  if (selector.nodeType !== "edge") return false;
  // `[facets=<id>]` on an edge (#2544), read the same way as on a node: straight
  // off the element that declares the membership, and ANDed when repeated —
  // `edge[facets=pii][facets=gdpr]` wants both.
  if (selector.facets.length > 0) {
    const facets = edge.facets;
    if (!facets) return false;
    if (!selector.facets.every((f) => facets.includes(f))) return false;
  }
  if (selector.edgeId !== undefined) {
    if (edge.canonicalId === undefined) return false;
    if (edge.canonicalId !== selector.edgeId) return false;
  }
  // `edge[from=<id>]` / `edge[to=<id>]` match by endpoint id. `edge.from` /
  // `edge.to` hold the same id form (bare, or dot-notation for synthesized
  // usecase→resource edges) that the canonical base id is built from, so the
  // comparison stays consistent with `edge#<from>-><to>`.
  if (selector.edgeFrom !== undefined && edge.from !== selector.edgeFrom) return false;
  if (selector.edgeTo !== undefined && edge.to !== selector.edgeTo) return false;
  if (selector.tags.length > 0) {
    const edgeTags = [...edge.tags];
    if (edge.kind === "async") edgeTags.push("async");
    if (edge.kind === "sync") edgeTags.push("sync");
    if (cyclicTag && edge.cyclic) edgeTags.push("cyclic");
    if (!selector.tags.every((t) => edgeTags.includes(t))) return false;
  }
  return true;
}
