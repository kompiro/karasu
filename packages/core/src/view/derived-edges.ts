import type { KrsNode, KrsEdge, NodeIdPath, ResourceNode } from "../types/ast.js";
import { INFRA_KIND_SET, unionEdgeFacets } from "../types/ast.js";
import type { EntityResolver } from "../resolver/resource-entity.js";
import { nodePathIdentityKey } from "../parser/node-path.js";
import {
  anchoredEdgesOf,
  collectAnchoredPeerEdges,
  drawnEdgeKey,
  derivedEdge,
  nodeId,
  peerEdge,
  withTarget,
} from "./anchored-edges.js";
import type { DomainEdgeDetail, RespelledEdge, SystemFrameEdges } from "./view-slice.js";
import { edgeKey, edgeKindKey } from "./edge-key.js";
import { withoutUnassignedSegment } from "./unassigned-system.js";

/** Walk service→domain→usecase→resource chain and return every resource node. */
function collectResources(node: KrsNode): ResourceNode[] {
  const results: ResourceNode[] = [];
  for (const child of node.children) {
    if (child.kind === "resource") {
      results.push(child as ResourceNode);
    } else {
      results.push(...collectResources(child));
    }
  }
  return results;
}

/** A domain edge's target, and the service of the same frame that declares it. */
export interface DomainEdgeTarget {
  service: KrsNode;
  domain: KrsNode;
}

/** The domains of `services`, by full path: what a domain edge's `target` is looked up in. */
export function domainsByPath(
  services: KrsNode[],
  systemPath: NodeIdPath,
): (edge: KrsEdge) => DomainEdgeTarget | undefined {
  const byPath = new Map<string, DomainEdgeTarget>();
  for (const service of services) {
    for (const domain of service.children) {
      if (domain.kind !== "domain") continue;
      const path = [...systemPath, service.id, domain.id];
      byPath.set(nodePathIdentityKey(path), { service, domain });
    }
  }
  return ({ target }) => target && byPath.get(nodePathIdentityKey(target));
}

/** An edge from a domain to a domain, each with the service that declares it. */
export interface DomainEdge {
  edge: KrsEdge;
  from: DomainEdgeTarget;
  to: DomainEdgeTarget;
}

/** The edges between the domains of `services`, those within one service included. */
function domainEdgesOf(services: KrsNode[], systemPath: NodeIdPath): DomainEdge[] {
  const targetOf = domainsByPath(services, systemPath);
  const found: DomainEdge[] = [];
  for (const service of services) {
    if (service.kind !== "service") continue;
    for (const domain of service.children) {
      if (domain.kind !== "domain") continue;
      for (const edge of anchoredEdgesOf(domain)) {
        const to = targetOf(edge);
        if (to) found.push({ edge, from: { service, domain }, to });
      }
    }
  }
  return found;
}

/**
 * The domain edges that stand for a dependency between two of `services`: those
 * into another service, unless an edge between the two services is written in the
 * same direction (`explicitKeys`, the {@link edgeKey} of every authored pair). The
 * view gathers these into lines, and the search for cycles counts these, so that a
 * warning never speaks of a line the view leaves out (#4417).
 */
export function gatheredDomainEdges(
  services: KrsNode[],
  explicitKeys: ReadonlySet<string>,
  /** The path of the frame these services stand in; empty for top-level ones. */
  systemPath: NodeIdPath,
): DomainEdge[] {
  return domainEdgesOf(services, systemPath).filter(
    ({ from, to }) =>
      from.service.id !== to.service.id &&
      !explicitKeys.has(edgeKey({ from: from.service.id, to: to.service.id })),
  );
}

/**
 * Derive implicit service→service edges from domain-level edges that cross service boundaries.
 * When a domain in serviceA has `-> domainInServiceB`, and no explicit serviceA→serviceB edge
 * exists in the system, synthesize one with tags: ["implicit"].
 *
 * Edges are grouped by (from, to, kind) so sync and async cross-service domain edges between
 * the same service pair produce two distinct implicit edges. This preserves the visual
 * sync/async distinction at the system level (color = derived, dash style = async).
 *
 * Multiple domain edges sharing the same (from, to, kind) are aggregated into a single edge
 * with label "N domain edges" (or the single label if there is only one).
 *
 * `explicitKeys` holds the {@link edgeKey} of every authored pair. Returns both the
 * synthesized edges and a detail map keyed by {@link edgeKindKey} of each synthesized
 * edge, containing its constituent domain edges (one for a single passthrough).
 */
