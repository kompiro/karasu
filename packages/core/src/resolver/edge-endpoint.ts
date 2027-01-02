// ---------------------------------------------------------------------------
// Edge endpoint resolution (#2577, slice E of #2088).
//
// The last of the nine reference sites to move onto the shared suffix rule.
// It is also the only one that meets an existing *scope* rule head-on:
// ADR-2075 binds an endpoint to the peers of the block the edge is declared
// in, while the suffix rule by itself would let a reference reach anywhere.
//
// The two are reconciled by filtering, not by exempting. A qualified endpoint
// is not an escape hatch: to point inside another system you **name that
// system and descend from it**, so a qualified reference is the whole path
// from a top-level root down to the target. That is ADR-104's two-segment
// cross-system notation generalised along depth, and it leaves reach
// determined by structure rather than by spelling.
//
// A bare endpoint keeps ADR-2075's verdict verbatim — its scope is `peers(C)`.
// Together the two make the change non-destructive: every qualified endpoint
// that parsed before the cap lift is `TopLevelSystem.Child`, which is
// root-anchored by construction, so no existing model changes verdict.
//
// Anchoring is what keeps every accepted form drawable, so the condition is
// exactly the one the ghost renderer can satisfy: a path rooted at a `system`.
// A reference descending from a non-root peer (`Checkout.Payment` written
// beside `Checkout`), or one rooted at a top-level orphan (`Billing.Invoice`,
// where `Billing` is a bare `domain`), names a node no ghost frame can hold —
// so admitting it would resolve a reference the view then drops in silence,
// which is what TPL-2075 forbids. Both are reported instead.
//
// Callers: `resolver/edge-scope-warnings.ts` (the scope / ambiguity
// diagnostics), `view/view-extract.ts` (cross-system edges) and
// `view/ghost-synthesis.ts` (ghost systems), which used to split on the first
// dot and anchor `[systemId, directChild]` — the assumption this module retires.
// ---------------------------------------------------------------------------

import type { KrsEdge, KrsFile, KrsNode, NodeIdPath } from "../types/ast.js";
import {
  collectDeclaredNodePaths,
  type DeclaredNodePath,
  type IndexedNodePath,
} from "../parser/declared-node-paths.js";
import {
  ambiguousNodePathCandidates,
  nodePathIdentityKey,
  resolveNodePathBySuffix,
} from "../parser/node-path.js";
import { synthesizeUnassignedSystem } from "../view/unassigned-system.js";

/**
 * Read an endpoint as written on {@link KrsEdge} into path segments.
 *
 * `KrsEdge.to` is a joined string, so this splits on `.` exactly like the
 * first-dot arithmetic it replaces — including the pre-existing quirk that a
 * quoted id containing a dot (`A -> "b.c"`) is indistinguishable from the
 * two-segment path (the caveat `nodePathKey` already carries). For a target,
 * `readEdgeTarget` (`edge-target.ts`) tries both readings.
 */
export function edgeEndpointRef(endpoint: string): NodeIdPath {
  return endpoint.split(".");
}

/**
 * The target of an edge as path segments. A path the author wrote keeps its
 * segments beside the joined string, so a quoted segment with a dot
 * (`Shop."a.b".Core`) stays one. Only a lone quoted id is read by splitting.
 */
function edgeTargetRef(edge: Pick<KrsEdge, "to" | "toPath">): NodeIdPath {
  return edge.toPath ?? edgeEndpointRef(edge.to);
}

/**
 * A set of declared nodes. It is asked for a node by kind and path: a top-level
 * block may share its id with a `system`, and then their contents share paths.
 */
interface NodeSet {
  has(at: DeclaredNodePath): boolean;
}

