/**
 * Cross-system edges on the root view (#3440): the lines drawn between two
 * system frames after every frame has been placed and routed. Each frame's
 * collapse passes may fold the child an edge ends on into a stub, so the
 * frames record their folds as they are laid out and the edges re-anchor onto
 * them here (#1884 for groups, #2646 for categories).
 */
import type { KrsNode, KrsEdge } from "../types/ast.js";
import { unionEdgeFacets } from "../types/edge.js";
import { withChildAnchoredEdges } from "../view/anchored-edges.js";
import { frameCardsOf, type ViewSlice } from "../view/view-slice.js";
import { reseatOnTop } from "./port-bulge.js";
import { markParallelBundles } from "./edge-routing-bundles.js";
import { edgeDetailOf } from "./layout-edges.js";
import { seatStraightEnds, type PortResolver } from "./port-frame.js";
import { nodePathIdentityKey } from "../parser/node-path.js";
import type { ContainerRect, LayoutNode, LayoutEdge, Rect } from "./layout-types.js";

type RootSlice = Parameters<typeof frameCardsOf>[0] & Pick<ViewSlice, "crossSystemEdges">;

/** Where each system's folds sent its children, accumulated across systems. */
export interface CrossSystemRemap {
  /**
   * Endpoint id → collapse-stub id, so cross-system edges whose endpoint was
   * folded into a collapsed team re-anchor onto the stub instead of being
   * dropped (#1884; mirrors the single-system ghost-edge remap). Identity for
   * un-collapsed endpoints.
   * Keyed by `nodePathIdentityKey([<system id>, <child id>])`, not by the bare
   * child id: two systems may each hold a child of the same name, and since
   * #2646 they fold to *distinct* per-system stubs, so a bare key would let the
   * last system laid out decide where every other system's edge lands.
   */
  scoped: Map<string, string>;
  /**
   * The same folds keyed by bare child id, for the one endpoint whose system
   * cannot be established: compare mode keeps a *removed* cross-system edge from
   * the before slice, and the merged `systems` carry the after node's edges, so
   * that edge is in no system's list here. `null` marks a child id two systems
   * both fold, where the honest answer is "unknown" and the endpoint stays put
   * rather than anchoring onto an arbitrary system's stub.
   */
  unscoped: Map<string, string | null>;
  /**
   * The system each cross-system edge starts in. `viewSlice.crossSystemEdges`
   * is flattened across systems and does not carry that, and the source endpoint
   * has to re-anchor onto *its own* system's stub. Keyed by edge identity, since
   * `withChildAnchoredEdges` hands back the model's own edge objects rather than
   * copies: `Alpha.Ext -> Gamma.Cli` and `Beta.Ext -> Gamma.Cli` are equal as
   * text and belong to different systems. A miss (compare mode's removed edges)
   * falls through to the unscoped map above.
   */
  source: Map<KrsEdge, KrsNode>;
  /** The edges a frame draws itself ({@link claimFramePaths}). */
  drawnInFrame: Set<KrsEdge>;
}

export function createCrossSystemRemap(systems: readonly KrsNode[]): CrossSystemRemap {
  // Read from the declared set, not a frame's derived one: that keeps only edges
  // whose endpoints are both the frame's children, so every qualified target is
  // filtered out of it, and #2646's re-anchor would have no source system.
  const source = new Map<KrsEdge, KrsNode>();
  for (const sys of systems) {
    for (const edge of withChildAnchoredEdges(sys)) source.set(edge, sys);
  }
  return { scoped: new Map(), unscoped: new Map(), source, drawnInFrame: new Set() };
}

/**
 * Record one system's folded members → stub. Cross-system edges are a separate
 * list that neither collapse pass rewrites, so the re-anchor in
 * {@link layoutCrossSystemEdges} reads what each frame folded from here.
 * `foldEndpoint` is the frame's composed remap, category-first, matching the
 * order the two folds ran in: a category member that no longer exists cannot
 * also be folded into a group stub.
 */
export function recordSystemFolds(
  remap: CrossSystemRemap,
  sys: KrsNode,
  systemNodes: readonly KrsNode[],
  foldEndpoint: (id: string) => string,
): void {
  for (const n of systemNodes) {
    const mapped = foldEndpoint(n.id);
    if (mapped === n.id) continue;
    remap.scoped.set(nodePathIdentityKey([sys.id, n.id]), mapped);
    const prior = remap.unscoped.get(n.id);
    remap.unscoped.set(n.id, prior === undefined || prior === mapped ? mapped : null);
  }
}