export function deriveImplicitServiceEdges(
  services: KrsNode[],
  explicitKeys: Set<string>,
  /** The path of the frame these services stand in; empty for top-level ones. */
  systemPath: NodeIdPath,
  /**
   * Service ids expanded in place (#1921). A domain whose owning service is
   * expanded keeps its own id as the cross-boundary endpoint (so the edge lands
   * on the exact internal domain, not the aggregated service), while an endpoint
   * in a collapsed sibling stays at the service id. When both endpoints are
   * inside the *same* expanded service the edge is a real internal domain edge,
   * returned via `internalEdges` (not implicit-tagged, not aggregated).
   */
  expanded?: ReadonlySet<string>,
  /** The id of the card of a domain of an expanded service (#4383). */
  domainCardIdOf: (service: KrsNode, domain: KrsNode) => string = (_, domain) => domain.id,
): {
  edges: RespelledEdge[];
  details: Map<string, DomainEdgeDetail[]>;
  internalEdges: RespelledEdge[];
} {
  // The visible cross-boundary endpoint for a domain: its own id when its owning
  // service is expanded in place, otherwise the aggregated owning-service id.
  const endpointOf = (domain: KrsNode, service: KrsNode): string =>
    expanded?.has(service.id) ? domain.id : service.id;
  // The same end by the id of its card, which is a key where the domain's id is taken.
  const cardOf = (domain: KrsNode, service: KrsNode): string =>
    expanded?.has(service.id) ? domainCardIdOf(service, domain) : service.id;
  /** `edge` with its ends on those cards; styles still match it as `edge` spells it. */
  const between = (edge: KrsEdge, from: string, to: string): RespelledEdge =>
    edge.from === from && edge.to === to ? edge : { ...edge, from, to, written: edge };

  // Collect all cross-boundary domain edges grouped by (endpoint pair, kind)
  const grouped = new Map<
    string,
    {
      edge: RespelledEdge;
      count: number;
      details: DomainEdgeDetail[];
      /** Union over the constituents, for the aggregate's overlay membership (#2544). */
      facets: string[] | undefined;
    }
  >();
  // Suppression stays keyed on the *service* pair even under expansion: an
  // authored explicit serviceA→serviceB edge should still hide the derived edge,
  // whichever granularity the endpoints render at (#1921).
  for (const { edge, from, to } of gatheredDomainEdges(services, explicitKeys, systemPath)) {
    const fromEndpoint = endpointOf(from.domain, from.service);
    const toEndpoint = endpointOf(to.domain, to.service);
    const fromCard = cardOf(from.domain, from.service);
    const toCard = cardOf(to.domain, to.service);
    const bothExpanded = !!expanded?.has(from.service.id) && expanded.has(to.service.id);
    const groupKey = edgeKindKey({ from: fromCard, to: toCard, kind: edge.kind });
    const detail: DomainEdgeDetail = {
      fromDomainId: from.domain.id,
      fromDomainLabel: from.domain.label ?? from.domain.id,
      toDomainId: to.domain.id,
      toDomainLabel: to.domain.label ?? to.domain.id,
      label: edge.label,
    };
    const existing = grouped.get(groupKey);
    if (existing) {
      existing.count += 1;
      existing.details.push(detail);
      existing.facets = unionEdgeFacets(existing.facets, edge.facets);
    } else {
      grouped.set(groupKey, {
        // Between two expanded services the line is the authored edge itself.
        edge: between(
          bothExpanded
            ? withTarget(edge, toEndpoint)
            : derivedEdge(edge, fromEndpoint, toEndpoint, ["implicit"]),
          fromCard,
          toCard,
        ),
        count: 1,
        details: [detail],
        facets: unionEdgeFacets(undefined, edge.facets),
      });
    }
  }

  // Real domain→domain edges internal to an expanded service (both ends inside
  // the same expanded service): shown as first-class edges, not aggregated. In a
  // service that is not expanded they stay hidden inside the box.
  const internalEdges = domainEdgesOf(
    services.filter((s) => expanded?.has(s.id)),
    systemPath,
  )
    .filter(({ from, to }) => from.service.id === to.service.id)
    .map(({ edge, from, to }) =>
      between(
        withTarget(edge, to.domain.id),
        cardOf(from.domain, from.service),
        cardOf(to.domain, to.service),
      ),
    );

  const edges = Array.from(grouped.entries()).map(([, { edge, count, facets }]) => {
    // A single passthrough *is* the authored edge, re-anchored to the service
    // endpoints, so it keeps that edge's label and its property block.
    if (count === 1) return edge;
    // An aggregate is not any one of the edges it folds. Its label is already
    // machine-generated, and carrying the first constituent's `description` /
    // `link` would attribute that prose to a bundle it does not describe
    // (#2543). The constituents stay readable through `implicitEdgeDetails`.
    //
    // Membership goes the other way: it is a set, so the union *is* true of the
    // bundle, and dropping it would leave a folded edge dim while a folded node
    // in the same facet lights up (#2544).
    const aggregated: RespelledEdge = {
      ...edge,
      label: `${count} domain edges`,
      syntheticLabel: true,
    };
    delete aggregated.description;
    delete aggregated.links;
    if (facets !== undefined && facets.length > 0) aggregated.facets = facets;
    else delete aggregated.facets;
    return aggregated;
  });

  // Every group's constituents, a single passthrough's included: compare mode
  // reads them to tell a renamed or replaced domain edge, or a second one,
  // behind a line whose identity leaves out its label (#4179). Which lines
  // list them is the reader's call (`listedDomainEdges`): a revision that
  // aggregates and one that does not must both have rows to set-diff.
  const details = new Map<string, DomainEdgeDetail[]>();
  for (const [key, { details: d }] of grouped) details.set(key, d);

  return { edges, details, internalEdges };
}

