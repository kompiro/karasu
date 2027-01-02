import { INFRA_KIND_SET, unionEdgeFacets, type KrsNode, type KrsEdge } from "../types/ast.js";
import { foldedEdge } from "./card-edge.js";
import { diffStateFolder, makeStubNode, type SwallowedEdges } from "./collapse-stub.js";

/**
 * Collapsible node categories on the system view (Issue #1821, design
 * ADR-1821). A category groups the dependency-tier nodes
 * a reader may want to fold away to cut horizontal density:
 *
 * - `infra` — shared infra blocks (`database` / `queue` / `storage`)
 * - `external` — `[external]`-tagged service nodes
 *
 * Identification mirrors `systemTier()` in `layer-assignment.ts` so the two stay in sync
 * (TPL-1415: the infra-kind / `[external]`-tag vocabulary has one source
 * of truth).
 */
export type CategoryId = "external" | "infra";

/**
 * Marker tag on a synthesized collapse stub. The renderer draws a stub node
 * (⊕ + count) instead of a normal card when it sees this tag (Issue #1821).
 */
export const CATEGORY_STUB_TAG = "__category_stub__";

/**
 * Which collapsible category a system-view node belongs to, or `null`.
 * Structural so it works on both `KrsNode` (pre-layout filtering) and
 * `LayoutNode` (post-layout grouping for the ⊖ control and hover frame).
 */
export function categoryOf(node: { kind: string; tags?: readonly string[] }): CategoryId | null {
  if (INFRA_KIND_SET.has(node.kind)) return "infra";
  if (node.tags?.includes("external")) return "external";
  return null;
}

/**
 * Stable id of the stub that stands in for a collapsed category. `scope` (the
 * enclosing system id, in the multi-system root view) namespaces the id so two
 * systems that each fold a category yield a distinct stub per system instead of
 * colliding on one id and overwriting each other in the layout's node map
 * (#2646; same reason `groupStubId` takes a scope, #1884). Omitted in the
 * single-system view, whose stub ids stay `__collapsed_<category>__`.
 */
export function stubId(category: CategoryId, scope?: string): string {
  return scope !== undefined ? `__collapsed_${scope}_${category}__` : `__collapsed_${category}__`;
}

/**
 * Build the stub node for a collapsed category. The stub reuses a real node
 * kind so `systemTier()` places it in the same tier as the nodes it replaces —
 * `database` (infra tier) for `infra`, `service` + `[external]` (external tier)
 * for `external` — and carries `CATEGORY_STUB_TAG` so the renderer knows to draw
 * the ⊕ placeholder. The count is encoded in the label (e.g. `Infra (4)`).
 */
function stubNode(category: CategoryId, count: number, scope?: string): KrsNode {
  if (category === "infra") {
    return makeStubNode({
      id: stubId(category, scope),
      kind: "database",
      label: `Infra (${count})`,
      tags: [CATEGORY_STUB_TAG],
    });
  }
  return makeStubNode({
    id: stubId(category, scope),
    kind: "service",
    label: `External (${count})`,
    tags: [CATEGORY_STUB_TAG, "external"],
  });
}

interface CategoryCollapseResult {
  nodes: KrsNode[];
  edges: KrsEdge[];
  /**
   * The endpoint remap this collapse applied to `edges` (a collapsed-category
   * member id → its category stub id; identity otherwise). Exposed so callers
   * can re-anchor *other* id lists that reference the same members — e.g. the
   * ghost-edge lists on the ViewSlice — the way `collapseGroups` does (#1874).
   * Identity when nothing collapsed.
   */
  remapEndpoint: (id: string) => string;
  /**
   * Diff state re-keyed onto the re-targeted stub edges, the way
   * `collapseGroups` returns it (#1886): keyed by `edgeKey`, non-`unchanged`
   * folds only, empty unless a diff map is given and something collapses.
   */
  foldedEdgeDiffState: Map<string, string>;
  /**
   * What the collapse left out of `edges` one by one: the edges each re-targeted line
   * stands for, and the ones inside each stub, by its id (#4539).
   */
  swallowed: SwallowedEdges;
}