/**
 * The edges of `viewSlice.crossSystemEdges` that stay inside `sys`: a path into
 * another card of the same system. The system's own frame draws them, placed and
 * routed with its other edges, so two edges of one pair do not land on one line
 * (#4019). Marks them as drawn, so {@link layoutCrossSystemEdges} leaves them out.
 * A path into the source's own content has no second card and stays there: a file
 * of all pages may have no page to draw it on (#3655).
 */
export function claimFramePaths(
  remap: CrossSystemRemap,
  viewSlice: RootSlice,
  sys: KrsNode,
): KrsEdge[] {
  // A frame's cards, not the system's children: compare mode keeps a removed card there.
  // A service expanded in place is held by its frame (#4096), and its domains are no
  // children of the system, which alone such an edge names.
  const holds = (system: KrsNode, id: string | undefined) => {
    const cards = frameCardsOf(viewSlice, viewSlice.systems.indexOf(system));
    return (
      cards.childNodes.some((c) => c.id === id && !cards.splicedCards.has(c.id)) ||
      cards.expandedFrames.some((frame) => frame.containerId === id)
    );
  };
  const own = viewSlice.crossSystemEdges.filter((edge) => {
    const card = edge.target?.[1];
    if (edge.target?.[0] !== sys.id || card === edge.from || !holds(sys, card)) return false;
    const source = remap.source.get(edge);
    if (source) return source === sys;
    // Compare mode's removed edge names no system: claim it only when this is
    // the one system with a card of that id.
    const holders = viewSlice.systems.filter((s) => holds(s, edge.from));
    return holders.length === 1 && holders[0] === sys;
  });
  for (const edge of own) remap.drawnInFrame.add(edge);
  return own;
}

/**
 * Anchors on the sides of the two cards that face each other (#4019). Systems
 * stand side by side in declaration order, so the target may be on the left. An
 * anchor on a far side would run the line behind its own card, which hides the
 * arrowhead.
 */
function facingAnchors(from: Rect, to: Rect): Pick<LayoutEdge, "fromPoint" | "toPoint"> {
  const toLeft = to.x < from.x;
  return {
    fromPoint: { x: toLeft ? from.x : from.x + from.width, y: from.y + from.height / 2 },
    toPoint: { x: toLeft ? to.x + to.width : to.x, y: to.y + to.height / 2 },
  };
}

/** What a cross-system edge ends on: a card, or the frame of a service expanded in place. */
interface End {
  key: string;
  rect: Rect;
  card?: LayoutNode;
}

/**
 * The root view's cross-system edges, from the placed cards in
 * `allLayoutNodes` (keyed by `nodePathIdentityKey([<system id>, <id>])`), in
 * `viewSlice.crossSystemEdges` order and already bundled per source system.
 */
