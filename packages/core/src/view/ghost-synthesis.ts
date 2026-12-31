import type { KrsNode, KrsEdge, NodeIdPath } from "../types/ast.js";
import { nodePathIdentityKey, nodePathKey } from "../parser/node-path.js";
import { type GhostEndpointMatch } from "../resolver/edge-endpoint.js";
import {
  anchoredEdgesOf,
  nodeId,
  ownChildEnds,
  peerEdge,
  withChildAnchoredEdges,
  withTarget,
} from "./anchored-edges.js";
import { domainsByPath } from "./derived-edges.js";
import {
  createGhostKeys,
  freeGhostKey,
  GHOST_PATH_SEPARATOR,
  type GhostKeys,
} from "./ghost-key.js";
import { modelPathIn, withoutUnassignedSegment } from "./unassigned-system.js";
import type { GhostDomain, GhostSystem, GhostUser, RespelledEdge } from "./view-slice.js";

/** The key of the ghost card of the node at `path`, one for each path on one side. */
type GhostKeyOf = (path: NodeIdPath) => string;

/** Keys the cards of other systems by their whole path, apart from the cards in `taken`. */
function ghostSystemKeys(taken: Set<string>): GhostKeyOf {
  const keys = new Map<string, string>();
  return (path) => {
    const identity = nodePathIdentityKey(path);
    const key = keys.get(identity) ?? freeGhostKey(path, path.length, taken);
    keys.set(identity, key);
    return key;
  };
}

/**
 * Find all services in other systems that have a cross-system edge targeting
 * `containerSystemId.containerId`. Returns caller ghost systems (rendered to the
 * left of the container) and synthetic edges in the form:
 *   from = the key of the caller's card (`CallerSystemId.CallerServiceId`), to = containerId
 */
function buildCallerGhostSystems(
  containerId: string,
  containerSystemId: string,
  allSystems: KrsNode[],
  keyOf: GhostKeyOf,
): { callerGhostSystems: GhostSystem[]; callerGhostSystemEdges: RespelledEdge[] } {
  // Identity, not text (#3111): a dotted join let the domain `S.a.b` (`b` in
  // service `a`) answer for the container `"a.b"` and draw its caller there.
  const targetKey = nodePathIdentityKey([containerSystemId, containerId]);
  const map = new Map<string, GhostSystem>();
  const edges: RespelledEdge[] = [];

  for (const sys of allSystems) {
    if (sys.id === containerSystemId) continue;
    // Service-anchored edges count as callers too (#2223).
    for (const edge of withChildAnchoredEdges(sys)) {
      if (!edge.target || nodePathIdentityKey(edge.target) !== targetKey) continue;
      const callerService = sys.children.find((c) => c.id === edge.from);
      if (!callerService) continue;
      const callerPath = [sys.id, callerService.id];
      if (!map.has(sys.id)) {
        map.set(sys.id, { systemNode: sys, visibleServices: [] });
      }
      const gs = map.get(sys.id)!;
      if (!gs.visibleServices.some((s) => s.node.id === callerService.id)) {
        gs.visibleServices.push({
          node: callerService,
          // As the indexes spell it; the key goes on into the pseudo-system (#4357).
          path: modelPathIn(sys, callerPath),
          key: keyOf(callerPath),
        });
      }
      edges.push({ ...edge, from: keyOf(callerPath), to: containerId, written: edge });
    }
  }
  return {
    callerGhostSystems: Array.from(map.values()),
    callerGhostSystemEdges: edges,
  };
}

/** Muted "where this actually lives" line for a ghost below the frame's top level. */
function ghostSubLabel(match: GhostEndpointMatch): string | undefined {
  if (match.ancestors.length === 0) return undefined;
  return match.ancestors.map((a) => a.label ?? a.id).join(GHOST_PATH_SEPARATOR);
}

function buildGhostSystems(
  edges: KrsEdge[],
  resolveGhost: (ref: NodeIdPath) => GhostEndpointMatch | undefined,
  keyOf: GhostKeyOf,
): GhostSystem[] {
  const map = new Map<string, GhostSystem>();
  for (const edge of edges) {
    const match = edge.target && resolveGhost(edge.target);
    if (!match) continue;
    const sysId = match.system.id;
    if (!map.has(sysId)) {
      map.set(sysId, { systemNode: match.system, visibleServices: [] });
    }
    const gs = map.get(sysId)!;
    const key = nodePathIdentityKey(match.path);
    if (!gs.visibleServices.some((s) => nodePathIdentityKey(s.path) === key)) {
      const subLabel = ghostSubLabel(match);
      gs.visibleServices.push({
        node: match.node,
        path: match.path,
        key: keyOf(match.path),
        ...(subLabel !== undefined ? { subLabel } : {}),
      });
    }
  }
  return Array.from(map.values());
}

