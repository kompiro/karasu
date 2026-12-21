import type { KrsFile } from "../types/ast.js";
import {
  createViewExtractor,
  physicalTargetsOf,
  type ViewExtractor,
} from "../view/view-extract.js";
import type { ViewSlice } from "../view/view-slice.js";
import { withUnassignedSystem, withoutUnassignedSegment } from "../view/unassigned-system.js";
import { nodePathRefId } from "../parser/node-path.js";
import { systemDrillChildren } from "./all-layers-svg.js";

/** Whether a system-view level draws anything: the bundle emits no level for an empty one. */
export function systemSliceHasContent(slice: ViewSlice): boolean {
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
  extract: ViewExtractor = createViewExtractor(
    withUnassignedSystem(krsFile),
    [],
    [],
    physicalTargetsOf(krsFile),
  ),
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
      paths.set(node.id, withoutUnassignedSegment(childPath));
    }
    for (const child of drillable) visit(child.path);
  };
  visit([]);
  return paths;
}

/**
 * Decides which node a system-view anchor names, by what the SPA resolves
 * `#krs-system-<id>` / `#krs-entity-<id>` through: `nodePathIndex` first
 * (TPL-1583), then {@link buildSystemAnchorPaths} for an id the index does not
 * cover. The static bundle and the app so land on the same node (TPL-1827,
 * #2933, #4189). A path neither names is owned by its own node.
 */
export function systemAnchorOwner(
  nodePathIndex: ReadonlyMap<string, readonly string[]>,
  anchorPaths: ReadonlyMap<string, readonly string[]>,
): (path: readonly string[]) => boolean {
  return (path) => {
    const id = path[path.length - 1];
    const owner = nodePathIndex.get(id) ?? anchorPaths.get(id);
    return (
      owner === undefined || nodePathRefId(owner) === nodePathRefId(withoutUnassignedSegment(path))
    );
  };
}
