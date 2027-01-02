import { useCallback, useMemo, useState } from "react";
import {
  nodePathRefId,
  type CategoryId,
  type CompileOptions,
  type DatabaseView,
  type Diagnostic,
} from "@karasu-tools/core";
import { groupByAxis, type GroupByMode, type ModelGroupByMode } from "../state/group-by-mode.js";
import { extractCollapsibles } from "../utils/collapsibles.js";
import { useCollapsibleSet } from "./useCollapsibleSet.js";
import { useDatabaseFolds } from "./useDatabaseFolds.js";

/** The groups and categories folded in the system view, as one value (#4479). */
export interface Folds {
  /**
   * False while a change of the folds, or of what the view groups by, is not drawn yet,
   * and while the source has errors: folds changed then would blank the last picture.
   */
  readonly areDrawn: boolean;
  /**
   * Opens what can hold a node that is not drawn: the groups of a table on a `database`
   * canvas (#4540), else every fold, drawn or not.
   */
  readonly unfold: (nodeId: string) => void;
  /**
   * Whether a table is drawn on the `database` canvas on screen or is in a folded group,
   * and then whether the reader folded it or the canvas did as it opened; `undefined` for
   * a node that no group of that canvas holds, and on any other canvas.
   */
  readonly tableState: (
    nodeId: string,
    nodePath: string | null,
  ) => "drawn" | "folded" | "folded-by-reader" | undefined;
  /** What the `database` canvas on screen is grouped by. */
  readonly tableAxis: GroupByMode | undefined;
}

/** What the system view offers to group, fold and open what it draws. */
export interface FoldControls {
  collapsedCategories: ReadonlySet<CategoryId>;
  toggleCategory: (category: CategoryId) => void;
  groupBy: GroupByMode;
  /** The axis of every level but a `database` that has its own (#4540). */
  modelGroupBy: ModelGroupByMode;
  /** Whether this is a `database` canvas whose tables have a domain (#4540). */
  hasDomainAxis: boolean;
  setGroupBy: (mode: GroupByMode) => void;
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
}

/** What the view publishes of a `database` canvas: all but how it opened and the function. */
export type DatabaseDrawing = Pick<
  DatabaseView,
  "groupBy" | "foldedGroups" | "groupsOf" | "categoryOf" | "hasDomainAxis"
>;

/** The drawing on screen, as far as the folds go. */
interface FoldedDrawing {
  svg: string;
  svgViewPath: readonly string[];
  svgFoldsKey: string;
  diagnostics: readonly Diagnostic[];
  database?: DatabaseDrawing;
  compiledEntryPath: string | null;
  compiledOpening: number;
}

/** What is open now, which the drawing may still be behind. */
interface OpenCanvas {
  viewPath: readonly string[];
  entryPath: string | null;
  opening: number;
}

/**
 * Simultaneous in-place expansions past which the UI shows a soft scoped-glance
 * nudge (#1923). Not a hard cap — the user can open more; the hint just points
 * them at Collapse all (TPL-1223).
 */
const EXPANSION_OVERLOAD_THRESHOLD = 4;

/**
 * What is grouped, folded and expanded in the system view: the Group-by axis (#1858),
 * external/infra categories (#1821), groups (#1858 slice B), which fold to a
 * `<Team> (N)` stub, and services expanded in place (#1921). View state that the system
 * view compiles with, because each is a layout transform; the `.krs` is untouched. A
 * `database` canvas has an axis and groups of its own (#4540).
 */
export function useFolds(canvas: Parameters<typeof useDatabaseFolds>[0]) {
  // System-view grouping axis (Issue #1858). "team" recompiles with the core
  // `groupBy` option so the diagram re-lays-out into team bands with boundary
  // frames; "none" is the default kind-tier layout. A view-state option like
  // `collapsedCategories` — the `.krs` is untouched.
  const [groupBy, setModelGroupBy] = useState<ModelGroupByMode>("none");

  const categories = useCollapsibleSet<CategoryId>();
  const groups = useCollapsibleSet<string>();

  // Containers expanded in place (Issue #1921 / #1923). Each shows its domain
  // children inside a boundary frame while siblings stay collapsed; toggled via
  // the on-SVG ⊕/⊖ `data-expand-node` control. Phase 2 lifts the single-expand
  // cap so several can be open at once (true mixed-LOD); the scoped-glance guard
  // is soft — "Collapse all" clears them and a warning fires when many are open
  // (TPL-1223). View state, like the collapse axes — the `.krs` is
  // untouched.
  const expansions = useCollapsibleSet<string>();
  const databaseFolds = useDatabaseFolds(canvas);
  return {
    groupBy,
    setModelGroupBy,
    categories,
    groups,
    expansions,
    databaseFolds,
    /** Changes with any of them but the expansions. */
    foldsKey: `${groupBy}|${groups.key}|${categories.key}|${databaseFolds.key}`,
    expandKey: expansions.key,
    remember: databaseFolds.remember,
    compileOptions: (): Pick<
      CompileOptions,
      "collapsedCategories" | "groupBy" | "collapsedGroups" | "expandedContainers" | "databaseFolds"
    > => ({
      collapsedCategories: categories.set,
      // Off-sentinel gate (#1822 P2b): pass the axis through for any non-"none"
      // value ("team" | "boundary") so a new axis is not silently dropped. The
      // core `groupBy` union is widened in lockstep (TPL-219);
      // `groupByAxis` is the shared conversion with the export surfaces (#2033).
      groupBy: groupByAxis(groupBy),
      collapsedGroups: groupBy !== "none" ? groups.set : undefined,
      // In-place expansion is Phase 1-scoped to the ungrouped system view
      // (#1921); suppressed under any Group-by axis.
      expandedContainers: groupBy !== "none" ? undefined : expansions.set,
      databaseFolds: databaseFolds.options(),
    }),
  };
}