/**
 * Collect ghost domain nodes for the service drill-down view.
 * A ghost domain is a domain node in another service that is connected to
 * this service's domains via a cross-service domain edge (outgoing or incoming).
 *
 * Returns:
 *   ghostDomains — unique foreign GhostDomain entries (node + parentServiceLabel)
 *   ghostDomainEdges — the cross-service edges, the foreign end being the ghost's `key`
 */
function buildGhostDomains(
  container: KrsNode,
  system: KrsNode,
  takenKeys: Set<string>,
): { ghostDomains: GhostDomain[]; ghostDomainEdges: RespelledEdge[] } {
  const systemPath = withoutUnassignedSegment([system.id]);
  const services = system.children.filter((c) => c.kind === "service");
  const targetOf = domainsByPath(services, systemPath);
  const domainsOf = (service: KrsNode) => service.children.filter((c) => c.kind === "domain");

  const ghosts = new Map<KrsNode, GhostDomain>();
  const keyOf = (node: KrsNode, service: KrsNode): string => {
    const known = ghosts.get(node);
    if (known) return known.key;
    // This service, a child of it, a user, a domain of a service drawn before, or
    // the card of another system may hold the same id. Keyed by the bare id, the edge would end on that one (#4038).
    let key = node.id;
    // Again while the qualified key is taken too: a quoted id may spell it.
    while (takenKeys.has(key)) key = nodePathKey([service.id, key]);
    takenKeys.add(key);
    ghosts.set(node, {
      node,
      key,
      path: modelPathIn(system, [system.id, service.id, node.id]),
      parentServiceLabel: service.label ?? service.id,
      parentServiceId: service.id,
    });
    return key;
  };
  const ghostDomainEdges: RespelledEdge[] = [];

  // Outgoing: edges from this service's domains to domains in other services
  for (const domain of domainsOf(container)) {
    for (const edge of anchoredEdgesOf(domain)) {
      const target = targetOf(edge);
      if (!target || target.service === container) continue;
      // The id of the line is made of the ids of the two domains, on both pages and
      // whatever the key of the ghost is (#4502).
      const written = withTarget(edge, target.domain.id);
      const to = keyOf(target.domain, target.service);
      ghostDomainEdges.push(to === written.to ? written : { ...written, to, written });
    }
  }

  // Incoming: edges from domains in other services into this service's domains
  for (const service of services) {
    if (service === container) continue;
    for (const domain of domainsOf(service)) {
      for (const edge of anchoredEdgesOf(domain)) {
        const target = targetOf(edge);
        if (target?.service !== container) continue;
        const key = keyOf(domain, service);
        const into = withTarget(edge, target.domain.id);
        ghostDomainEdges.push({ ...into, from: key, written: into });
      }
    }
  }

  return { ghostDomains: Array.from(ghosts.values()), ghostDomainEdges };
}

export interface GhostSynthesis {
  ghostUsers: GhostUser[];
  ghostUserEdges: RespelledEdge[];
  ghostSystems: GhostSystem[];
  ghostSystemEdges: RespelledEdge[];
  callerGhostSystems: GhostSystem[];
  callerGhostSystemEdges: RespelledEdge[];
  ghostDomains: GhostDomain[];
  ghostDomainEdges: RespelledEdge[];
}

export function emptyGhostSynthesis(): GhostSynthesis {
  return {
    ghostUsers: [],
    ghostUserEdges: [],
    ghostSystems: [],
    ghostSystemEdges: [],
    callerGhostSystems: [],
    callerGhostSystemEdges: [],
    ghostDomains: [],
    ghostDomainEdges: [],
  };
}

/**
 * Ghost-edge synthesis phase, service view only: builds every ghost category
 * (users, ghost systems, caller ghost systems, ghost domains) attached to
 * `containerNode`. Only called when the drill-down path resolves to service
 * granularity — see the `isServiceView` check in `extractSystemDrillDownView`
 * (`view-extract.ts`).
 */
