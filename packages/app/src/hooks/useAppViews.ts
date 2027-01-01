import { useMemo, type Dispatch, type SetStateAction } from "react";
import { anchorPathIndex, buildOrgAnchorIndex, buildOrgPathIndex } from "@karasu-tools/core";
import type {
  DiagramTheme,
  DisplayMode,
  FileSystemProvider,
  OrganizationBlock,
  SystemNode,
  PhysicalTargetIndex,
  NodeMetadata,
  DeployBlockInfo,
  DeployBlock,
  Warning,
  Diagnostic,
  NodeDiffMeta,
  CategoryId,
  FacetOverviewEntry,
  EntityViewCompileResult,
} from "@karasu-tools/core";
import type { AppAction, ActiveView } from "../state/app-reducer.js";
import type { GroupByMode, ModelGroupByMode } from "../state/preview-context.js";
import { useSystemView } from "./useSystemView.js";
import { useHasEntityView } from "./useEntityView.js";
import type { Folds } from "./useFolds.js";
import { useDeployView } from "./useDeployView.js";
import { teamLevelPath } from "./useCrossNavigation.js";
import { useOrgView } from "./useOrgView.js";
import { pathIndexStateOf } from "./history-navigation-args.js";
import { useHistoryNavigation } from "./useHistoryNavigation.js";
import { useSharedIdPaths } from "./useSharedIdPaths.js";
import {
  useAutoSwitchView,
  shouldAutoSwitchToDeploy,
  shouldAutoSwitchToOrg,
} from "./useAutoSwitchView.js";
import { useUnfoldHighlighted } from "./useUnfoldHighlighted.js";
import { useRecompile } from "./useRecompile.js";
import { useResolvedCompareSource } from "./useResolvedCompareSource.js";
import type { CompareSource } from "../fs/compare-source.js";
import type { SnapshotManager } from "../fs/snapshot-manager.js";
import type { FileSelectionStatus } from "./useFileSelection.js";

interface UseAppViewsArgs {
  entryPath: string | null;
  fs: FileSystemProvider;
  viewPath: string[];
  activeView: ActiveView;
  /** `AppState.viewResets`, for the automatic tab switch (ADR-4289). */
  viewResets: number;
  /** `AppState.autoSwitches`, for the history entry a switch replaces (ADR-4289). */
  autoSwitches: number;
  selectedDeployBlockId: string | null;
  highlightedNodeId: string | null;
  highlightedNodePath?: string | null;
  displayMode: DisplayMode;
  /** Effective diagram theme; the org-tree view follows it (Issue #1479). */
  theme: DiagramTheme;
  currentFilePath: string | null;
  dispatch: Dispatch<AppAction>;
  isOrgTreeViewOpen: boolean;
  setIsOrgTreeViewOpen: Dispatch<SetStateAction<boolean>>;
  /** Org tab's dependency mode (#2636); gates building the derived graph at all. */
  isTeamDependenciesOpen: boolean;
  isEntityViewOpen: boolean;
  setIsEntityViewOpen: Dispatch<SetStateAction<boolean>>;
  /**
   * Source to compare `entryPath` against in diff mode. Supports workspace files
   * and OPFS history snapshots.
   */
  compareSource?: CompareSource | null;
  /** Required when `compareSource.kind === "snapshot"`. */
  snapshotManager?: SnapshotManager | null;
  /** Required when `compareSource.kind === "snapshot"`. */
  projectRoot?: string | null;
  /**
   * When true, the diff direction is flipped: the compare source becomes the
   * after-side and the project entry becomes the before-side (Issue #765 A).
   * Ignored while the compare source has not resolved yet.
   */
  swapped?: boolean;
  /**
   * Restores the open file when the URL hash changes (back/forward) or when
   * a deep-linked hash is loaded. Pass `selectFile` from `useFileSelection`.
   * Issue #811.
   */
  onFileChange?: (path: string) => Promise<FileSelectionStatus>;
}

/**
 * Exported so `usePreviewContextValue`'s `system` arg can be declared as
 * `Pick<SystemViewBundle, ...>` instead of re-listing every field's type by
 * hand (#2015 point 8) — one fewer hand-maintained copy of this shape between
 * `useSystemView`'s return and `PreviewContextValue`.
 */