export function layoutCrossSystemEdges(
  viewSlice: RootSlice,
  remap: CrossSystemRemap,
  allLayoutNodes: ReadonlyMap<string, LayoutNode>,
  /** The frames of the services expanded in place, under the key their card would have. */
  expandedRects: ReadonlyMap<string, ContainerRect>,
  ports: PortResolver | undefined,
): LayoutEdge[] {
  const out: LayoutEdge[] = [];
  // When a team is collapsed (#1884), an endpoint here may have been folded
  // into that team's stub — re-anchor onto the stub via the remap instead of
  // silently dropping the edge (mirrors the single-system ghost-edge remap;
  // TPL-1738: a collapsed node's edges must resolve both endpoints). De-dupe
  // *only* re-targeted edges (one stub can absorb several), so authored
  // parallel cross-system edges between two expanded nodes are untouched and
  // the un-collapsed path stays byte-identical.
  /** The cards each edge was drawn between, which its ids alone do not name across systems. */
  const endsOf = new Map<LayoutEdge, [End, End]>();
  const seenCrossStub = new Map<string, LayoutEdge>();
  /**
   * Identity unless *that system's* copy of `id` was folded into a stub. A known
   * system is answered from its own fold alone — a miss there means that system
   * did not fold this child, not that another system's stub will do.
   */
  const remapCrossEndpoint = (systemId: string | undefined, id: string): string =>
    (systemId !== undefined
      ? remap.scoped.get(nodePathIdentityKey([systemId, id]))
      : remap.unscoped.get(id)) ?? id;
  // Bare-id fallback for an endpoint whose system is unknown (a compare-mode
  // edge present only in the before slice has no source system): answer only
  // when exactly one card or expanded frame on the root carries that id, never guess between
  // two (#2917, TPL-1352 "decide the fallback").
  const byBareId = new Map<string, End | null>();
  const endByKey = new Map<string, End>();
  // An edge between systems starts at a child of its system, never at a domain card,
  // so those do not make an id ambiguous.
  const domainCards = new Set(
    viewSlice.systems.flatMap((sys, i) =>
      [...frameCardsOf(viewSlice, i).splicedCards.keys()].map((id) =>
        nodePathIdentityKey([sys.id, id]),
      ),
    ),
  );
  const addEnd = (id: string, end: End): void => {
    endByKey.set(end.key, end);
    if (domainCards.has(end.key)) return;
    byBareId.set(id, byBareId.has(id) ? null : end);
  };
  for (const [key, node] of allLayoutNodes) addEnd(node.id, { key, rect: node, card: node });
  for (const [key, rect] of expandedRects) addEnd(rect.nodeId ?? rect.id, { key, rect });
  const endIn = (systemId: string | undefined, id: string): End | undefined =>
    systemId !== undefined
      ? endByKey.get(nodePathIdentityKey([systemId, id]))
      : (byBareId.get(id) ?? undefined);
  // Cross-system edges are bundled per source system below; `from` is a bare
  // id, so one bundle over every system would fold two systems' same-named
  // `Api -> Other.Svc` together.
  const crossEdgesBySource = new Map<string | undefined, LayoutEdge[]>();
  for (const edge of viewSlice.crossSystemEdges) {
    if (remap.drawnInFrame.has(edge)) continue;
    const sourceSystem = remap.source.get(edge)?.id;
    const fromId = remapCrossEndpoint(sourceSystem, edge.from);
    // The root canvas draws a system's direct children only, so the target is
    // anchored on `path[1]` of the path view extraction resolved (#2577). For
    // the two-segment `Sys.Svc` that is the same id the first-dot split gave;
    // for a deeper target it is the service the target lives inside.
    const targetPath = edge.target ?? [edge.to];
    const toService = targetPath[1] ?? targetPath[0];
    // The target system is `targetPath[0]`, so the qualified key is on hand.
    const toServiceRemapped = remapCrossEndpoint(targetPath[0], toService);
    const retargeted = fromId !== edge.from || toServiceRemapped !== toService;
    const toField =
      toServiceRemapped !== toService ? `${targetPath[0]}.${toServiceRemapped}` : edge.to;
    const from = endIn(sourceSystem, fromId);
    // A two-segment target names its system in `targetPath[0]`; a one-segment
    // target (no system prefix) falls back to the unique bare id.
    const to = endIn(targetPath.length > 1 ? targetPath[0] : undefined, toServiceRemapped);
    if (!from || !to) continue;
    let stubKey: string | undefined;
    if (retargeted) {
      // Two systems may now each keep an `Api` card that reaches the same
      // stub (#2917), so the de-dupe identity carries the source system: only
      // edges folded within one source system merge. The kind is in it as in
      // the collapse passes, so a sync and an async edge stay two.
      stubKey = JSON.stringify([sourceSystem ?? null, fromId, toField, edge.kind]);
      const foldedInto = seenCrossStub.get(stubKey);
      if (foldedInto) {
        // The line stands for this edge too, so it is in its facets (#2544).
        foldedInto.facets = unionEdgeFacets(foldedInto.facets, edge.facets);
        continue;
      }
    }
    const le: LayoutEdge = {
      from: fromId,
      to: toField,
      fromKey: from.key,
      toKey: to.key,
      // A re-targeted edge stands for one-or-more real edges, so drop its label.
      label: retargeted ? undefined : edge.label,
      ...(retargeted ? { kind: edge.kind, facets: edge.facets } : edgeDetailOf(edge)),
      ...facingAnchors(from.rect, to.rect),
    };
    if (stubKey !== undefined) seenCrossStub.set(stubKey, le);
    endsOf.set(le, [from, to]);
    if (ports) seatStraightEnds(le, from.card, to.card, ports);
    out.push(le);
    const group = crossEdgesBySource.get(sourceSystem);
    if (group) group.push(le);
    else crossEdgesBySource.set(sourceSystem, [le]);
  }

  // The anchor resolver answers `from` (a bare id in the source system); the
  // qualified `to` (`Sys.Svc`) never resolved before either, so the nudge keeps
  // falling back to the chord perpendicular for it.
  for (const [sourceSystem, edges] of crossEdgesBySource) {
    const reseat = reseatOnTop((e, isFrom) => endsOf.get(e)?.[isFrom ? 0 : 1].card, ports);
    markParallelBundles(edges, (nodeId) => endIn(sourceSystem, nodeId)?.rect, reseat);
  }
  return out;
}
