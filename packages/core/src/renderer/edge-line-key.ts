/**
 * How an edge's line is drawn, as the renderer resolves it, for the layout to
 * compare (#3027): a mutual pair is drawn as one line only when the reader could
 * not tell its two edges apart. Kept beside the renderer's own style lookup so
 * the two cannot disagree.
 */

import type { ResolvedEdgeStyle, ResolvedStyles } from "../types/style.js";
import { edgeStyleKey } from "../view/edge-key.js";
import { edgeDiffStateOf } from "./card-edge.js";
import type { LayoutEdge } from "./layout-types.js";

/**
 * The resolved style an edge is drawn with. Prefers the kind-qualified entry so
 * parallel sync/async edges between the same pair keep their own stroke style, and
 * the entry of its own that an implicit edge has (#4413);
 * falls back to the bare key for synthetic layout edges (delivers, owns,
 * aggregated domain edges).
 */
export function resolvedEdgeStyle(
  styles: ResolvedStyles,
  edge: Pick<LayoutEdge, "from" | "to" | "writtenTo" | "kind" | "implicit">,
): ResolvedEdgeStyle {
  const to = edge.writtenTo ?? edge.to;
  const entry = (implicit: boolean) =>
    styles.edges.get(edgeStyleKey(edge.from, to, edge.kind, implicit)) ??
    styles.edges.get(edgeStyleKey(edge.from, to, undefined, implicit));
  return (edge.implicit ? entry(true) : undefined) ?? entry(false) ?? styles.defaultEdgeStyle;
}

/**
 * What each edge's line will look like once drawn (#3027), for
 * `LayoutOptions.edgeLineKey`: the layout draws a mutual pair as one line only
 * when the reader could not tell the two apart. The same style and diff-state
 * lookups the render loop draws with.
 */
export function edgeLineKeyOf(
  styles: ResolvedStyles,
  edgeDiffState: ReadonlyMap<string, string> | undefined,
): (edge: LayoutEdge) => string {
  return (edge) => {
    const style = resolvedEdgeStyle(styles, edge);
    const diffState = edge.diffState ?? edgeDiffStateOf(edgeDiffState, edge) ?? "";
    return `${style.color}|${style.strokeWidth}|${style.strokeStyle}|${diffState}`;
  };
}
