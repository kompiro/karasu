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

/** Whether one ref as written leads to both, `a` and `b`, each on its side. */
function isLedToByOneRef(a: DeployContainer, b: DeployContainer): boolean {
  return [...(a.refs ?? [])].some((ref) => b.refs?.has(ref) === true);
}

/** Whether the ref of `a`, which names no node on its side (#4499), would name one of `b`. */
function wouldName(
  { unresolvedRef }: DeployContainer,
  { realizedPaths = [] }: DeployContainer,
): boolean {
  return (
    unresolvedRef !== undefined &&
    realizedPaths.some((path) => nodePathMatchesSuffix(unresolvedRef, path))
  );
}

function sortedById(containers: readonly DeployContainer[]): DeployContainer[] {
  return [...containers].sort((a, b) => (a.serviceId < b.serviceId ? -1 : 1));
}

/**
 * The after container each before container continues as. Two of them can continue as
 * one, when a ref that named no node starts to name that of the other. The other way
 * round, a container that splits continues as one of its parts, first of all one that
 * still has a node: the after side has them all. Where several would do, the ids decide,
 * never the order the units are written in.
 */
function pairContainers(
  beforeAsWritten: readonly DeployContainer[],
  afterAsWritten: readonly DeployContainer[],
): Map<DeployContainer, DeployContainer> {
  const before = sortedById(beforeAsWritten);
  const after = sortedById(afterAsWritten);
  const pairs = new Map<DeployContainer, DeployContainer>();
  const byPath = new Map(
    after.flatMap((c) => (c.nodePath ? [[nodePathIdentityKey(c.nodePath), c] as const] : [])),
  );
  for (const container of before) {
    const match = container.nodePath && byPath.get(nodePathIdentityKey(container.nodePath));
    if (match) pairs.set(container, match);
  }
  const taken = new Set(pairs.values());
  // Containers spelled by a ref that names no node on one side, by that ref. Before the
  // spellings: beside an unresolved `S.Api`, the id `Api` can be another node.
  const joined = new Set<DeployContainer>();
  for (const container of before) {
    if (pairs.has(container)) continue;
    const led = after.filter((c) => isLedToByOneRef(container, c));
    if (container.unresolvedRef !== undefined) {
      if (led.length === 0) continue;
      pairs.set(container, led[0]);
      joined.add(led[0]);
      continue;
    }
    const free = led.filter((c) => !taken.has(c) && isSameBySpelling(container, c));
    const match = free.find((c) => c.unresolvedRef === undefined) ?? free[0];
    if (!match) continue;
    pairs.set(container, match);
    taken.add(match);
  }
  const byId = new Map(after.filter((c) => !taken.has(c)).map((c) => [c.serviceId, c]));
  for (const container of before) {
    if (pairs.has(container)) continue;
    const match = byId.get(container.serviceId);
    if (!match || !isSameBySpelling(container, match)) continue;
    // Beside a container that joined it, only one that is not another node's.
    if (joined.has(match) && container.nodePath !== undefined) continue;
    pairs.set(container, match);
  }
  // Last, a ref that was written another way in the change that adds or removes its node.
  // Where it would name two containers, or two would name one, nothing says which it was.
  const paired = new Set(pairs.values());
  const leftBefore = before.filter((c) => !pairs.has(c));
  const leftAfter = after.filter((c) => !paired.has(c));
  const isRewritten = (a: DeployContainer, b: DeployContainer): boolean =>
    wouldName(a, b) || wouldName(b, a);
  for (const container of leftBefore) {
    const matches = leftAfter.filter((c) => isRewritten(container, c));
    if (matches.length !== 1) continue;
    if (leftBefore.filter((c) => isRewritten(c, matches[0])).length !== 1) continue;
    pairs.set(container, matches[0]);
  }
  return pairs;
}

function respell(slice: DeployViewSlice, idOf: (c: DeployContainer) => string): DeployViewSlice {
  const ids = new Map(slice.containers.map((c) => [c.serviceId, idOf(c)]));
  const renamed = (id: string): string => ids.get(id) ?? id;
  // Two containers that continue as one have one id, and are one on this canvas.
  const containers = new Map<string, DeployContainer>();
  for (const container of slice.containers) {
    const serviceId = renamed(container.serviceId);
    const units = containers.get(serviceId)?.units ?? [];
    containers.set(serviceId, {
      ...container,
      serviceId,
      units: [...units, ...container.units.filter((u) => !units.includes(u))],
    });
  }
  return {
    ...slice,
    containers: [...containers.values()],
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