/** Pre-computed scope sets and path lookups for one merged {@link KrsFile}. */
export interface EdgeEndpointIndex {
  /** Every declared node keyed by bare id, each entry carrying its full path. */
  readonly declared: Map<string, IndexedNodePath[]>;
  /** Node instance -> its full path: the first one, for a block that several systems share. */
  pathOf(node: KrsNode): NodeIdPath;
  /** The identity key of a path the index holds, made once: many nodes may share an id. */
  keyOf(path: NodeIdPath): string;
  /** ADR-2075's `peers(C)`. */
  peers(container: KrsNode): NodeSet;
  /** The ids of the children the block's own view draws: an entity is on the entity view instead. */
  drawnChildIds(container: KrsNode): Pick<ReadonlySet<string>, "has">;
  /**
   * The first block of this kind declared at this exact path: a top-level
   * `database` may share its id with a `system`. Where an import puts one block
   * into several systems, each place has its own copy here, so that
   * {@link pathOf} and {@link parentOf} of what this returns answer for the path
   * (TPL-4106).
   */
  nodeAt(at: DeclaredNodePath): KrsNode | undefined;
  /**
   * Whether this node is declared *inside* a top-level `system` — the ghost
   * renderer's pool, expressed as the set it actually is.
   *
   * Not a test on the root segment's id: a top-level orphan may share its id
   * with a system (`domain Shop` beside `system Shop` both parse), and then an
   * id test admits the orphan's subtree, which the renderer still cannot draw.
   */
  isInsideSystem(at: DeclaredNodePath): boolean;
  /** The block that declares this node, or `undefined` for a top-level one. */
  parentOf(node: KrsNode): KrsNode | undefined;
  /** The id and kind of the block that declares `target`, if it is not top-level. */
  ownerOf(target: DeclaredNodePath): { id: string; kind: string } | undefined;
  /**
   * Whether a top-level block stands on a frame of its own: the
   * `__unassigned__` wrap (ADR-681). A top-level `client` does not.
   */
  isFramedOrphan(node: KrsNode): boolean;
}

/**
 * Build the scope index for a merged file. One walk; the peer sets and
 * the child ids are memoized per container because the callers ask for the same
 * container once per endpoint.
 */
