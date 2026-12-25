export interface ProbeAnswer {
  bytes: number;
  utf16: number;
  chars: number;
  /** Whether the loaded module carries the padding of the host check. */
  padded: boolean;
}

/** Sends `input` through the wasm module and back. Throws where wasm cannot load. */
export function probe(input: string): ProbeAnswer;

/** The character tests per code point and the keyword table: what the comparison reads. */
export function charClasses(source: string): unknown;

/** The `.krs` tokens, without and with comments. */
export function krsTokens(source: string): unknown;

/** The functions of `packages/core/src/parser/link-url.ts`, which decide which links are safe. */
export interface LinkUrls {
  isSafeLinkUrl(url: string): boolean;
  /** The scheme with its colon, or `null` for a text that is no absolute URL. */
  parseUrlScheme(url: string): string | null;
}

/**
 * `Parser.parse`: a `ParseResult<KrsFile>`. Throws a `RangeError` where
 * declarations stand inside each other too deep.
 */
export function parseKrs(source: string, filePath: string | undefined, linkUrls: LinkUrls): unknown;

/** The `.krs.style` tokens, with the comments and blank lines before each. */
export function styleTokens(source: string): unknown;

/** `StyleParser.parse`: a `ParseResult<StyleSheet>`. */
export function parseStyle(
  source: string,
  sheetId: string | undefined,
  filePath: string | undefined,
): unknown;

/** What `computeCrossingMarks` reads of a `LayoutEdge`. */
export interface CrossingEdge {
  fromPoint: { x: number; y: number };
  toPoint: { x: number; y: number };
  waypoints?: { x: number; y: number }[];
  cyclic?: boolean;
  ghost?: boolean;
  band?: boolean;
  trunkId?: string;
  outTrunkId?: string;
  trunkJoin?: number;
}

/** `computeCrossingMarks`: the `CrossingMarks` of the edges. */
export function computeCrossingMarks(edges: readonly CrossingEdge[]): unknown;

/**
 * `resolveLabelPlacements`, called with the same arguments. `deferred` lists the
 * indexes of the labels the TypeScript version marks as such on its input.
 */
export function resolveLabelPlacements(
  labels: unknown,
  nodeRects: unknown,
  edgeLines?: unknown,
  frames?: unknown,
  options?: unknown,
): { moved: Map<number, { x: number; y: number }>; deferred: number[] };

/** The options of `runRoutingChain`, with data where the TypeScript version takes functions. */
export interface RoutingOptions {
  expandedFrames?: ReadonlyMap<string, object>;
  /** Whether the canvas has a stack of group bands. */
  grouped: boolean;
  /**
   * The ports of the cards that have any, by their key in `nodes`. A `frame` is
   * "bbox", `{ shape }` for a built-in shape's, or the frame itself.
   */
  ports?: ReadonlyMap<string, { frame: unknown; keepOuts: readonly object[] }>;
  enclosure?: object;
  band: {
    frames: readonly object[];
    outer?: object;
    titles: readonly object[];
    inner: readonly object[];
    beside: readonly object[];
  };
}

/**
 * `runRoutingChain`. It answers what the TypeScript version changes in place:
 * the routes of the edges, the places of the cards, and the frames around and
 * beside the ghost band. `labels` are the boxes `opts.band.labels` answers.
 */
export function runRoutingChain(
  nodes: ReadonlyMap<string, object>,
  edges: readonly object[],
  groupFrames: readonly object[],
  options: RoutingOptions,
  labels?: readonly object[],
): {
  edges: unknown[];
  nodes: Map<string, { x: number; y: number }>;
  outer?: object;
  beside: object[];
};

/** Where an icon has a place for a text, in the coordinates of its view box. */
export interface IconTextSlot {
  x: number;
  y: number;
  /** `middle` where there is none. */
  textAnchor?: string;
}

/** An icon as `parseSvgIcon()` of core reads it from a file: its `SvgIconDef`. */
export interface IconDef {
  name: string;
  /** 24 where there is none, and so for the height. */
  viewBoxWidth?: number;
  viewBoxHeight?: number;
  /** The markup in the `<svg>`, without the texts that mark the slots. */
  body: string;
  labelSlot?: IconTextSlot;
  descriptionSlot?: IconTextSlot;
  /** Whether `{{color}}` and the like in the markup stand for the colours of the style. */
  builtIn?: boolean;
  pictogramBody?: string;
}

/**
 * Makes the icons of the host known to `render`, `renderView`, `renderDeploy` and
 * `renderOrgView`, in place of those given before. One with the name of a built-in icon
 * or shape is drawn instead of it, as after `registerIcon()` of core.
 */
export function setIcons(icons: Iterable<IconDef>): void;

/**
 * The arguments of `render()`. An edge the slice holds in several places has to be one
 * object, as in the slices of core.
 */
