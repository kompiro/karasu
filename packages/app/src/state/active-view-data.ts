import type {
  Diagnostic,
  EdgeDirection,
  NodeDiffMeta,
  Warning,
  CategoryId,
  FacetOverviewEntry,
} from "@karasu-tools/core";
import { usePreview, type PreviewContextValue } from "./preview-context.js";
import { type GroupByMode } from "./group-by-mode.js";
import type { HighlightAttribute } from "./app-reducer.js";
import type { Folds } from "../hooks/fold-types.js";

type BreadcrumbItem = { id: string; label: string };

/**
 * The active diagram view normalized to one flat shape. Fields a given view
 * doesn't have (deploy has no breadcrumbs/drill, only system carries
 * `nodeDiff` / edge-direction writes, …) are `undefined`, so `PreviewColumn`
 * can read `view.svg` / `view.warnings` / `view.onContainerClick` without the
 * `activeView === "system" ? … : activeView === "deploy" ? … : …` chains that
 * were repeated ~12 times (#1542).
 */
export interface ActiveViewData {
  svg: string;
  diagnostics: Diagnostic[];
  warnings: Warning[];
  /** The open entry these findings belong to; `null` while its compile is pending (#3179). */
  settledEntryPath: string | null;
  viewPath: string[];
  /** system: the level `svg` draws; see `SystemViewBundle` (#3083). */
  svgViewPath?: readonly string[] | null;
  breadcrumbItems: BreadcrumbItem[];
  /** Breadcrumb / drill navigation — undefined for deploy (no view path). */
  onBreadcrumbNavigate?: (path: string[]) => void;
  highlightedNodeId?: string | null;
  /** The attribute `highlightedNodeId` is matched against, set by its producer (#2818). */
  highlightAttribute?: HighlightAttribute;
  /** The card's `data-node-path`; tells two org cards of one id apart (#4237). */
  highlightedNodePath?: string | null;
  onClearHighlight?: () => void;
  /** "Show All Layers" SVG for the active view — system / org only. */
  allLayersSvg?: string;
  /** Drill-down (CSS `:target`) export SVG for the active view — system / org only. */
  /** Builds the drill-down bundle of this view on demand (#2758). */
  getDrillDownSvg?: () => string | undefined;
  /** system: click a service's deploy badge → switch to deploy. */
  onDeployButtonClick?: (serviceId: string) => void;
  /** system: click a node's team badge → switch to org. */
  onTeamButtonClick?: (teamId: string, teamPath?: readonly string[]) => void;
  /** system: click a ghost card → the level its node is on (#4366). */
  onGhostClick?: (sourceNodePath: string) => void;
  /** system: click a category control → collapse/expand it (#1821). */
  onCategoryToggle?: (category: CategoryId) => void;
  /** system: click a group ⊖/⊕ control (#1858). */
  onGroupToggle?: (groupId: string) => void;
  /** The folds of the system view, which a document can ask to open (#4479). */
  folds?: Folds;
  /** system: click a ⊕/⊖ in-place expansion control on a service (#1921). */
  onExpandToggle?: (serviceId: string) => void;
  /** system: current Group-by axis (#1858). */
  groupBy?: GroupByMode;
  /** system: change the Group-by axis (#1858). */
  onGroupByChange?: (mode: GroupByMode) => void;
  /** Facets selected for the overlay, and the toggle (#2174). Orthogonal to `groupBy`. */
  selectedFacets?: readonly string[];
  onFacetToggle?: (facetId: string) => void;
  /** Every facet the model knows — the selector's options. Empty hides the control. */
  facets?: { id: string; label?: string }[];
  /** Derived membership for the overview panel (#2177). System view only. */
  facetOverview?: FacetOverviewEntry[];
  /** system: whether the team axis has data — gates the "team" option (#1822 P2b). */
  hasTeamAxis?: boolean;
  /** system: whether the boundary axis has data — gates the "boundary" option (#1822 P2b). */
  hasBoundaryAxis?: boolean;
  hasDomainAxis?: boolean;
  /** system: the picture to export, when it is not the one on screen (#4540). */
  getExportSvg?: () => string;
  /** system: whether anything (a team frame or external/infra band) is collapsible (#1872). */
  anyCollapsible?: boolean;
  /** system: true when every team frame AND external/infra category is collapsed (#1872). */
  allCollapsed?: boolean;
  expansionOverload?: boolean;
  /** system: collapse everything (frames + categories) if anything is open, else expand all (#1872). */
  onCollapseAllToggle?: () => void;
  /** deploy: click a container group → highlight the node it realizes as a system node (both null: switch only, #2818). */
  onContainerClick?: (realizedNodeId: string | null, realizedNodePath: string | null) => void;
  /** org: click an owned service → switch to system. */
  onOwnedServiceClick?: (serviceId: string) => void;
  /** system diff mode: per-node diff metadata. */
  nodeDiff?: Map<string, NodeDiffMeta>;
  /** system diff mode: the same keyed by each card's `data-node-path` (#3126). */
  nodeDiffByPath?: Map<string, NodeDiffMeta>;
  /** system: the `.krs.style` file a GUI edge-direction rule targets. */
  styleTargetPath?: string;
  /** system: apply a GUI edge-direction override. */
  onPickEdgeDirection?: (canonicalId: string, direction: EdgeDirection) => void;
}