interface FoldsValueArgs {
  areDrawn: boolean;
  database: DatabaseDrawing | undefined;
  tableAxis: GroupByMode | undefined;
  /** The level on screen. */
  level: readonly string[];
  isGroupFolded: (group: string) => boolean;
  isFoldedByReader: (group: string) => boolean;
  setTablesFolded: (groups: readonly string[], isFolded: boolean) => void;
  categories: ReturnType<typeof useCollapsibleSet<CategoryId>>;
  replaceGroups: () => void;
}

/** What hides a node, and how to open it. */
function useFoldsValue({
  areDrawn,
  database,
  tableAxis,
  level,
  isGroupFolded,
  isFoldedByReader,
  setTablesFolded,
  categories,
  replaceGroups,
}: FoldsValueArgs): Folds {
  const { set: collapsedCategories, replace: replaceCategories } = categories;
  return useMemo<Folds>(
    () => ({
      areDrawn,
      tableAxis,
      unfold: (nodeId) => {
        const holders = database?.groupsOf.get(nodeId) ?? [];
        const category = database?.categoryOf.get(nodeId);
        if (holders.length === 0 && category === undefined) {
          replaceGroups();
          replaceCategories();
          return;
        }
        // One open group is enough to show a table that several hold.
        if (holders.length > 0 && holders.every(isGroupFolded))
          setTablesFolded([holders[0]], false);
        // Not a toggle: a document's link asks twice, as a request and as a highlight.
        if (category !== undefined && collapsedCategories.has(category)) {
          replaceCategories([...collapsedCategories].filter((c) => c !== category));
        }
      },
      tableState: (nodeId, nodePath) => {
        const holders = database?.groupsOf.get(nodeId) ?? [];
        const category = database?.categoryOf.get(nodeId);
        if (holders.length === 0 && category === undefined) return undefined;
        if (nodePath !== null && nodePath !== nodePathRefId([...level, nodeId])) return undefined;
        // No canvas opens with a category folded.
        if (category !== undefined && collapsedCategories.has(category)) return "folded-by-reader";
        if (holders.length === 0 || !holders.every(isGroupFolded)) return "drawn";
        return holders.some(isFoldedByReader) ? "folded-by-reader" : "folded";
      },
    }),
    [
      areDrawn,
      replaceGroups,
      database,
      tableAxis,
      setTablesFolded,
      isGroupFolded,
      isFoldedByReader,
      replaceCategories,
      collapsedCategories,
      level,
    ],
  );
}

/** Another file can have the same level, and is compiled apart from the path (TPL-1534). */
const isDrawingOf = (
  { compiledEntryPath, compiledOpening }: FoldedDrawing,
  { entryPath, opening }: Pick<OpenCanvas, "entryPath" | "opening">,
): boolean => compiledEntryPath === entryPath && compiledOpening === opening;

