import { useMemo } from "react";
import type { NodeDetailsRequest } from "./useNodeDetailsRequest.js";
import type { EdgeDirection, NodeMetadata } from "@karasu-tools/core";
import type { ActiveView, HighlightAttribute } from "../state/app-reducer.js";
import type { PreviewContextValue } from "../state/preview-context.js";
import type { SharePayload } from "../utils/inline-share.js";
import type { UseCrossNavigationResult } from "./useCrossNavigation.js";
import type { SystemViewBundle, DeployViewBundle, OrgViewBundle } from "./useAppViews.js";

type BreadcrumbItems = { id: string; label: string }[];

interface UsePreviewContextValueArgs {
  activeView: ActiveView;
  viewPath: string[];
  selectedDeployBlockId: string | null;
  highlightedNodeId: string | null;
  /** The attribute `highlightedNodeId` is matched against, set by its producer (#2818). */
  highlightAttribute: HighlightAttribute;
  highlightedNodePath: string | null;
  nodeMetadata: Map<string, NodeMetadata>;
  /** Metadata keyed by a card's `data-node-path` (#2917); empty on the deploy view. */
  nodeMetadataByPath: Map<string, NodeMetadata>;
  detailsRequest: NodeDetailsRequest | null;

  // Sliced from the `useAppViews` bundle types (#2015 point 8) instead of
  // re-listing each field's type by hand — the field names/types stay the
  // single source of truth in `useAppViews.ts`.
  system: Pick<
    SystemViewBundle,
    | "svg"
    | "svgViewPath"
    | "diagnostics"
    | "warnings"
    | "settledEntryPath"
    | "hasDeployDiagram"
    | "entityView"
    | "hasEntityView"
    | "nodeDiff"
    | "nodeDiffByPath"
    | "resolvedSystems"
    | "physicalTargets"
    | "toggleCategory"
    | "toggleGroup"
    | "folds"
    | "toggleExpand"
    | "groupBy"
    | "setGroupBy"
    | "selectedFacets"
    | "toggleFacet"
    | "facets"
    | "facetOverview"
    | "hasTeamAxis"
    | "hasBoundaryAxis"
    | "hasDomainAxis"
    | "getExportSvg"
    | "entityFolds"
    | "anyCollapsible"
    | "allCollapsed"
    | "expansionOverload"
    | "onCollapseAllToggle"
  >;
  deploy: Pick<
    DeployViewBundle,
    "svg" | "diagnostics" | "warnings" | "settledEntryPath" | "deployBlocks"
  >;
  org: Pick<
    OrgViewBundle,
    | "svg"
    | "diagnostics"
    | "warnings"
    | "settledEntryPath"
    | "orgTreeSvg"
    | "orgTreeExportSvg"
    | "toggleTeamExpand"
    | "teamDependencySvg"
    | "hasTeamDependencyView"
  >;

  breadcrumbItems: BreadcrumbItems;
  orgBreadcrumbItems: BreadcrumbItems;
  nav: UseCrossNavigationResult;
  navigateActiveView: (view: ActiveView) => void;
  navigateViewPath: (path: string[]) => void;

  isAllLayersOpen: boolean;
  toggleAllLayers: () => void;
  getDrillDownSvg?: () => string | undefined;
  allLayersSvg?: string;
  orgAllLayersSvg?: string;
  getOrgDrillDownSvg?: () => string | undefined;
  getAllViewsSvg?: () => string | undefined;
  exportBundlesAvailable: boolean;

  previewFocused: boolean;
  togglePreviewFocus: () => void;
  /** Already gated by the host (undefined in editor-less modes). */
  onJumpToEditor?: (nodeId: string, nodePath?: string | null) => void;

  isOrgTreeViewOpen: boolean;
  toggleOrgTreeView: () => void;

  isTeamDependenciesOpen: boolean;
  toggleTeamDependencies: () => void;

  isEntityViewOpen: boolean;
  toggleEntityView: () => void;

  styleTargetPath?: string;
  onPickEdgeDirection?: (canonicalId: string, direction: EdgeDirection) => void;
  readOnly?: boolean;

  onExportSvg: (svg: string, filename: string) => void;
  /** Already built by the host (undefined when no project is available). */
  onExportDrawio?: (filename: string) => Promise<void>;
  /** Whether the active file has shareable source (Share button enabled state). */
  hasKrsSource?: boolean;
  /** Flattens the project into a share payload (PreviewColumn's Share button). */
  getShareBundle?: () => Promise<SharePayload>;
  /** Names the document a finding's position is in (the diagnostics panel, #2715). */
  currentFilePath: string | null;
  displayRoot: string | null;
}

