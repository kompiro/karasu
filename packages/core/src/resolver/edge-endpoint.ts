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
// Callers: `resolver/warnings.ts` (the scope / ambiguity / cross-system
// diagnostics), `view/view-extract.ts` (cross-system edges) and
// `view/ghost-synthesis.ts` (ghost systems), which used to split on the first
// dot and anchor `[systemId, directChild]` — the assumption this module retires.
// ---------------------------------------------------------------------------

import type { KrsEdge, KrsFile, KrsNode, NodeIdPath } from "../types/ast.js";
import { collectDeclaredNodePaths, type DeclaredNodePath } from "../parser/reference-validation.js";
import { quoteId } from "../formatter/quote-id.js";
import {
  ambiguousNodePathCandidates,
  nodePathIdentityKey,
  nodePathKey,
  resolveNodePathBySuffix,
} from "../parser/node-path.js";
import type { WarningParamsByKind } from "../types/warnings.js";
import { synthesizeUnassignedSystem } from "../view/unassigned-system.js";

/**
 * Read an endpoint as written on {@link KrsEdge} into path segments.
 *
 * `KrsEdge.to` is a joined string, so this splits on `.` exactly like the
 * first-dot arithmetic it replaces — including the pre-existing quirk that a
 * quoted id containing a dot (`A -> "b.c"`) is indistinguishable from the
 * two-segment path (the caveat `nodePathKey` already carries). For a target,
 * {@link asDeclaredId} settles which of the two the author meant.
 */
export function edgeEndpointRef(endpoint: string): NodeIdPath {
  return endpoint.split(".");
}

/**
 * The target of an edge as path segments. A path the author wrote keeps its
 * segments beside the joined string, so a quoted segment with a dot
 * (`Shop."a.b".Core`) stays one. Only a lone quoted id is read by splitting,
 * unless {@link asDeclaredId} found it declared.
 */
export function edgeTargetRef(edge: Pick<KrsEdge, "to" | "toPath">): NodeIdPath {
  return edge.toPath ?? edgeEndpointRef(edge.to);
}

/** {@link edgeTargetRef} as a map key. Two paths may join to one `to` string. */
export function edgeTargetKey(edge: Pick<KrsEdge, "to" | "toPath">): string {
  return nodePathIdentityKey(edgeTargetRef(edge));
}

