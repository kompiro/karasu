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
  type FacetOverviewEntry,
  type EntityViewCompileResult,
  type SystemCompileResult,
  type DatabaseView,
} from "@karasu-tools/core";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  isDrawingOf,
  useFoldControls,
  useFolds,
  type DatabaseDrawing,
  type FoldControls,
} from "./useFolds.js";
import { useEntityFoldControls, type EntityFoldControls } from "./useEntityFolds.js";
import { useLastEntityView } from "./useEntityView.js";
import { useEmptyStateLabels } from "../i18n/use-empty-state-labels.js";
import { useAnnotationBadgeLabels } from "../i18n/use-annotation-badge-labels.js";
import { computeViewResultFingerprint } from "./result-fingerprint.js";
import {
  useDebouncedCompile,
  resolveBaseAndDiff,
  type CompileOutcome,
} from "./useDebouncedCompile.js";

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
  categoryOf,
  hasDomainAxis,
}: DatabaseView): DatabaseDrawing => ({
  groupBy,
  foldedGroups,
  groupsOf,
  categoryOf,
  hasDomainAxis,
});

/** The last `database` canvas without errors: its folds, and the picture to export (#4540). */
function useLastDatabase() {
  // By the SVG it goes with: the last one stays on screen while the source has errors.
  const last = useRef<{ svg: string; view: DatabaseView } | null>(null);
  return useMemo(
    () => ({
      remember: (svg: string, view: DatabaseView | undefined): void => {
        last.current = view ? { svg, view } : null;
      },
      /** What `svg` was drawn with; `undefined` when it is not that canvas. */
      drawingOf: (svg: string): DatabaseDrawing | undefined =>
        last.current?.svg === svg ? databaseDrawingOf(last.current.view) : undefined,
      /** With nothing folded. */
      exportOf: (svg: string): string =>
        last.current?.svg === svg ? last.current.view.renderUnfolded() : svg,
    }),
    [],
  );
}

/** Before the first compile. */
const NOTHING_DRAWN: SystemViewState = {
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
};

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
  /** What the reader took to compare with: a path alone also names older content (#4540). */
  comparison: unknown = null,
): SystemViewState &
  FoldControls & {
    recompile: () => void;
    /** Facets selected for the overlay (#2174). Orthogonal to `groupBy`. */
    selectedFacets: readonly string[];
    toggleFacet: (facetId: string) => void;
    /** The picture to export: that of a folded `database` canvas has every table. */
    getExportSvg: () => string;
    /** Those of the entity view, the other drawing of the level (#4541). */
    entityFolds: EntityFoldControls;
  } {
  const emptyStateLabels = useEmptyStateLabels();
  const annotationBadgeLabels = useAnnotationBadgeLabels();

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

  // Structural key for `viewPath` so that a fresh `[]` from `SET_ACTIVE_VIEW`
  // does not restart the in-flight debounce when the previous value was also
  // empty. Without this, switching view tabs while the initial compile is
  // pending keeps resetting the 300ms timer and never renders an SVG. See #1171.
  const viewPathKey = viewPath.join("/");
  const foldState = useFolds({
    // Not the entry path, which a swap of the compared sides changes.
    canvas: [opening, viewPath],
    comparedWith: [comparison, compareEntryPath],
  });
  const { foldsKey, expandKey } = foldState;
  const lastDatabase = useLastDatabase();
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
      ...foldState.compileOptions(),
      // Orthogonal to the Group-by axis on purpose: the overlay paints per
      // element and never touches band geometry, so both are usable at once.
      selectedFacets,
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
            ...foldState.compileOptions(),
            selectedFacets,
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
    const toState = (s: string, drawn = database): SystemViewState => ({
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
      database: drawn,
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
        if (lastEntityView.remember(currentKey, sysBase)) {
          foldState.entityFolds.remember(sysBase.entityView?.folds);
        }
        if (diagnostics.some((d) => d.severity === "error")) return;
        foldState.remember(databaseView);
        lastDatabase.remember(svg, databaseView);
      },
      errorState: (shown) => toState(shown, lastDatabase.drawingOf(shown)),
      okState: () => toState(svg),
      getSvg: (s) => s.svg,
      getDiagnostics: (s) => s.diagnostics,
    };
  };

  const result = useDebouncedCompile<SystemViewState>({
    active: !!entryPath && !!fs,
    currentKey,
    initialState: NOTHING_DRAWN,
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
      comparison,
      emptyStateLabels,
      annotationBadgeLabels,
      foldsKey,
      expandKey,
      // Without this a facet toggle changes the selection and not the diagram.
      // `currentKey` alone is not enough: it is read inside the debounced
      // callback for the stale-SVG lookup, not used as an effect dependency.
      facetsKey,
    ],
  });
  const foldControls = useFoldControls(foldState, result, { viewPath, entryPath, opening });
  const entityFolds = useEntityFoldControls(foldState.entityFolds, {
    view: result.entityView,
    isLive:
      isDrawingOf(result, { entryPath, opening }) && result.svgViewPath.join("/") === viewPathKey,
    isSettled: result.svgFoldsKey === foldsKey,
    exportOf: lastEntityView.exportOf,
  });
  // Self-cleaning selection (TPL-1032): a facet edited out of the `.krs` must
  // not linger in the selection, where it would keep a legend row alive for a
  // facet the model no longer has. Intersecting on read rather than syncing on
  // change keeps one source of truth — `result.facets` — instead of two states
  // that can disagree.
  const knownFacets = new Set(result.facets.map((f) => f.id));
  const liveSelectedFacets = selectedFacets.filter((id) => knownFacets.has(id));

  return {
    ...result,
    ...foldControls,
    getExportSvg: useCallback(() => lastDatabase.exportOf(result.svg), [lastDatabase, result.svg]),
    entityFolds,
    selectedFacets: liveSelectedFacets,
    toggleFacet,
  };
}
