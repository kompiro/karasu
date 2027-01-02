import type { KrsFile, KrsNode, SystemNode } from "../types/ast.js";
import { physicalTargetsOf } from "../spec/infra-index.js";
import { nodeId } from "./anchored-edges.js";
import { resolveExpandedServices } from "./expanded-services.js";
import { createFrameKeys, createGhostKeys, type FrameKeys } from "./ghost-key.js";
import { isUnassignedSystem, withUnassignedSystem } from "./unassigned-system.js";
import { extractView } from "./view-extract.js";
import { resolveContainerChain } from "./view-path.js";
import { systemFrameKey, type ViewPath, type ViewSlice } from "./view-slice.js";

/** One side of a compare: its systems, with the "Unassigned" one, and its view. */
export interface ComparedSide {
  systems: SystemNode[];
  slice: ViewSlice;
}

/**
 * `systems` with the system named `primaryId` moved to the front, when it is
 * there and not already first; otherwise `systems` itself.
 */
function withPrimaryFirst<T extends { id: string }>(
  systems: T[],
  primaryId: string | undefined,
): T[] {
  const i = primaryId === undefined ? -1 : systems.findIndex((s) => s.id === primaryId);
  return i <= 0 ? systems : [systems[i], ...systems.slice(0, i), ...systems.slice(i + 1)];
}

/** The ids of the cards inside the frame that `path` opens; none on the root ({@link frameKeysOf}). */
function cardIdsAt(systems: SystemNode[], path: ViewPath): string[] {
  const container = resolveContainerChain(systems, path)?.ancestorChain.at(-1);
  return container?.children.filter((c) => c.kind !== "entity").map(nodeId) ?? [];
}

/**
 * The keys of each system frame of the root, which draws the cards both sides have in
 * it. A service either side can expand is expanded on both.
 */
function frameKeysOf(
  sides: readonly SystemNode[][],
  expandedContainers: ReadonlySet<string> | undefined,
): ReadonlyMap<string, FrameKeys> {
  const children = new Map<string, KrsNode[]>();
  for (const systems of sides) {
    for (const [i, system] of systems.entries()) {
      const key = systemFrameKey(systems, i);
      children.set(key, [...(children.get(key) ?? []), ...system.children]);
    }
  }
  return new Map(
    [...children].map(([key, nodes]) => {
      const { expandedSet } = resolveExpandedServices(nodes, expandedContainers);
      return [key, createFrameKeys(nodes.map(nodeId), expandedSet)];
    }),
  );
}

/**
 * `chain`, which starts at a system, with each node as `systems` has it where they still
 * have one. The "Unassigned" system stays: the paths of its own side are read through it.
 */
function chainAmong(systems: readonly KrsNode[], chain: readonly KrsNode[]): KrsNode[] {
  let peers = systems;
  return chain.map((node) => {
    const kept = peers.find((peer) => nodeId(peer) === nodeId(node));
    peers = kept?.children ?? [];
    return kept === undefined || isUnassignedSystem(node) ? node : kept;
  });
}

/**
 * The view at `path` of the two sides of a compare, for one canvas to draw.
 *
 * The canvas holds the cards of both sides, so the ghosts of each are keyed apart
 * from the cards of both (#4346): keyed on its own side, a domain of another service
 * took the id of a domain removed from this one, and one card was drawn for the two.
 */
export function extractComparedViews(
  before: KrsFile,
  after: KrsFile,
  path: ViewPath,
  expandedContainers?: ReadonlySet<string>,
): { before: ComparedSide; after: ComparedSide } {
  const beforeSystems = withUnassignedSystem(before);
  const afterSystems = withUnassignedSystem(after);
  // The root's primary frame is built from the first system. Put after's first system
  // first on the before side too, so both sides build that frame from the same system
  // the same way and the diff pairs it by id (#3126, TPL-3126).
  const beforeOrdered = withPrimaryFirst(beforeSystems, afterSystems[0]?.id);
  const ghostKeys = createGhostKeys(
    [...cardIdsAt(beforeOrdered, path), ...cardIdsAt(afterSystems, path)],
    frameKeysOf([beforeOrdered, afterSystems], expandedContainers),
  );
  const sliceOf = (systems: SystemNode[], file: KrsFile) =>
    extractView(systems, path, [], [], expandedContainers, physicalTargetsOf(file), ghostKeys);

  // The after side takes its keys first, so a removed user is the one that gives way.
  const afterSlice = sliceOf(afterSystems, after);
  const beforeSlice = sliceOf(beforeOrdered, before);
  // A page only before has is drawn as before's, inside nodes after may still have.
  if (afterSlice.containerNode === null) {
    beforeSlice.ancestorChain = chainAmong(afterSystems, beforeSlice.ancestorChain);
  }
  return {
    before: { systems: beforeSystems, slice: beforeSlice },
    after: { systems: afterSystems, slice: afterSlice },
  };
}
