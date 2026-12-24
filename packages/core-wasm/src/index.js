// Loads the wasm module synchronously, because `compile()` in packages/core is
// synchronous. Plain JS with a hand-written .d.ts, so that every bundler and
// Node read it without a build step.
import { wasmModule } from "#wasm-module";
import { restoreKrsFile, restoreStyleSheet } from "./restore.js";

let instance;
/** What the running `parseKrs` was given to judge link URLs with. */
let isSafeLinkUrl;

/** Decodes unsigned `at` and `length`, which wasm hands over as signed numbers. */
function textAt(memory, at, length) {
  const bytes = new Uint8Array(memory.buffer, at >>> 0, length >>> 0);
  // Without `ignoreBOM` a mark at the start would be dropped.
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
}

function exportsOf() {
  if (!instance) {
    const made = new WebAssembly.Instance(wasmModule(), {
      host: {
        is_safe_link_url: (at, length) =>
          isSafeLinkUrl(textAt(made.exports.memory, at, length)) ? 1 : 0,
      },
    });
    instance = made;
  }
  return instance.exports;
}

/** Hands `inputs` over back to back and returns the answer of `entry`. */
function call(entry, inputs, ...args) {
  const wasm = exportsOf();
  const encoder = new TextEncoder();
  const encoded = inputs.map((input) => encoder.encode(input));
  try {
    const total = encoded.reduce((sum, bytes) => sum + bytes.length, 0);
    // `alloc` can grow the memory, which detaches earlier views: make the view after it.
    let at = wasm.alloc(total) >>> 0;
    for (const bytes of encoded) {
      new Uint8Array(wasm.memory.buffer, at, bytes.length).set(bytes);
      at += bytes.length;
    }
    wasm[entry](...args.map((arg) => arg(encoded)));
    return JSON.parse(textAt(wasm.memory, wasm.result_ptr(), wasm.result_len()));
  } catch (error) {
    // A trap leaves the instance half-way through a call: the next call starts a new one.
    instance = undefined;
    throw error;
  }
}

/** {@link call} for the parsers, which read the source and the file's path if there is one. */
function callParser(entry, source, filePath) {
  const hasFilePath = filePath !== undefined;
  return call(
    entry,
    hasFilePath ? [source, filePath] : [source],
    ([sourceBytes]) => sourceBytes.length,
    () => (hasFilePath ? 1 : 0),
  );
}

export function probe(input) {
  const answer = call("probe", [input]);
  const { touch_padding: touch } = exportsOf();
  // Padding functions compile lazily in some engines; run a few of them.
  if (touch) for (let n = 0n; n < 64n; n++) touch(n * 41n);
  return { ...answer, padded: touch !== undefined };
}

export function charClasses(source) {
  return call("char_classes", [source]);
}

export function krsTokens(source) {
  return call("krs_tokens", [source]);
}

export function styleTokens(source) {
  return call("style_tokens", [source]);
}

export function parseKrs(source, filePath, linkUrls) {
  const outer = isSafeLinkUrl;
  isSafeLinkUrl = linkUrls.isSafeLinkUrl;
  let answer;
  try {
    answer = callParser("parse_krs", source, filePath);
  } finally {
    isSafeLinkUrl = outer;
  }
  if (answer.tooDeepAfter !== undefined) {
    throw new RangeError(`Declarations are nested more than ${answer.tooDeepAfter} levels deep`);
  }
  return restoreKrsFile(answer, linkUrls.parseUrlScheme);
}

export function parseStyle(source, sheetId, filePath) {
  return restoreStyleSheet(callParser("parse_style", source, filePath), sheetId);
}

/**
 * `JSON.stringify` writes half of a surrogate pair as `\ud800`, which is no character
 * and which serde_json refuses. It becomes U+FFFD, as `TextEncoder` makes of it in the
 * text the parsers read. A backslash of the text itself is two in the JSON: the pattern
 * takes them together, so what follows them stays.
 */
function withoutLoneSurrogates(json) {
  if (!json.includes("\\ud")) return json;
  return json.replace(/\\(?:\\|ud[0-9a-f]{3})/g, (found) => (found === "\\\\" ? found : "\ufffd"));
}

/**
 * {@link call} for a rendering unit. `fields` is what `JSON.stringify` takes as its
 * replacer: the only fields the unit reads, at any depth, or a function.
 */