export function synthesizeGhosts(
  containerNode: KrsNode,
  system: KrsNode,
  systems: KrsNode[],
  resolveGhost: (ref: NodeIdPath) => GhostEndpointMatch | undefined,
  keys: GhostKeys = createGhostKeys(),
): GhostSynthesis {
  const containerId = nodeId(containerNode);
  // Service-anchored edges behave as system-scope edges (#2223), so every
  // system-scope lookup below reads them too.
  const systemPath = withoutUnassignedSegment([system.id]);
  const ownEnd = ownChildEnds(system, systemPath);
  const systemScopeEdges = withChildAnchoredEdges(system).map((e) =>
    withTarget(e, ownEnd(e) ?? e.to),
  );
  const users = system.children.filter((c) => c.kind === "user");
  const connectedEdges = systemScopeEdges.filter(
    (e) =>
      (users.some((p) => nodeId(p) === e.from) && e.to === containerId) ||
      (users.some((p) => nodeId(p) === e.to) && e.from === containerId),
  );
  const connectedUserIds = new Set(
    connectedEdges.flatMap((e) => {
      const ids: string[] = [];
      if (e.from !== containerId) ids.push(e.from);
      if (e.to !== containerId) ids.push(e.to);
      return ids;
    }),
  );
  // Ghost systems: edges from this service to qualified targets in other known
  // systems. An edge of the service that goes from a child with its id to another
  // child is already on this canvas.
  const containerPath = [...systemPath, containerId];
  const cards = containerNode.children.filter((c) => c.kind !== "entity");
  const childIds = new Set(cards.map(nodeId));
  const candidateEdges = systemScopeEdges.filter(
    (e) =>
      e.from === containerId &&
      !ownEnd(e) &&
      !(containerNode.edges.includes(e) && peerEdge(e, containerPath, childIds)),
  );
  // One key for each ghost card, which no other card on this canvas has. This
  // service keeps its id, which its edges to the frame end on.
  const takenKeys = keys.taken;
  for (const id of [...childIds, containerId]) takenKeys.add(id);
  // Users come before the other ghosts of this side. In a compare, the ghosts of the
  // side that was keyed first come before both.
  const ghostUsers = users
    .filter((user) => connectedUserIds.has(nodeId(user)))
    .map((node, i, all): GhostUser => {
      const path = [...systemPath, nodeId(node)];
      // An invalid model may declare one user twice; each has a card.
      const nth = all.slice(0, i).filter((user) => nodeId(user) === nodeId(node)).length;
      const identity = nodePathIdentityKey([...path, String(nth)]);
      const key = keys.users.get(identity) ?? freeGhostKey(path, 1, takenKeys);
      keys.users.set(identity, key);
      return { node, path, key };
    });
  const userKeys = new Map(ghostUsers.map((user) => [nodeId(user.node), user.key]));
  const ghostUserEdges = connectedEdges.map((edge): RespelledEdge => {
    const from = edge.from === containerId ? edge.from : (userKeys.get(edge.from) ?? edge.from);
    const to = edge.to === containerId ? edge.to : (userKeys.get(edge.to) ?? edge.to);
    return from === edge.from && to === edge.to ? edge : { ...edge, from, to, written: edge };
  });
  // Caller ghost systems: other systems that have edges pointing into this service.
  // A service that calls this one and is called by it is drawn on each side, so the
  // sides are keyed apart: with one key the right card replaced the left (#4347).
  // The callers take theirs first. A style rule names an end by its whole path, which
  // an outgoing edge has as `written` and an incoming one only as this key.
  const { callerGhostSystems, callerGhostSystemEdges } = buildCallerGhostSystems(
    containerId,
    system.id,
    systems,
    ghostSystemKeys(takenKeys),
  );

  const systemKeyOf = ghostSystemKeys(takenKeys);
  const ghostSystems = buildGhostSystems(candidateEdges, resolveGhost, systemKeyOf);
  // Only include edges that resolved to a known ghost system. Asking the
  // resolver again (rather than re-splitting the string) keeps this filter and
  // the frame it filters against on one definition of where a path lands.
  const ghostSystemEdges = candidateEdges.flatMap((e): RespelledEdge[] => {
    const match = e.target && resolveGhost(e.target);
    if (!match) return [];
    const to = systemKeyOf(match.path);
    return [e.to === to ? e : { ...withTarget(e, to), written: e }];
  });

  // Ghost domains: cross-service domain edges (both outgoing and incoming)
  const { ghostDomains, ghostDomainEdges } = buildGhostDomains(containerNode, system, takenKeys);

  return {
    ghostUsers,
    ghostUserEdges,
    ghostSystems,
    ghostSystemEdges,
    callerGhostSystems,
    callerGhostSystemEdges,
    ghostDomains,
    ghostDomainEdges,
  };
}