/** The controls over those folds, for the drawing on screen and the level it is of. */
export function useFoldControls(
  {
    groupBy,
    setModelGroupBy,
    categories,
    groups,
    expansions,
    databaseFolds,
    foldsKey,
  }: ReturnType<typeof useFolds>,
  drawing: FoldedDrawing,
  { viewPath, entryPath, opening }: OpenCanvas,
): FoldControls {
  const collapsedCategories = categories.set;
  const collapsedGroups = groups.set;
  const toggleSharedGroup = groups.toggle;
  const expandedContainers = expansions.set;
  const { svgViewPath } = drawing;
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
    () => extractCollapsibles(drawing.svg),
    [drawing.svg],
  );
  // The drawing may still be the level before, whose folds are not this one's.
  const database = svgViewPath.join("/") === viewPath.join("/") ? drawing.database : undefined;
  const {
    isFolded: isTableGroupFolded,
    isFoldedByReader,
    setFolded: setTablesFolded,
    foldAll: foldAllTables,
    setGroupBy: setDatabaseGroupBy,
  } = databaseFolds;
  const tableAxis = database && (databaseFolds.groupBy ?? database.groupBy ?? "none");
  const isOfOpenFile = isDrawingOf(drawing, { entryPath, opening });
  // A press on a `database` picture of another file, level or axis than the open one is void.
  const hasLiveGroups =
    !drawing.database ||
    (database !== undefined && isOfOpenFile && tableAxis === (database.groupBy ?? "none"));
  const isGroupFolded = useCallback(
    (id: string) => (database ? isTableGroupFolded(database, id) : collapsedGroups.has(id)),
    [database, isTableGroupFolded, collapsedGroups],
  );
  const toggleGroup = useCallback(
    (id: string) => {
      if (!hasLiveGroups) return;
      if (database) setTablesFolded([id], !isGroupFolded(id));
      else toggleSharedGroup(id);
    },
    [hasLiveGroups, database, setTablesFolded, isGroupFolded, toggleSharedGroup],
  );
  const setGroupBy = useCallback(
    (mode: GroupByMode) => {
      if (database) {
        if (isOfOpenFile) setDatabaseGroupBy(mode, tableAxis ?? "none");
      } else if (mode !== "domain") setModelGroupBy(mode);
    },
    [database, isOfOpenFile, tableAxis, setDatabaseGroupBy, setModelGroupBy],
  );
  // In-place expansions count as "collapsible" too: Collapse all clears them,
  // giving a one-click return to the scoped-glance overview (#1923). Drillable
  // services count as well (#1955): even an un-grouped view with no frames/bands
  // but expandable services offers the toggle, so its Expand-all direction can
  // open them all at once.
  // None of them is on a `database` canvas: what is open on the levels above stays so (#4540).
  const hasExpanded = !database && expandedContainers.size > 0;
  const anyCollapsible =
    groupIds.length > 0 || categoryIds.length > 0 || hasExpanded || serviceIds.length > 0;
  const allCollapsed =
    anyCollapsible &&
    !hasExpanded &&
    groupIds.every(isGroupFolded) &&
    categoryIds.every((c) => collapsedCategories.has(c));
  const replaceGroups = groups.replace;
  const collapseGroupsAll = useCallback(
    (ids?: readonly string[]) => {
      // With no axis there are no groups to fold, and none of a later axis either.
      if (!database) replaceGroups(ids);
      else if (tableAxis !== "none") foldAllTables(ids !== undefined);
    },
    [database, tableAxis, foldAllTables, replaceGroups],
  );
  const collapseCategoriesAll = categories.replace;
  const replaceExpansions = expansions.replace;
  const folds = useFoldsValue({
    areDrawn:
      isOfOpenFile &&
      drawing.svgFoldsKey === foldsKey &&
      !drawing.diagnostics.some((d) => d.severity === "error"),
    database,
    tableAxis,
    level: svgViewPath,
    isGroupFolded,
    isFoldedByReader,
    setTablesFolded,
    categories,
    replaceGroups,
  });
  const onCollapseAllToggle = useCallback(() => {
    if (!hasLiveGroups) return;
    if (allCollapsed) {
      collapseGroupsAll();
      collapseCategoriesAll();
      if (!database) replaceExpansions(serviceIds); // expand every drillable service in place (#1955)
    } else {
      collapseGroupsAll(groupIds);
      collapseCategoriesAll(categoryIds);
      if (!database) replaceExpansions(); // fold every expanded container back to the overview
    }
  }, [
    hasLiveGroups,
    allCollapsed,
    groupIds,
    categoryIds,
    serviceIds,
    collapseGroupsAll,
    collapseCategoriesAll,
    replaceExpansions,
    database,
  ]);

  return {
    collapsedCategories,
    toggleCategory: categories.toggle,
    groupBy: tableAxis ?? groupBy,
    modelGroupBy: groupBy,
    setGroupBy,
    hasDomainAxis: database?.hasDomainAxis === true,
    toggleGroup,
    folds,
    expandedContainers,
    toggleExpand: expansions.toggle,
    // Soft scoped-glance guard (#1923 / TPL-1223): many simultaneous
    // expansions push past the "limit what's shown at once" principle, so the
    // UI nudges the viewer to Collapse all — no hard cap.
    expansionOverload: !database && expandedContainers.size >= EXPANSION_OVERLOAD_THRESHOLD,
    groupIds,
    anyCollapsible,
    allCollapsed,
    onCollapseAllToggle,
  };
}
