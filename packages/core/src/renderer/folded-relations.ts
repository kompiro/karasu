import type { KrsEdge, KrsNode } from "../types/ast.js";
import { edgeDiffKey } from "../view/edge-key.js";
import {
  cardEdgeStyleKey,
  edgeDiffStateOf,
  foldedEdge,
  UNCONFIRMED_MARKS,
  type CardEdge,
  type FoldedGroup,
  type FoldedRelation,
} from "./card-edge.js";
import { foldEdgeDiffStates, type SwallowedEdges } from "./collapse-stub.js";

/** A card of the canvas; `folded` on the one that stands for a group. */
export type FoldedCard = KrsNode & { folded?: FoldedGroup };

const marksOf = (edge: CardEdge) => UNCONFIRMED_MARKS.filter((mark) => edge.tags.includes(mark));

/**
 * The one line drawn for `edges`, which fold onto the same two cards (#4539). It says how
 * many relations it stands for, or what the only one says. It looks confirmed only when
 * every relation is: otherwise it has the colour of the first with the strongest mark.
 */
function mergedLine(
  stub: CardEdge,
  edges: readonly CardEdge[],
  labelOf: (id: string) => string,
  edgeDiffState: ReadonlyMap<string, string> | undefined,
): CardEdge {
  const foldedRelations = edges.map((edge): FoldedRelation => {
    const diffState = edgeDiffStateOf(edgeDiffState, edge);
    return {
      from: edge.from,
      fromLabel: labelOf(edge.from),
      to: edge.to,
      toLabel: labelOf(edge.to),
      kind: edge.kind,
      ...(edge.label ? { label: edge.label } : {}),
      marks: marksOf(edge),
      ...(diffState === undefined ? {} : { diffState }),
    };
  });
  const look = UNCONFIRMED_MARKS.map((mark) => edges.find((e) => e.tags.includes(mark))).find(
    (edge) => edge !== undefined,
  );
  const own = edges.length === 1 ? edges[0].label : undefined;
  return {
    // `facets` of the stub is already the union over `edges`.
    ...foldedEdge(stub, stub.from, stub.to),
    label: own || String(edges.length),
    syntheticLabel: !own,
    // A rule for `edge#<id>` names one relation, and this is not it.
    canonicalId: undefined,
    foldedRelations,
    lineStyleKey: cardEdgeStyleKey(edges[0]),
    ...(look ? { markStyleKey: cardEdgeStyleKey(look) } : {}),
  };
}

/**
 * A canvas with folded categories and groups, where each re-targeted line lists the
 * relations it stands for and each folded card says how many are inside it, so none is
 * lost (TPL-3022). The groups fold after the categories, over lines that may be folded
 * already; what is listed is always what the model wrote.
 */
export function listFolded(
  canvas: { nodes: readonly KrsNode[]; edges: readonly KrsEdge[] },
  fold: {
    /** The cards before both folds. */
    members: readonly KrsNode[];
    stubGroup: ReadonlyMap<string, string>;
    byCategory: SwallowedEdges;
    byGroup: SwallowedEdges;
    edgeDiffState: ReadonlyMap<string, string> | undefined;
  },
): {
  nodes: KrsNode[];
  edges: KrsEdge[];
  /** The state of each merged line, from its own relations. Empty outside compare mode. */
  diffStates: Map<string, string>;
} {
  const labels = new Map(fold.members.map((node) => [node.id, node.label ?? node.id]));
  const labelOf = (id: string) => labels.get(id) ?? id;
  const asWritten = (edge: KrsEdge) => fold.byCategory.byLine.get(edge) ?? [edge];
  const insideOf = (id: string) =>
    fold.byGroup.inside.get(id) ?? fold.byCategory.inside.get(id) ?? undefined;
  const diffStates = new Map<string, string>();
  return {
    nodes: canvas.nodes.map((node): FoldedCard => {
      const groupId = fold.stubGroup.get(node.id);
      const inside = insideOf(node.id);
      if (groupId === undefined && inside === undefined) return node;
      return { ...node, folded: { groupId, inside: inside ?? 0 } };
    }),
    edges: canvas.edges.map((edge) => {
      const relations =
        fold.byGroup.byLine.get(edge)?.flatMap(asWritten) ?? fold.byCategory.byLine.get(edge);
      if (!relations) return edge;
      const line = mergedLine(edge, relations, labelOf, fold.edgeDiffState);
      if (fold.edgeDiffState) {
        // The fold of the pair mixes its `->` and `-->` lines, and the list does not.
        const states = (line.foldedRelations ?? []).map((r) => r.diffState ?? "unchanged");
        diffStates.set(edgeDiffKey(line), foldEdgeDiffStates(states));
      }
      return line;
    }),
    diffStates,
  };
}
