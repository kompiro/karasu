// What the units of the model are asked (#4257):
// the calls of `compile()` and of the bundles as plain values, and the pages, tables
// and styles of their models as values that can be compared.
import { copy, isObject, restoreShared, SAME, type Json } from "./render-call.ts";

/** The modules of core the units call, by the name they use. */
export const MODEL_MODULES = {
  view: "view/view-extract.ts",
  slice: "view/view-slice.ts",
  entity: "view/entity-relations.ts",
  deploy: "view/deploy-view-extract.ts",
  org: "view/org-view-extract.ts",
  matrix: "view/crud-matrix-extract.ts",
  teams: "view/team-dependency-extract.ts",
  unassigned: "view/unassigned-system.ts",
  ids: "resolver/canonical-id.ts",
  styles: "resolver/style-resolver.ts",
  warnings: "resolver/model-warnings.ts",
  builtin: "builtins/default-style.ts",
  modes: "builtins/display-mode-sheets.ts",
  bundles: "renderer/drill-down-svg.ts",
  layers: "renderer/all-layers-svg.ts",
  diffs: "compile/compile-diff.ts",
} as const;
export type ModelModules = Record<
  keyof typeof MODEL_MODULES,
  Record<string, (...args: any[]) => any>
>;

/** The nodes, edges and client storages of a file, which core tells apart by the object. */
const LISTS = [
  ...["systems", "services", "clients", "domains", "databases", "queues", "storages"],
  ...["deploys", "organizations"],
];

/**
 * Calls `visit` with each object of the model that has an identity, once, in this
 * order: the lists of `LISTS` in turn; in each, a node, then its edges, then its
 * storages, then its children (`children`, or `nodes` of a deploy block and `teams` of
 * an organization), each with all below it before the next.
 * @public The port's side needs the same.
 */
export function eachOfModel(file: Json, visit: (item: object, again: boolean) => void): void {
  const seen = new Set<object>();
  const one = (item: object): boolean => {
    const again = seen.has(item);
    visit(item, again);
    seen.add(item);
    return !again;
  };
  const node = (item: Json): void => {
    if (!one(item)) return;
    for (const edge of (item.edges ?? []) as object[]) one(edge);
    const { resources = [] } = (item.properties ?? {}) as {
      resources?: object[];
    };
    for (const storage of resources) one(storage);
    for (const child of (item.children ?? item.nodes ?? item.teams ?? []) as Json[]) node(child);
  };
  for (const list of LISTS) for (const item of (file[list] ?? []) as Json[]) node(item);
}

/** `file` as the recording keeps it, with what stands in it more than once numbered. */
function ownFile(file: Json): unknown {
  const same = new Map<unknown, number>();
  // Copies of one declaration are known by the source range they share.
  const ranges = new Set<unknown>();
  const number = (item: unknown) => void (same.has(item) || same.set(item, same.size));
  eachOfModel(file, (item, again) => {
    if (again) return number(item);
    const { loc } = item as Json;
    if (loc !== undefined && ranges.has(loc)) number(loc);
    ranges.add(loc);
  });
  return copy(file, same);
}

const without = (value: Json, ...names: string[]): Json =>
  Object.fromEntries(Object.entries(value).filter(([name]) => !names.includes(name)));
/** The settings a page can be asked for, without what the port is not handed. */
const ownSettings = (options: Json): Json => without(options, "styleSource");

/** `_compileFromPreparedInput()`: the first sheet is the built-in one, which the port has. */
export function captureCompile(args: unknown[]): { args: unknown[] } {
  const [{ krsFile, sheets }, options] = args as [{ krsFile: Json; sheets: unknown[] }, Json];
  return { args: [ownFile(krsFile), sheets.slice(1), ownSettings(options)] };
}