function callWithJson(entry, input, fields) {
  const json = withoutLoneSurrogates(JSON.stringify(input, fields));
  const { Ok: answer, Err: error } = call(entry, [json]);
  if (error !== undefined) throw new TypeError(`${entry} cannot read its input: ${error}`);
  return answer;
}

const CROSSING_EDGE_FIELDS = [
  ...["fromPoint", "toPoint", "waypoints", "x", "y"],
  ...["cyclic", "ghost", "band", "trunkId", "outTrunkId", "trunkJoin"],
];

export function computeCrossingMarks(edges) {
  return callWithJson("crossing_marks", edges, CROSSING_EDGE_FIELDS);
}

const LABEL_PLACEMENT_FIELDS = [
  ...["labels", "nodeRects", "edgeLines", "frames", "options", "maxSteps", "ghostLines"],
  ...["index", "anchor", "dir", "fontSize", "eligible", "deferrable", "late"],
  ...["points", "halfStroke", "bounds", "line", "pieces", "x", "y", "width", "height"],
];

export function resolveLabelPlacements(labels, nodeRects, edgeLines, frames, options) {
  const input = { labels, nodeRects, edgeLines, frames, options };
  const { moved, deferred } = callWithJson(
    "resolve_label_placements",
    input,
    LABEL_PLACEMENT_FIELDS,
  );
  return { moved: new Map(moved), deferred };
}

const ROUTING_FIELDS = [
  ...["nodes", "edges", "groupFrames", "expandedFrames", "grouped", "ports", "enclosure"],
  ...["band", "labels", "frames", "outer", "titles", "inner", "beside"],
  ...["id", "x", "y", "width", "height", "ghost", "ghostBand", "sourcePath", "coverage", "group"],
  ...["from", "to", "kind", "cyclic", "fromPoint", "toPoint", "waypoints", "trunkId"],
  ...["outTrunkId", "trunkJoin", "groupBackward", "bundleIndex", "bundleSize"],
  ...["frame", "keepOuts", "shape", "top", "right", "bottom", "left", "spans", "depth"],
];

export function runRoutingChain(nodes, edges, groupFrames, options, labels) {
  const { expandedFrames, grouped, ports, enclosure, band } = options;
  const input = {
    nodes: [...nodes],
    edges,
    groupFrames,
    expandedFrames: expandedFrames && [...expandedFrames],
    grouped,
    ports: ports && [...ports],
    enclosure,
    band,
    labels,
  };
  const answer = callWithJson("run_routing_chain", input, ROUTING_FIELDS);
  return {
    edges: answer.edges,
    nodes: new Map(answer.nodes),
    outer: band.outer && { ...band.outer, ...answer.outer },
    beside: band.beside.map((frame, at) => ({ ...frame, ...answer.beside[at] })),
  };
}

/** The objects of one kind in the order they are met, each named by its place. */
function tableOf() {
  const rows = [];
  const places = new Map();
  const placeOf = (row) => {
    if (!places.has(row)) places.set(row, rows.push(row) - 1);
    return places.get(row);
  };
  return { rows, placeOf };
}

/**
 * A view slice with its nodes and edges as places in two tables. A deep model is then
 * no deep JSON, and an edge the slice holds twice is still one edge.
 */
function flatten(viewSlice) {
  const nodes = tableOf();
  const edges = tableOf();
  const nodesAt = (list) => list.map(nodes.placeOf);
  const edgesAt = (list) => list.map(edges.placeOf);
  const { containerNode, systemEdges } = viewSlice;
  const withNode = (ghost) => ({ ...ghost, node: nodes.placeOf(ghost.node) });
  const systemAt = ({ systemNode, visibleServices }) => ({
    systemNode: nodes.placeOf(systemNode),
    visibleServices: visibleServices.map(withNode),
  });
  const frameAt = ([key, frame]) => [key, { ...frame, edges: edgesAt(frame.edges) }];
  const slice = {
    containerNode: containerNode && nodes.placeOf(containerNode),
    childNodes: nodesAt(viewSlice.childNodes),
    childEdges: edgesAt(viewSlice.childEdges),
    ancestorChain: nodesAt(viewSlice.ancestorChain),
    ghostUsers: nodesAt(viewSlice.ghostUsers),
    ghostUserEdges: edgesAt(viewSlice.ghostUserEdges),
    systems: nodesAt(viewSlice.systems),
    crossSystemEdges: edgesAt(viewSlice.crossSystemEdges),
    ghostSystems: viewSlice.ghostSystems.map(systemAt),
    ghostSystemEdges: edgesAt(viewSlice.ghostSystemEdges),
    callerGhostSystems: viewSlice.callerGhostSystems.map(systemAt),
    callerGhostSystemEdges: edgesAt(viewSlice.callerGhostSystemEdges),
    ghostDomains: viewSlice.ghostDomains.map(withNode),
    ghostDomainEdges: edgesAt(viewSlice.ghostDomainEdges),
    ghostEntities: viewSlice.ghostEntities.map(withNode),
    ghostEntityEdges: edgesAt(viewSlice.ghostEntityEdges),
    resourceLabelMap: viewSlice.resourceLabelMap,
    implicitEdgeDetails: viewSlice.implicitEdgeDetails ?? [],
    systemEdges: systemEdges && [...systemEdges].map(frameAt),
    expandedFrames: viewSlice.expandedFrames,
  };
  const children = [];
  // The table grows by the children of the nodes the loop comes by.
  for (const node of nodes.rows) {
    children.push({
      ...node,
      children: nodesAt(node.children),
      edges: edgesAt(node.edges),
    });
  }
  return { slice, model: { nodes: children, edges: edges.rows } };
}

