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
 * The resolved style an edge is drawn with: the edge's own entry (#4493), which a
 * line of the deploy view has too (#4497). A collapse stub finds none, and takes the
 * entry of its ends.
 */
export function resolvedEdgeStyle(
  styles: ResolvedStyles,
  edge: Pick<
    LayoutEdge,
    "from" | "to" | "writtenTo" | "kind" | "styleKey" | "lineStyleKey" | "markStyleKey"
  >,
): ResolvedEdgeStyle {
  const to = edge.writtenTo ?? edge.to;
  const style =
    (edge.styleKey === undefined ? undefined : styles.edges.get(edge.styleKey)) ??
    styles.edges.get(edgeStyleKey(edge.from, to, edge.kind)) ??
    styles.edges.get(edgeStyleKey(edge.from, to, undefined)) ??
    styles.defaultEdgeStyle;
  if (edge.lineStyleKey === undefined) return style;
  // A merged line (#4539): its dashes say its kind, and its colour how sure it is.
  const mark = edge.markStyleKey === undefined ? undefined : styles.edges.get(edge.markStyleKey);
  return {
    ...style,
    strokeStyle: styles.edges.get(edge.lineStyleKey)?.strokeStyle ?? style.strokeStyle,
    ...(mark ? { color: mark.color, strokeWidth: mark.strokeWidth } : {}),
  };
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