export type RenderArguments = [
  viewSlice: object,
  styles: object,
  serviceIdsWithDeploy?: ReadonlySet<string>,
  ownerIndex?: ReadonlyMap<string, string>,
  displayMode?: string,
  childLevelLinks?: ReadonlyMap<string, string>,
  options?: object,
];

/**
 * `render()`: the SVG of a view. What it cannot show goes to `options.diagnosticSink`.
 * An icon the host registered with core has to be given to {@link setIcons} too.
 */
export function render(...args: RenderArguments): string;

/**
 * {@link render} with all it finds out: the `LayoutResult` it draws, and the
 * diagnostics, which it does not give to the sink.
 */
export function renderView(...args: RenderArguments): {
  placement: unknown;
  svg: string;
  diagnostics: unknown[];
};

/**
 * `renderDeploy()`: the SVG of a deploy view. It has nothing to give to
 * `options.diagnosticSink`.
 */
export function renderDeploy(
  slice: object,
  styles: object,
  displayMode?: string,
  options?: object,
): string;

/** `renderMatrixAsSvg()`: the SVG of a matrix that `extractCrudMatrix()` of core gives. */
export function renderMatrixAsSvg(
  matrix: object,
  options?: { showTotals?: boolean; cellHeight?: number },
): string;

/**
 * `renderOrgView()`: the SVG of an organization, or of one team of it. The keys of
 * `slice.teamPaths` and `options.teamDiffState` are the team objects of the slice.
 */
export function renderOrgView(
  slice: object,
  styles: object,
  displayMode?: string,
  childLevelLinks?: ReadonlyMap<string, string>,
  options?: object,
): string;

/**
 * `renderOrgTreeView()`: the SVG of the teams as trees. `expandedTeamIds` has the
 * `teamKey` of a team, or an id for every team of that id.
 */
export function renderOrgTreeView(
  organizations: readonly object[],
  expandedTeamIds: ReadonlySet<string>,
  options?: object,
): string;

/** `renderTeamDependencyGraph()`: the SVG of the dependencies between the teams. */
export function renderTeamDependencyGraph(report: object, options?: object): string;

/**
 * What `createViewExtractor()` answers for each page of a `KrsFile`, and the ids of its
 * edges: for the comparison alone. Nodes, edges, storages and source ranges are places in
 * `tables`; the places after those of the file are in `madeNodes` and in `madeEdges` of the page.
 */
export function systemPages(
  file: object,
  pages: readonly { path: string[]; expanded?: string[] }[],
): {
  pages: {
    slice: Record<string, unknown>;
    madeEdges: Record<string, unknown>[];
    diagnostics: { loc?: number }[];
    ids: (string | null)[];
  }[];
  resourceLabels: [string, string][];
  resourceTags: [string, string][];
  /** With all fields the Rust knows. `original` is the node a copy was made of. */
  madeNodes: Record<string, unknown>[];
  tables: Record<
    | "nodes"
    | "edges"
    | "storages"
    | "boundaries"
    | "locs"
    | "deploys"
    | "units"
    | "organizations"
    | "orgNodes",
    object[]
  >;
};

/** What {@link systemPages} says of its tables goes for these, too: for the comparison alone. */
type PagesOf<Page> = { pages: Page[]; tables: ReturnType<typeof systemPages>["tables"] };

/** What `extractEntityView()` answers for each path. */
export function entityPages(
  file: object,
  pages: readonly string[][],
): PagesOf<{ slice: Record<string, unknown>; madeEdges: Record<string, unknown>[] }> & {
  madeNodes: Record<string, unknown>[];
};

/** What `extractOrgView()` answers for each path. */
export function orgPages(
  file: object,
  pages: readonly string[][],
): PagesOf<Record<string, unknown>>;

/** What `extractModelDeployView()` answers for each id, and without one for `null`. */
export function deployPages(
  file: object,
  pages: readonly (string | null)[],
): PagesOf<Record<string, unknown>>;

/**
 * What `extractCrudMatrix()` answers for each of `matrixOptions`, and
 * `extractTeamDependencies()`: for the comparison alone. A map is a list of its entries,
 * and a set one of its items.
 */
export function modelTables(
  file: object,
  matrixOptions: readonly object[],
): { matrices: Record<string, unknown>[]; teams: Record<string, unknown> };

/**
 * The styles of the system, the deploy and the org view of a model, and those of the edges
 * of each page: for the comparison alone. A map is a list of its entries.
 */
export function resolvedStyles(
  file: object,
  sheets: readonly object[],
  options: object,
  unitsOf: (file: object) => object[],
  pages: readonly string[][],
): {
  system: Record<string, unknown>;
  deploy: Record<string, unknown>;
  org: Record<string, unknown>;
  edges: [string, Record<string, unknown>][];
  pages: [string, Record<string, unknown>][][];
  diagnostics: { loc?: number }[];
  tables: Record<string, object[]>;
};