/**
 * Derive synthetic service→database/queue/storage edges from resource references.
 * For each service, walks all descendant resource nodes with dot-notation refs and
 * creates one edge per unique (service, infra) pair.
 *
 * Exported as the single source of truth for the service→infra dependency: the
 * system view consumes it to draw `service → database` edges, and the deploy view
 * (`extractDeployView`) reuses it so both views agree on the dependency set
 * (see ADR-1658, TPL-1415).
 */
export function deriveInfraEdges(
  children: KrsNode[],
  // The model-wide resolver that maps a `resource` to its store: a bare id to its
  // entity's table, a dotted ref through the model-wide target index (#3794).
  // Required, so no caller builds one over its own `children` (one namespace,
  // not one scope per call; TPL-1720).
  resolver: EntityResolver,
): KrsEdge[] {
  const infraIds = new Set(children.filter((n) => INFRA_KIND_SET.has(n.kind)).map((n) => n.id));
  if (infraIds.size === 0) return [];

  const syntheticEdges: KrsEdge[] = [];
  const seen = new Set<string>();

  for (const child of children) {
    if (child.kind !== "service") continue;
    for (const resource of collectResources(child)) {
      // Resolve to the target store, whether physical (`OrderDB.orders`) or
      // entity-mediated (`resource Order` → `entity Order { table OrderDB.orders }`).
      const parentId = resolver.resolve(resource).infraParentId;
      if (parentId === undefined || !infraIds.has(parentId)) continue;
      // Keyed on the resolved store, so a physical direct reference and an
      // entity-mediated reference reaching the *same* store are not double
      // counted (the same class of dedup as explicit-suppresses-derived below).
      const key = edgeKey({ from: child.id, to: parentId });
      if (seen.has(key)) continue;
      seen.add(key);
      syntheticEdges.push({
        from: child.id,
        to: parentId,
        kind: "sync",
        tags: [],
        loc: resource.loc,
      });
    }
  }

  return syntheticEdges;
}

