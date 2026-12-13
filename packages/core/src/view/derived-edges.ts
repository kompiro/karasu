import type { KrsNode, KrsEdge, ResourceNode } from "../types/ast.js";
import { INFRA_KIND_SET, unionEdgeFacets } from "../types/ast.js";
import type { EntityResolver } from "../resolver/resource-entity.js";
import { edgeTargetRef } from "../resolver/edge-endpoint.js";
import { nodePathIdentityKey } from "../parser/node-path.js";
import {
  collectAnchoredPeerEdges,
  drawnEdgeKey,
  nodeId,
  onCanvas,
  withTarget,
} from "./anchored-edges.js";
import type { DomainEdgeDetail, SystemFrameEdges } from "./view-slice.js";
import { edgeKey, edgeKindKey } from "./edge-key.js";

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

/**
 * Resolve the targets of domain edges among the services of one frame, the way
 * `drawsEdgeTarget` (`edge-endpoint.ts`) says the views do. A bare id names a
 * sibling first and a domain of another service second; a whole path from
 * `systemId` names the same domain its bare id would, and tells two domains of
 * one name apart (#4038). Everything else is `undefined` and reported.
 */
export function domainTargetResolver(
  services: KrsNode[],
  systemId: string | undefined,
): (from: KrsNode, edge: Pick<KrsEdge, "to" | "toPath">) => DomainEdgeTarget | undefined {
  const byId = new Map<string, DomainEdgeTarget>();
  const byPath = new Map<string, DomainEdgeTarget>();
  for (const service of services) {
    if (service.kind !== "service") continue;
    for (const domain of service.children) {
      if (domain.kind !== "domain") continue;
      const target = { service, domain };
      byId.set(domain.id, target);
      if (systemId === undefined) continue;
      byPath.set(nodePathIdentityKey([systemId, service.id, domain.id]), target);
    }
  }
  return (from, edge) => {
    const { to, toPath } = edge;
    if (toPath === undefined) {
      const sibling = from.children.find((c) => c.kind === "domain" && c.id === to);
      if (sibling) return { service: from, domain: sibling };
      const named = byId.get(to);
      if (named) return named;
    }
    return byPath.get(nodePathIdentityKey(edgeTargetRef(edge)));
  };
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
 * edge, containing the constituent domain edges for each aggregated pair.
 */
export function deriveImplicitServiceEdges(
  services: KrsNode[],
  explicitKeys: Set<string>,
  /** The system whose frame this is; `undefined` for orphans drawn on no system. */
  systemId: string | undefined,
  /**
   * Service ids expanded in place (#1921). A domain whose owning service is
   * expanded keeps its own id as the cross-boundary endpoint (so the edge lands
   * on the exact internal domain, not the aggregated service), while an endpoint
   * in a collapsed sibling stays at the service id. When both endpoints are
   * inside the *same* expanded service the edge is a real internal domain edge,
   * returned via `internalEdges` (not implicit-tagged, not aggregated).
   */
  expanded?: ReadonlySet<string>,
): {
  edges: KrsEdge[];
  details: Map<string, DomainEdgeDetail[]>;
  internalEdges: KrsEdge[];
} {
  const targetOf = domainTargetResolver(services, systemId);

  // The visible cross-boundary endpoint for a domain: its own id when its owning
  // service is expanded in place, otherwise the aggregated owning-service id.
  const endpointOf = (domainId: string, ownerServiceId: string): string =>
    expanded?.has(ownerServiceId) ? domainId : ownerServiceId;

  // Collect all cross-boundary domain edges grouped by (endpoint pair, kind)
  const grouped = new Map<
    string,
    {
      edge: KrsEdge;
      count: number;
      details: DomainEdgeDetail[];
      /** Union over the constituents, for the aggregate's overlay membership (#2544). */
      facets: string[] | undefined;
    }
  >();
  // Real domain→domain edges internal to an expanded service (both ends inside
  // the same expanded service): shown as first-class edges, not aggregated.
  const internalEdges: KrsEdge[] = [];

  for (const service of services) {
    if (service.kind !== "service") continue;
    for (const domain of service.children) {
      if (domain.kind !== "domain") continue;
      for (const edge of domain.edges) {
        const target = targetOf(service, edge);
        if (!target) continue;
        const targetServiceId = target.service.id;
        const targetDomainId = target.domain.id;
        if (targetServiceId === service.id) {
          // Same-service domain edge: only surfaced when that service is
          // expanded in place (otherwise it stays hidden inside the box).
          if (expanded?.has(service.id)) internalEdges.push(withTarget(edge, targetDomainId));
          continue;
        }
        // Suppression stays keyed on the *service* pair even under expansion:
        // an authored explicit serviceA→serviceB edge should still hide the
        // derived edge, whichever granularity the endpoints render at (#1921).
        const servicePairKey = edgeKey({ from: service.id, to: targetServiceId });
        if (explicitKeys.has(servicePairKey)) continue;
        const fromEndpoint = endpointOf(domain.id, service.id);
        const toEndpoint = endpointOf(targetDomainId, targetServiceId);
        const bothExpanded = !!expanded?.has(service.id) && expanded.has(targetServiceId);
        const groupKey = edgeKindKey({ from: fromEndpoint, to: toEndpoint, kind: edge.kind });
        const detail: DomainEdgeDetail = {
          fromDomainId: domain.id,
          fromDomainLabel: domain.label ?? domain.id,
          toDomainId: targetDomainId,
          toDomainLabel: target.domain.label ?? targetDomainId,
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
            edge:
              bothExpanded && edge.from === fromEndpoint
                ? withTarget(edge, toEndpoint)
                : { ...edge, from: fromEndpoint, to: toEndpoint, tags: ["implicit"] },
            count: 1,
            details: [detail],
            facets: unionEdgeFacets(undefined, edge.facets),
          });
        }
      }
    }
  }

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
    const aggregated: KrsEdge = {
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

  // Only include detail map entries for aggregated (multi-edge) pairs
  const details = new Map<string, DomainEdgeDetail[]>();
  for (const [key, { count, details: d }] of grouped) {
    if (count > 1) {
      details.set(key, d);
    }
  }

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
 * the primary frame, which splices top-level orphans in beside the system's own
 * children (an orphan is not a declared peer, ADR-2223).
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
  /** Services expanded in place (#1921); unset on every frame but the primary. */
  expandedSet: ReadonlySet<string> | undefined;
  /** The system this frame draws, which a whole path into it starts at. */
  system: KrsNode;
}): SystemFrameEdges {
  const { scopeEdges, canvasChildren, anchorChildren, entityResolver, expandedSet, system } = opts;
  const systemPath = [system.id];
  const childIds = new Set(canvasChildren.map(nodeId));
  const systemScopeEdges = scopeEdges
    .map((e) => onCanvas(e, systemPath, canvasChildren))
    .filter((e) => childIds.has(e.from) && childIds.has(e.to));
  const derivedEdges = deriveInfraEdges(canvasChildren, entityResolver);
  const anchoredEdges = collectAnchoredPeerEdges(
    anchorChildren,
    new Set(systemScopeEdges.map(drawnEdgeKey)),
    systemPath,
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
    system.id,
    expandedSet,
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