export interface SystemViewBundle {
  /** The open entry once this view has compiled it, `null` while the state below is an older one's (#3179). */
  settledEntryPath: string | null;
  svg: string;
  /**
   * The level `svg` draws. Behind the view path while the next one compiles, and
   * `null` while `svg` is still another file's (#3083).
   */
  svgViewPath: readonly string[] | null;
  warnings: Warning[];
  diagnostics: Diagnostic[];
  nodeMetadata: Map<string, NodeMetadata>;
  /** The same metadata keyed by a card's `data-node-path` (#2917). */
  nodeMetadataByPath: Map<string, NodeMetadata>;
  /** The entity view of the level `svg` draws, when that is a domain with entities (#4533). */
  entityView?: EntityViewCompileResult;
  /**
   * The level the view path names has an entity view: as the drawing on screen has
   * it, or as the model says while the drawing is still of another level.
   */
  hasEntityView: boolean;
  hasDeployDiagram: boolean;
  resolvedSystems: SystemNode[];
  physicalTargets?: PhysicalTargetIndex;
  nodeFileIndex: Map<string, string>;
  /** The same keyed by each node's full path, for the declarations of one id (#2935). */
  nodeFileIndexByPath: Map<string, string>;
  /** Per-node diff metadata when diff mode is active. */
  nodeDiff?: Map<string, NodeDiffMeta>;
  /** The same keyed by each card's `data-node-path` (#3126). */
  nodeDiffByPath?: Map<string, NodeDiffMeta>;
  /** Collapsed external/infra categories on the system view (Issue #1821). */
  collapsedCategories: ReadonlySet<CategoryId>;
  toggleCategory: (category: CategoryId) => void;
  toggleGroup: (groupId: string) => void;
  folds: Folds;
  /** In-place expanded service ids and their toggle (Issue #1921). */
  expandedContainers: ReadonlySet<string>;
  toggleExpand: (serviceId: string) => void;
  /** Whether anything (a team frame or external/infra band) is collapsible (#1872). */
  anyCollapsible: boolean;
  /** True when every team frame AND external/infra category is collapsed (#1872). */
  allCollapsed: boolean;
  expansionOverload: boolean;
  /** Collapse everything (frames + categories) if anything is open, else expand all (#1872). */
  onCollapseAllToggle: () => void;
  /** System-view grouping axis and its setter (Issue #1858). */
  groupBy: GroupByMode;
  /** The axis of every level but a `database` that has its own (#4540). */
  modelGroupBy: ModelGroupByMode;
  setGroupBy: (mode: GroupByMode) => void;
  /** Facets selected for the overlay, and the toggle (#2174). */
  selectedFacets: readonly string[];
  toggleFacet: (facetId: string) => void;
  /** Every facet the model knows — the selector's options. Empty hides the control. */
  facets: { id: string; label?: string }[];
  /** Derived membership behind the overview panel (#2177). Same order as `facets`. */
  facetOverview: FacetOverviewEntry[];
  /**
   * Whether the team axis has data (an `organization`/`owns` block) — gates the
   * "team" option (#1822 P2b). Grouping works in compare mode too (the diff
   * compile threads `groupBy`; Issue #1873). Whether the *selector* shows at
   * all is derived in `PreviewColumn` from the axis table, so a new axis does
   * not need a second hand-written condition here (#2119). (an `organization`/`owns` block) — gates the "team" option (#1822 P2b). */
  hasTeamAxis: boolean;
  /** Whether the boundary axis has data (a `boundary` block) — gates the "boundary" option (#1822 P2b). */
  hasBoundaryAxis: boolean;
  /** Whether this is a `database` canvas whose tables have a domain (#4540). */
  hasDomainAxis: boolean;
  /** The picture to export: that of a folded `database` canvas has every table. */
  getExportSvg: () => string;
}

/** Exported for `usePreviewContextValue`'s `deploy` arg (#2015 point 8). */
export interface DeployViewBundle {
  /** The open entry once this view has compiled it, `null` while the state below is an older one's (#3179). */
  settledEntryPath: string | null;
  svg: string;
  warnings: Warning[];
  diagnostics: Diagnostic[];
  nodeMetadata: Map<string, NodeMetadata>;
  deployBlocks: DeployBlockInfo[];
  /** All deploy blocks with their nodes — source for the App Outline. */
  deployTree: DeployBlock[];
}