/** A function that draws all levels of a model into one SVG. */
export const captureBundle =
  (bundle: string, viewPath = false) =>
  (args: unknown[]): { args: unknown[] } => {
    const [krsFile, ...rest] = args as [Json, ...unknown[]];
    const path = viewPath ? rest.shift() : undefined;
    const [styleSource, displayMode, emptyStateLabels, theme] = rest;
    const [annotationBadgeLabels, groupBy, selectedFacets, sheets = []] = rest.slice(4);
    const settings = {
      displayMode,
      emptyStateLabels,
      theme,
      annotationBadgeLabels,
    };
    const options = {
      ...settings,
      groupBy,
      selectedFacets,
      styleSource,
      viewPath: path,
    };
    return { args: [ownFile(krsFile), sheets, { bundle, ...options }] };
  };

interface Resolved {
  krsFile: Json;
  styleSheets: unknown[];
}
/** The function that compares two models, by the `diagramType` the unit is given. */
export const DIFFS = {
  system: "compileSystemDiff",
  deploy: "compileDeployDiff",
  org: "compileOrgDiff",
  all: "buildAllViewsSvgDiffProject",
} as const;

/** A function of `DIFFS`: the sheets of both sides in one list, as the drawing takes them. */
export function captureDiff(args: unknown[]): { args: unknown[] } {
  const [diagramType, before, after, options] = args as [string, Resolved, Resolved, Json];
  const settings = without(options, "fs", "beforeEntryPath", "afterEntryPath");
  const sheets = [...before.styleSheets, ...after.styleSheets];
  return {
    args: [ownFile(after.krsFile), sheets, { ...settings, diagramType }, ownFile(before.krsFile)],
  };
}

/** What a function of `DIFFS` answers, without the warnings about the model itself. */
export function diffed(
  [after, sheets, { diagramType, ...options }, before]: [Json, unknown[], Json, Json],
  core: ModelModules,
): unknown {
  const sides = {
    before: { krsFile: before, styleSheets: sheets, diagnostics: [] },
    after: { krsFile: after, styleSheets: [], diagnostics: [] },
  };
  // Each view reads the files again: the ids one writes onto the edges are not there for the next.
  const fs = { resolve: (side: keyof typeof sides) => structuredClone(sides[side]) };
  const entry = core.diffs[DIFFS[diagramType as keyof typeof DIFFS]]!;
  type Answer = Json & { views?: Record<string, Json> };
  const answer = entry({ ...options, fs, beforeEntryPath: "before", afterEntryPath: "after" });
  const own = (view: Json) => without(view, "diagramType", "warnings");
  const { views, ...result } = own(answer) as Answer;
  if (views === undefined) return result;
  // The bundle hands on the diagnostics of the files only.
  return {
    ...result,
    views: Object.fromEntries(Object.entries(views).map(([name, view]) => [name, own(view)])),
  };
}

/** The arguments with what was one object being one again. */
export const restoreModel = ([file, ...rest]: unknown[]): unknown[] => [
  restoreShared(file),
  ...rest,
];
/** {@link restoreModel} for two models. @public The port's side needs the same. */
export const restoreModels = ([after, sheets, options, before]: unknown[]): unknown[] => [
  ...[restoreShared(after), sheets, options],
  restoreShared(before),
];

/**
 * `value` with each object of the model replaced by its number in `eachOfModel`, as
 * `{ of: n }`. A node or an edge made by the extraction stays as it is, and what it
 * has of the model is a number again.
 */
function named(
  value: unknown,
  numbers: ReadonlyMap<object, number>,
  shared: ReadonlyMap<object, number>,
): unknown {
  if (!isObject(value) || value instanceof Set) return value;
  const number = numbers.get(value);
  if (number !== undefined) return { of: number };
  if (Array.isArray(value)) return value.map((v) => named(v, numbers, shared));
  if (value instanceof Map) {
    return new Map(
      [...value].map(([k, v]) => [named(k, numbers, shared), named(v, numbers, shared)]),
    );
  }
  const own = Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, named(v, numbers, shared)]),
  );
  const place = shared.get(value);
  return place === undefined ? own : { ...own, [SAME]: place };
}