/**
 * Derive `service -> client` edges from each service's `properties.delivers` declaration.
 * Only edges whose target id matches a `client` peer in `children` are surfaced; unresolved
 * targets are reported as warnings by the resolver. Edges are tagged `delivers` so the
 * stylesheet can render them distinctly from regular communication edges.
 */
export function deriveDeliversEdges(children: KrsNode[]): KrsEdge[] {
  const clientIds = new Set(children.filter((c) => c.kind === "client").map((c) => c.id));
  if (clientIds.size === 0) return [];

  const edges: KrsEdge[] = [];
  const seen = new Set<string>();
  for (const child of children) {
    if (child.kind !== "service") continue;
    const delivers = child.properties.delivers;
    if (!delivers || delivers.length === 0) continue;
    for (const targetId of delivers) {
      if (!clientIds.has(targetId)) continue;
      const key = edgeKey({ from: child.id, to: targetId });
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        from: child.id,
        to: targetId,
        kind: "sync",
        tags: ["delivers"],
        loc: child.loc,
      });
    }
  }
  return edges;
}

/**
 * Derive every edge family one root-view frame draws, from the nodes that frame
 * places. The single source of truth for "what edges does this canvas have":
 * called once per system by `extractRootSystemView` (`view-extract.ts`), so a family added
 * here reaches every frame instead of only the primary one.
 *
 * `canvasChildren` is the node set the frame places and `anchorChildren` the
 * subset whose blocks may contribute child-anchored edges — they differ only for
 * the primary frame, which splices in beside the system's own children the
 * top-level orphans a caller passes (an orphan is not a declared peer, ADR-2223).
 */
export function deriveCanvasEdges(opts: {
  /** The frame's own scope edges (`system X { A -> B }`). */
  scopeEdges: KrsEdge[];
  /** Every node the frame places, before in-place expansion splices domains in. */
  canvasChildren: KrsNode[];
  /** The children whose blocks may hold liftable anchored edges (#2223). */
  anchorChildren: KrsNode[];
  /** Model-wide entity resolver, so `resource` refs resolve in one namespace. */
  entityResolver: EntityResolver;
  /** Services expanded in place (#1921); unset where this frame has none. */
  expandedSet: ReadonlySet<string> | undefined;
  /** The card ids of the domains of those services (#4383). */
  domainCardIdOf?: (service: KrsNode, domain: KrsNode) => string;
  /** The system this frame draws, which a whole path into it starts at. */
  system: KrsNode;
}): SystemFrameEdges {
  const { scopeEdges, canvasChildren, anchorChildren, entityResolver, expandedSet, system } = opts;
  const systemPath = withoutUnassignedSegment([system.id]);
  const childIds = new Set(canvasChildren.map(nodeId));
  const systemScopeEdges = scopeEdges.flatMap((e) => peerEdge(e, systemPath, childIds, true) ?? []);
  const derivedEdges = deriveInfraEdges(canvasChildren, entityResolver);
  const anchoredEdges = collectAnchoredPeerEdges(
    anchorChildren,
    new Set(systemScopeEdges.map(drawnEdgeKey)),
    systemPath,
    true,
  );
  const explicitEdges = [...systemScopeEdges, ...anchoredEdges];
  // Merge derived edges, skipping any already covered by an explicit one. Keyed
  // on the bare pair (not the arrow kind) because suppression asks "is this
  // dependency already authored", which an anchored edge answers too.
  const explicitKeys = new Set(explicitEdges.map(edgeKey));

  const {
    edges: implicitServiceEdges,
    details: implicitEdgeDetails,
    internalEdges,
  } = deriveImplicitServiceEdges(
    canvasChildren.filter((c) => c.kind === "service"),
    explicitKeys,
    systemPath,
    expandedSet,
    opts.domainCardIdOf,
  );
  const deliversEdges = deriveDeliversEdges(canvasChildren);

  return {
    edges: [
      ...explicitEdges,
      ...derivedEdges.filter((e) => !explicitKeys.has(edgeKey(e))),
      ...implicitServiceEdges,
      ...internalEdges,
      ...deliversEdges,
    ],
    implicitEdgeDetails,
  };
}
