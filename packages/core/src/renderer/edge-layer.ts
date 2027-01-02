import { cardKey, cardNodeId } from "./node-style.js";
import type { ResolvedStyles } from "../types/style.js";
import type { HopMark, LayoutResult, Rect, WithheldLabel } from "./layout-types.js";
import { renderEdge, type EdgeEnd } from "./edge-routing.js";
import { resolvedEdgeStyle } from "./edge-line-key.js";
import { edgeDiffStateOf } from "./card-edge.js";
import { resolveLabelPlacements, buildLabelInputs, labelBox } from "./label-placement.js";
import {
  edgesWithMarks,
  renderCrossingMarks,
  renderTrunkBands,
  type MarkState,
} from "./crossing-marks-svg.js";
import { cardControlNames, type ControlAttributes, type NameCardControl } from "./card-control.js";
import { edgeListAttributes } from "./edge-detail-attributes.js";
import { frameBordersOf } from "./container-frame.js";
import { el } from "./svg-builder.js";
import { GHOST_OPACITY } from "./rendering-constants.js";
import type { DiagramPalette } from "./palette.js";
import type { RenderOptions } from "./render-options.js";
import { FACET_DIM_OPACITY, type FacetOverlay } from "./facet-overlay.js";

/**
 * The renderer's label pass (#2048), run once by the edge pass below and once
 * per candidate placement by `layout()` through `withheldLabelsOf` (#3036), so
 * the layout measures exactly what the canvas draws (TPL-219). Nudges labels
 * that collide with node cards, with each other, or with another edge's
 * polyline (#2360) off their default midpoint. A label's own edge line is
 * exempt, that is where it belongs, except a loop's on one card (#4098). Author-positioned labels (non-default
 * label-position/label-offset) are excluded from moving but still act as
 * obstacles, so author intent wins (ADR-1184 precedence). A nudge never carries
 * a label onto or across the border of a frame drawn above (#3155), measured
 * on the stroke drawn there, except a ghost label's across a border its own
 * line crosses (#4135).
 */
function placeLabels(layoutResult: LayoutResult, styles: ResolvedStyles, palette: DiagramPalette) {
  const {
    inputs: labelInputs,
    nodeRects,
    edgeLines,
    ghostLines,
  } = buildLabelInputs(layoutResult.edges, layoutResult.nodes, (edge) =>
    resolvedEdgeStyle(styles, edge),
  );
  const frameBorders = frameBordersOf(layoutResult, styles, palette);
  const labelPlacements = resolveLabelPlacements(labelInputs, nodeRects, edgeLines, frameBorders, {
    ghostLines,
  });
  return { labelInputs, labelPlacements };
}

/**
 * The labels the canvas would leave off `layoutResult` under `label-display:
 * auto` (#3022), at their default anchors, sized by the box the pass tested —
 * what `layout()` opens room for (#3036). Ghost edges' labels are left out: they
 * are dimmed context that takes only the room the real labels leave, and the
 * canvas does not grow for them.
 */
export function withheldLabelsOf(
  layoutResult: LayoutResult,
  styles: ResolvedStyles,
  palette: DiagramPalette,
): WithheldLabel[] {
  return placeLabels(layoutResult, styles, palette)
    .labelInputs.filter((label) => {
      const edge = layoutResult.edges[label.index];
      return label.deferred === true && edge.ghost !== true;
    })
    .map((label) => {
      const box = labelBox(label.anchor, label.width, label.fontSize);
      return { anchor: label.anchor, width: box.width, height: box.height };
    });
}

/**
 * The boxes of the labels the canvas draws on `layoutResult`, where the label
 * pass seats them (#3889): what the ghost band's lines keep off. A label left
 * off the canvas (`label-display: auto`) or one only hover shows has no box.
 */
export function drawnLabelBoxesOf(
  layoutResult: LayoutResult,
  styles: ResolvedStyles,
  palette: DiagramPalette,
): Rect[] {
  const { labelInputs, labelPlacements } = placeLabels(layoutResult, styles, palette);
  return labelInputs
    .filter((label) => label.deferred !== true)
    .map((label) =>
      labelBox(labelPlacements.get(label.index) ?? label.anchor, label.width, label.fontSize),
    );
}

/** The path of each service expanded in place, which has a frame and no card (#4383). */
function expandedFramePathsOf(layoutResult: LayoutResult): Map<string, readonly string[]> {
  return new Map(
    layoutResult.containers.flatMap((c) =>
      c.nodeId && c.nodePath ? [[c.nodeKey ?? c.nodeId, c.nodePath] as const] : [],
    ),
  );
}

/** The card at one end of `edge`, as its SVG names it. */
function endOf(
  edge: LayoutResult["edges"][number],
  side: "from" | "to",
  { nodes }: LayoutResult,
): EdgeEnd {
  const id = edge[side];
  const card = nodes.get(edge[`${side}Key`] ?? id);
  if (!card) return { id };
  // The far end of a line between systems reads `Shop.<id>`, which names no card.
  if (card.id !== id) return { id, key: card.key ?? card.id };
  return { id: cardNodeId(card), key: cardKey(card) };
}