/** Exported for `usePreviewContextValue`'s `org` arg (#2015 point 8). */
export interface OrgViewBundle {
  /** The open entry once this view has compiled it, `null` while the state below is an older one's (#3179). */
  settledEntryPath: string | null;
  svg: string;
  warnings: Warning[];
  diagnostics: Diagnostic[];
  nodePathIndex: Map<string, string[]>;
  organizations: OrganizationBlock[];
  /** The file of each team and member, keyed by a card's `data-node-path` (#4237). */
  orgFileIndexByPath: Map<string, string>;
  toggleTeamExpand: (teamKey: string) => void;
  orgTreeSvg: string;
  orgTreeExportSvg: string;
  teamDependencySvg: string;
  /** Whether the model declares any team at all — gates the org tab's third mode. */
  hasTeamDependencyView: boolean;
}

interface UseAppViewsResult {
  system: SystemViewBundle;
  deploy: DeployViewBundle;
  org: OrgViewBundle;
  /**
   * Maps each team ID to the viewPath needed to see it as a node in the org SVG.
   * Top-level teams map to [] (visible at root); sub-teams map to their parent's path.
   */
  teamPathIndex: Map<string, string[]>;
  navigateActiveView: (view: ActiveView) => void;
  navigateViewPath: (path: string[]) => void;
  recompile: () => void;
}

/**
 * The "after" side to draw and the "before" side to set it against. The swap
 * applies only once the compare source has resolved: while it resolves, the
 * un-swapped pair keeps the after side on screen.
 */
function comparedSides(
  { entryPath, fs, swapped = false }: Pick<UseAppViewsArgs, "entryPath" | "fs" | "swapped">,
  compareEntryPath: string | null,
  compareFs: FileSystemProvider | null,
) {
  return swapped && compareEntryPath !== null && compareFs !== null
    ? { effEntryPath: compareEntryPath, effFs: compareFs, effCompareEntryPath: entryPath }
    : { effEntryPath: entryPath, effFs: fs, effCompareEntryPath: compareEntryPath };
}

/**
 * Bundles the three view hooks (system / deploy / org), their derived path indices,
 * and history navigation + combined recompile into a single hook.
 *
 * Extracted from AppShell so the shell can read `views.system.svg`, `views.deploy.svg`,
 * etc. without wiring half-a-dozen independent hooks inline.
 */
