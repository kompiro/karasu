import {
  compileProject,
  compileSystemDiff,
  type Warning,
  type Diagnostic,
  type ViewPath,
  type FileSystemProvider,
  type NodeMetadata,
  type DisplayMode,
  type DiagramTheme,
  type SystemNode,
  type PhysicalTargetIndex,
  type NodeDiffMeta,
  type CategoryId,
  type FacetOverviewEntry,
  type EntityViewCompileResult,
  type SystemCompileResult,
  type DatabaseView,
  nodePathRefId,
} from "@karasu-tools/core";
import { useCallback, useMemo, useRef, useState } from "react";
import { groupByAxis, type GroupByMode, type ModelGroupByMode } from "../state/preview-context.js";
import { useDatabaseFolds } from "./useDatabaseFolds.js";
import { useCollapsibleSet } from "./useCollapsibleSet.js";
import { useFolds, type Folds } from "./useFolds.js";
import { useLastEntityView } from "./useEntityView.js";
import { useEmptyStateLabels } from "../i18n/use-empty-state-labels.js";
import { useAnnotationBadgeLabels } from "../i18n/use-annotation-badge-labels.js";
import { extractCollapsibles } from "../utils/collapsibles.js";
import { computeViewResultFingerprint } from "./result-fingerprint.js";
import {
  useDebouncedCompile,
  resolveBaseAndDiff,
  type CompileOutcome,
} from "./useDebouncedCompile.js";

type DatabaseDrawing = Pick<
  DatabaseView,
  "groupBy" | "foldedGroups" | "groupsOf" | "hasDomainAxis"
>;

interface SystemViewState {
  /** Present while `svg` is a `database` canvas (#4540). */
  database?: DatabaseDrawing;
  svg: string;
  /** The level `svg` draws. Behind `viewPath` while the next one compiles (#3083). */
  svgViewPath: readonly string[];
  /** The folds `svg` was drawn with, as `useFolds` keys them (#4479). */
  svgFoldsKey: string;
  warnings: Warning[];
  diagnostics: Diagnostic[];
  nodeMetadata: Map<string, NodeMetadata>;
  /** The same metadata keyed by `data-node-path` (#2917). */
  nodeMetadataByPath: Map<string, NodeMetadata>;
  /**
   * The entity view of the level `svg` draws, when that is a domain that owns
   * entities (#4533). Its `svg` is empty, as the one above, while an error leaves
   * nothing to show.
   */
  entityView?: EntityViewCompileResult;
  hasDeployDiagram: boolean;
  hasOrgDiagram: boolean;
  hasBoundaries: boolean;
  /**
   * Every facet the model knows (#2174). The Facets selector offers exactly
   * this; an empty list hides the control entirely, so a model that uses no
   * facets keeps the toolbar it has today.
   */
  facets: { id: string; label?: string }[];
  /**
   * Derived membership, "which elements belong to facet X" (#2177). Same
   * derivation as `facets`, in the same order — the overview panel reads it,
   * the selector reads `facets`, and neither is an authored copy of the other.
   */
  facetOverview: FacetOverviewEntry[];
  systems: SystemNode[];
  /** Model-wide `<Parent>.<Child>` targets, for the CRUD matrix (#3794). */
  physicalTargets?: PhysicalTargetIndex;
  nodeFileIndex: Map<string, string>;
  /** The same keyed by each node's full path, for the declarations of one id (#2935). */
  nodeFileIndexByPath: Map<string, string>;
  /**
   * Per-node diff metadata when diff mode is active. `undefined` outside
   * diff mode, so consumers can treat presence as the diff-mode flag.
   */
  nodeDiff?: Map<string, NodeDiffMeta>;
  /**
   * The same keyed by each card's `data-node-path` (#3126), so a card that
   * shares its id with a card in another system frame reads its own entry.
   */
  nodeDiffByPath?: Map<string, NodeDiffMeta>;
  /**
   * The entry the model here was compiled from. Behind `settledEntryPath` when
   * the open entry could not be compiled at all: the model of the one before
   * stays then (#4289).
   */
  compiledEntryPath: string | null;
  /** The `opening` that model was compiled for: a path alone also names older content (#4289). */
  compiledOpening: number;
  /**
   * The entry whose compile last settled, whether it succeeded or failed: which
   * model the findings here belong to (#3179).
   */
  settledEntryPath: string | null;
  /** The `opening` whose compile last settled, whether it succeeded or failed. */
  settledOpening: number;
}