export function buildEdgeEndpointIndex(file: KrsFile): EdgeEndpointIndex {
  const declared = collectDeclaredNodePaths(file);
  const parentOf = new Map<KrsNode, KrsNode>();
  const pathOf = new Map<KrsNode, NodeIdPath>();
  const nodeAt = new Map<string, KrsNode>();
  const kindAndKey = (kind: string, key: string) => `${kind} ${key}`;
  const slotOf = (kind: string, path: NodeIdPath) => kindAndKey(kind, nodePathIdentityKey(path));
  const place = (node: KrsNode, path: NodeIdPath): { slot: string; here: KrsNode } => {
    const slot = slotOf(node.kind, path);
    const here = pathOf.has(node) ? { ...node } : node;
    pathOf.set(here, path);
    if (!nodeAt.has(slot)) nodeAt.set(slot, here);
    return { slot, here };
  };
  /**
   * Paths of the nodes a system frame can draw — the system's descendants,
   * excluding the system itself. Collected on this walk rather than derived
   * from the root id, so it stays the same set the ghost resolver builds.
   */
  const insideSystem = new Set<string>();

  const walk = (node: KrsNode, prefix: NodeIdPath, underSystem: boolean, parent?: KrsNode) => {
    const path = [...prefix, node.id];
    const { slot, here } = place(node, path);
    if (parent) parentOf.set(here, parent);
    if (underSystem) insideSystem.add(slot);
    for (const child of node.children) walk(child, path, underSystem, here);
  };

  const topLevel = [
    ...file.services,
    ...file.domains,
    ...file.clients,
    ...file.databases,
    ...file.queues,
    ...file.storages,
  ];
  for (const system of file.systems) {
    // The system is the frame, not something drawn inside one, so it seeds the
    // walk without joining `insideSystem`.
    place(system, [system.id]);
    for (const child of system.children) walk(child, [system.id], true, system);
  }
  for (const node of topLevel) walk(node, [], false);

  // Only top-level *domains* count as peers in a real system, although neither
  // the SVG nor the drawio export draws them in its frame (the exception in
  // docs/spec/syntax.md "Endpoint scope", #4051). Every orphan but a `client` is
  // wrapped into the `__unassigned__` pseudo-system whose children are peers of
  // one another (ADR-681 / #2223). Both sets are read from their own builders so
  // the two definitions of "orphan peer" cannot drift — the same reason ADR-2075
  // gave for reading the wrap set rather than re-deriving it.
  const orphanDomainKeys = file.domains.map((n) => slotOf(n.kind, [n.id]));
  const unassignedChildren = synthesizeUnassignedSystem(file)?.children ?? [];
  const kindAndId = (node: KrsNode) => kindAndKey(node.kind, node.id);
  const framedOrphans = new Set(unassignedChildren.map(kindAndId));
  // A top-level `client` may share its id with a block of the wrap.
  const isFramedOrphan = (node: KrsNode) =>
    !parentOf.has(node) && framedOrphans.has(kindAndId(node));
  const orphanPeerKeys = unassignedChildren.map((c) => slotOf(c.kind, [c.id]));

  const childKeys = (parent: KrsNode): string[] => {
    const base = pathOf.get(parent) ?? [parent.id];
    return parent.children.map((c) => slotOf(c.kind, [...base, c.id]));
  };
  const memoized = <T>(derive: (node: KrsNode) => T): ((node: KrsNode) => T) => {
    const cache = new Map<KrsNode, T>();
    return (node) => {
      if (!cache.has(node)) cache.set(node, derive(node));
      return cache.get(node)!;
    };
  };

  // One set per parent, shared by its children: a set per child grows with the
  // square of their number, and the parser reads this for every edge.
  const siblingKeys = memoized((parent) => new Set(childKeys(parent)));
  const orphanPeers = new Set(orphanPeerKeys);
  const noPeers: ReadonlySet<string> = new Set();
  const peerSlots = memoized((container): Pick<ReadonlySet<string>, "has"> => {
    if (container.kind === "system") {
      return new Set([...childKeys(container), ...orphanDomainKeys]);
    }
    const parent = parentOf.get(container);
    // A parentless block the wrap itself skips (a top-level `client`) is drawn on
    // no frame at all, so it has no peers to draw an edge to.
    const orphans = isFramedOrphan(container) ? orphanPeers : noPeers;
    const siblings = parent ? siblingKeys(parent) : orphans;
    // The container's own id is the self-anchored source of every edge the parser
    // accepts inside a service / domain / entity block.
    const own = slotOf(container.kind, pathOf.get(container) ?? [container.id]);
    return { has: (key) => key === own || siblings.has(key) };
  });
  const drawnChildIds = memoized(
    (container) => new Set(container.children.filter((c) => c.kind !== "entity").map((c) => c.id)),
  );

  const keys = new WeakMap<NodeIdPath, string>();
  const keyOf = (path: NodeIdPath): string => {
    let key = keys.get(path);
    if (key === undefined) keys.set(path, (key = nodePathIdentityKey(path)));
    return key;
  };

  const slots = new WeakMap<NodeIdPath, { kind: string; slot: string }>();
  const declaredSlot = ({ kind, path }: DeclaredNodePath): string => {
    let made = slots.get(path);
    if (made?.kind !== kind) slots.set(path, (made = { kind, slot: slotOf(kind, path) }));
    return made.slot;
  };
  const peers = memoized((container): NodeSet => {
    const held = peerSlots(container);
    return { has: (at) => held.has(declaredSlot(at)) };
  });

  return {
    declared,
    keyOf,
    pathOf: (node) => pathOf.get(node) ?? [node.id],
    peers,
    drawnChildIds,
    nodeAt: (at) => nodeAt.get(declaredSlot(at)),
    isInsideSystem: (at) => insideSystem.has(declaredSlot(at)),
    parentOf: (node) => parentOf.get(node),
    ownerOf: (target) => {
      const node = nodeAt.get(declaredSlot(target));
      const owner = node && parentOf.get(node);
      return owner && { id: owner.id, kind: owner.kind };
    },
    isFramedOrphan,
  };
}

/** What one endpoint reference resolved to at one declaring scope. */
export interface EdgeEndpointResolution {
  /** The reference as segments. */
  ref: NodeIdPath;
  /** Every suffix match in the model, before the scope filter. */
  matches: IndexedNodePath[];
  /** The matches the declaring scope can actually reach. */
  inScope: IndexedNodePath[];
  /**
   * Set when {@link inScope} holds 2+ matches that are NOT uniform in
   * (kind, depth) — the shared #2088 discriminator. A uniform multi-match is
   * the intentional broadcast ADR-927 / ADR-1566 legitimize and stays silent.
   */
  ambiguous?: DeclaredNodePath[];
}

