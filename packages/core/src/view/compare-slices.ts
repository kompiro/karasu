import type { KrsFile, SystemNode } from "../types/ast.js";
import { physicalTargetsOf } from "../spec/infra-index.js";
import { nodeId } from "./anchored-edges.js";
import { resolveExpandedServices } from "./expanded-services.js";
import { createGhostKeys } from "./ghost-key.js";
import { withUnassignedSystem } from "./unassigned-system.js";
import { extractView } from "./view-extract.js";
import { resolveContainerChain } from "./view-path.js";
import type { ViewPath, ViewSlice } from "./view-slice.js";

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

/** The ids of the cards inside the frame that `path` opens; on the root, the first system's. */
function cardIdsAt(systems: SystemNode[], path: ViewPath): string[] {
  const container =
    path.length === 0 ? systems[0] : resolveContainerChain(systems, path)?.ancestorChain.at(-1);
  return container?.children.filter((c) => c.kind !== "entity").map(nodeId) ?? [];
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
  // The root's primary frame is built from the first system and carries the
  // in-place expansion (#1921). Put after's first system first on the before
  // side too, so both sides build that frame from the same system the same way
  // and the diff pairs it by id (#3126, TPL-3126).
  const beforeOrdered = withPrimaryFirst(beforeSystems, afterSystems[0]?.id);
  // The two sides share the services to expand only where they share that system.
  const sameFrame = beforeOrdered[0]?.id === afterSystems[0]?.id;
  const expandable = (sameFrame ? [beforeOrdered, afterSystems] : []).flatMap((systems) => [
    ...resolveExpandedServices(
      systems[0]?.children ?? [],
      expandedContainers,
    ).expandedServices.keys(),
  ]);
  const ghostKeys = createGhostKeys(
    [...cardIdsAt(beforeOrdered, path), ...cardIdsAt(afterSystems, path)],
    new Set(expandable),
  );
  const sliceOf = (systems: SystemNode[], file: KrsFile) =>
    extractView(systems, path, [], [], expandedContainers, physicalTargetsOf(file), ghostKeys);

  // The after side takes its keys first, so a removed user is the one that gives way.
  const afterSlice = sliceOf(afterSystems, after);
  const beforeSlice = sliceOf(beforeOrdered, before);
  return {
    before: { systems: beforeSystems, slice: beforeSlice },
    after: { systems: afterSystems, slice: afterSlice },
  };
}
