import type { KrsFile, SystemNode } from "../types/ast.js";
import {
  createViewExtractor,
  physicalTargetsOf,
  type ViewExtractor,
} from "../view/view-extract.js";
import type { ViewSlice } from "../view/view-slice.js";
import { modelPathAmong, withUnassignedSystem } from "../view/unassigned-system.js";
import type { Diagnostic } from "../types/ast.js";
import { systemDrillChildren } from "./all-layers-svg.js";
import { modelAnchorIds, type ModelAnchorIds } from "./anchor-ids.js";
import { systemAnchorOwners, type SystemAnchorOwners } from "./anchor-owner.js";

/** Whether a system-view level draws anything: the bundle emits no level for an empty one. */
function systemSliceHasContent(slice: ViewSlice): boolean {
  return slice.childNodes.length > 0 || slice.systems.length > 0;
}

/**
 * The level a `#krs-system-<id>` anchor names, for every drillable id that
 * `nodePathIndex` does not cover: a usecase, an infra block inside a system,
 * or any other kind the index leaves out so a shared id does not register two
 * locations (#4189).
 *
 * The index covers `service` / `domain` / `client` and top-level infra; an
 * anchor on one of those names its winner. Any other id names the first level
 * the drill walk reaches it at, which is the level the static bundle shows for
 * it. The SPA restores a hash it does not find in the index through this map,
 * so a usecase level reloads, and opens from a copied link, where the bundle
 * shows it (TPL-1827). The walk visits a level's drillable children before it
 * descends into any of them, the order the bundle has always claimed anchors
 * in. Paths are in the index's form: a top-level node's has no system segment.
 */
export function buildSystemAnchorPaths(
  krsFile: KrsFile,
  systems: SystemNode[] = withUnassignedSystem(krsFile),
  extract: ViewExtractor = createViewExtractor(systems, [], [], physicalTargetsOf(krsFile)),
): Map<string, string[]> {
  const paths = new Map<string, string[]>();
  const slices = new Map<string, ViewSlice>();
  const sliceAt = (path: string[]): ViewSlice => {
    const key = JSON.stringify(path);
    let slice = slices.get(key);
    if (!slice) {
      slice = extract(path);
      slices.set(key, slice);
    }
    return slice;
  };
  const visit = (path: string[]): void => {
    const slice = sliceAt(path);
    if (!systemSliceHasContent(slice)) return;
    // The bundle's drillability test: a child with children whose own level draws something.
    const drillable = systemDrillChildren(slice, path).filter(
      (c) => c.node.children.length > 0 && systemSliceHasContent(sliceAt(c.path)),
    );
    for (const { node, path: childPath } of drillable) {
      if (krsFile.nodePathIndex.has(node.id) || paths.has(node.id)) continue;
      paths.set(node.id, modelPathAmong(systems, childPath));
    }
    for (const child of drillable) visit(child.path);
  };
  visit([]);
  return paths;
}

/**
 * The anchor owners of a static bundle's system and entity levels. They read
 * {@link buildSystemAnchorPaths}, the map the SPA restores a hash through, so
 * the bundle and the app open the same level for an anchor (TPL-1827, #4189).
 */
export function bundleAnchorOwners(
  krsFile: KrsFile,
  systems: SystemNode[],
  extract: ViewExtractor,
  diagnostics: Diagnostic[],
): SystemAnchorOwners {
  const anchorPaths = buildSystemAnchorPaths(krsFile, systems, extract);
  return systemAnchorOwners(krsFile.nodePathIndex, diagnostics, anchorPaths, systems);
}

/** What an anchor in a hash can name, for the app to restore it: the org compile carries these. */
export function modelAnchors(krsFile: KrsFile): {
  anchorIds: ModelAnchorIds;
  systemAnchorPaths: Map<string, string[]>;
} {
  return { anchorIds: modelAnchorIds(krsFile), systemAnchorPaths: buildSystemAnchorPaths(krsFile) };
}
