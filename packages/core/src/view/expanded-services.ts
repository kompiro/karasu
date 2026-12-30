import { nodePathIdentityKey } from "../parser/node-path.js";
import type { KrsNode } from "../types/ast.js";
import { nodeId } from "./anchored-edges.js";
import { applyInferredTags } from "./resource-promotion.js";
import { createFrameKeys, freeCardKey, type FrameKeys } from "./ghost-key.js";
import type { ExpandedFrame, FrameCards, SplicedCard } from "./view-slice.js";

/**
 * Among `allChildren`, find every service named in `expandedContainers`
 * (#1921) that actually has domain children — the ones eligible to be
 * spliced into the sibling grid as a boundary-frame band. `alsoExpandable` names the
 * services that have them on the other side of a compare.
 */
export function resolveExpandedServices(
  allChildren: KrsNode[],
  expandedContainers: ReadonlySet<string> | undefined,
  alsoExpandable?: ReadonlySet<string>,
): { expandedServices: Map<string, KrsNode>; expandedSet: ReadonlySet<string> | undefined } {
  const expandedServices = new Map<string, KrsNode>();
  if (expandedContainers && expandedContainers.size > 0) {
    for (const child of allChildren) {
      if (
        child.kind === "service" &&
        expandedContainers.has(child.id) &&
        (child.children.some((c) => c.kind === "domain") || alsoExpandable?.has(child.id))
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
function domainCardIds(
  allChildren: KrsNode[],
  expandedServices: ReadonlyMap<string, KrsNode>,
  keys: FrameKeys,
): (service: KrsNode, domain: KrsNode) => string {
  for (const child of allChildren) keys.taken.add(nodeId(child));
  for (const service of expandedServices.values()) {
    for (const domain of service.children) {
      if (domain.kind !== "domain") continue;
      const identity = nodePathIdentityKey([service.id, domain.id]);
      if (keys.domains.has(identity)) continue;
      const id = keys.taken.has(domain.id)
        ? freeCardKey([service.id], domain.id, keys.taken)
        : domain.id;
      keys.taken.add(id);
      keys.domains.set(identity, id);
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
function spliceExpandedFrames(
  allChildren: KrsNode[],
  expandedServices: Map<string, KrsNode>,
  resourceInferredTagsMap: ReadonlyMap<string, string>,
  cardIdOf: (service: KrsNode, domain: KrsNode) => string,
): FrameCards {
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

/**
 * In-place expansion of one system frame (#1921, #4096): the services named in
 * `expandedContainers` that have domains give way to them, and the edge derivation
 * learns which card each domain has. Every frame of the root goes through here.
 */
export function expandInFrame(
  children: KrsNode[],
  expandedContainers: ReadonlySet<string> | undefined,
  resourceInferredTagsMap: ReadonlyMap<string, string>,
  keys: FrameKeys = createFrameKeys(),
): {
  cards: FrameCards;
  expandedSet: ReadonlySet<string> | undefined;
  domainCardIdOf: (service: KrsNode, domain: KrsNode) => string;
} {
  const { expandedServices, expandedSet } = resolveExpandedServices(
    children,
    expandedContainers,
    keys.expandable,
  );
  const domainCardIdOf = domainCardIds(children, expandedServices, keys);
  const cards = spliceExpandedFrames(
    children,
    expandedServices,
    resourceInferredTagsMap,
    domainCardIdOf,
  );
  return { cards, expandedSet, domainCardIdOf };
}
