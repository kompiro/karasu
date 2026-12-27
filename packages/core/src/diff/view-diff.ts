import type { KrsEdge, KrsNode } from "../types/ast.js";
import { edgeDiffKey, edgeKey, edgeKindKey } from "../view/edge-key.js";
import { bareIdView, nodePathRefId } from "../parser/node-path.js";
import { UNASSIGNED_SYSTEM_ID } from "../view/unassigned-system.js";
import {
  splicedPath,
  systemFrameKey,
  type DomainEdgeDetail,
  type ExpandedFrame,
  type GhostUser,
  type SystemFrameEdges,
  type ViewSlice,
} from "../view/view-slice.js";

export type DiffState = "unchanged" | "added" | "removed" | "changed";

export interface NodeDiffMeta {
  state: DiffState;
  changes?: {
    label?: { before?: string; after?: string };
    annotations?: { added: string[]; removed: string[] };
    description?: { before?: string; after?: string };
  };
}

export interface EdgeDiffMeta {
  state: DiffState;
  changes?: {
    /**
     * Set when both sides had an aggregated implicit edge between the same
     * service pair but the underlying constituent domain edges differ.
     */
    domainEdges?: {
      added: DomainEdgeDetail[];
      removed: DomainEdgeDetail[];
    };
  };
}

export interface DiffedView {
  /** Union ViewSlice — passed to the existing layout/render pipeline. */
  slice: ViewSlice;
  /**
   * Diff state keyed by node id. Includes ghost users, systems and the canvas
   * cards. Where cards in two system frames share an id, the entry is the one
   * `bareIdView` picks from {@link nodesByPath} (ADR-2934).
   */
  nodes: Map<string, NodeDiffMeta>;
  /**
   * The canvas cards' diff state keyed by the full path the layout stamps on
   * each card (`LayoutNode.path`, in `nodePathRefId` form), for every system
   * frame on the multi-system root (#3126). A card reads its own state here, so
   * `Admin.Api` no longer shows the state `nodes` holds for `Shop.Api` (#2934).
   * A ghost user is here under its own path too. System frames stay in `nodes`
   * only, and the other ghosts have no state.
   */
  nodesByPath: Map<string, NodeDiffMeta>;
  /**
   * Diff state of each edge under its {@link edgeDiffKey} (endpoints, kind and
   * authored label, #4102), and of each endpoint pair under its {@link edgeKey}:
   * the pair's one state when all its edges share it, `changed` when they
   * differ. The renderer reads an edge's own entry first (`edgeDiffStateOf`)
   * and falls back on the pair's.
   */
  edges: Map<string, EdgeDiffMeta>;
}

/**
 * The two keys of {@link DiffedView.edges}: `edgeDiffKey`, the compare-mode
 * identity of one edge (#4102), and `edgeKey`, the endpoint pair's. Defined in
 * `view/edge-key.ts` (#3111), so view extraction can key its dedup sets on the
 * same injective form without importing from `diff/`; re-exported here because
 * they are public API.
 */
export { edgeDiffKey, edgeKey } from "../view/edge-key.js";