function namesOf(file: Json): (value: unknown) => unknown {
  const numbers = new Map<object, number>();
  eachOfModel(file, (item, again) => {
    if (!again) numbers.set(item, numbers.size);
  });
  return (value) => named(value, numbers, sharedEdges(value, numbers));
}

/** The fields of an object in the order of their names. */
const byName = (value: Json) => Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));

/**
 * A number for each edge the extraction made that stands in `value` more than once: ids
 * are written onto the edges, so it matters that it is one edge and no copy.
 */
function sharedEdges(value: unknown, ofModel: ReadonlyMap<object, number>): Map<object, number> {
  const seen = new Set<object>();
  const shared = new Map<object, number>();
  const walk = (v: unknown): void => {
    if (!isObject(v) || v instanceof Set || ofModel.has(v)) return;
    if (v instanceof Map || Array.isArray(v)) return v.forEach(walk);
    if (typeof v.from === "string" && typeof v.to === "string") {
      if (seen.has(v) && !shared.has(v)) shared.set(v, shared.size);
      seen.add(v);
      return;
    }
    for (const [, inner] of byName(v)) walk(inner);
  };
  walk(value);
  return shared;
}

/** A path that names nothing, below one that does: the views have a rule for it. */
const NOWHERE = "Nowhere";

/** Every path a page can be asked for, a container of nothing too. */
function pathsOf(roots: readonly Json[]): string[][] {
  const paths: string[][] = [];
  const walk = (node: Json, parent: string[]): void => {
    const path = [...parent, node.id as string];
    paths.push(path);
    // A usecase and what stands beside it has no level of its own below.
    for (const child of (node.children ?? []) as Json[]) walk(child, path);
  };
  for (const root of roots) walk(root, []);
  // An address may leave out the system, or everything but the first and the last node.
  const short = paths.flatMap((path) => [
    ...(path.length > 1 ? [path.slice(1)] : []),
    ...(path.length > 2 ? [[path[0]!, path.at(-1)!]] : []),
  ]);
  const [first] = paths;
  return [[], ...paths, ...short, [NOWHERE], ...(first ? [[...first, NOWHERE]] : [])];
}

/** How many pages of one model are compared: a large one has hundreds alike. */
const PAGES = 80;
const some = <T>(items: T[]): T[] =>
  items.length <= PAGES
    ? items
    : items.filter((_, i) => i % Math.ceil(items.length / PAGES) === 0 || i < PAGES / 4);

/**
 * The pages a model is asked for: the paths, and at the root each service in place.
 * @public The port's side needs the same.
 */
export function systemPagesOf(roots: readonly Json[]): { path: string[]; expanded?: string[] }[] {
  const services = roots.flatMap((root) =>
    ((root.children ?? []) as Json[]).filter((c) => c.kind === "service").map((c) => String(c.id)),
  );
  const expanded = services.length > 0 ? [services.slice(0, 1), services] : [];
  return [
    ...some(pathsOf(roots)).map((path) => ({ path })),
    ...expanded.map((ids) => ({ path: [], expanded: ids })),
  ];
}

export function systemPages(file: Json, core: ModelModules): unknown {
  const systems = core.unassigned.withUnassignedSystem!(file);
  const name = namesOf(file);
  const extract = core.view.createViewExtractor!(
    systems,
    [],
    [],
    core.view.physicalTargetsOf!(file),
  );
  let first: Json | undefined;
  return systemPagesOf(systems).map(({ path, expanded }) => {
    const slice = extract(path, expanded && new Set(expanded)) as Json & {
      childEdges: Json[];
    };
    // The pages of a model have these two in common: written down once.
    const { resourceLabelMap, resourceInferredTagsMap, ...rest } = slice;
    const isShared = resourceLabelMap === first?.resourceLabelMap;
    first ??= slice;
    const page = name(isShared ? rest : { ...rest, resourceLabelMap, resourceInferredTagsMap });
    // Writes the ids onto the edges, so the page is taken before.
    const diagnostics = core.ids.assignEdgeCanonicalIds!(slice.childEdges);
    const ids = slice.childEdges.map((edge) => edge.canonicalId);
    return { path, expanded, page, diagnostics, ids };
  });
}

