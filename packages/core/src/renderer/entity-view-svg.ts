import type { Diagnostic, KrsFile, KrsNode } from "../types/ast.js";
import type { StyleSheet } from "../types/style.js";
import type { AnnotationBadgeLabels } from "../builtins/default-style.js";
import { physicalTargetsOf, type PhysicalTargetIndex } from "../spec/infra-index.js";
import { pageStyles } from "../resolver/style-resolver.js";
import { extractEntityView } from "../view/entity-relations.js";
import { withUnassignedSystem } from "../view/unassigned-system.js";
import type { ViewPath, ViewSlice } from "../view/view-slice.js";
import {
  buildLegendRenderOptions,
  buildNoDiagramSvg,
  buildStyles,
  type SvgResult,
} from "./all-layers-svg.js";
import type { EmptyStateLabels } from "./empty-state-labels.js";
import { resolveFacetOverlay } from "./facet-overlay.js";
import { buildGroupLabelIndex, buildTeamLabelIndex, declaredGroupOrderOf } from "./group-labels.js";
import type { DisplayMode } from "./layout-types.js";
import type { DiagramTheme } from "./palette.js";
import type { RenderOptions } from "./render-options.js";
import { legendScopeForLogicalSlice, render } from "./svg-renderer.js";
import "./shapes.js"; // ensure built-in shapes are registered

/**
 * Result of {@link renderEntityView}. Extends {@link SvgResult} with an explicit
 * `hasContent` flag so callers gate UI (e.g. a usecase/entity toggle) on
 * a structured signal rather than scanning the rendered SVG text — `false` means
 * the path did not resolve to a domain that owns entities and `svg` is the
 * empty-diagram placeholder.
 */
export interface EntityViewResult extends SvgResult {
  hasContent: boolean;
}

/** A parsed model and its sheets, the mode's sheet last. */
export interface EntityViewModel {
  krsFile: KrsFile;
  /** The model's systems, with the pseudo-system of its top-level nodes. */
  systems: KrsNode[];
  /** What a `table` of the model can name. */
  physicalTargets: PhysicalTargetIndex;
  sheets: StyleSheet[];
}

/** What the viewer chose. Same values as the usecase view of the level (TPL-219). */
export interface EntityViewAppearance {
  displayMode?: DisplayMode;
  theme?: DiagramTheme;
  groupBy?: "team" | "boundary";
  /** Facet ids selected for the overlay (#2174). */
  selectedFacets?: readonly string[];
  /** The viewer answers the buttons of a card. */
  nodeControls?: boolean;
  /** Names the buttons. */
  emptyLabels?: EmptyStateLabels;
}

/** What one picture of an entity view differs by from another. */
export type EntityViewPicture = Pick<
  RenderOptions,
  "collapsedGhostFrames" | "interactive" | "diagnosticSink"
>;

/**
 * The entity view of the domain at `viewPath`, and what draws it. What it could not draw
 * goes to `diagnostics`, unless the picture names a sink of its own. `undefined` when the
 * path names no domain that owns entities.
 */
export function entityViewOf(
  { krsFile, systems, physicalTargets, sheets }: EntityViewModel,
  viewPath: ViewPath,
  { displayMode, theme, groupBy, selectedFacets, nodeControls, emptyLabels }: EntityViewAppearance,
  diagnostics: Diagnostic[],
): { slice: ViewSlice; draw: (picture?: EntityViewPicture) => string } | undefined {
  const slice = extractEntityView(systems, viewPath, physicalTargets);
  if (slice.childNodes.length === 0) return undefined;
  const { stylesOf } = pageStyles(systems, sheets, krsFile.nodePathRanking, diagnostics);
  const ownerIndex = krsFile.ownerTeamKeys ?? new Map();
  const styles = stylesOf(slice);
  // Grouping resolves per view: entity members frame here, like any other
  // level (#1983). No `collapsedGroups`: of this view only the frames of the
  // foreign domains fold (#4541), for a viewer that can press their controls.
  const options: RenderOptions = {
    theme,
    nodeControls,
    emptyLabels,
    ...buildLegendRenderOptions(krsFile, sheets),
    viewScope: legendScopeForLogicalSlice(slice),
    groupBy,
    facetOverlay: resolveFacetOverlay(krsFile, selectedFacets),
    boundaryMembership: krsFile.boundaryMembership,
    scopedBoundaryMembership: krsFile.scopedBoundaryMembership,
    declaredGroupOrder: declaredGroupOrderOf(krsFile, groupBy),
    groupLabels: buildGroupLabelIndex(krsFile, groupBy),
    teamLabels: buildTeamLabelIndex(krsFile),
    // This view frames boundaries too, so it reports a membership it could not
    // draw rather than showing the `◇` tab with nothing to explain it (#2179).
    diagnosticSink: diagnostics,
  };
  return {
    slice,
    draw: (picture) =>
      render(slice, styles, undefined, ownerIndex, displayMode, new Map(), {
        ...options,
        ...picture,
      }),
  };
}

/**
 * Render the **single-level entity view** of the domain addressed by `viewPath`
 * from one parsed file — the counterpart to the static `#krs-entity-<id>` bundle
 * level. Unlike the bundles it emits one plain `<svg>` (no CSS `:target` levels,
 * no back button). Returns the empty-diagram placeholder (with `hasContent:
 * false`) when the path does not resolve to a domain that owns entities.
 *
 * A viewer of a project reads `entityView` of `compileProject`'s result instead,
 * which draws the model with its imports (#4533).
 */
export function renderEntityView(
  krsFile: KrsFile,
  viewPath: ViewPath,
  styleSource?: string,
  displayMode?: DisplayMode,
  emptyStateLabels?: EmptyStateLabels,
  theme?: DiagramTheme,
  badgeLabels?: AnnotationBadgeLabels,
  groupBy?: "team" | "boundary",
  /** Facet ids selected for the overlay (#2174). */
  selectedFacets?: readonly string[],
): EntityViewResult {
  const { sheets, diagnostics } = buildStyles(displayMode, styleSource, theme, badgeLabels);
  const view = entityViewOf(
    {
      krsFile,
      systems: withUnassignedSystem(krsFile),
      physicalTargets: physicalTargetsOf(krsFile),
      sheets,
    },
    viewPath,
    { displayMode, theme, groupBy, selectedFacets },
    diagnostics,
  );
  return {
    svg: view?.draw() ?? buildNoDiagramSvg(emptyStateLabels, true, theme),
    diagnostics,
    hasContent: view !== undefined,
  };
}