/** The highlight of the views whose cards have a path: the system and the org view. */
function useNodeHighlightProps({
  highlightedNodeId,
  highlightAttribute,
  highlightedNodePath,
  nav: { clearHighlight: onClearHighlight },
}: UsePreviewContextValueArgs) {
  return useMemo(
    () => ({ highlightedNodeId, highlightAttribute, highlightedNodePath, onClearHighlight }),
    [highlightedNodeId, highlightAttribute, highlightedNodePath, onClearHighlight],
  );
}

/** What groups, folds and opens the system view, as one value that changes with any of it. */
function useGroupingProps(system: UsePreviewContextValueArgs["system"]) {
  const {
    toggleCategory: onCategoryToggle,
    toggleGroup: onGroupToggle,
    folds,
    toggleExpand: onExpandToggle,
    groupBy,
    setGroupBy: onGroupByChange,
    hasTeamAxis,
    hasBoundaryAxis,
    hasDomainAxis,
    anyCollapsible,
    allCollapsed,
    expansionOverload,
    onCollapseAllToggle,
  } = system;
  return useMemo(
    () => ({
      onCategoryToggle,
      onGroupToggle,
      folds,
      onExpandToggle,
      groupBy,
      onGroupByChange,
      hasTeamAxis,
      hasBoundaryAxis,
      hasDomainAxis,
      anyCollapsible,
      allCollapsed,
      expansionOverload,
      onCollapseAllToggle,
    }),
    [
      onCategoryToggle,
      onGroupToggle,
      folds,
      onExpandToggle,
      groupBy,
      onGroupByChange,
      hasTeamAxis,
      hasBoundaryAxis,
      hasDomainAxis,
      anyCollapsible,
      allCollapsed,
      expansionOverload,
      onCollapseAllToggle,
    ],
  );
}

/** The entity view and its toggle. */
function useEntityViewProps({
  system: { entityView, hasEntityView, entityFolds },
  isEntityViewOpen,
  toggleEntityView,
}: UsePreviewContextValueArgs) {
  return useMemo(
    () => ({
      isEntityViewOpen,
      onEntityViewToggle: toggleEntityView,
      entityView,
      hasEntityView,
      entityFolds,
    }),
    [isEntityViewOpen, toggleEntityView, entityView, hasEntityView, entityFolds],
  );
}

/**
 * Assembles the {@link PreviewContextValue} consumed by `PreviewColumn`. This
 * is the 35-property object with the wide dependency array that previously
 * dominated AppShell; isolating it here keeps AppShell to layout wiring (#1541).
 */