/**
 * Replace each collapsed category's nodes with a single stub and **re-target**
 * every edge that crossed the category boundary onto the stub — mirroring
 * `collapseGroups` (#1858). An endpoint in a collapsed category becomes that
 * category's stub; edges fully inside one collapsed category fold to a self-loop
 * and are dropped; the rest are de-duplicated per `(from, to, kind)`. So
 * collapsing external/infra keeps the "who depends on the external/infra layer"
 * edges as aggregation trunks to the stub, instead of dropping them (which is
 * what folding the node list alone used to do). Returns the input unchanged when
 * nothing collapses.
 */
export function collapseCategories(
  nodes: readonly KrsNode[],
  edges: readonly KrsEdge[],
  collapsed: ReadonlySet<CategoryId> | undefined,
  /**
   * Namespaces the synthesized stub ids (the enclosing system id in the
   * multi-system root view) so each system's fold gets its own stub instead of
   * one colliding id (#2646). Omitted in the single-system view.
   */
  stubScope?: string,
  /** Per-edge diff state keyed by `edgeKey` (compare mode), folded onto the stub edges. */
  edgeDiffState?: ReadonlyMap<string, string>,
): CategoryCollapseResult {
  if (!collapsed || collapsed.size === 0) {
    return {
      nodes: nodes as KrsNode[],
      edges: edges as KrsEdge[],
      remapEndpoint: (id) => id,
      foldedEdgeDiffState: new Map(),
      swallowed: { byLine: new Map(), inside: new Map() },
    };
  }
  const catOfId = new Map<string, CategoryId>();
  const kept: KrsNode[] = [];
  const counts = new Map<CategoryId, number>();
  for (const node of nodes) {
    const cat = categoryOf(node);
    if (cat !== null && collapsed.has(cat)) {
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
      catOfId.set(node.id, cat);
    } else {
      kept.push(node);
    }
  }
  for (const cat of collapsed) {
    const count = counts.get(cat) ?? 0;
    if (count > 0) kept.push(stubNode(cat, count, stubScope));
  }

  const remap = (id: string): string => {
    const cat = catOfId.get(id);
    return cat !== undefined ? stubId(cat, stubScope) : id;
  };
  const outEdges: KrsEdge[] = [];
  const stubEdges = new Map<string, KrsEdge>();
  const swallowed: SwallowedEdges = { byLine: new Map(), inside: new Map() };
  // Same re-keying as the group axis (#1886): a stub edge into `Infra (N)` keeps
  // the diff state of the edges it stands for instead of drawing undecorated.
  const diffFold = diffStateFolder(edgeDiffState);
  for (const edge of edges) {
    const from = remap(edge.from);
    const to = remap(edge.to);
    if (from === edge.from && to === edge.to) {
      // Neither endpoint collapsed: pass through untouched so authored parallel
      // edges between two surviving nodes all survive, along with self-loops.
      outEdges.push(edge);
      continue;
    }
    if (from === to) {
      // Both endpoints folded into the same stub.
      swallowed.inside.set(from, (swallowed.inside.get(from) ?? 0) + 1);
      continue;
    }
    diffFold.add(edge, from, to);
    const key = `${from} ${to} ${edge.kind}`;
    const foldedInto = stubEdges.get(key);
    if (foldedInto) {
      swallowed.byLine.get(foldedInto)?.push(edge);
      // De-duplication keeps one line per pair, but facet membership is a set,
      // so the dropped duplicates fold into it instead of vanishing — otherwise
      // collapsing a category takes the overlay away from edges the reader can
      // no longer see individually (#2544, same fold `foldFacetMembership` does
      // for the nodes).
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
    remapEndpoint: remap,
    foldedEdgeDiffState: diffFold.folded(),
    swallowed,
  };
}
