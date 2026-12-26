import type { KrsEdge, KrsNode, NodeIdPath } from "../types/ast.js";
import { buildGhostEndpointResolver, type GhostEndpointMatch } from "../resolver/edge-endpoint.js";
import { buildEntityResolver, type EntityResolver } from "../resolver/resource-entity.js";
import {
  collectAnchoredPeerEdges,
  containerCanvasEdges,
  nodeId,
  withChildAnchoredEdges,
  ownChildEnds,
  peerEdge,
} from "./anchored-edges.js";
import {
  deriveCanvasEdges,
  deriveDeliversEdges,
  deriveImplicitServiceEdges,
  deriveInfraEdges,
} from "./derived-edges.js";
import { projectStoreRelations, unionProjectedRelations } from "./entity-relations.js";
import { emptyGhostSynthesis, synthesizeGhosts } from "./ghost-synthesis.js";
import type { GhostKeys } from "./ghost-key.js";
import { edgeKey } from "./edge-key.js";
import {
  applyInferredTags,
  buildResourceInferredTagsMap,
  buildResourceLabelMap,
  collectPromotedChildren,
} from "./resource-promotion.js";
import { resolveContainerChain } from "./view-path.js";
import { withoutUnassignedSegment } from "./unassigned-system.js";
import { indexPhysicalTargets, type PhysicalTargetIndex } from "../spec/infra-index.js";
// Re-exported so a caller building an extractor from a file imports both from here.
export { physicalTargetsOf } from "../spec/infra-index.js";
import {
  emptySlice,
  systemFrameKey,
  type ExpandedFrame,
  type SystemFrameEdges,
  type ViewPath,
  type ViewSlice,
} from "./view-slice.js";

/**
 * Shared context threaded through the {@link extractView} phase helpers:
 * model-wide maps and resolvers that don't vary across the orphan / root /
 * drill-down branches, nor across the paths of one model. The shared part is
 * built by {@link createViewExtractor} (or once per {@link extractView} call);
 * `empty` is fresh per call.
 */
interface ViewExtractContext {
  resourceLabelMap: ReadonlyMap<string, string>;
  resourceInferredTagsMap: ReadonlyMap<string, string>;
  empty: ViewSlice;
  entityResolver: EntityResolver;
  /**
   * Resolves a qualified endpoint to the node and the top-level system that
   * frames it (#2577). Built once per model, like `entityResolver`: the
   * walk is over every system and each ghost lookup would otherwise repeat it.
   */
  ghostEndpoint: (ref: NodeIdPath) => GhostEndpointMatch | undefined;
  /** The keys of the canvas, when another slice is drawn on it too (#4346). */
  ghostKeys?: GhostKeys;
}

/**
 * Among `allChildren`, find every service named in `expandedContainers`
 * (#1921) that actually has domain children — the ones eligible to be
 * spliced into the sibling grid as a boundary-frame band.
 */
function resolveExpandedServices(
  allChildren: KrsNode[],
  expandedContainers: ReadonlySet<string> | undefined,
): { expandedServices: Map<string, KrsNode>; expandedSet: ReadonlySet<string> | undefined } {
  const expandedServices = new Map<string, KrsNode>();
  if (expandedContainers && expandedContainers.size > 0) {
    for (const child of allChildren) {
      if (
        child.kind === "service" &&
        expandedContainers.has(child.id) &&
        child.children.some((c) => c.kind === "domain")
      ) {
        expandedServices.set(child.id, child);
      }
    }
  }
  const expandedSet = expandedServices.size > 0 ? new Set(expandedServices.keys()) : undefined;
  return { expandedServices, expandedSet };
}

/**
 * Expanded-frame construction phase: splice each expanded service's domains
 * into the sibling grid in place of the service node, and record the frame
 * band the layout draws around each contiguous member band.
 */
function spliceExpandedFrames(
  allChildren: KrsNode[],
  expandedServices: Map<string, KrsNode>,
  resourceInferredTagsMap: ReadonlyMap<string, string>,
): { childNodes: KrsNode[]; expandedFrames: ExpandedFrame[] } {
  const expandedFrames: ExpandedFrame[] = [];
  const childNodes: KrsNode[] = [];
  for (const child of allChildren) {
    const expanded = expandedServices.get(nodeId(child));
    if (expanded) {
      const domains = applyInferredTags(
        expanded.children.filter((c) => c.kind === "domain"),
        resourceInferredTagsMap,
      );
      childNodes.push(...domains);
      expandedFrames.push({
        containerId: expanded.id,
        label: expanded.label ?? expanded.id,
        memberIds: domains.map(nodeId),
      });
    } else {
      childNodes.push(child);
    }
  }
  return { childNodes, expandedFrames };
}