/** Pre-computed scope sets and path lookups for one merged {@link KrsFile}. */
export interface EdgeEndpointIndex {
  /** Every declared node keyed by bare id, each entry carrying its full path. */
  readonly declared: Map<string, DeclaredNodePath[]>;
  /** Node instance -> its full path. */
  pathOf(node: KrsNode): NodeIdPath;
  /** ADR-2075's `peers(C)`, as full-path identity keys. */
  peers(container: KrsNode): ReadonlySet<string>;
  /**
   * Whether a node is declared at this exact path *inside* a top-level
   * `system` — the ghost renderer's pool, expressed as the set it actually is.
   *
   * Not a test on the root segment's id: a top-level orphan may share its id
   * with a system (`domain Shop` beside `system Shop` both parse), and then an
   * id test admits the orphan's subtree, which the renderer still cannot draw.
   */
  isInsideSystem(path: readonly string[]): boolean;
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
 * Build the scope index for a merged file. One walk; the peer sets are
 * memoized per container because the detectors ask for the same container once
 * per endpoint.
 */
export function buildEdgeEndpointIndex(file: KrsFile): EdgeEndpointIndex {
  const declared = collectDeclaredNodePaths(file);
  const parentOf = new Map<KrsNode, KrsNode>();
  const pathOf = new Map<KrsNode, NodeIdPath>();
  /**
   * Paths of the nodes a system frame can draw — the system's descendants,
   * excluding the system itself. Collected on this walk rather than derived
   * from the root id, so it stays the same set the ghost resolver builds.
   */
  const insideSystem = new Set<string>();

  const walk = (node: KrsNode, prefix: NodeIdPath, underSystem: boolean): void => {
    const path = [...prefix, node.id];
    pathOf.set(node, path);
    if (underSystem) insideSystem.add(nodePathIdentityKey(path));
    for (const child of node.children) {
      parentOf.set(child, node);
      walk(child, path, underSystem);
    }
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
    pathOf.set(system, [system.id]);
    for (const child of system.children) {
      parentOf.set(child, system);
      walk(child, [system.id], true);
    }
  }
  for (const node of topLevel) walk(node, [], false);

  // Only top-level *domains* reach a real system's frame (the drawio exporter
  // splices `krsFile.domains` in beside the system's children), and every other
  // orphan is wrapped into the `__unassigned__` pseudo-system whose children are
  // peers of one another (ADR-681 / #2223). Both sets are read from their own
  // builders so the two definitions of "orphan peer" cannot drift — the same
  // reason ADR-2075 gave for reading the wrap set rather than re-deriving it.
  const orphanDomainKeys = file.domains.map((n) => nodePathIdentityKey([n.id]));
  const unassignedChildren = synthesizeUnassignedSystem(file)?.children ?? [];
  const orphanPeerIds = new Set(unassignedChildren.map((c) => c.id));
  const orphanPeerKeys = unassignedChildren.map((c) => nodePathIdentityKey([c.id]));

  const keyOf = (node: KrsNode): string => nodePathIdentityKey(pathOf.get(node) ?? [node.id]);
  const childKeys = (parent: KrsNode): string[] => {
    const base = pathOf.get(parent) ?? [parent.id];
    return parent.children.map((c) => nodePathIdentityKey([...base, c.id]));
  };

  const peersCache = new Map<KrsNode, Set<string>>();
  const peers = (container: KrsNode): Set<string> => {
    const cached = peersCache.get(container);
    if (cached) return cached;
    let result: Set<string>;
    if (container.kind === "system") {
      result = new Set([...childKeys(container), ...orphanDomainKeys]);
    } else {
      const parent = parentOf.get(container);
      if (parent) {
        // The container's own id is the self-anchored source of every edge the
        // parser accepts inside a service / domain / entity block.
        result = new Set([keyOf(container), ...childKeys(parent)]);
      } else {
        // A parentless block the wrap itself skips (a top-level `client`) is
        // drawn on no frame at all, so it has no peers to draw an edge to.
        result = orphanPeerIds.has(container.id)
          ? new Set([keyOf(container), ...orphanPeerKeys])
          : new Set([keyOf(container)]);
      }
    }
    peersCache.set(container, result);
    return result;
  };

  return {
    declared,
    pathOf: (node) => pathOf.get(node) ?? [node.id],
    peers,
    isInsideSystem: (path) => insideSystem.has(nodePathIdentityKey(path)),
    parentOf: (node) => parentOf.get(node),
    ownerOf: ({ path }) => {
      if (path.length < 2) return undefined;
      const above = path.slice(0, -1);
      const id = above[above.length - 1];
      const key = nodePathIdentityKey(above);
      const owner = declared.get(id)?.find((d) => nodePathIdentityKey(d.path) === key);
      return owner && { id, kind: owner.kind };
    },
    isFramedOrphan: (node) => !parentOf.has(node) && orphanPeerIds.has(node.id),
  };
}

/** What one endpoint reference resolved to at one declaring scope. */
export interface EdgeEndpointResolution {
  /** The reference as segments. */
  ref: NodeIdPath;
  /** Every suffix match in the model, before the scope filter. */
  matches: DeclaredNodePath[];
  /** The matches the declaring scope can actually reach. */
  inScope: DeclaredNodePath[];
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
      ? matches.filter((m) => index.peers(container).has(nodePathIdentityKey(m.path)))
      : matches.filter((m) => m.path.length === ref.length && index.isInsideSystem(m.path));
  const ambiguous = ref.length === 1 ? undefined : ambiguousNodePathCandidates(inScope);
  return { ref, matches, inScope, ...(ambiguous ? { ambiguous } : {}) };
}

/**
 * The kinds whose edges must start at the block that declares them. The parser
 * reports a foreign source there (`edge-source-mismatch`), so a target check
 * has nothing to add to it.
 */
const ORIGIN_SCOPED_KINDS: ReadonlySet<KrsNode["kind"]> = new Set(["service", "domain", "entity"]);

/**
 * Does some view draw an edge declared in `container` and pointing at `target`?
 * The one answer the diagnostic reads, stated per canvas the view side has
 * (TPL-2075): a target this accepts is drawn, and one it refuses is reported.
 *
 * - **entity**: the entity view, which resolves a qualified target by suffix
 *   against the domains of one system (`entity-relations.ts`) and draws
 *   nothing that is not an entity.
 * - **peers**: the canvas that shows `container` and its siblings as nodes
 *   (`collectAnchoredPeerEdges`). An entity is not a node there.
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
  const framed = index.isInsideSystem(target.path);
  const sameFrame =
    framed === index.isInsideSystem(path) && (!framed || path[0] === target.path[0]);
  const isPeer = index.peers(container).has(nodePathIdentityKey(target.path));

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

  const serviceDepth = framed ? 3 : 2;
  return (
    container.kind === "domain" &&
    target.kind === "domain" &&
    sameFrame &&
    path.length === serviceDepth &&
    target.path.length === serviceDepth
  );
}

/**
 * `edge` with a lone quoted target (`-> "b.c"`) marked as one id when the model
 * declares that id and a view draws the edge to it, or when the path it would
 * split into names nothing. The views try the two readings in the same order.
 */
export function asDeclaredId<E extends Pick<KrsEdge, "from" | "to" | "toPath">>(
  index: EdgeEndpointIndex,
  container: KrsNode,
  edge: E,
): E {
  const declared = edge.toPath === undefined ? index.declared.get(edge.to) : undefined;
  if (declared === undefined || !edge.to.includes(".")) return edge;
  const asId = { ...edge, toPath: [edge.to] };
  const drawn = declared.some((d) => drawsEdgeTarget(index, container, asId, d));
  const split = resolveEdgeEndpoint(index, container, edgeEndpointRef(edge.to));
  return drawn || split.matches.length === 0 ? asId : edge;
}

/** The change that gets an undrawn edge drawn, for `edge-endpoint-not-at-scope`'s hint. */
type EdgeScopeFix = Pick<
  WarningParamsByKind["edge-endpoint-not-at-scope"],
  "fix" | "candidates" | "placement"
>;

/** Respelling keeps the edge where it is, so it is offered before moving the edge. */
const FIX_ORDER: readonly EdgeScopeFix["fix"][] = ["qualify", "spell", "place", "anchor", "apart"];

/**
 * Which change would get an edge drawn that {@link drawsEdgeTarget} refused for
 * every match, and the match that change reaches. Each suggestion is put back
 * through that rule, so a hint never sends the author to a spelling or a block
 * that loses the edge again. Where an id names several nodes, one in the
 * declaring block's own system comes before one elsewhere.
 */
export function edgeScopeFix(
  index: EdgeEndpointIndex,
  container: KrsNode,
  edge: Pick<KrsEdge, "from" | "to" | "toPath">,
  { ref, matches }: EdgeEndpointResolution,
): { target: DeclaredNodePath; change: EdgeScopeFix } {
  const root = index.pathOf(container)[0];
  const options = matches.map((target) => ({
    target,
    change: fixToward(index, container, edge, ref, target),
    near: index.isInsideSystem(target.path) && target.path[0] === root,
  }));
  const rank = ({ change, near }: (typeof options)[number]): number =>
    change.fix === "apart" ? Infinity : FIX_ORDER.indexOf(change.fix) + (near ? 0 : 10);
  const best = options.reduce((a, b) => (rank(b) < rank(a) ? b : a));
  if (best.change.fix !== "spell") return best;
  const candidates = options.flatMap((o) => o.change.candidates ?? []);
  return { target: best.target, change: { fix: "spell", candidates } };
}

/** A path as the `.krs` spells it, for a hint to copy: `Shop."a.b".Core`. */
function krsPath(path: NodeIdPath): string {
  return path.map(quoteId).join(".");
}

/** The change that would get the edge drawn if it meant `target`. */
function fixToward(
  index: EdgeEndpointIndex,
  container: KrsNode,
  edge: Pick<KrsEdge, "from" | "to" | "toPath">,
  ref: NodeIdPath,
  target: DeclaredNodePath,
): EdgeScopeFix {
  const id = target.path[target.path.length - 1];
  const whole = krsPath(target.path);
  const spelled = (path: NodeIdPath) => ({ to: nodePathKey(path), toPath: path });
  const draws = (path: NodeIdPath) =>
    nodePathIdentityKey(path) !== nodePathIdentityKey(ref) &&
    drawsEdgeTarget(index, container, { from: edge.from, ...spelled(path) }, target);

  // The block the edge starts at. An edge written outside it is moved there first.
  const source =
    container.kind === "system"
      ? container.children.find((c) => c.id === edge.from)
      : edge.from === container.id
        ? container
        : undefined;

  if (source === undefined && (ref.length === 1 || container.kind !== "system")) {
    return { fix: "anchor" };
  }
  if (ref.length === 1 && container.kind === "entity" && draws(target.path))
    return { fix: "qualify" };
  const holdsTarget = (block: KrsNode) =>
    index.pathOf(block).every((segment, i) => segment === target.path[i]);
  // An edge into the block's own content is one to reconsider, not to respell.
  const inward = ref.length === 1 && source !== undefined && holdsTarget(source);
  if (!inward && draws(target.path)) return { fix: "spell", candidates: [whole] };
  // Outside every system a path has no root to run from, and only the id is left.
  if (index.declared.get(id)?.length === 1 && draws([id])) {
    return { fix: "spell", candidates: [krsPath([id])] };
  }
  if (source === undefined) return { fix: "anchor" };

  let host: KrsNode | undefined = source;
  for (; host !== undefined && host.kind !== "system"; host = index.parentOf(host)) {
    // A block that holds the target is not beside it.
    if (holdsTarget(host)) continue;
    if (drawsEdgeTarget(index, host, { from: host.id, ...spelled(target.path) }, target)) {
      const ends = { source: krsPath([host.id]), target: whole };
      return { fix: "place", placement: { hostKind: host.kind, hostId: host.id, ...ends } };
    }
  }
  return { fix: "apart" };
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
