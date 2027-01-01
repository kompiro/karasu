import { createContext, useContext, type ReactNode } from "react";
import type { NodeDetailsRequest } from "../hooks/useNodeDetailsRequest.js";
import type {
  Diagnostic,
  CategoryId,
  EdgeDirection,
  NodeMetadata,
  Warning,
  DeployBlockInfo,
  NodeDiffMeta,
  SystemNode,
  PhysicalTargetIndex,
  FacetOverviewEntry,
  EntityViewCompileResult,
} from "@karasu-tools/core";
import type { ActiveView, HighlightAttribute } from "./app-reducer.js";
import type { SharePayload } from "../utils/inline-share.js";
import type { Folds } from "../hooks/useFolds.js";

/**
 * System-view grouping axis. `"team"` groups by owning team (#1858, P2a);
 * `"boundary"` groups by declared `boundary` block (#1822, P2b); `"domain"`,
 * on a `database` canvas only, by the domain of each table's entity (#4540).
 */
export type GroupByMode = "none" | "team" | "boundary" | "domain";

/** The modes that hold for every level, and so for an export of them all. */
export type ModelGroupByMode = Exclude<GroupByMode, "domain">;

/**
 * The core grouping axis for a Group-by view-state value: `"none"` means no
 * axis, any other mode passes through unchanged. The single conversion point
 * for every surface that forwards the selector's value into core (`compile`
 * options, the export builders via `useViewSvg`), so a new
 * axis added to {@link GroupByMode} flows through without editing call sites —
 * a per-site hardcode (`=== "team" ? "team" : undefined`) silently dropped the
 * boundary axis from the export surfaces (#2033, TPL-219).
 */
export function groupByAxis(
  groupBy: ModelGroupByMode,
): Exclude<ModelGroupByMode, "none"> | undefined {
  return groupBy === "none" ? undefined : groupBy;
}

interface SystemViewData {
  svg: string;
  /** The level `svg` draws; see `SystemViewBundle` (#3083). */
  svgViewPath?: readonly string[] | null;
  diagnostics: Diagnostic[];
  viewPath: string[];
  breadcrumbItems: { id: string; label: string }[];
  warnings: Warning[];
  /** The entry these findings were compiled from; `null` before the first compile (#3179). */
  settledEntryPath: string | null;
  onBreadcrumbNavigate: (path: string[]) => void;
  /** Called when user clicks the deploy button on a service node */
  onDeployButtonClick?: (serviceId: string) => void;
  /** Called when user clicks the team label on a service/domain node */
  onTeamButtonClick?: (teamId: string, teamPath?: readonly string[]) => void;
  /** Called when user clicks a ghost card, with its `data-source-node-path` (#4366) */
  onGhostClick?: (sourceNodePath: string) => void;
  /** Called when user clicks a category control to collapse/expand it (#1821). */
  onCategoryToggle?: (category: CategoryId) => void;
  /** Called when the user clicks a group ⊖/⊕ control to collapse/expand a team (#1858). */
  onGroupToggle?: (groupId: string) => void;
  /** The folds of the system view, which a document can ask to open (#4479). */
  folds?: Folds;
  /** Called when the user clicks a ⊕/⊖ in-place expansion control on a service (#1921). */
  onExpandToggle?: (serviceId: string) => void;
  /** Current system-view grouping axis (#1858). */
  groupBy?: GroupByMode;
  /** Called when the user changes the Group-by selector (#1858). */
  onGroupByChange?: (mode: GroupByMode) => void;
  /** Facets selected for the overlay (#2174). Orthogonal to `groupBy` — both apply at once. */
  selectedFacets?: readonly string[];
  /** Called when the user toggles a facet in the Facets selector (#2174). */
  onFacetToggle?: (facetId: string) => void;
  /** Every facet the model knows — the selector's options. Empty hides the control. */
  facets?: { id: string; label?: string }[];
  /**
   * Derived "which elements belong to facet X" (#2177). Same list, same order
   * as `facets` — the overview is a second *view* of one derivation, not a
   * second source (TPL-1032).
   */
  facetOverview?: FacetOverviewEntry[];
  /** Whether the team axis has data — gates the "team" option (#1822 P2b). */
  hasTeamAxis?: boolean;
  /** Whether the boundary axis has data — gates the "boundary" option (#1822 P2b). */
  hasBoundaryAxis?: boolean;
  /** Whether the canvas is a `database` whose tables have a domain (#4540). */
  hasDomainAxis?: boolean;
  /** The picture to export, when it is not the one on screen (#4540). */
  getExportSvg?: () => string;
  /** Whether anything (a team frame or external/infra band) is collapsible (#1872). */
  anyCollapsible?: boolean;
  /** True when every team frame AND external/infra category is collapsed (#1872). */
  allCollapsed?: boolean;
  expansionOverload?: boolean;
  /** Collapse everything (frames + categories) if anything is open, else expand all (#1872). */
  onCollapseAllToggle?: () => void;
  highlightedNodeId?: string | null;
  highlightAttribute?: HighlightAttribute;
  /** The model path of the highlighted node; tells two cards of one id apart (#2935). */
  highlightedNodePath?: string | null;
  onClearHighlight?: () => void;
  /**
   * Per-node diff metadata when diff mode is active. Undefined outside
   * diff mode. Used by the detail panel to surface annotation diffs
   * (Issue #738 / design doc D-2).
   */
  nodeDiff?: Map<string, NodeDiffMeta>;
  /** The same keyed by each card's `data-node-path` (#3126). */
  nodeDiffByPath?: Map<string, NodeDiffMeta>;
  /** Resolved system AST — used by the CRUD matrix view. */
  systems: SystemNode[];
  /** Model-wide `<Parent>.<Child>` targets — the CRUD matrix's columns (#3794). */
  physicalTargets?: PhysicalTargetIndex;
}