export function entityPages(file: Json, core: ModelModules): unknown {
  const systems = core.unassigned.withUnassignedSystem!(file);
  const name = namesOf(file);
  return some(pathsOf(systems)).map((path) => ({
    path,
    page: name(core.entity.extractEntityView!(systems, path)),
  }));
}

export function deployPages(file: Json, core: ModelModules): unknown {
  const name = namesOf(file);
  const blocks = (file.deploys as Json[]).map(({ id }) => id);
  return [undefined, ...new Set(blocks), NOWHERE].map((selected) => ({
    selected,
    page: name(core.deploy.extractModelDeployView!(file, selected)),
  }));
}

export function orgPages(file: Json, core: ModelModules): unknown {
  const name = namesOf(file);
  const organizations = file.organizations as (Json & { teams: Json[] })[];
  const full = pathsOf(organizations.map((org) => ({ ...org, children: org.teams })));
  // An older link names the teams without their organization, or one team alone.
  const short = full.filter((path) => path.length > 1);
  const paths = [...full, ...short.map((p) => p.slice(1)), ...short.map((p) => p.slice(-1))];
  return some(paths).map((path) => ({
    path,
    page: name(core.org.extractOrgView!(organizations, path)),
  }));
}

/** @public The port's side asks for the same. */
export function matrixOptionsOf(systems: readonly Json[]): Json[] {
  const cards = systems.flatMap((system) => (system.children ?? []) as Json[]);
  const [service] = cards.filter(({ kind }) => kind === "service");
  return [
    {},
    { omitEmpty: true },
    { excludeExternal: true },
    { externalOnly: true, omitEmpty: true },
    { writesOnly: true },
    { infraFilter: ["database", "storage"] },
    { infraFilter: [], serviceFilter: [] },
    { serviceFilter: [service?.id ?? NOWHERE] },
  ];
}

export function tables(file: Json, core: ModelModules): unknown {
  const systems = core.unassigned.withUnassignedSystem!(file);
  const targets = core.view.physicalTargetsOf!(file);
  return {
    matrices: matrixOptionsOf(systems).map((options) =>
      core.matrix.extractCrudMatrix!(systems, options, targets),
    ),
    teams: core.teams.extractTeamDependencies!(file),
  };
}

/**
 * `value` with each style of a node or an edge as its number in `looks`: a model has
 * many nodes and few looks. The looks are numbered as they are first met.
 * @public The port's side needs the same.
 */
export function withLooks(value: Json): unknown {
  const numbers = new Map<string, number>();
  const looks: unknown[] = [];
  const isLook = (node: Json) => "fontSize" in node;
  const walk = (v: unknown): unknown => {
    if (!isObject(v) || v instanceof Set) return v;
    if (Array.isArray(v)) return v.map(walk);
    if (v instanceof Map) return new Map([...v].map(([key, inner]) => [key, walk(inner)]));
    // In the order of the names: the port may list the fields in another.
    if (!isLook(v)) return Object.fromEntries(byName(v).map(([k, x]) => [k, walk(x)]));
    const text = JSON.stringify(byName(v));
    let number = numbers.get(text);
    if (number === undefined) {
      number = looks.push(v) - 1;
      numbers.set(text, number);
    }
    return number;
  };
  return { ...(walk(value) as Json), looks };
}

