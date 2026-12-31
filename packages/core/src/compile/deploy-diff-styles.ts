import { resolveStyles } from "../resolver/style-resolver.js";
import type { DeployNode, KrsFile } from "../types/ast.js";
import type { ResolvedStyles, StyleSheet } from "../types/style.js";
import { deployStyleSystems } from "../view/deploy-view-extract.js";

/** The styles of the deploy compare canvas: those of the after side, and of the nodes only the before side has. */
export function resolveDeployDiffStyles(
  before: KrsFile,
  after: KrsFile,
  sheets: StyleSheet[],
  units: DeployNode[],
): ResolvedStyles {
  const stylesOf = (krsFile: KrsFile): ResolvedStyles =>
    resolveStyles(
      deployStyleSystems(krsFile),
      sheets,
      units,
      undefined,
      [...krsFile.services, ...krsFile.domains],
      undefined,
      krsFile.nodePathRanking,
      // The deploy canvas draws its unit-to-unit edges with the style of the
      // service edge they stand for, looked up by from / to / kind (#2791).
      { cyclicTag: false },
    );
  const styles = stylesOf(after);
  // The frame of a removed container is styled by its node, which only the before
  // side can have (#4505).
  const beforeStyles = stylesOf(before);
  for (const [path, style] of beforeStyles.nodesByPath) {
    if (styles.nodesByPath.has(path)) continue;
    styles.nodesByPath.set(path, style);
    const painted = beforeStyles.paintedColorsByPath.get(path);
    if (painted) styles.paintedColorsByPath.set(path, painted);
  }
  return styles;
}