/**
 * Simultaneous in-place expansions past which the UI shows a soft scoped-glance
 * nudge (#1923). Not a hard cap — the user can open more; the hint just points
 * them at Collapse all (TPL-1223).
 */
const EXPANSION_OVERLOAD_THRESHOLD = 4;

/** What is listed when the project could not be compiled at all. */
const COMPILE_FAILED: Diagnostic[] = [
  { severity: "error", code: "app-project-compile-error", params: {} },
];

/**
 * What the view publishes of the model. One list for the state and its fingerprint,
 * so a field added here cannot be published by one and missed by the other (#4314).
 */
const publishedModelOf = (base: SystemCompileResult) => ({
  hasDeployDiagram: base.hasDeployDiagram,
  hasOrgDiagram: base.hasOrgDiagram,
  hasBoundaries: base.hasBoundaries,
  facets: base.facets,
  facetOverview: base.facetOverview,
  systems: base.systems,
  nodeFileIndex: base.nodeFileIndex,
  nodeFileIndexByPath: base.nodeFileIndexByPath,
});

/** What the view publishes of a `database` canvas: all but how it opened and the function. */
const databaseDrawingOf = ({
  groupBy,
  foldedGroups,
  groupsOf,
  hasDomainAxis,
}: DatabaseView): DatabaseDrawing => ({ groupBy, foldedGroups, groupsOf, hasDomainAxis });