/** The styles of the three views as `compile()` asks for them, and the edges of each page. */
export function styles(file: Json, own: unknown[], options: Json, core: ModelModules): unknown {
  const { theme, annotationBadgeLabels, displayMode } = options;
  const sheets = core.modes.withDisplayModeSheet!(
    [core.builtin.getBuiltinStyleSheet!(theme, annotationBadgeLabels), ...own],
    displayMode,
  );
  const resolve = core.styles.resolveStyles!;
  const systems = core.unassigned.withUnassignedSystem!(file);
  const { containers, unclassifiedUnits } = core.deploy.extractModelDeployView!(file);
  const units = [...containers.flatMap((c: Json) => c.units), ...unclassifiedUnits];
  const top = [...(file.services as Json[]), ...(file.domains as Json[])];
  const extract = core.view.createViewExtractor!(
    systems,
    [],
    [],
    core.view.physicalTargetsOf!(file),
  );
  const diagnostics: unknown[] = [];
  const pages = core.styles.pageStyles!(systems, sheets, file.nodePathRanking, diagnostics);
  // A page takes the styles of the model's edges as they are: only its own are compared.
  const modelEdges: Map<string, object> = pages.stylesOf(core.slice.emptySlice!()).edges;
  return withLooks({
    edges: modelEdges,
    deploy: resolve(file.systems, sheets, units, undefined, top, undefined, file.nodePathRanking),
    org: resolve(file.systems, sheets, undefined, file.organizations),
    system: resolve(systems, sheets, units, undefined, undefined, undefined, file.nodePathRanking),
    pages: some(pathsOf(systems)).map((path) => pages.stylesOf(extract(path)).edges),
    diagnostics,
  });
}

/** What `_compileFromPreparedInput()` answers, without what is handed on from the input. */
export function compiled(
  entry: (...args: unknown[]) => unknown,
  [krsFile, own, options]: [Json, unknown[], Json],
  core: ModelModules,
): unknown {
  const { theme, annotationBadgeLabels } = options;
  const sheets = [core.builtin.getBuiltinStyleSheet!(theme, annotationBadgeLabels), ...own];
  const ofModel = core.warnings.collectModelWarnings!(krsFile, sheets).length;
  const input = { krsFile, diagnostics: [], sheets, nodeFileIndex: new Map() };
  const result = entry(input, options) as Json & { warnings: unknown[] };
  const { svg, diagnostics, warnings, styles: resolved } = result;
  const { nodeMetadata, nodeMetadataByPath, deployBlocks, facets, facetOverview } = result;
  const { hasDeployDiagram, hasOrgDiagram, hasBoundaries } = result;
  return {
    ...{
      svg,
      diagnostics,
      styleWarnings: warnings.slice(ofModel),
      styles: resolved,
    },
    ...{
      nodeMetadata,
      nodeMetadataByPath,
      deployBlocks,
      facets,
      facetOverview,
    },
    ...{ hasDeployDiagram, hasOrgDiagram, hasBoundaries },
  };
}

/** What a bundle answers, without the warnings about the model itself. */
export function drawn([file, own, options]: [Json, unknown[], Json], core: ModelModules): unknown {
  const { bundle, viewPath, styleSource, displayMode, emptyStateLabels, theme } = options;
  const { annotationBadgeLabels, groupBy, selectedFacets } = options;
  const entry = core.bundles[bundle as string] ?? core.layers[bundle as string];
  const first = [styleSource, displayMode, emptyStateLabels, theme, annotationBadgeLabels];
  const rest = (bundle as string).endsWith("Org") ? first : [...first, groupBy, selectedFacets];
  const isWhole = bundle === "buildAllViewsSvg";
  const args = [...(viewPath ? [viewPath] : []), ...rest, ...(isWhole ? [own] : [])];
  // The sheets the model is checked with, as `buildAllViewsSvg()` puts them together.
  const { modelSheets } = core.layers.buildStyles!(
    ...[displayMode, styleSource, theme],
    ...[annotationBadgeLabels, own],
  );
  const ofModel = isWhole ? core.warnings.collectModelWarnings!(file, modelSheets).length : 0;
  const { warnings, ...result } = entry!(file, ...args) as Json & {
    warnings?: unknown[];
  };
  return { ...result, styleWarnings: warnings?.slice(ofModel) };
}