/** The properties the swatch of a legend may take its colour from. */
const SWATCH_COLORS = ["background-color", "border-color", "badge-color"];

const swatchColorsOf = (properties) =>
  properties && Object.fromEntries(SWATCH_COLORS.map((name) => [name, properties[name]]));

/** What the legend reads of the style sheets, which are large; it alone reads them. */
function legendSheetOf({ rules }) {
  return {
    rules: rules.map(({ selector, specificity, sheetId, properties, valueNodes }) => ({
      ...{ selector, specificity, sheetId },
      properties: swatchColorsOf(properties),
      valueNodes: swatchColorsOf(valueNodes),
    })),
  };
}

function legendOf({ legends, viewScope, styleSheets = [], legendUsage }) {
  if (!legends?.length) return undefined;
  return { legends, viewScope, usage: legendUsage, styleSheets: styleSheets.map(legendSheetOf) };
}

/** The options of `render()` the drawing reads: the others are the host's own objects. */
function drawingOptionsOf(options = {}, childLevelLinks) {
  const { teamLabels, boundaryMembership, scopedBoundaryMembership } = options;
  const { declaredGroupOrder, groupLabels, groupBy, facetOverlay, facetLegendTitle } = options;
  const { collapsedCategories, collapsedGroups, interactive, nodeControls } = options;
  const { edgeDiffState, nodeDiffState, nodeDiffMeta, nodeDiffMetaByPath } = options;
  const { containerDiffState, emptyLabels, theme } = options;
  return {
    ...{ teamLabels, boundaryMembership, scopedBoundaryMembership },
    ...{ declaredGroupOrder, groupLabels, groupBy, facetOverlay, facetLegendTitle },
    ...{ collapsedCategories, collapsedGroups, interactive, nodeControls },
    ...{ edgeDiffState, nodeDiffState, nodeDiffMeta, nodeDiffMetaByPath },
    ...{ containerDiffState, emptyLabels, theme, childLevelLinks },
    legend: legendOf(options),
  };
}

const asList = (_key, value) => (value instanceof Map || value instanceof Set ? [...value] : value);

/** The styles without those the views of an organization alone read. */
const viewStylesOf = ({ orgNodesByPath: _nodes, orgLayoutHintsByPath: _hints, ...styles }) =>
  styles;

function callRender(withPlacement, args) {
  const [viewSlice, styles, serviceIdsWithDeploy, ownerIndex, ...rest] = args;
  const [displayMode, childLevelLinks, options] = rest;
  const { slice, model } = flatten(viewSlice);
  const input = {
    model,
    viewSlice: slice,
    styles: viewStylesOf(styles),
    serviceIdsWithDeploy,
    ownerIndex,
    displayMode,
    options: drawingOptionsOf(options, childLevelLinks),
    withPlacement,
  };
  return callWithJson("render_view", input, asList);
}

export function renderDeploy(slice, styles, displayMode, options) {
  const input = {
    slice,
    styles: viewStylesOf(styles),
    displayMode,
    options: drawingOptionsOf(options),
  };
  return callWithJson("render_deploy", input, asList);
}

export function renderView(...args) {
  const { placement, svg, diagnostics } = callRender(true, args);
  const { foldedEdgeDiffState, foldedFacetMembership } = placement;
  return {
    placement: {
      ...placement,
      nodes: new Map(placement.nodes),
      foldedEdgeDiffState: foldedEdgeDiffState && new Map(foldedEdgeDiffState),
      foldedFacetMembership: foldedFacetMembership && new Map(foldedFacetMembership),
    },
    svg,
    diagnostics,
  };
}