/**
 * Resolve one endpoint reference at the scope that declared its edge.
 *
 * The two spellings answer to different sets, and that difference is the whole
 * reconciliation with ADR-2075:
 *
 * - **length 1 (bare)** — must be in `peers(C)`. ADR-2075's judgement,
 *   unchanged.
 * - **length 2+ (qualified)** — must spell the whole path from a top-level
 *   `system` down to the target: `ref.length === path.length`, and the node it
 *   names must actually sit inside a system. Naming a system and descending
 *   from it is the only way to reach inside it, at any depth.
 *
 *   Both halves matter, and for the same reason — a ghost frame *is* a
 *   top-level system. A path rooted at a top-level orphan (`Billing.Invoice`,
 *   where `Billing` is a bare `domain`) has no frame to be drawn in, so
 *   admitting it would resolve a reference the renderer then drops in silence.
 *   That makes this condition exactly the ghost resolver's, which is what lets
 *   the checker and the view agree on every reference.
 *
 * Ambiguity is reported for qualified references only: a bare id keeps
 * ADR-2075's verdict, and peers are sibling-unique enough that a bare
 * multi-match is the pre-existing broadcast rather than a new question.
 */
export function resolveEdgeEndpoint(
  index: EdgeEndpointIndex,
  container: KrsNode,
  ref: NodeIdPath,
): EdgeEndpointResolution {
  const candidates = index.declared.get(ref[ref.length - 1]) ?? [];
  const matches = resolveNodePathBySuffix(ref, candidates);
  const inScope =
    ref.length === 1
      ? matches.filter((m) => index.peers(container).has(m))
      : matches.filter((m) => m.path.length === ref.length && index.isInsideSystem(m));
  const ambiguous = ref.length === 1 ? undefined : ambiguousNodePathCandidates(inScope);
  return { ref, matches, inScope, ...(ambiguous ? { ambiguous } : {}) };
}

/**
 * The kinds whose edges must start at the block that declares them. The parser
 * reports a foreign source there (`edge-source-mismatch`), so a target check
 * has nothing to add to it.
 */
export const ORIGIN_SCOPED_KINDS: ReadonlySet<KrsNode["kind"]> = new Set([
  "service",
  "domain",
  "entity",
]);

/** Whether `path` names a child of the block at `containerPath`. */
export function isChildPath(path: NodeIdPath, containerPath: NodeIdPath): boolean {
  return path.length === containerPath.length + 1 && containerPath.every((s, i) => s === path[i]);
}

/**
 * Does the block's own view draw this edge, between two of its children (#4050)?
 * Two tables of one `database` are the plain case. In a `service` or a `domain`
 * the parser rejects such an edge (`edge-source-mismatch`) unless the child
 * shares the block's id, but the view draws it either way.
 */
function drawsBetweenChildren(
  index: EdgeEndpointIndex,
  container: KrsNode,
  from: string,
  target: DeclaredNodePath,
): boolean {
  const children = index.drawnChildIds(container);
  return (
    isChildPath(target.path, index.pathOf(container)) &&
    children.has(from) &&
    children.has(target.path[target.path.length - 1])
  );
}

/**
 * Does some logical view draw an edge declared in `container` and pointing at `target`?
 * The one answer the diagnostic reads, stated per canvas the view side has
 * (TPL-2075): a target this accepts is drawn, and one it refuses is reported.
 * It also accepts the exception in docs/spec/syntax.md "Endpoint scope", which
 * is neither.
 *
 * - **entity**: the entity view, which resolves a qualified target by suffix
 *   against the domains of one system (`entity-relations.ts`) and draws
 *   nothing that is not an entity.
 * - **peers**: the canvas that shows `container` and its siblings as nodes
 *   (`collectAnchoredPeerEdges`). An entity is not a node there.
 * - **children**: the canvas of `container` itself ({@link drawsBetweenChildren}).
 * - **domain to domain**: two domains in services of one frame, at any
 *   distance (`deriveImplicitServiceEdges`, `buildGhostDomains`). A domain
 *   declared directly in the system, or in another system, is in no service of
 *   that frame, so nothing derives an edge for it.
 * - **a whole path from a system**: only for an edge declared at `system`
 *   scope, or anchored at a direct child of one (`withChildAnchoredEdges`).
 *   Those two reach the system's own frame and, for another system, the
 *   cross-system and ghost-system machinery; a block nested deeper does not.
 */