interface DeployViewData {
  svg: string;
  diagnostics: Diagnostic[];
  warnings: Warning[];
  /** The entry these findings were compiled from; `null` before the first compile (#3179). */
  settledEntryPath: string | null;
  highlightedNodeId?: string | null;
  highlightAttribute?: HighlightAttribute;
  onClearHighlight?: () => void;
  /** The realized node's id and path, each null when the container names none (#2818, #2935). */
  onContainerClick?: (realizedNodeId: string | null, realizedNodePath: string | null) => void;
}

interface OrgViewData {
  svg: string;
  diagnostics: Diagnostic[];
  viewPath: string[];
  breadcrumbItems: { id: string; label: string }[];
  warnings: Warning[];
  /** The entry these findings were compiled from; `null` before the first compile (#3179). */
  settledEntryPath: string | null;
  onBreadcrumbNavigate: (path: string[]) => void;
  highlightedNodeId?: string | null;
  highlightAttribute?: HighlightAttribute;
  /** The card's `data-node-path`; tells two org cards of one id apart (#4237). */
  highlightedNodePath?: string | null;
  onClearHighlight?: () => void;
  /** Called when user clicks an owned service link on a team node to cross-navigate to system view */
  onOwnedServiceClick?: (serviceId: string) => void;
}

export interface PreviewContextValue {
  activeView: ActiveView;
  hasDeployDiagram: boolean;
  onActiveViewChange: (view: ActiveView) => void;

  systemView: SystemViewData;
  deployView: DeployViewData;
  orgView: OrgViewData;

  nodeMetadata: Map<string, NodeMetadata>;
  /** Metadata keyed by a card's `data-node-path` (#2917). */
  nodeMetadataByPath: Map<string, NodeMetadata>;
  /** A node whose detail panel the keyboard asked for (#3083). */
  detailsRequest?: NodeDetailsRequest | null;

  deployBlocks?: DeployBlockInfo[];
  selectedDeployBlockId?: string | null;
  onDeployBlockChange?: (id: string) => void;

  onExportSvg: (svg: string, filename: string) => void;
  /**
   * Whether the active file has shareable source — drives the Share button's
   * enabled state. Kept as a boolean (not the source string) so it only flips
   * when crossing empty↔non-empty, never on every keystroke.
   */
  hasKrsSource?: boolean;
  /**
   * Flatten the current project into a self-contained share payload (a single
   * `.krs` + merged `.krs.style`) for an inline share URL (karasu-nest). Async
   * because multi-file projects are resolved from the filesystem. Stable
   * identity, so threading it through the preview memo doesn't re-render the
   * preview on every keystroke.
   */
  getShareBundle?: () => Promise<SharePayload>;
  /**
   * Export the current project as a draw.io (mxGraph XML) file. Absent when
   * the active shell has no project available (e.g. editor-only modes).
   */
  onExportDrawio?: (filename: string) => Promise<void>;

