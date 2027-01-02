import { resolveStyles } from "../resolver/style-resolver.js";
import type { KrsFile } from "../types/ast.js";
import type { ResolvedStyles, StyleSheet } from "../types/style.js";
import { deployStyleNodes, type DeployViewSlice } from "../view/deploy-view-extract.js";

/** The styles of `slice`, the deploy view of `krsFile`: of its frames, units and lines. */
export function resolveDeployStyles(
  krsFile: KrsFile,
  sheets: StyleSheet[],
  slice: DeployViewSlice,
  options?: { cyclicTag?: boolean },
): ResolvedStyles {
  return resolveStyles(
    krsFile.systems,
    sheets,
    [...slice.containers.flatMap((c) => c.units), ...slice.unclassifiedUnits],
    undefined,
    deployStyleNodes(krsFile),
    // Each line is styled by the edge it stands for (#4497). The slice holds the edges
    // outside every system, those derived from a `resource`, and those only the before
    // side of a compare has, which the systems of the file do not.
    slice.ghostEdges.flatMap((line) => line.modelEdge ?? []),
    krsFile.nodePathRanking,
    options,
  );
}

/** The styles of the deploy compare canvas `slice`: those of the after side, and of the nodes only the before side has. */
export function resolveDeployDiffStyles(
  before: KrsFile,
  after: KrsFile,
  sheets: StyleSheet[],
  slice: DeployViewSlice,
): ResolvedStyles {
  // A line has the style of the edge it stands for, and a diff draws no cycle (#2791).
  const noCyclicTag = { cyclicTag: false };
  const styles = resolveDeployStyles(after, sheets, slice, noCyclicTag);
  // The frame of a removed container is styled by its node, which only the before
  // side can have (#4505).
  const beforeStyles = resolveDeployStyles(before, sheets, slice, noCyclicTag);
  for (const [path, style] of beforeStyles.nodesByPath) {
    if (styles.nodesByPath.has(path)) continue;
    styles.nodesByPath.set(path, style);
    const painted = beforeStyles.paintedColorsByPath.get(path);
    if (painted) styles.paintedColorsByPath.set(path, painted);
  }
  return styles;
}