export function render(...args) {
  const { svg, diagnostics } = callRender(false, args);
  const sink = args[6]?.diagnosticSink;
  // One sink may be handed to the calls that draw the levels of one model.
  const isKnown = ({ code, params: { nodeId, boundaryId } }) =>
    sink.some(
      (own) =>
        own.code === code && own.params.nodeId === nodeId && own.params.boundaryId === boundaryId,
    );
  if (sink) sink.push(...diagnostics.filter((diagnostic) => !isKnown(diagnostic)));
  return svg;
}

export function renderMatrixAsSvg(matrix, options) {
  // Spread as in the core: `showTotals: undefined` replaces the default and hides the totals.
  const { showTotals } = { showTotals: true, ...options };
  const cellHeight = options?.cellHeight ?? 28;
  const input = { matrix, showTotals: Boolean(showTotals), cellHeight };
  return callWithJson("render_matrix_as_svg", input, asList).svg;
}

const diffStatesOf = ({ nodeDiffState, edgeDiffState } = {}) => ({ nodeDiffState, edgeDiffState });

/** What the views of an organization read of a team or a member. */
function orgNodeOf({ kind, id, label, properties }) {
  const { owns, description, slack, github } = properties;
  return { kind, id, label, owns, description, slack, github };
}

/** The styles of the cards of an organization. */
const orgNodeStylesOf = ({ nodes, orgNodesByPath, defaultNodeStyle }) => ({
  ...{ nodes, orgNodesByPath, defaultNodeStyle },
});

export function renderOrgView(slice, styles, displayMode, childLevelLinks, options = {}) {
  const { teams, focusedTeam, focusedPath, teamPaths } = slice;
  const pathOf = (node) =>
    node.kind === "team" ? teamPaths?.get(node) : focusedPath && [...focusedPath, node.id];
  // Two teams may have one id. What belongs to a team itself is looked up here, by
  // the object, and goes with its card.
  const cardOf = (node) => {
    const own = options.teamDiffState?.get(node);
    return {
      ...orgNodeOf(node),
      children: node.children?.map(({ kind }) => kind),
      path: pathOf(node),
      diff: own && diffStatesOf(own),
    };
  };
  const input = {
    cards: (focusedTeam?.children ?? teams).map(cardOf),
    isFocused: focusedTeam !== null,
    styles: orgNodeStylesOf(styles),
    displayMode,
    childLevelLinks,
    diff: diffStatesOf(options),
    emptyLabels: options.emptyLabels,
    legend: legendOf({ ...options, viewScope: "org" }),
    theme: options.theme,
  };
  return callWithJson("render_org_view", input, asList);
}

export function renderOrgTreeView(organizations, expandedTeamIds, options = {}) {
  const { styles, forExport, emptyStateLabels, theme } = options;
  const table = tableOf();
  const topTeams = organizations.flatMap(({ id, teams }) =>
    teams.map((team) => [id, table.placeOf(team)]),
  );
  const nodes = [];
  // The table grows by the children of the nodes the loop comes by.
  for (const node of table.rows) {
    nodes.push({ ...orgNodeOf(node), children: node.children?.map(table.placeOf) });
  }
  const input = {
    nodes,
    topTeams,
    expandedTeamIds,
    forExport: Boolean(forExport),
    styles: styles && {
      cards: orgNodeStylesOf(styles),
      defaultEdgeStyle: styles.defaultEdgeStyle,
      layoutHints: styles.layoutHints,
      orgLayoutHintsByPath: styles.orgLayoutHintsByPath,
    },
    diff: diffStatesOf(options),
    emptyLabels: emptyStateLabels,
    theme,
  };
  return callWithJson("render_org_tree_view", input, asList);
}

export function renderTeamDependencyGraph(report, options = {}) {
  const input = {
    teams: report.teams.map(({ id, label, path }) => ({ id, label, path })),
    dependencies: report.dependencies.map(({ via, ...dependency }) => ({
      ...dependency,
      via: via.length,
    })),
    unowned: report.unowned.length,
    // A report made for an older version has none.
    overlaps: report.overlaps?.length ?? 0,
    theme: options.theme,
    emptyLabels: options.emptyStateLabels,
  };
  return callWithJson("render_team_graph", input);
}
