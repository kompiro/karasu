import type { KrsEdge, KrsNode } from "../types/ast.js";
import {
  cardEdgeStyleKey,
  edgeDiffStateOf,
  foldedEdge,
  UNCONFIRMED_MARKS,
  type CardEdge,
  type FoldedGroup,
  type FoldedRelation,
} from "./card-edge.js";

/** A card of the canvas; `folded` on the one that stands for a group. */
export type FoldedCard = KrsNode & { folded?: FoldedGroup };

const marksOf = (edge: CardEdge) => UNCONFIRMED_MARKS.filter((mark) => edge.tags.includes(mark));

/**
 * The one line drawn for `edges`, which fold onto the same two cards (#4539). It says how
 * many relations it stands for, or what the only one says. It looks confirmed only when
 * every relation is: otherwise it is drawn like the first with the strongest mark.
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
    ...(look ? { strokeStyleKey: cardEdgeStyleKey(look) } : {}),
  };
}

/**
 * A canvas with folded groups, where each re-targeted line lists the relations it stands
 * for and each folded card says how many are inside it, so none is lost (TPL-3022).
 */
export function listFolded(
  canvas: { nodes: readonly KrsNode[]; edges: readonly KrsEdge[] },
  fold: {
    /** The cards before the fold. */
    members: readonly KrsNode[];
    stubGroup: ReadonlyMap<string, string>;
    /** The relations of each line that ends on a folded card. */
    relationsOf: ReadonlyMap<KrsEdge, KrsEdge[]>;
    /** How many relations run inside each folded card. */
    inside: ReadonlyMap<string, number>;
    edgeDiffState: ReadonlyMap<string, string> | undefined;
  },
): { nodes: KrsNode[]; edges: KrsEdge[] } {
  const labels = new Map(fold.members.map((node) => [node.id, node.label ?? node.id]));
  const labelOf = (id: string) => labels.get(id) ?? id;
  return {
    nodes: canvas.nodes.map((node): FoldedCard => {
      const groupId = fold.stubGroup.get(node.id);
      if (groupId === undefined) return node;
      return { ...node, folded: { groupId, inside: fold.inside.get(node.id) ?? 0 } };
    }),
    edges: canvas.edges.map((edge) => {
      const relations = fold.relationsOf.get(edge);
      return relations ? mergedLine(edge, relations, labelOf, fold.edgeDiffState) : edge;
    }),
  };
}
