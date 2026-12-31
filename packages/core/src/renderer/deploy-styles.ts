import { resolveStyles } from "../resolver/style-resolver.js";
import type { DeployNode, KrsFile } from "../types/ast.js";
import type { ResolvedStyles, StyleSheet } from "../types/style.js";
import { deployStyleNodes, deployStyleSystems } from "../view/deploy-view-extract.js";

/** The styles of the deploy view of `krsFile`, whose cards are `units`. */
export function resolveDeployStyles(
  krsFile: KrsFile,
  sheets: StyleSheet[],
  units: DeployNode[],
  options?: { cyclicTag?: boolean },
): ResolvedStyles {
  return resolveStyles(
    deployStyleSystems(krsFile),
    sheets,
    units,
    undefined,
    deployStyleNodes(krsFile),
    undefined,
    krsFile.nodePathRanking,
    options,
  );
}

/** The styles of the deploy compare canvas: those of the after side, and of the nodes only the before side has. */
export function resolveDeployDiffStyles(
  before: KrsFile,
  after: KrsFile,
  sheets: StyleSheet[],
  units: DeployNode[],
): ResolvedStyles {
  // The deploy canvas draws its unit-to-unit edges with the style of the
  // service edge they stand for, looked up by from / to / kind (#2791).
  const noCyclicTag = { cyclicTag: false };
  const styles = resolveDeployStyles(after, sheets, units, noCyclicTag);
  // The frame of a removed container is styled by its node, which only the before
  // side can have (#4505).
  const beforeStyles = resolveDeployStyles(before, sheets, units, noCyclicTag);
  for (const [path, style] of beforeStyles.nodesByPath) {
    if (styles.nodesByPath.has(path)) continue;
    styles.nodesByPath.set(path, style);
    const painted = beforeStyles.paintedColorsByPath.get(path);
    if (painted) styles.paintedColorsByPath.set(path, painted);
  }
  return styles;
}