function nodeChanges(before: KrsNode, after: KrsNode): NodeDiffMeta["changes"] | undefined {
  const out: NonNullable<NodeDiffMeta["changes"]> = {};
  if ((before.label ?? "") !== (after.label ?? "")) {
    out.label = { before: before.label, after: after.label };
  }
  const beforeAnn = new Set(before.annotations);
  const afterAnn = new Set(after.annotations);
  const added = [...afterAnn].filter((a) => !beforeAnn.has(a));
  const removed = [...beforeAnn].filter((a) => !afterAnn.has(a));
  if (added.length > 0 || removed.length > 0) {
    out.annotations = { added, removed };
  }
  const beforeDesc = before.properties.description;
  const afterDesc = after.properties.description;
  if ((beforeDesc ?? "") !== (afterDesc ?? "")) {
    out.description = { before: beforeDesc, after: afterDesc };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * The full path the layout stamps on a canvas card of `slice` (`LayoutNode.path`):
 * the canvas scope plus the card's id, with the expanded service in between for
 * a domain spliced in by in-place expansion (#1921 / #2917). The same rule as
 * layout's `canvasPathOf` and, on the multi-system root, the primary frame's
 * `framePathOf`, whose scope is the first system, or nothing for the "Unassigned"
 * pseudo-system (its children are top-level nodes).
 */
function canvasCardPathOf(slice: ViewSlice): (id: string) => string[] {
  const container = slice.containerNode;
  const scope =
    container === null ||
    (container.id === UNASSIGNED_SYSTEM_ID && slice.ancestorChain.length === 0)
      ? []
      : [...slice.ancestorChain.map((n) => n.id), container.id];
  return (id) => [...scope, ...splicedPath(slice, id)];
}

/**
 * The full path the layout stamps on a card of a non-primary system frame on
 * the multi-system root: the system plus the child id, or the id alone in the
 * "Unassigned" pseudo-system (its children are top-level nodes). The same rule
 * as `layoutMultipleSystems`' `framePathOf`; in-place expansion is primary-only,
 * so only that frame passes the `expanded` slice.
 */
function frameCardPathOf(
  systemId: string,
  expanded: Pick<ViewSlice, "splicedCards"> = {},
): (id: string) => string[] {
  const scope = systemId === UNASSIGNED_SYSTEM_ID ? [] : [systemId];
  return (id) => [...scope, ...splicedPath(expanded, id)];
}

/**
 * The frames of the services expanded in place on either side. A domain that only
 * before has is a card of the canvas too, so its service's frame has to hold it, and
 * a removed service still needs its frame for the edges that ended on it (#4383).
 */
function unionExpandedFrames(
  before: readonly ExpandedFrame[],
  after: readonly ExpandedFrame[],
): ExpandedFrame[] {
  const union = new Map(after.map((frame) => [frame.containerId, frame]));
  for (const frame of before) {
    const kept = union.get(frame.containerId);
    const memberIds = [...new Set([...(kept?.memberIds ?? []), ...frame.memberIds])];
    union.set(frame.containerId, { ...(kept ?? frame), memberIds });
  }
  return [...union.values()];
}

function diffNodeArray(
  before: readonly KrsNode[],
  after: readonly KrsNode[],
  /**
   * Where each node's state is recorded: by bare id, or, for canvas cards, by
   * the card path (the bare view is then derived from it, see
   * {@link diffSystemViewSlices}).
   */
  record: Map<string, NodeDiffMeta> | ((id: string, meta: NodeDiffMeta) => void),
  /** What pairs the nodes of the two sides. Cards of one canvas pair by id. */
  keyOf: (nodes: readonly KrsNode[], index: number) => string = (nodes, i) => nodes[i].id,
): KrsNode[] {
  const beforeByKey = new Map(before.map((n, i) => [keyOf(before, i), n]));
  const merged: KrsNode[] = [];
  const seen = new Set<string>();
  const set =
    typeof record === "function"
      ? record
      : (id: string, meta: NodeDiffMeta) => record.set(id, meta);

  // Iterate in `after` order first so the union slice presents the new structure.
  for (const [i, node] of after.entries()) {
    const key = keyOf(after, i);
    const prev = beforeByKey.get(key);
    if (prev === undefined) {
      set(node.id, { state: "added" });
      merged.push(node);
    } else {
      const changes = nodeChanges(prev, node);
      // Annotation-only changes are rendered as a badge diff (D-2 in the design
      // doc / Issue #738): the node body stays `unchanged` so figures with
      // frequent annotation churn remain readable, while `changes.annotations`
      // is still carried forward for the renderer and detail panel.
      const bodyChanged = changes !== undefined && (changes.label || changes.description);
      set(node.id, { state: bodyChanged ? "changed" : "unchanged", changes });
      merged.push(node);
    }
    seen.add(key);
  }
  // Append removed nodes preserving their original order.
  for (const [i, node] of before.entries()) {
    if (seen.has(keyOf(before, i))) continue;
    set(node.id, { state: "removed" });
    merged.push(node);
  }
  return merged;
}

function diffEdgeArray(
  before: readonly KrsEdge[],
  after: readonly KrsEdge[],
  diff: Map<string, EdgeDiffMeta>,
): KrsEdge[] {
  return pairEdgesOneByOne(before, after, diff).map(({ edge }) => withoutCyclic(edge));
}

/**
 * Pair the edges of two sides one by one, write each edge's state under its
 * `edgeDiffKey` and each endpoint pair's folded state under its `edgeKey`, and
 * return the union: the after side's edges, then the before side's leftovers.
 *
 * Each edge is paired by its own identity, not by its endpoints alone (#4102):
 * two edges between the same two nodes are ordinary input, and pairing by the
 * pair gave all of them one state. An edge whose label or kind changed has no
 * partner and reads as removed and added (kompiro's decision on #4102, and on
 * #4175 for the deploy view). Counted, so a second copy of an identical edge
 * pairs with a second copy.
 */
export function pairEdgesOneByOne<E extends Parameters<typeof edgeDiffKey>[0]>(
  before: readonly E[],
  after: readonly E[],
  diff: Map<string, EdgeDiffMeta>,
): Array<{ edge: E; state: DiffState }> {
  const unpaired = new Map<string, number>();
  for (const edge of before) {
    const key = edgeDiffKey(edge);
    unpaired.set(key, (unpaired.get(key) ?? 0) + 1);
  }
  const union: Array<{ edge: E; state: DiffState }> = [];
  const own = new Map<string, EdgeDiffMeta>();
  const byPair = new Map<string, DiffState[]>();
  const record = (edge: E, state: DiffState) => {
    // Copies of one identical edge share a key; one that is still there keeps it
    // `unchanged` rather than the last copy deciding.
    const key = edgeDiffKey(edge);
    if (own.get(key)?.state !== "unchanged") own.set(key, { state });
    const pair = edgeKey(edge);
    byPair.set(pair, [...(byPair.get(pair) ?? []), state]);
    union.push({ edge, state });
  };

  for (const edge of after) {
    const key = edgeDiffKey(edge);
    const left = unpaired.get(key) ?? 0;
    if (left > 0) unpaired.set(key, left - 1);
    record(edge, left > 0 ? "unchanged" : "added");
  }
  for (const edge of before) {
    const key = edgeDiffKey(edge);
    const left = unpaired.get(key) ?? 0;
    if (left === 0) continue;
    unpaired.set(key, left - 1);
    record(edge, "removed");
  }
  for (const [key, meta] of own) diff.set(key, meta);
  for (const [pair, states] of byPair) diff.set(pair, { state: foldPairStates(states) });
  return union;
}

/**
 * The state of a pair as a whole, for readers that know only the pair: one state
 * when every edge of it has that state, `changed` when they differ.
 */
function foldPairStates(states: readonly DiffState[]): DiffState {
  const distinct = new Set(states);
  return distinct.size === 1 ? states[0] : "changed";
}

/**
 * A diff does not draw cycles (#2791): a removed edge would bring the before
 * side's verdict while diff reports only the after side's warnings, and the
 * cyclic red is the "removed" red. Only a flagged edge is copied. Layout looks
 * cross-system edges up by object identity (`crossSystemSource`), so copying
 * every edge would send them all to the unscoped fallback.
 */
function withoutCyclic(edge: KrsEdge): KrsEdge {
  if (!edge.cyclic) return edge;
  const { cyclic: _cyclic, ...rest } = edge;
  return rest;
}

/**
 * Identity of one constituent domain edge within an aggregated edge. Local to
 * this module and never read back as text, so JSON is enough to keep it
 * injective: a `${from}->${to}#${label}` join let a quoted id carrying `->`
 * or `#` stand for a different pair (#2819).
 */
function detailKey(d: DomainEdgeDetail): string {
  return JSON.stringify([d.fromDomainId, d.toDomainId, d.label ?? ""]);
}

/**
 * For each derived service edge present in both slices, an aggregate or a
 * single passthrough (#4179), set-diff the constituent domain edges. Produces a union detail map annotated with
 * per-row diffState and, when the set differs, updates the owning edge's
 * diff meta to `changed` with a `changes.domainEdges` payload.
 */
function diffImplicitEdgeDetails(
  before: ReadonlyMap<string, DomainEdgeDetail[]>,
  after: ReadonlyMap<string, DomainEdgeDetail[]>,
  edgeDiff: Map<string, EdgeDiffMeta>,
  edges: readonly KrsEdge[],
): Map<string, DomainEdgeDetail[]> {
  const merged = new Map<string, DomainEdgeDetail[]>();
  const keys = new Set<string>([...before.keys(), ...after.keys()]);
  // The details map is keyed `edgeKindKey` (derived-edges' `groupKey`). Its
  // diff state lives under the keys of the same edge, so map one to the other
  // through the edges themselves: cutting the detail key at its first `#`
  // misreads an endpoint that carries `#` or `->` (#2819).
  const ownerOf = new Map<string, KrsEdge>();
  for (const edge of edges) {
    ownerOf.set(edgeKindKey(edge), edge);
  }

  for (const key of keys) {
    const b = before.get(key);
    const a = after.get(key);
    const owner = ownerOf.get(key);

    if (b === undefined || a === undefined) {
      // Only one side has details. Leave the underlying edge's state as-is
      // (diffEdgeArray already classified it as added/removed). The detail
      // rows are preserved with the parent state so the panel can still list
      // them.
      const parentState = a === undefined ? "removed" : "added";
      const source = a ?? b!;
      merged.set(
        key,
        source.map((d) => ({ ...d, diffState: parentState })),
      );
      continue;
    }

    const beforeKeys = new Map(b.map((d) => [detailKey(d), d]));
    const afterKeys = new Map(a.map((d) => [detailKey(d), d]));
    const added: DomainEdgeDetail[] = [];
    const removed: DomainEdgeDetail[] = [];
    const rows: DomainEdgeDetail[] = [];

    for (const d of a) {
      if (beforeKeys.has(detailKey(d))) {
        rows.push({ ...d, diffState: "unchanged" });
      } else {
        const withState: DomainEdgeDetail = { ...d, diffState: "added" };
        rows.push(withState);
        added.push(d);
      }
    }
    for (const d of b) {
      if (!afterKeys.has(detailKey(d))) {
        const withState: DomainEdgeDetail = { ...d, diffState: "removed" };
        rows.push(withState);
        removed.push(d);
      }
    }
    merged.set(key, rows);

    if ((added.length > 0 || removed.length > 0) && owner !== undefined) {
      // The edge's own entry, which the renderer reads first (#4102), and its
      // pair's, which an unchanged pair now folds to `changed` with it.
      for (const diffKey of [edgeDiffKey(owner), edgeKey(owner)]) {
        const meta = edgeDiff.get(diffKey);
        if (meta && meta.state === "unchanged") {
          edgeDiff.set(diffKey, {
            state: "changed",
            changes: { domainEdges: { added, removed } },
          });
        }
      }
    }
  }

  return merged;
}

/**
 * The users of both sides. One user has one key on both, and no other card has it,
 * as `extractComparedViews` keys them (#4346).
 */
function diffGhostUsers(
  before: ViewSlice,
  after: ViewSlice,
  nodeDiff: Map<string, NodeDiffMeta>,
  nodeDiffByPath: Map<string, NodeDiffMeta>,
  edgeDiff: Map<string, EdgeDiffMeta>,
): Pick<ViewSlice, "ghostUsers" | "ghostUserEdges"> {
  const byKey = new Map(after.ghostUsers.map((user) => [user.key, user]));
  for (const user of before.ghostUsers) if (!byKey.has(user.key)) byKey.set(user.key, user);
  const keyed = ({ node, key }: GhostUser): KrsNode => ({ ...node, id: key });
  diffNodeArray(before.ghostUsers.map(keyed), after.ghostUsers.map(keyed), (key, meta) => {
    nodeDiff.set(key, meta);
    // By path too, so a removed user keeps the style and the facets it had.
    nodeDiffByPath.set(nodePathRefId(byKey.get(key)!.path), meta);
  });
  return {
    ghostUsers: [...byKey.values()],
    ghostUserEdges: diffEdgeArray(before.ghostUserEdges, after.ghostUserEdges, edgeDiff),
  };
}

/**
 * Merge the per-system-frame edge sets of the two slices (#2756), frame by frame.
 *
 * Needed because the multi-system layout reads `systemEdges`, not `childEdges`:
 * without the merge, compare mode on a multi-system root would hand the layout
 * only the `after` frames, and every *removed* derived edge would vanish from the
 * drawing — the same silent drop this fix is closing, re-opened one mode over.
 *
 * A frame present on one side only is carried through as-is, so a system added or
 * deleted between the two revisions keeps its edges. `undefined` when neither
 * slice has frames, which is every view but the root one.
 */
/** Stand-in for the missing side of a frame that exists in only one revision. */
const EMPTY_DETAILS: ReadonlyMap<string, DomainEdgeDetail[]> = new Map();

function diffSystemFrames(
  before: ViewSlice,
  after: ViewSlice,
  edgeDiff: Map<string, EdgeDiffMeta>,
): ReadonlyMap<string, SystemFrameEdges> | undefined {
  const b = before.systemEdges;
  const a = after.systemEdges;
  if (!b && !a) return undefined;
  const merged = new Map<string, SystemFrameEdges>();
  for (const frame of new Set([...(b?.keys() ?? []), ...(a?.keys() ?? [])])) {
    // Diff this frame into a map of its own, then fold it into the shared one.
    // The frame-scoped copy is what the layout reads: the shared map is keyed by
    // `${from}->${to}` with no system in it, so when two frames both hold an
    // `Api->Store` the second frame diffed overwrites the first and a removal in
    // one system reads back as `unchanged` (#2756). The shared map is still
    // filled, for the single-system path and the consumers keyed off it.
    //
    // A frame on one side only — a system added or deleted between the revisions
    // — diffs against an empty stand-in rather than being passed through. Passing
    // it through left its edges with no state of their own, so they fell back to
    // the shared map, and a system added beside one that already held the same
    // edge id rendered `unchanged` instead of `added`. Going through the same
    // helper answers it without a second way to build the same keys.
    const bf = b?.get(frame);
    const af = a?.get(frame);
    const frameDiff = new Map<string, EdgeDiffMeta>();
    const edges = diffEdgeArray(bf?.edges ?? [], af?.edges ?? [], frameDiff);
    const implicitEdgeDetails = diffImplicitEdgeDetails(
      bf?.implicitEdgeDetails ?? EMPTY_DETAILS,
      af?.implicitEdgeDetails ?? EMPTY_DETAILS,
      frameDiff,
      edges,
    );
    for (const [key, meta] of frameDiff) edgeDiff.set(key, meta);
    merged.set(frame, {
      edges,
      implicitEdgeDetails,
      edgeDiffState: new Map([...frameDiff].map(([key, meta]) => [key, meta.state])),
    });
  }
  return merged;
}

/**
 * Produce a union ViewSlice of two system view slices plus per-element diff state.
 *
 * The merged slice contains every node and edge from either side, ordered with
 * the "after" elements first, so the existing layout engine lays out a single
 * graph in which unchanged elements have stable positions while added/removed
 * elements appear in the same neighborhood as their context.
 *
 * On the multi-system root every system frame diffs its own children, paired
 * with the same system on the other side by id and never by position (#3126,
 * TPL-3126): each slice's `childNodes` holds *its own* `systems[0]`'s children,
 * so pairing the two lists compared two different systems as soon as the first
 * system was added or removed. A frame on one side only diffs against an empty
 * counterpart, the way {@link diffSystemFrames} does for edges.
 *
 * `ranking` (`KrsFile.nodePathRanking`) decides which card answers a bare id
 * when cards in two frames share it (ADR-2934). Without it the tie falls to the
 * path's key text.
 *
 * Aggregated implicit edges, ghost domains/systems, and resource label maps
 * are taken from `after` for now — refining their diff semantics is tracked
 * separately (see ADR-650).
 *
 * The ghosts of the two slices are taken as they are keyed. `extractComparedViews`
 * keys them apart from the cards of both sides (#4346); slices extracted one by one
 * may share an id between a card of one side and a ghost of the other.
 */
export function diffSystemViewSlices(
  before: ViewSlice,
  after: ViewSlice,
  ranking: ReadonlyMap<string, readonly (readonly string[])[]> = new Map(),
): DiffedView {
  const nodeDiffByPath = new Map<string, NodeDiffMeta>();
  const edgeDiff = new Map<string, EdgeDiffMeta>();
  const recordCard =
    (pathOf: (id: string) => string[]) =>
    (id: string, meta: NodeDiffMeta): void => {
      nodeDiffByPath.set(nodePathRefId(pathOf(id)), meta);
    };

  // Systems first, so each frame's pair is known. Their bare states are written
  // after the cards' bare view below, as they always were.
  const systemDiff = new Map<string, NodeDiffMeta>();
  const unionSystems = diffNodeArray(before.systems, after.systems, systemDiff, systemFrameKey);
  const byFrame = (systems: readonly KrsNode[]) =>
    new Map(systems.map((s, i) => [systemFrameKey(systems, i), s]));
  const beforeSystems = byFrame(before.systems);
  const afterSystems = byFrame(after.systems);

  // The primary frame stays in `childNodes`, which carries in-place expansion
  // (#1921). Its before side is the same system's: `before.childNodes` only when
  // before's first system is that system too. Keyed by the path the layout will
  // stamp on each card of the union slice, whose canvas scope and expanded
  // frames are the after side's (see `slice` below), so a removed card is keyed
  // the way it is drawn.
  const primary = unionSystems[0];
  const beforePrimaryChildren =
    primary === undefined || before.systems[0]?.id === primary.id
      ? before.childNodes
      : (beforeSystems.get(primary.id)?.children ?? []);
  // When after has no system at all (the whole model was deleted), the primary
  // is a before-only system and after's canvas scope says nothing about it. The
  // multi-system layout then scopes the frame by the system, as it does every
  // frame; a lone system goes through the single-canvas layout, which scopes it
  // by after's (empty) container like any other card.
  // A domain of an expanded service that only before has is a card here as well.
  const splicedCards = new Map([...(before.splicedCards ?? []), ...(after.splicedCards ?? [])]);
  const primaryPathOf =
    primary !== undefined && after.systems.length === 0 && unionSystems.length > 1
      ? frameCardPathOf(primary.id, { splicedCards })
      : canvasCardPathOf({ ...after, splicedCards });
  const childNodes = diffNodeArray(
    beforePrimaryChildren,
    after.childNodes,
    recordCard(primaryPathOf),
  );
  // Every other frame: the layout places `sys.children`, so the union system
  // node carries the union of the frame's children, removed ones included.
  const systems = unionSystems.map((sys, i) => {
    if (i === 0) return sys;
    const key = systemFrameKey(unionSystems, i);
    const children = diffNodeArray(
      beforeSystems.get(key)?.children ?? [],
      afterSystems.get(key)?.children ?? [],
      recordCard(frameCardPathOf(sys.id)),
    );
    return { ...sys, children };
  });

  const nodeDiff = bareIdView(nodeDiffByPath, ranking);
  for (const [id, meta] of systemDiff) nodeDiff.set(id, meta);
  const childEdges = diffEdgeArray(before.childEdges, after.childEdges, edgeDiff);
  const crossSystemEdges = diffEdgeArray(before.crossSystemEdges, after.crossSystemEdges, edgeDiff);
  const { ghostUsers, ghostUserEdges } = diffGhostUsers(
    before,
    after,
    nodeDiff,
    nodeDiffByPath,
    edgeDiff,
  );

  const slice: ViewSlice = {
    containerNode: after.containerNode,
    childNodes,
    childEdges,
    ancestorChain: after.ancestorChain,
    ghostUsers,
    ghostUserEdges,
    systems,
    crossSystemEdges,
    ghostSystems: after.ghostSystems,
    ghostSystemEdges: after.ghostSystemEdges,
    callerGhostSystems: after.callerGhostSystems,
    callerGhostSystemEdges: after.callerGhostSystemEdges,
    ghostDomains: after.ghostDomains,
    ghostDomainEdges: after.ghostDomainEdges,
    ghostEntities: after.ghostEntities,
    ghostEntityEdges: after.ghostEntityEdges,
    resourceLabelMap: after.resourceLabelMap,
    resourceInferredTagsMap: after.resourceInferredTagsMap,
    implicitEdgeDetails: diffImplicitEdgeDetails(
      before.implicitEdgeDetails,
      after.implicitEdgeDetails,
      edgeDiff,
      [...childEdges, ...crossSystemEdges, ...ghostUserEdges],
    ),
    systemEdges: diffSystemFrames(before, after, edgeDiff),
    expandedFrames: unionExpandedFrames(before.expandedFrames, after.expandedFrames),
    splicedCards,
  };

  return { slice, nodes: nodeDiff, nodesByPath: nodeDiffByPath, edges: edgeDiff };
}
