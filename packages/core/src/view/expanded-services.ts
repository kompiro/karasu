import { nodePathIdentityKey } from "../parser/node-path.js";
import type { KrsNode } from "../types/ast.js";
import { nodeId } from "./anchored-edges.js";
import { applyInferredTags } from "./resource-promotion.js";
import { createGhostKeys, freeGhostKey, type GhostKeys } from "./ghost-key.js";
import type { ExpandedFrame, SplicedCard } from "./view-slice.js";

/**
 * Among `allChildren`, find every service named in `expandedContainers`
 * (#1921) that actually has domain children — the ones eligible to be
 * spliced into the sibling grid as a boundary-frame band.
 */
export function resolveExpandedServices(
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
 * The id of the card of each domain of the expanded services. The canvas knows a
 * card or a frame by one id, so a domain that shares its id with a node beside the
 * services, with an expanded service, or with a domain of another one gets a key.
 * The domain gives way, as the edges of the rest spell their ends by id (#4383).
 */
export function domainCardIds(
  allChildren: KrsNode[],
  expandedServices: ReadonlyMap<string, KrsNode>,
  keys: GhostKeys = createGhostKeys(),
): (service: KrsNode, domain: KrsNode) => string {
  for (const child of allChildren) keys.taken.add(nodeId(child));
  for (const service of expandedServices.values()) {
    for (const domain of service.children) {
      if (domain.kind !== "domain") continue;
      const path = [service.id, domain.id];
      const identity = nodePathIdentityKey(path);
      if (!keys.domains.has(identity)) {
        keys.domains.set(identity, freeGhostKey(path, 1, keys.taken));
      }
    }
  }
  return (service, domain) =>
    keys.domains.get(nodePathIdentityKey([service.id, domain.id])) ?? domain.id;
}

/**
 * Expanded-frame construction phase: splice each expanded service's domains
 * into the sibling grid in place of the service node, and record the frame
 * band the layout draws around each contiguous member band.
 */
export function spliceExpandedFrames(
  allChildren: KrsNode[],
  expandedServices: Map<string, KrsNode>,
  resourceInferredTagsMap: ReadonlyMap<string, string>,
  cardIdOf: (service: KrsNode, domain: KrsNode) => string,
): {
  childNodes: KrsNode[];
  expandedFrames: ExpandedFrame[];
  splicedCards: ReadonlyMap<string, SplicedCard>;
} {
  const splicedCards = new Map<string, SplicedCard>();
  const expandedFrames: ExpandedFrame[] = [];
  const childNodes: KrsNode[] = [];
  for (const child of allChildren) {
    const expanded = expandedServices.get(nodeId(child));
    if (expanded) {
      const domains = applyInferredTags(
        expanded.children.filter((c) => c.kind === "domain"),
        resourceInferredTagsMap,
      ).map((domain) => {
        const id = cardIdOf(expanded, domain);
        splicedCards.set(id, {
          serviceId: expanded.id,
          domainId: domain.id,
          serviceAnnotations: expanded.annotations,
        });
        return id === domain.id ? domain : { ...domain, id, label: domain.label ?? domain.id };
      });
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
  return { childNodes, expandedFrames, splicedCards };
}