/**
 * Pure projection of the preview context onto the active view. `matrix` shares
 * the system projection (it derives from the system AST and only ever consumes
 * `systemView.systems` downstream), so its slice is never rendered but stays
 * coherent.
 */
export function selectActiveViewData(ctx: PreviewContextValue): ActiveViewData {
  const { activeView, systemView, deployView, orgView } = ctx;
  switch (activeView) {
    case "deploy":
      return {
        svg: deployView.svg,
        diagnostics: deployView.diagnostics,
        warnings: deployView.warnings,
        settledEntryPath: deployView.settledEntryPath,
        viewPath: [],
        breadcrumbItems: [],
        highlightedNodeId: deployView.highlightedNodeId,
        highlightAttribute: deployView.highlightAttribute,
        onClearHighlight: deployView.onClearHighlight,
        onContainerClick: deployView.onContainerClick,
      };
    case "org":
      return {
        svg: orgView.svg,
        diagnostics: orgView.diagnostics,
        warnings: orgView.warnings,
        settledEntryPath: orgView.settledEntryPath,
        viewPath: orgView.viewPath,
        breadcrumbItems: orgView.breadcrumbItems,
        onBreadcrumbNavigate: orgView.onBreadcrumbNavigate,
        highlightedNodeId: orgView.highlightedNodeId,
        highlightAttribute: orgView.highlightAttribute,
        highlightedNodePath: orgView.highlightedNodePath,
        onClearHighlight: orgView.onClearHighlight,
        allLayersSvg: ctx.orgAllLayersSvg,
        getDrillDownSvg: ctx.getOrgDrillDownSvg,
        onOwnedServiceClick: orgView.onOwnedServiceClick,
      };
    // system / matrix — explicit (no `default`) so a new ActiveView member
    // becomes a compile error here instead of silently getting this projection.
    case "system":
    case "matrix":
      return {
        svg: systemView.svg,
        svgViewPath: systemView.svgViewPath,
        diagnostics: systemView.diagnostics,
        warnings: systemView.warnings,
        settledEntryPath: systemView.settledEntryPath,
        viewPath: systemView.viewPath,
        breadcrumbItems: systemView.breadcrumbItems,
        onBreadcrumbNavigate: systemView.onBreadcrumbNavigate,
        highlightedNodeId: systemView.highlightedNodeId,
        highlightAttribute: systemView.highlightAttribute,
        highlightedNodePath: systemView.highlightedNodePath,
        onClearHighlight: systemView.onClearHighlight,
        allLayersSvg: ctx.allLayersSvg,
        getDrillDownSvg: ctx.getDrillDownSvg,
        onDeployButtonClick: systemView.onDeployButtonClick,
        onTeamButtonClick: systemView.onTeamButtonClick,
        onGhostClick: systemView.onGhostClick,
        onCategoryToggle: systemView.onCategoryToggle,
        onGroupToggle: systemView.onGroupToggle,
        folds: systemView.folds,
        onExpandToggle: systemView.onExpandToggle,
        groupBy: systemView.groupBy,
        onGroupByChange: systemView.onGroupByChange,
        selectedFacets: systemView.selectedFacets,
        onFacetToggle: systemView.onFacetToggle,
        facets: systemView.facets,
        facetOverview: systemView.facetOverview,
        hasTeamAxis: systemView.hasTeamAxis,
        hasBoundaryAxis: systemView.hasBoundaryAxis,
        hasDomainAxis: systemView.hasDomainAxis,
        getExportSvg: systemView.getExportSvg,
        anyCollapsible: systemView.anyCollapsible,
        allCollapsed: systemView.allCollapsed,
        expansionOverload: systemView.expansionOverload,
        onCollapseAllToggle: systemView.onCollapseAllToggle,
        nodeDiff: systemView.nodeDiff,
        nodeDiffByPath: systemView.nodeDiffByPath,
        styleTargetPath: ctx.styleTargetPath,
        onPickEdgeDirection: ctx.onPickEdgeDirection,
      };
  }
}

/** Hook form of {@link selectActiveViewData} reading the preview context. */
export function useActiveViewData(): ActiveViewData {
  return selectActiveViewData(usePreview());
}