/**
 * No-system-file phase: render orphan services/domains as peer nodes with no
 * container (`path.length === 0`), or drill down from an orphan as the path
 * root (`path.length > 0`). Mirrors {@link extractRootSystemView} /
 * {@link extractSystemDrillDownView} for the no-system case.
 */
function extractOrphanView(orphans: KrsNode[], path: ViewPath, ctx: ViewExtractContext): ViewSlice {
  const { empty, resourceInferredTagsMap, entityResolver } = ctx;
  if (orphans.length === 0) return empty;

  if (path.length === 0) {
    // Orphans are drawn as siblings on one canvas, so an edge anchored inside
    // one of them draws here (#2223) — the same treatment the `__unassigned__`
    // pseudo-system gives them on the SVG path. Collected first so an anchored
    // service edge suppresses the implicit one derived for the same pair.
    const anchoredEdges = collectAnchoredPeerEdges(orphans, new Set(), []);
    const { edges: implicitServiceEdges, details: implicitEdgeDetails } =
      deriveImplicitServiceEdges(
        orphans.filter((c) => c.kind === "service"),
        new Set(anchoredEdges.map(edgeKey)),
        [],
      );
    const derivedEdges = deriveInfraEdges(orphans, entityResolver);
    const deliversEdges = deriveDeliversEdges(orphans);
    return {
      ...empty,
      childNodes: orphans,
      childEdges: [...anchoredEdges, ...derivedEdges, ...implicitServiceEdges, ...deliversEdges],
      implicitEdgeDetails,
    };
  }

  // Drill-down under orphan root
  const root = orphans.find((c) => nodeId(c) === path[0]);
  if (!root) return empty;
  const chain: KrsNode[] = [root];
  let cursor: KrsNode = root;
  for (let i = 1; i < path.length; i++) {
    const child = cursor.children.find((c) => nodeId(c) === path[i]);
    if (!child) return empty;
    chain.push(child);
    cursor = child;
  }
  const container = chain.pop()!;
  const edges = containerCanvasEdges(container, [...path]);
  // Entities render only in the (separate) entity view — exclude them from the
  // domain / usecase drill-down so they neither appear as stray unstyled boxes
  // nor collide with an entity-resolved bare `resource` promoted below (which
  // shares the entity's id). Mirrors the systems-branch filter.
  const { childNodes, childEdges } = collectPromotedChildren(
    container,
    edges,
    resourceInferredTagsMap,
    entityResolver,
  );
  return {
    ...empty,
    containerNode: container,
    childNodes,
    childEdges,
    ancestorChain: chain,
  };
}

/**
 * The edges of `system` that end in another system, or deeper than its own
 * children. An edge the canvas of one of its cards draws between two children is
 * not among them, also when the source has the id of the card.
 */
function edgesPastPeers(system: KrsNode): KrsEdge[] {
  const systemPath = withoutUnassignedSegment([system.id]);
  const ofCards = new Set(
    system.children.flatMap((card) => {
      const childIds = new Set(card.children.filter((c) => c.kind !== "entity").map(nodeId));
      return card.edges.filter((e) => peerEdge(e, [...systemPath, card.id], childIds));
    }),
  );
  const ownEnd = ownChildEnds(system, [system.id]);
  return withChildAnchoredEdges(system).filter(
    (e) => e.target && e.target.length > 1 && !ownEnd(e) && !ofCards.has(e),
  );
}

/**
 * Root system view phase (`path.length === 0`, at least one system present):
 * shows `systems[0]`'s direct children plus unassigned orphans, with derived
 * infra/implicit-service/delivers edges, in-place service expansion (#1921),
 * and the full cross-system edge set for the multi-system root.
 */