export function drawsEdgeTarget(
  index: EdgeEndpointIndex,
  container: KrsNode,
  edge: Pick<KrsEdge, "from" | "to" | "toPath">,
  target: DeclaredNodePath,
): boolean {
  const ref = edgeTargetRef(edge);
  const path = index.pathOf(container);
  const framed = index.isInsideSystem(target);
  const sameFrame =
    framed === index.isInsideSystem({ kind: container.kind, path }) &&
    (!framed || path[0] === target.path[0]);
  const isPeer = index.peers(container).has(target);

  const parent = index.parentOf(container);
  // A top-level `client` is drawn on no frame, not even beside itself.
  if (container.kind !== "system" && !parent && !index.isFramedOrphan(container)) return false;
  if (container.kind === "entity") {
    return target.kind === "entity" && (ref.length > 1 ? sameFrame : isPeer);
  }
  // A path that does not run from a system names nothing a frame can hold.
  if (ref.length > 1 && !(framed && ref.length === target.path.length)) return false;
  if (ref.length > 1) {
    if (container.kind === "system") return true;
    const atSystem = parent === undefined || parent.kind === "system";
    const atSource = ORIGIN_SCOPED_KINDS.has(container.kind) || edge.from === container.id;
    if (atSystem && atSource) return true;
  }
  if (isPeer) return target.kind !== "entity";
  if (drawsBetweenChildren(index, container, edge.from, target)) return true;

  const serviceDepth = framed ? 3 : 2;
  return (
    container.kind === "domain" &&
    target.kind === "domain" &&
    sameFrame &&
    path.length === serviceDepth &&
    target.path.length === serviceDepth
  );
}

/** Where a qualified endpoint lands, for the view that has to draw it as a ghost. */
export interface GhostEndpointMatch {
  /** The top-level system whose ghost frame draws the node. */
  system: KrsNode;
  /** The node the reference resolved to. */
  node: KrsNode;
  /** Its full path, rooted at the system id — also the ghost's layout key (#2548). */
  path: NodeIdPath;
  /** Nodes strictly between the system and {@link node}; empty for a direct child. */
  ancestors: KrsNode[];
}

/**
 * Resolve a qualified endpoint to the node it names and the top-level system
 * that frames it, for ghost rendering.
 *
 * Walks systems only and takes the same full-path condition
 * {@link resolveEdgeEndpoint} applies, so the two answer one question with one
 * rule: a reference is cross-system exactly when it spells a path from a
 * top-level `system`. Neither side can accept what the other rejects. Without
 * that agreement the checker resolves references the view then drops — the
 * failure this module was extracted to make impossible.
 *
 * For a two-segment `Sys.Child` the walk lands on exactly the node
 * `allSystems.find(…).children.find(…)` used to find — the paths are equal by
 * construction — so existing ghosts are byte-identical; depth is the only
 * thing that changes.
 *
 * Ties keep the first declaration, the same first-wins the ghost lookup has
 * always had; a genuinely ambiguous reference is reported by
 * {@link resolveEdgeEndpoint} rather than silently picked here.
 *
 * The entries are bucketed by the last segment of their path, and a lookup
 * scans only the bucket of the reference's last segment (#2759). A suffix
 * match requires the two last segments to be equal, so the bucket holds every
 * entry a scan of the whole model would have matched and nothing it would
 * not; and the walk fills each bucket in declaration order, so first-wins
 * picks the same entry. That keeps a bundle's thousands of endpoint lookups
 * a scan of the same-named nodes rather than of the whole model, now that
 * the resolver is built once per model (view-extract's context cache).
 */
export function buildGhostEndpointResolver(
  systems: readonly KrsNode[],
): (ref: NodeIdPath) => GhostEndpointMatch | undefined {
  const byLastSegment = new Map<string, GhostEndpointMatch[]>();
  for (const system of systems) {
    const walk = (node: KrsNode, prefix: NodeIdPath, ancestors: KrsNode[]): void => {
      const path = [...prefix, node.id];
      const entry: GhostEndpointMatch = { system, node, path, ancestors };
      const last = path[path.length - 1];
      const bucket = byLastSegment.get(last);
      if (bucket) bucket.push(entry);
      else byLastSegment.set(last, [entry]);
      const inner = [...ancestors, node];
      for (const child of node.children) walk(child, path, inner);
    };
    for (const child of system.children) walk(child, [system.id], []);
  }
  return (ref) => {
    const candidates = byLastSegment.get(ref[ref.length - 1]);
    if (!candidates) return undefined;
    return resolveNodePathBySuffix(ref, candidates).find((m) => m.path.length === ref.length);
  };
}
