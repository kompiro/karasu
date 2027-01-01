import type { EdgeDirection } from "../types/style.js";
import type { EdgeKind } from "../types/ast.js";
import { edgeDiffKey, edgeKey, edgeOwnStyleKey, edgeStyleKey } from "../view/edge-key.js";
import type { RespelledEdge, ViewSlice } from "../view/view-slice.js";

/** The marks that say a relation is not confirmed, strongest first (ADR-2585). */
export const UNCONFIRMED_MARKS = ["projected", "inferred"] as const;

/** One relation that a merged line stands for, as the detail panel lists it (#4539). */
export interface FoldedRelation {
  from: string;
  fromLabel: string;
  to: string;
  toLabel: string;
  kind: EdgeKind;
  label?: string;
  /** Empty on a confirmed relation. */
  marks: (typeof UNCONFIRMED_MARKS)[number][];
  /** Set only in compare mode. */
  diffState?: string;
}

/** What a line that ends on a folded card of a `database` canvas has besides (#4539). */
export interface MergedLine {
  /** Every relation the line stands for. */
  foldedRelations?: FoldedRelation[];
  /** The style entry the line is solid or dashed by: that of its first relation. */
  lineStyleKey?: string;
  /** The entry it has its colour and width from. Unset when every relation is confirmed. */
  markStyleKey?: string;
}

/** What a folded card of a `database` canvas stands for (#4539). */
export interface FoldedGroup {
  /** The group, as `collapsedGroups` names it. Unset on the card of a category. */
  groupId?: string;
  /** The relations between its members, which no line on the canvas shows. */
  inside: number;
}

/**
 * An edge as a canvas draws it. A path to a node deeper inside another block of
 * the same system (`Api -> Shop.Web.Catalog`) ends on the card that holds the
 * node, so `to` is that card and every pass places, routes and folds the edge
 * like any other. `writtenTo` keeps the target the model spells. It tells the
 * edge from the others between the two cards, so style, `direction`
 * and compare-mode state are read by it. Unset where `to` is what the model names.
 */
export interface CardEdge extends RespelledEdge, MergedLine {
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

/** The {@link edgeOwnStyleKey} of the edge the model wrote. */
export function cardEdgeStyleKey(edge: CardEdge): string {
  return edgeOwnStyleKey(edge.writtenTo === undefined ? edge : { ...edge, to: edge.writtenTo });
}

/**
 * The `direction` hint of each edge of one canvas or system frame, from the map keyed
 * like the style map. A hint places two cards, so the edges between the same two share
 * one: the last hint among them. Read edge by edge, an `up` beside an edge without a
 * hint would ask for both orders, and the cycle guard would drop every hint (#4493).
 *
 * `hinted` is the edges with a hint of their own, in order. A pass that moves cards one
 * hint at a time walks those: an edge without one would repeat the hint of its pair over
 * a later hint of another pair.
 */
export function edgeDirectionsIn(
  edges: readonly CardEdge[],
  directions: ReadonlyMap<string, EdgeDirection> | undefined,
): { directionOf: (edge: CardEdge) => EdgeDirection | undefined; hinted: CardEdge[] } {
  const byPair = new Map<string, EdgeDirection>();
  const hinted: CardEdge[] = [];
  if (directions === undefined || directions.size === 0) {
    return { directionOf: () => undefined, hinted };
  }
  for (const edge of edges) {
    const hint =
      directions.get(cardEdgeStyleKey(edge)) ??
      directions.get(edgeStyleKey(edge.from, edge.writtenTo ?? edge.to, undefined));
    if (hint === undefined || hint === "auto") continue;
    byPair.set(edgeKey(edge), hint);
    hinted.push(edge);
  }
  return { directionOf: (edge) => byPair.get(edgeKey(edge)), hinted };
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
  loop?: boolean;
}): boolean {
  if (edge.loop === true) return true;
  if (edge.ghost === true) return false;
  return edge.fromKey !== undefined && edge.toKey !== undefined
    ? edge.fromKey === edge.toKey
    : edge.from === edge.to;
}

/**
 * The compare-mode state of the edge the model wrote, from a diff map. The diff
 * writes each edge under its own {@link edgeDiffKey}, so two edges of one pair
 * keep their own states (#4102), and each pair under its {@link edgeKey}. The
 * pair entry answers an edge the diff did not write by itself: a collapse stub.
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