export function useAppViews(args: UseAppViewsArgs): UseAppViewsResult {
  const {
    fs,
    viewPath,
    activeView,
    viewResets,
    autoSwitches,
    selectedDeployBlockId,
    highlightedNodeId,
    highlightedNodePath = null,
    displayMode,
    theme,
    currentFilePath,
    dispatch,
    isOrgTreeViewOpen,
    setIsOrgTreeViewOpen,
    isTeamDependenciesOpen,
    isEntityViewOpen,
    setIsEntityViewOpen,
    compareSource = null,
    snapshotManager = null,
    projectRoot = null,
    onFileChange,
  } = args;

  const { compareEntryPath, compareFs } = useResolvedCompareSource(
    compareSource,
    fs,
    snapshotManager,
    projectRoot,
  );

  const sides = comparedSides(args, compareEntryPath, compareFs);
  const { effEntryPath, effFs, effCompareEntryPath } = sides;
  // `compile*Diff` takes a single FS that must resolve BOTH the before- and
  // after-side entry paths. For a snapshot compare source, `compareFs` is a
  // `SnapshotOverlayFs` that serves the virtual `/.snapshot-view/…` path AND
  // delegates every other read to the base `fs` — a strict superset of `fs`.
  // The base `fs` cannot serve the virtual snapshot path, so the diff must
  // always run on the overlay regardless of swap direction. Swapping this to
  // the base `fs` broke the swapped render for snapshot sources (Issue #1402).
  const effCompareFs = compareFs;

  const {
    compiledEntryPath: systemCompiledEntryPath,
    compiledOpening,
    settledEntryPath: systemSettledEntryPath,
    settledOpening,
    svg: systemSvg,
    svgViewPath,
    warnings: systemWarnings,
    diagnostics: systemDiagnostics,
    nodeMetadata: systemNodeMetadata,
    nodeMetadataByPath: systemNodeMetadataByPath,
    entityView,
    hasDeployDiagram,
    hasOrgDiagram,
    hasBoundaries,
    recompile: recompileSystem,
    systems: resolvedSystems,
    physicalTargets,
    nodeFileIndex,
    nodeFileIndexByPath,
    collapsedCategories,
    toggleCategory,
    groupBy,
    modelGroupBy,
    setGroupBy,
    hasDomainAxis,
    getExportSvg,
    selectedFacets,
    toggleFacet,
    facets,
    facetOverview,
    toggleGroup,
    folds,
    expandedContainers,
    toggleExpand,
    anyCollapsible,
    allCollapsed,
    expansionOverload,
    onCollapseAllToggle,
    nodeDiff: systemNodeDiff,
    nodeDiffByPath: systemNodeDiffByPath,
  } = useSystemView(
    effEntryPath,
    effFs,
    viewPath,
    displayMode,
    effCompareEntryPath,
    effCompareFs,
    theme,
    viewResets,
  );
  useUnfoldHighlighted({
    nodeId: highlightedNodeId,
    nodePath: highlightedNodePath,
    folds,
    isSystemView: activeView === "system",
    dispatch,
  });
  const drawnLevel = systemCompiledEntryPath === effEntryPath ? svgViewPath : null;
  const hasEntityView = useHasEntityView(resolvedSystems, viewPath, drawnLevel, entityView);

  const {
    settledEntryPath: deploySettledEntryPath,
    svg: deploySvg,
    warnings: deployWarnings,
    diagnostics: deployDiagnostics,
    nodeMetadata: deployNodeMetadata,
    deployBlocks,
    deployTree,
    recompile: recompileDeploy,
  } = useDeployView(
    effEntryPath,
    effFs,
    selectedDeployBlockId,
    displayMode,
    effCompareEntryPath,
    effCompareFs,
    theme,
  );

  const {
    settledEntryPath: orgSettledEntryPath,
    orgSvg,
    orgDiagnostics,
    orgWarnings,
    nodePathIndex,
    systemAnchorPaths,
    anchorIds,
    organizations,
    orgFileIndexByPath,
    compiledEntryPath,
    settledEntryPath,
    recompile: recompileOrg,
    toggleTeamExpand,
    orgTreeSvg,
    orgTreeExportSvg,
    teamDependencySvg,
  } = useOrgView(
    effEntryPath,
    effFs,
    viewPath,
    displayMode,
    effCompareEntryPath,
    effCompareFs,
    theme,
    isTeamDependenciesOpen,
  );

  // A bare team id to the level that shows the team's card.
  const teamPathIndex = useMemo(
    () =>
      new Map([...buildOrgPathIndex(organizations)].map(([id, path]) => [id, teamLevelPath(path)])),
    [organizations],
  );

  // A hash names a node by its anchor form (#4138), which these also answer to.
  // `nodePathIndex` leaves out usecases, so a usecase level restores through
  // the path the static bundle opens its anchor at (#4189); an id the index
  // covers keeps its winner.
  const historyIndexes = useMemo(() => {
    const systemPaths = new Map(systemAnchorPaths);
    for (const [id, path] of nodePathIndex) systemPaths.set(id, path);
    return {
      system: anchorPathIndex(systemPaths, anchorIds.system),
      org: buildOrgAnchorIndex(organizations, anchorIds.org),
    };
  }, [nodePathIndex, systemAnchorPaths, organizations, anchorIds]);

  // Priority `system > deploy > org` is encoded via the `shouldSwitch`
  // predicates (org yields when hasDeployDiagram), not via call order.
  // Reordering the two `useAutoSwitchView` calls below would not change
  // behavior. The predicate expressions live next to the hook (exported,
  // unit-tested) so they cannot silently drift here.
  const hasSystem = resolvedSystems.length > 0;
  // The flags describe the file open before, or what this one held when it was
  // last open, until this opening compiles (#4289).
  const flagsAreCurrent =
    systemCompiledEntryPath === effEntryPath && compiledOpening === viewResets;
  const switchToDeploy =
    flagsAreCurrent && shouldAutoSwitchToDeploy({ hasDeployDiagram, hasSystem });
  // `hasOrgDiagram` is read from systemCompile (same source of truth as
  // `hasSystem` and `hasDeployDiagram`) to avoid the race where orgCompile lags
  // behind an editor edit and reports a stale `hasOrg=true` (Issue #923).
  const switchToOrg =
    flagsAreCurrent &&
    shouldAutoSwitchToOrg({ hasOrg: hasOrgDiagram, hasSystem, hasDeployDiagram });
  const openingSettled =
    effEntryPath === null ||
    (systemSettledEntryPath === effEntryPath && settledOpening === viewResets);

  const { navigateActiveView, navigateViewPath } = useHistoryNavigation({
    activeView,
    viewResets,
    // A switch due now is committed next: the tab is not settled before it.
    tabSettled: openingSettled && !(activeView === "system" && (switchToDeploy || switchToOrg)),
    autoSwitches,
    viewPath,
    currentFilePath,
    nodePathIndex: historyIndexes.system,
    orgPathIndex: historyIndexes.org,
    dispatch,
    isOrgTreeView: isOrgTreeViewOpen,
    setIsOrgTreeView: setIsOrgTreeViewOpen,
    isEntityView: isEntityViewOpen,
    setIsEntityView: setIsEntityViewOpen,
    highlightedNodeId,
    onFileChange,
    fileRoot: projectRoot,
    pathIndexState: pathIndexStateOf({
      currentFilePath,
      entryPath: effEntryPath,
      compiledEntryPath,
      settledEntryPath,
    }),
  });

  useSharedIdPaths({
    systems: resolvedSystems,
    compiledOpening,
    viewPath,
    dispatch,
  });

  const recompile = useRecompile(fs, projectRoot, recompileSystem, recompileDeploy, recompileOrg);

  // Deploy-only file → switch to "deploy" (Issue #766).
  useAutoSwitchView({
    entryPath: effEntryPath,
    viewResets,
    activeView,
    target: "deploy",
    shouldSwitch: switchToDeploy,
    dispatch,
  });

  // Org-only file → switch to "org" (Issue #817).
  useAutoSwitchView({
    entryPath: effEntryPath,
    viewResets,
    activeView,
    target: "org",
    shouldSwitch: switchToOrg,
    dispatch,
  });

  // A view keeps its last result until the next one settles, so after a switch
  // each view can still hold the previous entry's findings for a moment.
  const openEntryOf = (settled: string | null) => (settled === effEntryPath ? settled : null);

  return {
    system: {
      settledEntryPath: openEntryOf(systemSettledEntryPath),
      svg: systemSvg,
      svgViewPath: drawnLevel,
      warnings: systemWarnings,
      diagnostics: systemDiagnostics,
      nodeMetadata: systemNodeMetadata,
      nodeMetadataByPath: systemNodeMetadataByPath,
      entityView,
      hasEntityView,
      hasDeployDiagram,
      resolvedSystems,
      physicalTargets,
      nodeFileIndex,
      nodeFileIndexByPath,
      nodeDiff: systemNodeDiff,
      nodeDiffByPath: systemNodeDiffByPath,
      collapsedCategories,
      toggleCategory,
      groupBy,
      modelGroupBy,
      setGroupBy,
      selectedFacets,
      toggleFacet,
      facets,
      facetOverview,
      hasTeamAxis: hasOrgDiagram,
      hasBoundaryAxis: hasBoundaries,
      hasDomainAxis,
      getExportSvg,
      toggleGroup,
      folds,
      expandedContainers,
      toggleExpand,
      anyCollapsible,
      allCollapsed,
      expansionOverload,
      onCollapseAllToggle,
    },
    deploy: {
      settledEntryPath: openEntryOf(deploySettledEntryPath),
      svg: deploySvg,
      warnings: deployWarnings,
      diagnostics: deployDiagnostics,
      nodeMetadata: deployNodeMetadata,
      deployBlocks,
      deployTree,
    },
    org: {
      settledEntryPath: openEntryOf(orgSettledEntryPath),
      svg: orgSvg,
      warnings: orgWarnings,
      diagnostics: orgDiagnostics,
      nodePathIndex,
      organizations,
      orgFileIndexByPath,
      toggleTeamExpand,
      orgTreeSvg,
      orgTreeExportSvg,
      teamDependencySvg,
      // Read off the org blocks, not the derived report: whether to *offer* the
      // mode is "does this model declare an organization", and asking the
      // report would materialize the very derivation the gate exists to avoid.
      hasTeamDependencyView: organizations.length > 0,
    },
    teamPathIndex,
    navigateActiveView,
    navigateViewPath,
    recompile,
  };
}