export function useSystemView(
  entryPath: string | null,
  fs: FileSystemProvider | null,
  viewPath: ViewPath = [],
  displayMode: DisplayMode = "shape",
  compareEntryPath: string | null = null,
  compareFs: FileSystemProvider | null = null,
  theme?: DiagramTheme,
  /**
   * `AppState.viewResets`: which opening of the file this is. Each one compiles
   * again, so that a decision made once per opening reads this one's model
   * (ADR-4289).
   */
  opening = 0,
): SystemViewState & {
  recompile: () => void;
  collapsedCategories: ReadonlySet<CategoryId>;
  toggleCategory: (category: CategoryId) => void;
  groupBy: GroupByMode;
  /** The axis of every level but a `database` that has its own (#4540). */
  modelGroupBy: ModelGroupByMode;
  /** Whether this is a `database` canvas whose tables have a domain (#4540). */
  hasDomainAxis: boolean;
  /** The picture to export: that of a folded `database` canvas has every table. */
  getExportSvg: () => string;
  setGroupBy: (mode: GroupByMode) => void;
  /** Facets selected for the overlay (#2174). Orthogonal to `groupBy`. */
  selectedFacets: readonly string[];
  toggleFacet: (facetId: string) => void;
  toggleGroup: (groupId: string) => void;
  folds: Folds;
  /** Service ids currently expanded in place (#1921/#1923). Several at once in Phase 2. */
  expandedContainers: ReadonlySet<string>;
  /** Expand/collapse a service in place; multiple may be open at once (#1923). */
  toggleExpand: (serviceId: string) => void;
  /** True when enough containers are expanded to warrant the soft scoped-glance hint (#1923). */
  expansionOverload: boolean;
  /** Ids of every collapsible team boundary frame in the current render (#1872). */
  groupIds: string[];
  /**
   * Whether the bulk toggle is relevant in the current view — at least one team
   * frame, one external/infra category band, an active in-place expansion, OR a
   * drillable service to expand (#1872/#1955). Gates the toggle so it shows even
   * in an un-grouped view whose only bulk action is Expand-all-services.
   */
  anyCollapsible: boolean;
  /**
   * True when everything is folded to the scoped-glance overview — every team
   * frame AND category band collapsed AND no service expanded (#1872/#1955).
   * Drives the bulk toggle's Collapse-all ⇄ Expand-all state.
   */
  allCollapsed: boolean;
  /**
   * From the overview, expand everything (unfold team frames + category bands and
   * expand every drillable service in place); otherwise collapse everything back
   * to the overview (#1872/#1955).
   */
  onCollapseAllToggle: () => void;
} {
  const emptyStateLabels = useEmptyStateLabels();
  const annotationBadgeLabels = useAnnotationBadgeLabels();

  // System-view grouping axis (Issue #1858). "team" recompiles with the core
  // `groupBy` option so the diagram re-lays-out into team bands with boundary
  // frames; "none" is the default kind-tier layout. A view-state option like
  // `collapsedCategories` — the `.krs` is untouched.
  const [groupBy, setModelGroupBy] = useState<ModelGroupByMode>("none");

  // Facets selected for the overlay (#2174). View state in the same sense as
  // `groupBy` and `collapsedCategories` — the `.krs` is untouched. Not
  // persisted to the URL hash or the share bundle; `groupBy` is not either, and
  // widening that is its own decision (#1094).
  const [selectedFacets, setSelectedFacets] = useState<readonly string[]>([]);
  const facetsKey = [...selectedFacets].sort().join(",");
  const toggleFacet = useCallback((facetId: string) => {
    setSelectedFacets((prev) =>
      prev.includes(facetId) ? prev.filter((id) => id !== facetId) : [...prev, facetId],
    );
  }, []);

  const { categories, groups, key: sharedFoldsKey, clear: clearFolds } = useFolds(groupBy);
  const collapsedCategories = categories.set;
  const toggleCategory = categories.toggle;
  const collapsedGroups = groups.set;
  const toggleSharedGroup = groups.toggle;

  // Containers expanded in place (Issue #1921 / #1923). Each shows its domain
  // children inside a boundary frame while siblings stay collapsed; toggled via
  // the on-SVG ⊕/⊖ `data-expand-node` control. Phase 2 lifts the single-expand
  // cap so several can be open at once (true mixed-LOD); the scoped-glance guard
  // is soft — "Collapse all" clears them and a warning fires when many are open
  // (TPL-1223). View state, like the collapse axes — the `.krs` is
  // untouched.
  const expansions = useCollapsibleSet<string>();
  const expandedContainers = expansions.set;
  const toggleExpand = expansions.toggle;
  const expandKey = expansions.key;

  // Structural key for `viewPath` so that a fresh `[]` from `SET_ACTIVE_VIEW`
  // does not restart the in-flight debounce when the previous value was also
  // empty. Without this, switching view tabs while the initial compile is
  // pending keeps resetting the 300ms timer and never renders an SVG. See #1171.
  const viewPathKey = viewPath.join("/");
  const databaseFolds = useDatabaseFolds({
    canvas: [entryPath, opening, viewPath],
    comparedWith: compareEntryPath,
  });
  const foldsKey = `${sharedFoldsKey}|${databaseFolds.key}`;
  // The drawing on screen with nothing folded, by the SVG it goes with: the last one
  // stays there while the source has errors.
  const unfolded = useRef<{ svg: string; render: () => string } | null>(null);
  const currentKey = `${entryPath}:system:${viewPathKey}:cmp=${compareEntryPath ?? ""}:folds=${foldsKey}:expanded=${expandKey}:facets=${facetsKey}`;

  const lastEntityView = useLastEntityView();

  const compile = async (): Promise<CompileOutcome<SystemViewState> | null> => {
    if (!entryPath || !fs) return null;

    // The baseline compileProject result supplies nodeMetadata / systems / the
    // deploy & org presence flags for surrounding UI (breadcrumbs,
    // NodeDetailPanel). In diff-mode the diff replaces only svg + diagnostics
    // and contributes per-node `nodeDiff`.
    const basePromise = compileProject(entryPath, fs, {
      diagramType: "system",
      viewPath,
      displayMode,
      emptyStateLabels,
      annotationBadgeLabels,
      theme,
      collapsedCategories,
      // Off-sentinel gate (#1822 P2b): pass the axis through for any non-"none"
      // value ("team" | "boundary") so a new axis is not silently dropped. The
      // core `groupBy` union is widened in lockstep (TPL-219);
      // `groupByAxis` is the shared conversion with the export surfaces (#2033).
      groupBy: groupByAxis(groupBy),
      collapsedGroups: groupBy !== "none" ? collapsedGroups : undefined,
      // In-place expansion is Phase 1-scoped to the ungrouped system view
      // (#1921); suppressed under any Group-by axis.
      expandedContainers: groupBy !== "none" ? undefined : expandedContainers,
      // Orthogonal to the Group-by axis on purpose: the overlay paints per
      // element and never touches band geometry, so both are usable at once.
      selectedFacets,
      databaseFolds: databaseFolds.options(),
      interactive: true,
      nodeControls: true,
      comparedWith: compareEntryPath
        ? { entryPath: compareEntryPath, fs: compareFs ?? fs }
        : undefined,
    });

    const { base, svg, diagnostics, diff } = await resolveBaseAndDiff(
      basePromise,
      compareEntryPath
        ? compileSystemDiff({
            beforeEntryPath: compareEntryPath,
            afterEntryPath: entryPath,
            fs: compareFs ?? fs,
            viewPath,
            displayMode,
            emptyStateLabels,
            annotationBadgeLabels,
            theme,
            collapsedCategories,
            groupBy: groupBy === "none" ? undefined : groupBy,
            collapsedGroups: groupBy !== "none" ? collapsedGroups : undefined,
            expandedContainers: groupBy !== "none" ? undefined : expandedContainers,
            selectedFacets,
            databaseFolds: databaseFolds.options(),
            interactive: true,
            nodeControls: true,
          })
        : null,
    );
    if (base.diagramType !== "system") return null;
    const sysBase = base;
    const nodeDiff: Map<string, NodeDiffMeta> | undefined = diff?.nodeDiff;
    const nodeDiffByPath: Map<string, NodeDiffMeta> | undefined = diff?.nodeDiffByPath;

    const databaseView = diff ? diff.databaseView : sysBase.databaseView;
    const database = databaseView && databaseDrawingOf(databaseView);
    const model = publishedModelOf(sysBase);
    const toState = (s: string): SystemViewState => ({
      svg: s,
      svgViewPath: viewPath,
      svgFoldsKey: foldsKey,
      warnings: sysBase.warnings,
      diagnostics,
      nodeMetadata: sysBase.nodeMetadata,
      nodeMetadataByPath: sysBase.nodeMetadataByPath,
      entityView: lastEntityView.shown(currentKey, sysBase),
      ...model,
      physicalTargets: sysBase.physicalTargets,
      nodeDiff,
      nodeDiffByPath,
      database,
      compiledEntryPath: entryPath,
      compiledOpening: opening,
      settledEntryPath: entryPath,
      settledOpening: opening,
    });
    return {
      // The entry is part of it: another file with the same content must still
      // publish that it is the one now open (#3179), and so must the same file
      // opened again (ADR-4289). So must another level, or other folds, that draw the same.
      fingerprint: `${entryPath}\n${opening}\n${viewPathKey}\n${foldsKey}\n${computeViewResultFingerprint(
        {
          svg,
          warnings: sysBase.warnings,
          diagnostics,
          nodeMetadata: sysBase.nodeMetadata,
          nodeMetadataByPath: sysBase.nodeMetadataByPath,
          physicalTargets: sysBase.physicalTargets,
          entityView: sysBase.entityView,
          model: { ...model, database },
        },
      )}`,
      onAccepted: () => {
        lastEntityView.remember(currentKey, sysBase);
        if (diagnostics.some((d) => d.severity === "error")) return;
        databaseFolds.remember(databaseView);
        unfolded.current = databaseView ? { svg, render: databaseView.renderUnfolded } : null;
      },
      errorState: (svgToShow) => toState(svgToShow),
      okState: () => toState(svg),
      getSvg: (s) => s.svg,
      getDiagnostics: (s) => s.diagnostics,
    };
  };

  const result = useDebouncedCompile<SystemViewState>({
    active: !!entryPath && !!fs,
    currentKey,
    initialState: {
      svg: "",
      svgViewPath: [],
      svgFoldsKey: "",
      warnings: [],
      diagnostics: [],
      nodeMetadata: new Map(),
      nodeMetadataByPath: new Map(),
      hasDeployDiagram: false,
      hasOrgDiagram: false,
      hasBoundaries: false,
      facets: [],
      facetOverview: [],
      systems: [],
      nodeFileIndex: new Map(),
      nodeFileIndexByPath: new Map(),
      compiledEntryPath: null,
      compiledOpening: -1,
      settledEntryPath: null,
      settledOpening: -1,
    },
    compile,
    onError: (prev) => ({
      ...prev,
      diagnostics: COMPILE_FAILED,
      entityView: prev.entityView && { ...prev.entityView, diagnostics: COMPILE_FAILED },
      settledEntryPath: entryPath,
      settledOpening: opening,
    }),
    deps: [
      entryPath,
      opening,
      fs,
      viewPathKey,
      displayMode,
      theme,
      compareEntryPath,
      compareFs,
      emptyStateLabels,
      annotationBadgeLabels,
      foldsKey,
      expandKey,
      // Without this the debounce never restarts on a facet toggle, so the
      // selection changes and the diagram does not — the control looks dead.
      // `currentKey` alone is not enough: it is read inside the debounced
      // callback for the stale-SVG lookup, not used as an effect dependency.
      facetsKey,
    ],
  });
  // Bulk collapse (#1872) + bulk expand-all-services (#1955). All id lists come
  // from the rendered SVG in one pass, so they are axis-agnostic and always match
  // what is actually on screen. "Collapse all" spans both collapse axes — team
  // frames (#1858) and external/infra categories (#1821) — plus in-place
  // expansions, and its Expand-all direction also opens every drillable service
  // in place (#1955), so its label ("all") is honest. It is offered whenever
  // anything is collapsible OR expandable (even an un-grouped view whose only
  // bulk action is expanding its services). The per-axis state / controls stay
  // orthogonal (ADR-1858 §3); only this convenience toggle bridges them.
  const { groupIds, categoryIds, serviceIds } = useMemo(
    () => extractCollapsibles(result.svg),
    [result.svg],
  );
  // In-place expansions count as "collapsible" too: Collapse all clears them,
  // giving a one-click return to the scoped-glance overview (#1923). Drillable
  // services count as well (#1955): even an un-grouped view with no frames/bands
  // but expandable services offers the toggle, so its Expand-all direction can
  // open them all at once.
  // The drawing may still be the level before, whose folds are not this one's.
  const database = result.svgViewPath.join("/") === viewPathKey ? result.database : undefined;
  const {
    isFolded: isTableGroupFolded,
    setFolded: setTablesFolded,
    foldAll: foldAllTables,
    setGroupBy: setDatabaseGroupBy,
  } = databaseFolds;
  const isGroupFolded = useCallback(
    (id: string) => (database ? isTableGroupFolded(database, id) : collapsedGroups.has(id)),
    [database, isTableGroupFolded, collapsedGroups],
  );
  const toggleGroup = useCallback(
    (id: string) => (database ? setTablesFolded([id], !isGroupFolded(id)) : toggleSharedGroup(id)),
    [database, setTablesFolded, isGroupFolded, toggleSharedGroup],
  );
  const setGroupBy = useCallback(
    (mode: GroupByMode) => {
      if (database) setDatabaseGroupBy(mode);
      else if (mode !== "domain") setModelGroupBy(mode);
    },
    [database, setDatabaseGroupBy],
  );
  const anyCollapsible =
    groupIds.length > 0 ||
    categoryIds.length > 0 ||
    expandedContainers.size > 0 ||
    serviceIds.length > 0;
  const allCollapsed =
    anyCollapsible &&
    expandedContainers.size === 0 &&
    groupIds.every(isGroupFolded) &&
    categoryIds.every((c) => collapsedCategories.has(c));
  const replaceGroups = groups.replace;
  const collapseGroupsAll = useCallback(
    (ids?: readonly string[]) => (database ? foldAllTables(ids !== undefined) : replaceGroups(ids)),
    [database, foldAllTables, replaceGroups],
  );
  const replaceCategories = categories.replace;
  const collapseCategoriesAll = replaceCategories;
  const replaceExpansions = expansions.replace;
  const areDrawn = result.svgFoldsKey === foldsKey;
  const folds = useMemo<Folds>(
    () => ({
      areDrawn,
      unfold: (nodeId) => {
        const holders = database?.groupsOf.get(nodeId);
        if (!holders) return clearFolds();
        setTablesFolded(holders, false);
        // The category of an external table hides it before its group does.
        replaceCategories();
      },
      tableState: (nodeId, nodePath) => {
        const holders = database?.groupsOf.get(nodeId);
        if (!holders || (nodePath !== null && nodePath !== nodePathRefId([...viewPath, nodeId])))
          return undefined;
        return holders.every(isGroupFolded) ? "folded" : "drawn";
      },
    }),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `viewPath` goes by its key, as above
    [
      areDrawn,
      clearFolds,
      database,
      setTablesFolded,
      isGroupFolded,
      replaceCategories,
      viewPathKey,
    ],
  );
  const getExportSvg = useCallback(
    () => (unfolded.current?.svg === result.svg ? unfolded.current.render() : result.svg),
    [result.svg],
  );
  const onCollapseAllToggle = useCallback(() => {
    if (allCollapsed) {
      collapseGroupsAll();
      collapseCategoriesAll();
      replaceExpansions(serviceIds); // expand every drillable service in place (#1955)
    } else {
      collapseGroupsAll(groupIds);
      collapseCategoriesAll(categoryIds);
      replaceExpansions(); // fold every expanded container back to the overview
    }
  }, [
    allCollapsed,
    groupIds,
    categoryIds,
    serviceIds,
    collapseGroupsAll,
    collapseCategoriesAll,
    replaceExpansions,
  ]);

  // Self-cleaning selection (TPL-1032): a facet edited out of the `.krs` must
  // not linger in the selection, where it would keep a legend row alive for a
  // facet the model no longer has. Intersecting on read rather than syncing on
  // change keeps one source of truth — `result.facets` — instead of two states
  // that can disagree.
  const knownFacets = new Set(result.facets.map((f) => f.id));
  const liveSelectedFacets = selectedFacets.filter((id) => knownFacets.has(id));

  return {
    ...result,
    collapsedCategories,
    toggleCategory,
    groupBy: database ? (databaseFolds.groupBy ?? database.groupBy ?? "none") : groupBy,
    modelGroupBy: groupBy,
    setGroupBy,
    hasDomainAxis: database?.hasDomainAxis === true,
    getExportSvg,
    selectedFacets: liveSelectedFacets,
    toggleFacet,
    toggleGroup,
    folds,
    expandedContainers,
    toggleExpand,
    // Soft scoped-glance guard (#1923 / TPL-1223): many simultaneous
    // expansions push past the "limit what's shown at once" principle, so the
    // UI nudges the viewer to Collapse all — no hard cap.
    expansionOverload: expandedContainers.size >= EXPANSION_OVERLOAD_THRESHOLD,
    groupIds,
    anyCollapsible,
    allCollapsed,
    onCollapseAllToggle,
  };
}