function extractRootSystemView(
  systems: KrsNode[],
  unassignedServices: KrsNode[],
  unassignedDomains: KrsNode[],
  expandedContainers: ReadonlySet<string> | undefined,
  ctx: ViewExtractContext,
): ViewSlice {
  const { resourceLabelMap, resourceInferredTagsMap, entityResolver } = ctx;
  const system = systems[0];
  const allChildren = [...system.children, ...unassignedServices, ...unassignedDomains];

  // In-place expansion (#1921): a service named in `expandedContainers` that
  // actually has domain children is replaced by those domains as a boundary
  // frame band; cross-boundary edges re-anchor to the exact internal domain.
  // Primary-system only, so every other frame derives with an empty set.
  const { expandedServices, expandedSet } = resolveExpandedServices(
    allChildren,
    expandedContainers,
  );

  // Every system frame owns the edge set derived from the nodes *it* places, and
  // the derivation is one function for all of them (#2756). Before this, only
  // `systems[0]` was ever handed to the derivation helpers, and the multi-system
  // layout path re-derived its own edges from `sys.edges` — so a dependency
  // spelled as `usecase` / `resource` / `delivers` rather than an arrow was
  // dropped on every root view with more than one system, and on the
  // `__unassigned__` root a system-less model gets (TPL-219).
  const systemEdges = new Map<string, SystemFrameEdges>();
  const primaryFrame = deriveCanvasEdges({
    scopeEdges: system.edges,
    canvasChildren: allChildren,
    // Service-anchored edges (#2223) are explicit edges of this canvas too: the
    // peer set is the system's own children, so a spliced-in orphan is not a
    // peer of a service the way a declared sibling is.
    anchorChildren: system.children,
    entityResolver,
    expandedSet,
    system,
  });
  systemEdges.set(systemFrameKey(systems, 0), primaryFrame);
  for (const [i, sys] of systems.entries()) {
    if (i === 0) continue;
    systemEdges.set(
      systemFrameKey(systems, i),
      deriveCanvasEdges({
        scopeEdges: sys.edges,
        canvasChildren: sys.children,
        anchorChildren: sys.children,
        entityResolver,
        expandedSet: undefined,
        system: sys,
      }),
    );
  }

  // Splice each expanded service's domains into the sibling grid, and record
  // the frame band the layout draws around them.
  const { childNodes, expandedFrames } = spliceExpandedFrames(
    allChildren,
    expandedServices,
    resourceInferredTagsMap,
  );

  // The union over every frame, so the consumers keyed off `childEdges` —
  // `assignEdgeCanonicalIds`, `resolveStyles`' `extraEdges`, the compare-mode
  // merge — reach all systems through their existing wiring. The multi-system
  // layout path reads `systemEdges` instead, so the union is never a layout
  // input and cannot leak one system's edge into another's frame.
  const childEdges = [...systemEdges.values()].flatMap((frame) => frame.edges);

  // Cross-system edges: collect from all systems where the target is qualified
  // and lands somewhere in the model. The membership test used to be "the
  // first segment names a known system", which is the same question the ghost
  // resolver answers — asked once, at any depth (#2577).
  const crossSystemEdges = systems.flatMap(edgesPastPeers);

  return {
    containerNode: system,
    childNodes,
    childEdges,
    ancestorChain: [],
    ghostUsers: [],
    ghostUserEdges: [],
    systems,
    crossSystemEdges,
    ghostSystems: [],
    ghostSystemEdges: [],
    callerGhostSystems: [],
    callerGhostSystemEdges: [],
    ghostDomains: [],
    ghostDomainEdges: [],
    ghostEntities: [],
    ghostEntityEdges: [],
    resourceLabelMap,
    resourceInferredTagsMap,
    implicitEdgeDetails: primaryFrame.implicitEdgeDetails,
    systemEdges,
    expandedFrames,
  };
}

/**
 * Drill-down phase for a known system (`path.length > 0`): resolves the
 * container via {@link resolveContainerChain} (path resolution), collects its
 * child edges (including domain-to-domain edges surfaced at service level),
 * synthesizes ghost users/systems/domains at service granularity, and
 * promotes dot-notation resources at domain granularity.
 */