/** What makes the label of `edge` a button, when it lists what the line stands for (#4539). */
function listButtonOf(
  edge: LayoutResult["edges"][number],
  { nodes, containers }: LayoutResult,
  nameControl: NameCardControl,
): ControlAttributes | undefined {
  if (!nameControl || !edgeListAttributes(edge)) return undefined;
  const nameOf = (id: string, key = id) =>
    nodes.get(key)?.label ?? containers.find((frame) => frame.nodeId === id)?.label ?? id;
  return nameControl("controlEdgeList", {
    from: nameOf(edge.from, edge.fromKey),
    to: nameOf(edge.to, edge.toKey),
    label: edge.label ?? "",
  });
}

/**
 * The edge pass of `renderFromLayout`: ghost edges, trunk bands, edges and
 * crossing marks, in paint order. Returns the parts to append after the
 * container frames. `facetsFor` is the renderer's card facet lookup, shared
 * with the node pass so an edge endpoint reads the same rings its card draws.
 */
export function renderEdgeLayer(
  layoutResult: LayoutResult,
  styles: ResolvedStyles,
  palette: DiagramPalette,
  facetsFor: (nodeId: string, layoutId: string, path?: readonly string[]) => readonly string[],
  overlay: FacetOverlay | undefined,
  options:
    | Pick<RenderOptions, "edgeDiffState" | "nodeControls" | "interactive" | "emptyLabels">
    | undefined,
): string[] {
  const parts: string[] = [];
  // Ghost edges — ghost wrapper dims children to GHOST_OPACITY so they read
  // as peripheral. When diff mode is active and a ghost edge has a non-
  // "unchanged" state, move it to the normal-edges group so the diff colors
  // are not washed out by the wrapper opacity.
  const ghostEdgeParts: string[] = [];
  const normalEdgeParts: string[] = [];
  const nameControl = cardControlNames(options?.interactive, options?.emptyLabels);
  /**
   * An edge's own selected facets (#2544), read off the layout edge rather than
   * out of a membership map: an edge's `canonicalId` is `undefined` whenever its
   * base form collided (ADR-1096), so there is no id to key it by. Filtered
   * through the overlay's own order — never the edge's declaration order — so
   * the innermost casing is the same facet on every edge, the rule the node
   * rings follow.
   */
  const facetOrder = overlay?.entries.map((e) => e.id) ?? [];
  const edgeFacetsFor = (edgeLayout: LayoutResult["edges"][number]): readonly string[] => {
    const own = edgeLayout.facets;
    if (!overlay || own === undefined) return [];
    return facetOrder.filter((id) => own.includes(id));
  };

  // A collapsed group's or category's re-targeted stub edges are keyed by the stub id, which
  // the original `edgeDiffState` (keyed on pre-collapse endpoints) cannot match;
  // `layout` folds their diff state onto the stub key, so overlay it here so the
  // stub edge keeps its `data-diff-state` (#1886). Stub keys use the reserved
  // `__group_collapsed_*__` prefix, so they never collide with real edge keys.
  const effectiveEdgeDiffState = layoutResult.foldedEdgeDiffState
    ? new Map([...(options?.edgeDiffState ?? []), ...layoutResult.foldedEdgeDiffState])
    : options?.edgeDiffState;
  // Resolved stroke of each edge, indexed to match `layoutResult.edges` — so a
  // crossing mark can be drawn in its own edge's colour/width (#1859 P2c-C),
  // not a fixed default that detaches from a coloured diagram.
  // Hops grouped by their host edge index (== position in `layoutResult.edges`,
  // the same array `computeCrossingMarks` indexed), so the host edge's stroke can
  // be gapped where each hop jumps over a crossing (#1859 P2c-C).
  const hopsByEdge = new Map<number, HopMark[]>();
  for (const hop of layoutResult.crossingMarks?.hops ?? []) {
    const list = hopsByEdge.get(hop.edge);
    if (list) list.push(hop);
    else hopsByEdge.set(hop.edge, [hop]);
  }
  const edgeStyleFor = (edgeLayout: LayoutResult["edges"][number]) =>
    resolvedEdgeStyle(styles, edgeLayout);
  const { labelInputs, labelPlacements } = placeLabels(layoutResult, styles, palette);
  // Labels the pass could not seat clear under `label-display: auto` (#3022).
  // The pass reports them on its inputs; `renderEdge` leaves them off the canvas.
  const deferredLabels = new Set(labelInputs.filter((l) => l.deferred).map((l) => l.index));

  const edgeStroke: { color: string; strokeWidth: number }[] = [];
  const markedEdges = edgesWithMarks(layoutResult.crossingMarks);
  // What the crossing marks follow from their edges (#3157), by edge index.
  const markState: MarkState = { dimmed: new Set(), diffStates: [] };
  const expandedFramePaths = expandedFramePathsOf(layoutResult);
  let edgeIndex = 0;
  for (const edgeLayout of layoutResult.edges) {
    const edgeStyle = edgeStyleFor(edgeLayout);
    edgeStroke.push({ color: edgeStyle.color, strokeWidth: edgeStyle.strokeWidth });
    // An edge that resolved its own state while being laid out wins over the
    // keyed map (#2756): on the multi-system root the `edgeKey` is shared by every
    // frame that draws the same pair, so the map cannot tell them apart. Layout
    // leaves it unset everywhere else, where the keyed lookup is the answer.
    const diffState = edgeLayout.diffState ?? edgeDiffStateOf(effectiveEdgeDiffState, edgeLayout);
    // An edge belongs to the selection two ways, and either one is enough to
    // keep it at full strength: it carries the facet itself (#2544), or it
    // touches a member node. The second is why the rule is "dim when *both*
    // endpoints are outside" — where the highlighted set meets the rest of the
    // model is the main thing an overlay is read for.
    // An endpoint is read through its card, so a card sharing its id with a
    // member does not keep its edge lit (#2934); the multi-system root names
    // the card by `fromKey` / `toKey`, every other canvas by the bare id. The
    // card's own id is asked for, since a cross-system end reads `Shop.<id>` (#4356).
    // The end on the frame is the service of the page, read by its own path (#4345).
    const endpointFacets = (side: "from" | "to"): readonly string[] => {
      const id = edgeLayout[side];
      const { frameEnd } = edgeLayout;
      if (frameEnd?.side === side) return facetsFor(id, id, frameEnd.path);
      const key = edgeLayout[`${side}Key`] ?? id;
      const card = layoutResult.nodes.get(key);
      const path = card ? (card.path ?? card.sourcePath) : expandedFramePaths.get(key);
      return facetsFor(card?.id ?? id, id, path);
    };
    const edgeFacets = edgeFacetsFor(edgeLayout);
    const edgeDimmed =
      overlay !== undefined &&
      edgeFacets.length === 0 &&
      endpointFacets("from").length === 0 &&
      endpointFacets("to").length === 0;
    const rendered = renderEdge(
      edgeLayout,
      edgeStyle,
      diffState,
      hopsByEdge.get(edgeIndex),
      labelPlacements.get(edgeIndex),
      edgeFacets,
      overlay?.colorOf,
      deferredLabels.has(edgeIndex),
      markedEdges.has(edgeIndex) ? edgeIndex : undefined,
      { from: endOf(edgeLayout, "from", layoutResult), to: endOf(edgeLayout, "to", layoutResult) },
      options?.nodeControls,
      listButtonOf(edgeLayout, layoutResult, nameControl),
    );
    if (edgeDimmed) markState.dimmed.add(edgeIndex);
    markState.diffStates[edgeIndex] = diffState;
    edgeIndex++;
    const withDim = edgeDimmed ? el("g", { opacity: FACET_DIM_OPACITY }, rendered) : rendered;
    const isDimmedGhost =
      edgeLayout.ghost && (diffState === undefined || diffState === "unchanged");
    if (isDimmedGhost) {
      ghostEdgeParts.push(withDim);
    } else {
      normalEdgeParts.push(withDim);
    }
  }
  if (ghostEdgeParts.length > 0) {
    parts.push(el("g", { class: "ghost-edges", opacity: GHOST_OPACITY }, ...ghostEdgeParts));
  }
  // Trunk bands under the edges (#2883): the stretches several edges share,
  // drawn as wide as the count they carry. Behind the lines, so a band reads as
  // the backdrop it is and the lines stay what you follow.
  if (layoutResult.crossingMarks && layoutResult.crossingMarks.bands.length > 0) {
    parts.push(
      renderTrunkBands(
        layoutResult.crossingMarks.bands,
        edgeStroke,
        styles.defaultEdgeStyle,
        markState,
      ),
    );
  }
  parts.push(el("g", { class: "edges" }, ...normalEdgeParts));

  // Crossing marks on top of the edges (#1859 P2c-C): hop arcs neutralise
  // right-angle crossings and the merge mark carries the count a trunk goes on
  // to hold. Set by every single-system layout, grouped and (since #1956)
  // ungrouped; the multi-system root leaves `crossingMarks` undefined.
  if (layoutResult.crossingMarks) {
    const { hops, junctions } = layoutResult.crossingMarks;
    if (hops.length > 0 || junctions.length > 0) {
      parts.push(
        renderCrossingMarks(
          layoutResult.crossingMarks,
          edgeStroke,
          styles.defaultEdgeStyle,
          palette,
          markState,
        ),
      );
    }
  }
  return parts;
}
