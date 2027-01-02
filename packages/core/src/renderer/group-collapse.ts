import { displayGroupId } from "../types/group-key.js";
import type { KrsNode, KrsEdge } from "../types/ast.js";
import { unionEdgeFacets } from "../types/ast.js";
import { foldedEdge } from "./card-edge.js";
import { diffStateFolder, makeStubNode, type SwallowedEdges } from "./collapse-stub.js";

/**
 * Per-group collapse for the system-view "Group by: team" mode (Issue #1858,
 * P2a slice B). A collapsed *group* folds to a `<Team> (N)` stub **and
 * re-targets** every edge that crossed the group boundary onto the stub — so
 * collapsing all groups yields the readable group-dependency-DAG view
 * (design § "計測 5"), not a set of disconnected boxes. Category collapse
 * (`category-collapse.ts` `collapseCategories`, #1821) now uses the same
 * re-target strategy for the external/infra tiers (#1872).
 *
 * Structural over `ownerIndex` (node id → group), so it works before layout.
 */

/** Marker tag on a synthesized group-collapse stub. */
export const GROUP_STUB_TAG = "__group_stub__";

/**
 * Stable id of the stub that stands in for a collapsed group. `scope` (the
 * enclosing system id, in the multi-system root view) namespaces the id so a
 * team owning members in several systems yields a distinct stub per system
 * instead of colliding on one id (#1884). Omitted in the single-system view.
 */
export function groupStubId(groupId: string, scope?: string): string {
  return scope !== undefined
    ? `__group_collapsed_${scope}_${groupId}__`
    : `__group_collapsed_${groupId}__`;
}

function stubNode(
  groupId: string,
  count: number,
  scope: string | undefined,
  label: string | undefined,
): KrsNode {
  return makeStubNode({
    id: groupStubId(groupId, scope),
    kind: "service",
    // displayGroupId strips the scope qualifier of a scoped boundary's group
    // id (#2036) so the stub reads `<boundary> (N)`, not the encoded scope.
    label: `${label ?? displayGroupId(groupId)} (${count})`,
    tags: [GROUP_STUB_TAG],
  });
}

interface GroupCollapseResult {
  nodes: KrsNode[];
  edges: KrsEdge[];
  /** Stub id → the group it stands in for (so the caller can band/frame it). */
  stubGroup: Map<string, string>;
  /**
   * The endpoint remap this collapse applied to `edges` (member id → its group
   * stub id; identity for everything else). Exposed so callers can re-anchor
   * *other* id lists that reference the same members — e.g. the ghost-edge lists
   * on the ViewSlice that `collapseGroups` does not itself rewrite (#1874).
   * Identity when nothing collapsed.
   */
  remapEndpoint: (id: string) => string;
  /**
   * Diff state re-keyed onto the re-targeted stub edges, keyed by `edgeKey`,
   * the render lookup form (kind-less, matching `edge-layer.ts`). A stub
   * edge aggregates one-or-more original cross-group edges; its state is the
   * single original state when unambiguous, else `changed` (#1886, decision 2).
   * Only populated when a diff-state map is supplied AND something collapses;
   * only carries non-`unchanged` entries (an all-unchanged fold is left
   * undecorated, matching the pre-collapse render). Empty otherwise.
   */
  foldedEdgeDiffState: Map<string, string>;
  /**
   * What the collapse left out of `edges` one by one: the edges each re-targeted line
   * stands for, and the ones inside each stub, by its id (#4539).
   */
  swallowed: SwallowedEdges;
}

/**
 * Replace each collapsed group's member nodes with one stub, and re-target the
 * edges: an endpoint owned by a collapsed group becomes that group's stub;
 * edges that fall entirely inside one collapsed group are dropped, and the rest
 * are de-duplicated per `(from, to, kind)`. Returns the input unchanged when
 * nothing collapses.
 */