/**
 * What of a `CompileResult` is worked out of the model, for the view that was asked for.
 * A node, a range or a storage in it is the object of the file.
 */
export interface CompiledModel {
  svg: string;
  /** Those of this step alone. */
  diagnostics: object[];
  /** The `Warning`s about the styles, which follow those about the model. */
  styleWarnings: object[];
  /** `ResolvedStyles`: of the organization view alone, as the two below. */
  styles?: object;
  anchorIds?: { system: string[]; org: string[] };
  systemAnchorPaths?: Map<string, string[]>;
  /** Of the system and the deploy view. */
  nodeMetadata?: Map<string, object>;
  deployBlocks?: { id: string; label: string }[];
  /** What follows is of the system view alone. */
  nodeMetadataByPath?: Map<string, object>;
  hasDeployDiagram?: boolean;
  hasOrgDiagram?: boolean;
  hasBoundaries?: boolean;
  facets?: { id: string; label?: string }[];
  facetOverview?: object[];
  /** `PhysicalTargetIndex`. */
  physicalTargets?: object;
  systems?: object[];
}

/**
 * `compile()` from the `KrsFile` on, with the options it takes. `sheets` are those of the
 * author, parsed. As in the core, the edges of the page get their `canonicalId`.
 */
export function compile(
  krsFile: object,
  sheets: readonly object[],
  options?: object,
): CompiledModel;

/** What a function that draws all levels of a model into one SVG takes, by its name. */
export interface BundleOptions {
  bundle:
    | "buildDrillDownSvg"
    | "buildDrillDownSvgOrg"
    | "buildAllViewsSvg"
    | "buildAllLayersSvg"
    | "buildAllLayersSvgOrg"
    | "renderEntityView";
  displayMode?: string;
  emptyStateLabels?: object;
  theme?: string;
  annotationBadgeLabels?: object;
  groupBy?: string;
  selectedFacets?: readonly string[];
  /** The text of one more sheet, which comes after the parsed ones. */
  styleSource?: string;
  /** Of `renderEntityView` alone. */
  viewPath?: readonly string[];
}

/**
 * What the function named by `options.bundle` returns. `sheets` are the parsed ones of the
 * author, which `buildAllViewsSvg` alone takes.
 */
export function bundle(
  krsFile: object,
  sheets: readonly object[],
  options: BundleOptions,
): {
  svg: string;
  diagnostics: object[];
  /** Of `renderEntityView` alone. */
  hasContent?: boolean;
  /**
   * Of `buildAllViewsSvg` alone: the `Warning`s about the styles. They follow those about
   * the model in the `warnings` of the function.
   */
  styleWarnings?: object[];
};

/** `NodeDiffMeta` and `EdgeDiffMeta` of the core. */
export interface DiffMeta {
  state: "unchanged" | "added" | "removed" | "changed";
  changes?: object;
}

/** What a view of two compared models answers. */
export interface ViewDiff {
  svg: string;
  /** Those of this step alone. */
  diagnostics: object[];
  nodeDiff: Map<string, DiffMeta>;
  /** Of the system view alone. */
  nodeDiffByPath?: Map<string, DiffMeta>;
  edgeDiff: Map<string, DiffMeta>;
}

/** What the functions of `compile-diff.ts` take beside the files. */
export interface DiffOptions {
  /** `system` where there is none. */
  diagramType?: "system" | "deploy" | "org";
  displayMode?: string;
  emptyStateLabels?: object;
  theme?: string;
  annotationBadgeLabels?: object;
  /** Of the system and the organization view. */
  viewPath?: readonly string[];
  /** Of the deploy view. */
  selectedDeployId?: string;
  /** Of the system and the deploy view. */
  nodeControls?: boolean;
  /** What follows is of the system view alone. */
  groupBy?: string;
  selectedFacets?: readonly string[];
  collapsedGroups?: ReadonlySet<string>;
  collapsedCategories?: ReadonlySet<string>;
  expandedContainers?: ReadonlySet<string>;
  interactive?: boolean;
}

/**
 * Two models compared, from their `KrsFile`s on. `sheets` are the parsed ones of the author:
 * those of the earlier side, then those of the later one. The `warnings` of the core are
 * those of the check of the model, which stays with the caller.
 */
export function diff(
  before: object,
  after: object,
  sheets: readonly object[],
  options?: DiffOptions,
): ViewDiff;
/** Each view that either side has something for, in one SVG. */
export function diff(
  before: object,
  after: object,
  sheets: readonly object[],
  options: Omit<DiffOptions, "diagramType"> & { diagramType: "all" },
): {
  svg: string;
  diagnostics: object[];
  views: { system?: ViewDiff; deploy?: ViewDiff; org?: ViewDiff };
};
