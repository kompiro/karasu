import type { KrsEdge } from "../types/ast.js";
import type { EdgeDirection } from "../types/style.js";
import { edgeDiffKey, edgeKey, edgeStyleKey } from "../view/edge-key.js";
import type { ViewSlice } from "../view/view-slice.js";

/**
 * An edge as a canvas draws it. A path to a node deeper inside another block of
 * the same system (`Api -> Shop.Web.Catalog`) ends on the card that holds the
 * node, so `to` is that card and every pass places, routes and folds the edge
 * like any other. `writtenTo` keeps the target the model spells. It tells the
 * edge from the others between the two cards, so style and compare-mode state
 * are read by it ({@link writtenEdgeKey}). Unset where `to` is what the model names.
 */
export interface CardEdge extends KrsEdge {
  writtenTo?: string;
}

/** The end that an edge has on the frame of the page's own service (#4345). */
export interface FrameEnd {
  side: "from" | "to";
  /** The path of the service. */
  path: readonly string[];
  /** Whether a card on the canvas has the id of the service, so the id alone names both. */
  sharesId: boolean;
}

/** The {@link edgeKey} of the edge the model wrote. */
function writtenEdgeKey(edge: Pick<CardEdge, "from" | "to" | "writtenTo">): string {
  return edgeKey({ from: edge.from, to: edge.writtenTo ?? edge.to });
}

/** The `direction` hint of an edge, from the map keyed like the style map (`edgeStyleKey`). */
export function edgeDirectionOf(
  directions: ReadonlyMap<string, EdgeDirection> | undefined,
  edge: CardEdge,
): EdgeDirection | undefined {
  const to = edge.writtenTo ?? edge.to;
  return directions?.get(
    edgeStyleKey(edge.from, to, undefined, edge.tags?.includes("implicit") === true),
  );
}

/**
 * Whether an edge ends on the card it starts from. The multi-system root names
 * the two cards by `fromKey` / `toKey`: there a path into the source's own
 * content (`A -> S.A.D`) ends on the card `A` too.
 */
export function isSelfLoop(edge: {
  from: string;
  to: string;
  fromKey?: string;
  toKey?: string;
  ghost?: boolean;
}): boolean {
  if (edge.ghost === true) return false;
  return edge.fromKey !== undefined && edge.toKey !== undefined
    ? edge.fromKey === edge.toKey
    : edge.from === edge.to;
}

/**
 * The compare-mode state of the edge the model wrote, from a diff map. The diff
 * writes each edge under its own {@link edgeDiffKey}, so two edges of one pair
 * keep their own states (#4102), and each pair under its {@link edgeKey}. The
 * pair entry answers an edge the diff did not write by itself: a collapse stub,
 * or a deploy ghost edge, which that view draws once per pair.
 */
export function edgeDiffStateOf(
  edgeDiffState: ReadonlyMap<string, string> | undefined,
  edge: Pick<CardEdge, "from" | "to" | "writtenTo" | "label" | "syntheticLabel"> & {
    kind?: CardEdge["kind"];
    tags?: readonly string[];
    implicit?: boolean;
  },
): string | undefined {
  if (edgeDiffState === undefined) return undefined;
  const to = edge.writtenTo ?? edge.to;
  return edgeDiffState.get(edgeDiffKey({ ...edge, to })) ?? edgeDiffState.get(writtenEdgeKey(edge));
}

/** A copy of `edge` between two stubs or cards, standing for more than itself. */
export function foldedEdge(edge: CardEdge, from: string, to: string): CardEdge {
  // Nothing that describes one of the edges it stands for survives: the label
  // goes, and so do the property block's `description` / `link`, which would
  // otherwise put the first constituent's prose on a bundle it does not
  // describe. The aggregated "N domain edges" drops them for the same reason
  // (`derived-edges.ts`). The sync/async kind is a property of the bundle, so
  // it stays.
  const stub: CardEdge = { ...edge, from, to, label: undefined };
  delete stub.description;
  delete stub.links;
  delete stub.writtenTo;
  return stub;
}

/**
 * The edges of one system's canvas: a single-system view, or one frame of the
 * multi-system root, which passes the paths that stay inside that system.
 */
export function canvasEdgesOf(
  slice: Pick<ViewSlice, "childEdges" | "crossSystemEdges">,
): CardEdge[] {
  const deeper = slice.crossSystemEdges.flatMap((edge): CardEdge[] => {
    const card = edge.target?.[1];
    // An edge into the source's own content is drawn on the source's page.
    if (card === undefined || card === edge.from) return [];
    return [{ ...edge, to: card, writtenTo: edge.to }];
  });
  return deeper.length > 0 ? [...slice.childEdges, ...deeper] : slice.childEdges;
}