export function collapseGroups(
  nodes: readonly KrsNode[],
  edges: readonly KrsEdge[],
  ownerIndex: Map<string, string>,
  collapsed: ReadonlySet<string> | undefined,
  edgeDiffState?: ReadonlyMap<string, string>,
  /**
   * Namespaces the synthesized stub ids (the enclosing system id in the
   * multi-system root view) so a team spanning systems gets one stub per system
   * rather than a single colliding id (#1884). Omitted in the single-system view.
   */
  stubScope?: string,
  /**
   * Full declared membership for this canvas on the boundary axis (#2180).
   * Supplied, a node folds only when **every** boundary it belongs to here is
   * collapsed; omitted (the team axis, which is 1:1) the predicate reduces to
   * "this node's group is collapsed", exactly as before.
   */
  membership?: ReadonlyMap<string, readonly string[]>,
  /** What a stub is called, for a group whose id is not what its author calls it (#4540). */
  stubLabels?: ReadonlyMap<string, string>,
): GroupCollapseResult {
  const stubGroup = new Map<string, string>();
  if (!collapsed || collapsed.size === 0) {
    return {
      nodes: nodes as KrsNode[],
      edges: edges as KrsEdge[],
      stubGroup,
      remapEndpoint: (id) => id,
      foldedEdgeDiffState: new Map(),
      swallowed: { byLine: new Map(), inside: new Map() },
    };
  }

  /**
   * The stub a node folds into, or `null` when it stays visible.
   *
   * Collapse folds a *frame*, not a set of nodes (#2180, design Part C): a node
   * that also belongs to a boundary still expanded on this canvas keeps being
   * drawn, inside that expanded frame. Folding on the first collapsed
   * membership would let collapsing A silently empty an unrelated expanded B —
   * the operation and its effect would not match, and ADR-2036 established that
   * collapse state is per group.
   *
   * The node folds into the group it was *placed* in rather than its primary.
   * The two are the same unless #2176 promoted it to give a bandless boundary a
   * body, and the stub takes the place the node occupied — its band.
   */
  const collapsedGroupOf = (id: string): string | null => {
    const g = ownerIndex.get(id);
    if (g === undefined || !collapsed.has(g)) return null;
    const declared = membership?.get(id);
    if (declared !== undefined && declared.some((groupId) => !collapsed.has(groupId))) {
      return null;
    }
    return g;
  };

  const kept: KrsNode[] = [];
  const counts = new Map<string, number>();
  for (const node of nodes) {
    const g = collapsedGroupOf(node.id);
    if (g !== null) counts.set(g, (counts.get(g) ?? 0) + 1);
    else kept.push(node);
  }
  for (const [groupId, count] of counts) {
    // `counts` only ever holds ids seen at least once, so count >= 1 always —
    // which is also why a collapsed boundary whose members all stayed visible
    // through another expanded frame emits no stub at all rather than `A (0)`
    // (#2180). Nothing folded, so nothing stands in for it.
    kept.push(stubNode(groupId, count, stubScope, stubLabels?.get(groupId)));
    stubGroup.set(groupStubId(groupId, stubScope), groupId);
  }

  const remap = (id: string): string => {
    const g = collapsedGroupOf(id);
    return g !== null ? groupStubId(g, stubScope) : id;
  };
  const outEdges: KrsEdge[] = [];
  const stubEdges = new Map<string, KrsEdge>();
  const swallowed: SwallowedEdges = { byLine: new Map(), inside: new Map() };
  // The original diff states that fold onto each stub edge (#1886), re-keyed
  // by the render lookup form (`diffStateFolder`, shared with the category axis).
  const diffFold = diffStateFolder(edgeDiffState);
  for (const edge of edges) {
    const from = remap(edge.from);
    const to = remap(edge.to);
    if (from === edge.from && to === edge.to) {
      // Neither endpoint was collapsed: pass through untouched so authored
      // parallel edges (same from/to/kind, different labels) between two
      // expanded nodes all survive, and a pre-existing self-loop is kept.
      outEdges.push(edge);
      continue;
    }
    if (from === to) {
      // Both endpoints folded into the same stub.
      swallowed.inside.set(from, (swallowed.inside.get(from) ?? 0) + 1);
      continue;
    }
    // Re-key this re-targeted edge's diff state onto the stub edge (decoration
    // keyed on the pre-collapse endpoints would otherwise miss the stub id and
    // render undecorated - TPL-1886).
    diffFold.add(edge, from, to);
    const key = `${from} ${to} ${edge.kind}`;
    const foldedInto = stubEdges.get(key);
    if (foldedInto) {
      swallowed.byLine.get(foldedInto)?.push(edge);
      // Facet membership folds onto the stub edge the way diff state does just
      // above: it is a set, so the union is true of the bundle, and dropping it
      // with the duplicate would make collapsing a group take the overlay away
      // from edges the reader can no longer see individually (#2544).
      const merged = unionEdgeFacets(foldedInto.facets, edge.facets);
      if (merged !== undefined && merged.length > 0) foldedInto.facets = merged;
      continue;
    }
    const stub = foldedEdge(edge, from, to);
    stubEdges.set(key, stub);
    swallowed.byLine.set(stub, [edge]);
    outEdges.push(stub);
  }

  return {
    nodes: kept,
    edges: outEdges,
    stubGroup,
    remapEndpoint: remap,
    foldedEdgeDiffState: diffFold.folded(),
    swallowed,
  };
}
