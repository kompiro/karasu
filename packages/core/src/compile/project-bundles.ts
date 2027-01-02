import type { AnnotationBadgeLabels } from "../builtins/default-style.js";
import { ImportResolver } from "../fs/import-resolver.js";
import type { FileSystemProvider } from "../fs/types.js";
import { buildAllLayersSvg, buildAllLayersSvgOrg } from "../renderer/all-layers-svg.js";
import {
  buildAllViewsSvg,
  buildDrillDownSvg,
  buildDrillDownSvgOrg,
} from "../renderer/drill-down-svg.js";
import type { EmptyStateLabels } from "../renderer/empty-state-labels.js";
import type { DisplayMode } from "../renderer/layout-types.js";
import type { DiagramTheme } from "../renderer/palette.js";

/** What the viewer has chosen, for a bundle to show what the screen shows (TPL-219). */
export interface BundleOptions {
  displayMode?: DisplayMode;
  emptyStateLabels?: EmptyStateLabels;
  theme?: DiagramTheme;
  annotationBadgeLabels?: AnnotationBadgeLabels;
  /** For the system view. The organization bundles have no groups. */
  groupBy?: "team" | "boundary";
  /** Ids of the facets to mark, in the system view (#2174). */
  selectedFacets?: readonly string[];
}

/** Builds one SVG with every level of a view, or of every view. */
type BuildBundle = (options?: BundleOptions) => string;

export interface ProjectBundles {
  drillDown: BuildBundle;
  orgDrillDown: BuildBundle;
  allLayers: BuildBundle;
  orgAllLayers: BuildBundle;
  allViews: BuildBundle;
}

/**
 * Reads the project of `entryPath` once, with its imports and style sheets as
 * `compileProject` reads them, and returns the builders of its whole-model SVGs (#4564).
 * Nothing is drawn until a builder is called, and none reads a file, so a viewer can hold
 * on to them and draw one when the reader asks for it.
 */
export async function loadProjectBundles(
  entryPath: string,
  fs: FileSystemProvider,
): Promise<ProjectBundles> {
  const { krsFile, styleSheets } = await new ImportResolver(fs).resolve(entryPath);
  const systemBundle =
    (build: typeof buildDrillDownSvg): BuildBundle =>
    (o = {}) =>
      build(
        krsFile,
        undefined,
        o.displayMode,
        o.emptyStateLabels,
        o.theme,
        o.annotationBadgeLabels,
        o.groupBy,
        o.selectedFacets,
        styleSheets,
      ).svg;
  const orgBundle =
    (build: typeof buildDrillDownSvgOrg): BuildBundle =>
    (o = {}) =>
      build(
        krsFile,
        undefined,
        o.displayMode,
        o.emptyStateLabels,
        o.theme,
        o.annotationBadgeLabels,
        styleSheets,
      ).svg;
  return {
    drillDown: systemBundle(buildDrillDownSvg),
    orgDrillDown: orgBundle(buildDrillDownSvgOrg),
    allLayers: systemBundle(buildAllLayersSvg),
    orgAllLayers: orgBundle(buildAllLayersSvgOrg),
    allViews: systemBundle(buildAllViewsSvg),
  };
}
