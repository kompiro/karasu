import { nodePathIdentityKey, nodePathMatchesSuffix, nodePathRefId } from "../parser/node-path.js";
import { UNASSIGNED_SYSTEM_ID } from "../view/unassigned-system.js";
import type { DeployContainer, DeployViewSlice } from "../view/deploy-view-extract.js";

/** The id a container has while no other container holds the same bare id. */
function bareRefOf({ nodePath, serviceId }: DeployContainer): string {
  return nodePath ? nodePathRefId(nodePath.slice(-1)) : serviceId;
}

/**
 * The id a container has beside another of the same bare id. A top-level node's
 * path is its id alone, which a container without a path is spelled by too, so
 * it takes the pseudo-system segment `extractDeployView` gives it.
 */
function qualifiedRef(nodePath: readonly string[]): string {
  return nodePathRefId(nodePath.length > 1 ? nodePath : [UNASSIGNED_SYSTEM_ID, ...nodePath]);
}

/**
 * Whether two containers of one id, not paired by their paths, are still one
 * container. A ref that names several nodes, or no container-level node, has no
 * path to compare. Two paths are one node that moved (its system was renamed, or it left the top level)
 * only while each side has a single node of the id, which is what a set
 * `nodeId` says; otherwise they are two nodes.
 */
function isSameBySpelling(before: DeployContainer, after: DeployContainer): boolean {
  if (before.nodePath === undefined || after.nodePath === undefined) return true;
  return before.nodeId !== undefined && after.nodeId !== undefined;
}

/**
 * Whether one of two containers of different ids has the ref that names the other's
 * node: the ref named no node on its side, so the container is spelled by the ref (#4499).
 */
function isSameByRef(before: DeployContainer, after: DeployContainer): boolean {
  const names = (a: DeployContainer, b: DeployContainer): boolean =>
    a.unresolvedRef !== undefined &&
    b.describedBy !== undefined &&
    nodePathMatchesSuffix(a.unresolvedRef, b.describedBy);
  return names(before, after) || names(after, before);
}

/** The after container each before container continues as. */
function pairContainers(
  before: readonly DeployContainer[],
  after: readonly DeployContainer[],
): Map<DeployContainer, DeployContainer> {
  const pairs = new Map<DeployContainer, DeployContainer>();
  const byPath = new Map(
    after.flatMap((c) => (c.nodePath ? [[nodePathIdentityKey(c.nodePath), c] as const] : [])),
  );
  for (const container of before) {
    const match = container.nodePath && byPath.get(nodePathIdentityKey(container.nodePath));
    if (match) pairs.set(container, match);
  }
  // Before the spellings: beside an unresolved `S.Api`, the id `Api` can be another node.
  const taken = new Set(pairs.values());
  for (const container of before) {
    if (pairs.has(container)) continue;
    const match = after.find((c) => !taken.has(c) && isSameByRef(container, c));
    if (!match) continue;
    pairs.set(container, match);
    taken.add(match);
  }

  const byId = new Map(after.filter((c) => !taken.has(c)).map((c) => [c.serviceId, c]));
  for (const container of before) {
    if (pairs.has(container)) continue;
    const match = byId.get(container.serviceId);
    if (match && isSameBySpelling(container, match)) pairs.set(container, match);
  }
  return pairs;
}

function respell(slice: DeployViewSlice, idOf: (c: DeployContainer) => string): DeployViewSlice {
  const ids = new Map(slice.containers.map((c) => [c.serviceId, idOf(c)]));
  const renamed = (id: string): string => ids.get(id) ?? id;
  return {
    ...slice,
    containers: slice.containers.map((c) => ({ ...c, serviceId: renamed(c.serviceId) })),
    ghostEdges: slice.ghostEdges.map((e) => ({ ...e, from: renamed(e.from), to: renamed(e.to) })),
  };
}

/**
 * Give the containers of two deploy views, and the ghost edges between them,
 * ids that mean the same on both sides (#4370).
 *
 * `extractDeployView` spells a container `Api` while one container holds the
 * bare id and `S.Api` once two do, so on its own each side can spell one
 * container differently, or two containers alike. The same rule is applied here
 * to the containers of both sides together, as they are drawn on one canvas.
 */
export function alignContainerIds(
  before: DeployViewSlice,
  after: DeployViewSlice,
): { before: DeployViewSlice; after: DeployViewSlice } {
  const pairs = pairContainers(before.containers, after.containers);
  const drawn = [...after.containers, ...before.containers.filter((c) => !pairs.has(c))];
  const drawnByBareRef = new Map<string, number>();
  for (const container of drawn) {
    const ref = bareRefOf(container);
    drawnByBareRef.set(ref, (drawnByBareRef.get(ref) ?? 0) + 1);
  }
  const idOf = (container: DeployContainer): string => {
    const ref = bareRefOf(container);
    const { nodePath } = container;
    return nodePath && (drawnByBareRef.get(ref) ?? 0) > 1 ? qualifiedRef(nodePath) : ref;
  };
  return {
    before: respell(before, (c) => idOf(pairs.get(c) ?? c)),
    after: respell(after, idOf),
  };
}