function extractSystemDrillDownView(
  systems: KrsNode[],
  path: ViewPath,
  unassignedServices: KrsNode[],
  unassignedDomains: KrsNode[],
  ctx: ViewExtractContext,
): ViewSlice {
  const { empty, resourceLabelMap, resourceInferredTagsMap, entityResolver } = ctx;

  // Determine the active system and walk the path to the container.
  // path[0] is the system ID when it matches a known system. Otherwise the
  // path names a top-level node first and a real system's child second; the
  // shared helper picks the owning system (the "Unassigned" pseudo-system for
  // a top-level node) that becomes the drill-down root.
  const resolved = resolveContainerChain(systems, path, unassignedServices, unassignedDomains);
  if (!resolved) return empty;
  const { ancestorChain, startIndex } = resolved;
  const system = ancestorChain[0];

  // The last node in ancestorChain is the container; ancestors are everything before it
  const containerNode = ancestorChain.pop()!;

  // Edges anchored inside a child block draw on this canvas, where the
  // declaring block is a node: intra-service domain-to-domain edges on the
  // service view, and service-anchored edges when this container is the
  // system (#2223). A `database` canvas also draws the entity relations that
  // land on its leaves, unioned with the edges the `.krs` records there
  // (#2721, #2722).
  // The page of a system draws the edge families its frame on the root view
  // draws, the ones derived from its services' content included (#3660).
  const systemFrame =
    containerNode.kind === "system"
      ? deriveCanvasEdges({
          scopeEdges: containerNode.edges,
          canvasChildren: containerNode.children,
          anchorChildren: containerNode.children,
          entityResolver,
          expandedSet: undefined,
          system: containerNode,
        })
      : undefined;
  const childEdges =
    systemFrame?.edges ??
    unionProjectedRelations(
      containerCanvasEdges(
        containerNode,
        withoutUnassignedSegment([...ancestorChain, containerNode].map(nodeId)),
      ),
      projectStoreRelations(containerNode, systems),
    );

  // Ghost users/systems/domains: only for service view.
  // With system ID in path: path.length - startIndex === 1 (e.g. ["ECPlatform", "ECommerce"]).
  // Without system ID (unassigned domain fallback): path.length === 1.
  const isServiceView = path.length - startIndex === 1;
  const {
    ghostUsers,
    ghostUserEdges,
    ghostSystems,
    ghostSystemEdges,
    callerGhostSystems,
    callerGhostSystemEdges,
    ghostDomains,
    ghostDomainEdges,
  } = isServiceView
    ? synthesizeGhosts(containerNode, system, systems, ctx.ghostEndpoint, ctx.ghostKeys)
    : emptyGhostSynthesis();

  // At domain level: promote resource nodes with dot-notation refs to sibling level
  // so they appear as connected nodes in the UseCase diagram.
  // Entities are conceptual data nodes rendered only in the (deferred) entity
  // view — exclude them here so they don't appear as stray unstyled boxes in
  // the domain / usecase drill-down.
  const { childNodes: promotedChildNodes, childEdges: finalChildEdges } = collectPromotedChildren(
    containerNode,
    childEdges,
    resourceInferredTagsMap,
    entityResolver,
  );

  return {
    containerNode,
    childNodes: promotedChildNodes,
    childEdges: finalChildEdges,
    ancestorChain,
    ghostUsers,
    ghostUserEdges,
    systems: [],
    // The page of a system draws what the root draws of it alone: a path into a
    // service ends on that service's card (`canvasEdgesOf`). Edges that leave
    // the system stay with the root, which has the other frame.
    crossSystemEdges:
      containerNode.kind === "system"
        ? edgesPastPeers(containerNode).filter((e) => e.target?.[0] === containerNode.id)
        : [],
    ghostSystems,
    ghostSystemEdges,
    callerGhostSystems,
    callerGhostSystemEdges,
    ghostDomains,
    ghostDomainEdges,
    // Entity-view only; the usecase/service view never has ghost entities.
    ghostEntities: [],
    ghostEntityEdges: [],
    resourceLabelMap,
    resourceInferredTagsMap,
    implicitEdgeDetails: systemFrame?.implicitEdgeDetails ?? new Map(),
    expandedFrames: [],
  };
}

/**
 * The model-wide part of an extraction, shared by every call of one
 * {@link ViewExtractor}: the resource maps and the entity / ghost-endpoint
 * resolvers. Read-only once built. The per-call `empty` slice is deliberately
 * not here: a returned slice owns its arrays, so an unresolved path gets a
 * fresh one each time.
 */
interface SharedViewExtractContext {
  resourceLabelMap: ReadonlyMap<string, string>;
  resourceInferredTagsMap: ReadonlyMap<string, string>;
  entityResolver: EntityResolver;
  ghostEndpoint: (ref: NodeIdPath) => GhostEndpointMatch | undefined;
}

function buildSharedContext(
  systems: KrsNode[],
  orphans: KrsNode[],
  physicalTargets: PhysicalTargetIndex = indexPhysicalTargets([...systems, ...orphans]),
): SharedViewExtractContext {
  const resourceLabelMap = buildResourceLabelMap(systems, physicalTargets);
  const resourceInferredTagsMap = buildResourceInferredTagsMap(systems, physicalTargets);
  // Resolver over the whole model: a bare `resource <id>` in one domain may
  // resolve to an `entity` declared in another domain / service, so this is
  // built once from every root, not per-container.
  const entityResolver = buildEntityResolver([...systems, ...orphans], physicalTargets);
  return {
    resourceLabelMap,
    resourceInferredTagsMap,
    entityResolver,
    ghostEndpoint: buildGhostEndpointResolver(systems),
  };
}