export function usePreviewContextValue(args: UsePreviewContextValueArgs): PreviewContextValue {
  const {
    activeView,
    viewPath,
    selectedDeployBlockId,
    highlightedNodeId,
    highlightAttribute,
    nodeMetadata,
    nodeMetadataByPath,
    detailsRequest,
    system,
    deploy,
    org,
    breadcrumbItems,
    orgBreadcrumbItems,
    nav,
    navigateActiveView,
    navigateViewPath,
    isAllLayersOpen,
    toggleAllLayers,
    getDrillDownSvg,
    allLayersSvg,
    orgAllLayersSvg,
    getOrgDrillDownSvg,
    getAllViewsSvg,
    exportBundlesAvailable,
    previewFocused,
    togglePreviewFocus,
    onJumpToEditor,
    isOrgTreeViewOpen,
    toggleOrgTreeView,
    isTeamDependenciesOpen,
    toggleTeamDependencies,
    styleTargetPath,
    onPickEdgeDirection,
    readOnly,
    onExportSvg,
    onExportDrawio,
    hasKrsSource,
    getShareBundle,
    currentFilePath,
    displayRoot,
  } = args;

  const highlight = useNodeHighlightProps(args);
  const grouping = useGroupingProps(system);
  const entities = useEntityViewProps(args);
  return useMemo<PreviewContextValue>(
    () => ({
      activeView,
      hasDeployDiagram: system.hasDeployDiagram,
      onActiveViewChange: navigateActiveView,
      systemView: {
        svg: system.svg,
        svgViewPath: system.svgViewPath,
        diagnostics: system.diagnostics,
        viewPath,
        breadcrumbItems,
        warnings: system.warnings,
        settledEntryPath: system.settledEntryPath,
        onBreadcrumbNavigate: navigateViewPath,
        onDeployButtonClick: nav.handleDeployButtonClick,
        onTeamButtonClick: nav.handleTeamButtonClick,
        onGhostClick: nav.handleGhostClick,
        ...grouping,
        selectedFacets: system.selectedFacets,
        onFacetToggle: system.toggleFacet,
        facets: system.facets,
        facetOverview: system.facetOverview,
        getExportSvg: system.getExportSvg,
        ...highlight,
        nodeDiff: system.nodeDiff,
        nodeDiffByPath: system.nodeDiffByPath,
        systems: system.resolvedSystems,
        physicalTargets: system.physicalTargets,
      },
      deployView: {
        svg: deploy.svg,
        diagnostics: deploy.diagnostics,
        warnings: deploy.warnings,
        settledEntryPath: deploy.settledEntryPath,
        highlightedNodeId,
        highlightAttribute,
        onClearHighlight: nav.clearHighlight,
        onContainerClick: nav.handleContainerClick,
      },
      orgView: {
        svg: org.svg,
        diagnostics: org.diagnostics,
        viewPath,
        breadcrumbItems: orgBreadcrumbItems,
        warnings: org.warnings,
        settledEntryPath: org.settledEntryPath,
        onBreadcrumbNavigate: navigateViewPath,
        ...highlight,
        onOwnedServiceClick: nav.handleOwnedServiceClick,
      },
      nodeMetadata,
      nodeMetadataByPath,
      detailsRequest,
      deployBlocks: deploy.deployBlocks,
      selectedDeployBlockId,
      onDeployBlockChange: nav.handleDeployBlockChange,
      onExportSvg,
      onExportDrawio,
      isAllLayersOpen,
      onAllLayersToggle: toggleAllLayers,
      getDrillDownSvg,
      allLayersSvg,
      orgAllLayersSvg,
      getOrgDrillDownSvg,
      getAllViewsSvg,
      exportBundlesAvailable,
      previewFocused,
      onPreviewFocusToggle: togglePreviewFocus,
      onJumpToEditor,
      isOrgTreeViewOpen,
      onOrgTreeViewToggle: toggleOrgTreeView,
      orgTreeSvg: org.orgTreeSvg,
      onTeamToggle: org.toggleTeamExpand,
      orgTreeExportSvg: org.orgTreeExportSvg,
      isTeamDependenciesOpen,
      onTeamDependenciesToggle: toggleTeamDependencies,
      teamDependencySvg: org.teamDependencySvg,
      hasTeamDependencyView: org.hasTeamDependencyView,
      ...entities,
      styleTargetPath,
      onPickEdgeDirection,
      readOnly,
      hasKrsSource,
      getShareBundle,
      currentFilePath,
      displayRoot,
    }),
    [
      activeView,
      navigateActiveView,
      navigateViewPath,
      system.hasDeployDiagram,
      system.svg,
      system.svgViewPath,
      system.diagnostics,
      system.warnings,
      system.settledEntryPath,
      system.nodeDiff,
      system.nodeDiffByPath,
      system.resolvedSystems,
      system.physicalTargets,
      deploy.svg,
      deploy.diagnostics,
      deploy.warnings,
      deploy.settledEntryPath,
      deploy.deployBlocks,
      org.svg,
      org.diagnostics,
      org.warnings,
      org.settledEntryPath,
      org.orgTreeSvg,
      org.toggleTeamExpand,
      grouping,
      system.selectedFacets,
      system.toggleFacet,
      system.facets,
      system.facetOverview,
      system.getExportSvg,
      org.orgTreeExportSvg,
      org.teamDependencySvg,
      org.hasTeamDependencyView,
      isTeamDependenciesOpen,
      toggleTeamDependencies,
      viewPath,
      breadcrumbItems,
      orgBreadcrumbItems,
      highlightedNodeId,
      highlightAttribute,
      highlight,
      nodeMetadata,
      nodeMetadataByPath,
      detailsRequest,
      selectedDeployBlockId,
      nav,
      isAllLayersOpen,
      toggleAllLayers,
      getDrillDownSvg,
      allLayersSvg,
      orgAllLayersSvg,
      getOrgDrillDownSvg,
      getAllViewsSvg,
      exportBundlesAvailable,
      previewFocused,
      togglePreviewFocus,
      onJumpToEditor,
      isOrgTreeViewOpen,
      toggleOrgTreeView,
      entities,
      styleTargetPath,
      onPickEdgeDirection,
      readOnly,
      onExportSvg,
      onExportDrawio,
      hasKrsSource,
      getShareBundle,
      currentFilePath,
      displayRoot,
    ],
  );
}