  isAllLayersOpen: boolean;
  onAllLayersToggle: () => void;
  /** SVG with all system levels stacked vertically (Show All Layers on system tab) */
  allLayersSvg?: string;
  /** SVG with all org levels stacked vertically (Show All Layers on org tab) */
  orgAllLayersSvg?: string;
  /** SVG with CSS :target navigation for system drill-down export */
  /** Built on demand (#2758): the bundles are not kept in state. */
  getDrillDownSvg?: () => string | undefined;
  /** SVG with CSS :target navigation for org drill-down export */
  getOrgDrillDownSvg?: () => string | undefined;
  /** Bundled SVG with all views (system/deploy/org) and CSS-only tab navigation */
  getAllViewsSvg?: () => string | undefined;
  /** Settled content exists and parses, so an export bundle can be built on demand. */
  exportBundlesAvailable: boolean;

  previewFocused: boolean;
  onPreviewFocusToggle: () => void;
  /** "Jump to editor" in the detail panel and Cmd/Ctrl+click on a node (ADR-177). */
  onJumpToEditor?: (nodeId: string, nodePath?: string | null) => void;

  isOrgTreeViewOpen: boolean;
  onOrgTreeViewToggle: () => void;
  /** Rendered SVG for the current Org Tree expand state */
  orgTreeSvg?: string;
  /** Called when a team node is clicked in the tree view */
  onTeamToggle?: (teamId: string) => void;
  /** Fully-expanded org tree SVG for export */
  orgTreeExportSvg?: string;

  /** Org tab third mode (#2636): the derived team-dependency graph. */
  isTeamDependenciesOpen: boolean;
  onTeamDependenciesToggle: () => void;
  /** Rendered SVG for the derived team dependencies. */
  teamDependencySvg?: string;
  /** Whether the model declares an organization at all (gates the toggle). */
  hasTeamDependencyView: boolean;

  /** Entity sub-mode: show the drilled domain's entity view (mirrors Org Tree View). */
  isEntityViewOpen: boolean;
  onEntityViewToggle: () => void;
  /**
   * The entity view that goes with the system view's drawing, so of the level
   * before while the next one compiles. The list under the diagram shows its
   * diagnostics in place of the system view's (#2800).
   */
  entityView?: EntityViewCompileResult;
  /** Whether the level on the view path has an entity view (gates the toggle and the link). */
  hasEntityView: boolean;

  /**
   * Path of the `.krs.style` file the GUI append writer should target,
   * resolved from the active project (typically the last `@import` in the
   * current `.krs`). `undefined` keeps the right-click → Direction menu
   * disabled with a hint.
   */
  styleTargetPath?: string;
  /**
   * Apply a GUI-driven edge `direction` override by appending an
   * `edge#<canonicalId> { direction: <value>; }` rule to the active
   * `.krs.style` file. `undefined` when the host shell does not support
   * GUI style writes.
   */
  onPickEdgeDirection?: (canonicalId: string, direction: EdgeDirection) => void;
  /** The host cannot write files: the edge context menu does not open (#3311). */
  readOnly?: boolean;

  /**
   * The document open in the editor, and the directory other files are shown
   * relative to (the project root, or the entry's directory without a
   * project). The diagnostics panel compares a finding's
   * `loc.file` against the first to tell the open document's positions from an
   * imported file's, and shortens the latter against the second (#2715). Required
   * so a provider that stops passing them fails to compile instead of silently
   * showing every position as a full path. `null` when there is none.
   */
  currentFilePath: string | null;
  displayRoot: string | null;
}

const PreviewContext = createContext<PreviewContextValue | null>(null);

/**
 * Provides the view state + handlers consumed by `PreviewColumn` and its
 * children. AppShell is the sole producer — mode apps don't need to touch it.
 */
export function PreviewProvider({
  value,
  children,
}: {
  value: PreviewContextValue;
  children: ReactNode;
}) {
  return <PreviewContext.Provider value={value}>{children}</PreviewContext.Provider>;
}

/** The directory that files are shown relative to; `null` shows full paths. */
export function useDisplayRoot(): string | null {
  return useContext(PreviewContext)?.displayRoot ?? null;
}

export function usePreview(): PreviewContextValue {
  const ctx = useContext(PreviewContext);
  if (!ctx) {
    throw new Error("usePreview must be used within a PreviewProvider");
  }
  return ctx;
}