function extractWithContext(
  systems: KrsNode[],
  path: ViewPath,
  unassignedDomains: KrsNode[],
  unassignedServices: KrsNode[],
  expandedContainers: ReadonlySet<string> | undefined,
  shared: SharedViewExtractContext,
  ghostKeys?: GhostKeys,
): ViewSlice {
  const orphans = [...unassignedServices, ...unassignedDomains];
  const ctx: ViewExtractContext = {
    ...shared,
    empty: emptySlice(shared.resourceLabelMap, shared.resourceInferredTagsMap),
    ghostKeys,
  };

  // No-system file: render orphan services/domains as peer nodes with no container.
  // Drill-down walks from the orphan as path root.
  if (systems.length === 0) {
    return extractOrphanView(orphans, path, ctx);
  }

  // Root system view (path = [])
  if (path.length === 0) {
    return extractRootSystemView(
      systems,
      unassignedServices,
      unassignedDomains,
      expandedContainers,
      ctx,
    );
  }

  // Determine the active system and walk the path to the container.
  return extractSystemDrillDownView(systems, path, unassignedServices, unassignedDomains, ctx);
}

/** {@link extractView} bound to one model snapshot; see {@link createViewExtractor}. */
export type ViewExtractor = (path: ViewPath, expandedContainers?: ReadonlySet<string>) => ViewSlice;

/**
 * An extractor over one model snapshot (#2759): every call shares the four
 * whole-model structures {@link extractView} would otherwise rebuild (the
 * resource maps, the entity resolver, the ghost-endpoint resolver).
 *
 * The bundle builders (`buildDrillDownSvg`, `buildAllLayersSvg`,
 * `buildAllViewsSvg`) extract once per level and once per child probe; on a
 * 1,800-node model that rebuilt the structures about 2,000 times per bundle.
 * Each builder now creates one extractor per build, and a build's model is
 * fixed by construction.
 *
 * The caller owns the snapshot: `systems` and the orphan lists must not change
 * while the extractor is in use (TPL-1032). That is the whole contract, and it
 * is why nothing is remembered across calls of {@link extractView} itself: a
 * caller that edits a model in place and extracts again through
 * `extractView` gets the edited model, because that function stays a pure
 * function of its arguments.
 *
 * Every slice an extractor returns reads the shared maps (typed read-only) and
 * owns everything else, exactly as a slice from `extractView` does.
 */
export function createViewExtractor(
  systems: KrsNode[],
  unassignedDomains: KrsNode[] = [],
  unassignedServices: KrsNode[] = [],
  /** Model-wide `<Parent>.<Child>` targets, so top-level clients reach labels (#3794). */
  physicalTargets?: PhysicalTargetIndex,
): ViewExtractor {
  const shared = buildSharedContext(
    systems,
    [...unassignedServices, ...unassignedDomains],
    physicalTargets,
  );
  return (path, expandedContainers) =>
    extractWithContext(
      systems,
      path,
      unassignedDomains,
      unassignedServices,
      expandedContainers,
      shared,
    );
}

export function extractView(
  systems: KrsNode[],
  path: ViewPath,
  unassignedDomains: KrsNode[] = [],
  unassignedServices: KrsNode[] = [],
  /**
   * Service ids to expand in place in the root system view (#1921). Each named
   * service is replaced by its domain children (spliced as a boundary-frame
   * band) while siblings stay collapsed; cross-boundary edges re-anchor to the
   * exact internal domain. Only honoured on the root system view; ignored on
   * drill-down levels. On a multi-system root only the primary system
   * (`systems[0]`) expands, and its spliced domains keep the full path
   * `<system>.<service>.<domain>` on their cards and metadata (#2917); the
   * other system frames stay collapsed (Phase 1 scope).
   */
  expandedContainers?: ReadonlySet<string>,
  /** Model-wide `<Parent>.<Child>` targets, so top-level clients reach labels (#3794). */
  physicalTargets?: PhysicalTargetIndex,
  /** Shared by the slices that one canvas draws, the two sides of a compare (#4346). */
  ghostKeys?: GhostKeys,
): ViewSlice {
  const shared = buildSharedContext(
    systems,
    [...unassignedServices, ...unassignedDomains],
    physicalTargets,
  );
  return extractWithContext(
    systems,
    path,
    unassignedDomains,
    unassignedServices,
    expandedContainers,
    shared,
    ghostKeys,
  );
}
