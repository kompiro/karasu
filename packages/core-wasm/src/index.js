// Loads the wasm module synchronously, because `compile()` in packages/core is
// synchronous. Plain JS with a hand-written .d.ts, so that every bundler and
// Node read it without a build step.
import { wasmModule } from "#wasm-module";
import { bundleInputOf, bundleResultOf } from "./bundle.js";
import { compileInputOf, compileResultOf } from "./compile.js";
import { deployPageOf } from "./deploy-model.js";
import { diffInputOf, diffResultOf } from "./diff.js";
import { krsFileOf } from "./krs-file.js";
import { orgModelOf, orgPageOf } from "./org-model.js";
import { deployStylesOf, orgNodeStylesOf, pageOf, pick } from "./page.js";
import { restoreKrsFile, restoreStyleSheet } from "./restore.js";
import { styleSheetOf } from "./style-sheet.js";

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
        locale_compare: (a, aLength, b, bLength) => {
          const { memory } = made.exports;
          return textAt(memory, a, aLength).localeCompare(textAt(memory, b, bLength));
        },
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

/** The icons of the host, by name. */
let hostIcons = new Map();

export function setIcons(icons) {
  hostIcons = new Map([...icons].map((icon) => [icon.name, icon]));
}

/** What `HostIcon` of `icons.rs` has of an icon. */
function iconOf({ name, viewBoxWidth = 24, viewBoxHeight = 24, body, builtIn, ...parts }) {
  const { labelSlot, descriptionSlot, pictogramBody } = parts;
  return {
    ...{ name, viewBoxWidth, viewBoxHeight, body, labelSlot, descriptionSlot },
    ...{ takesColors: Boolean(builtIn), pictogramBody },
  };
}

/** The icons of the host with these names. */
function iconsNamed(names) {
  if (hostIcons.size === 0) return [];
  return [...(pick(hostIcons, names)?.values() ?? [])].map(iconOf);
}

/** The icons of the host the cards of these styles may be drawn with. */
function iconsOf({ nodes, nodesByPath, defaultNodeStyle }) {
  if (hostIcons.size === 0) return [];
  // A shape no icon and no built-in shape has the name of is drawn as a box.
  const names = new Set(["box"]);
  for (const { shape } of [defaultNodeStyle, ...nodes.values(), ...nodesByPath.values()]) {
    names.add(typeof shape === "string" ? shape : shape.url);
  }
  return iconsNamed(names);
}

/** The properties the swatch of a legend may take its colour from. */
const SWATCH_COLORS = ["background-color", "border-color", "badge-color"];

const swatchColorsOf = (properties) =>
  properties && Object.fromEntries(SWATCH_COLORS.map((name) => [name, properties[name]]));

/** What the legend reads of the rules of a sheet that may be for one of `names`. */
function legendSheetOf({ rules }, names) {
  const isNamed = ({ selector: { nodeType, id, tags, annotations } }) =>
    [nodeType, id, ...tags, ...annotations].some((name) => names.has(name));
  return {
    rules: rules
      .filter(isNamed)
      .map(({ selector, specificity, sheetId, properties, valueNodes }) => ({
        ...{ selector, specificity, sheetId },
        properties: swatchColorsOf(properties),
        valueNodes: swatchColorsOf(valueNodes),
      })),
  };
}

/** Whether a legend is on a view: `scope_matches` of `legend_footer.rs`. */
const isLegendOf = (view) => (legend) =>
  legend.scope ? legend.scope === view : ["system", "deploy", "org"].includes(view);

/** The legends of a view, with what they name of the style sheets and of the model. */
function legendOf({ legends = [], viewScope, styleSheets = [], legendUsage }) {
  // Without a scope the drawing takes the legends of a system, or none.
  const own = legends.filter(isLegendOf(viewScope ?? "system"));
  if (own.length === 0) return undefined;
  const targets = own.flatMap(({ entries }) => entries.flatMap(({ target }) => target ?? []));
  const names = new Set(targets.map(({ name, selector }) => name ?? selector.replace(/^#/, "")));
  const used = (known) => [...names].filter((name) => known.has(name));
  return {
    legends: own,
    viewScope,
    usage: legendUsage && {
      annotations: used(legendUsage.annotations),
      tags: used(legendUsage.tags),
      nodeIds: used(legendUsage.nodeIds),
      nodeKinds: used(legendUsage.nodeKinds),
    },
    styleSheets: styleSheets.map((sheet) => legendSheetOf(sheet, names)),
  };
}

/** The options of `render()` the drawing reads: the others are the host's own objects. */
function drawingOptionsOf(options = {}, childLevelLinks) {
  const { teamLabels, boundaryMembership, scopedBoundaryMembership } = options;
  const { declaredGroupOrder, groupLabels, groupBy, facetOverlay, facetLegendTitle } = options;
  const { collapsedCategories, collapsedGroups, interactive, nodeControls } = options;
  const { edgeDiffState, nodeDiffState, nodeDiffMeta, nodeDiffMetaByPath } = options;
  const { containerDiffState, emptyLabels, theme } = options;
  return {
    teamLabels,
    // Only a canvas grouped by them asks for the boundaries.
    ...(groupBy === "boundary" && { boundaryMembership, scopedBoundaryMembership }),
    ...{ declaredGroupOrder, groupLabels, groupBy, facetOverlay, facetLegendTitle },
    ...{ collapsedCategories, collapsedGroups, interactive, nodeControls },
    ...{ edgeDiffState, nodeDiffState, nodeDiffMeta, nodeDiffMetaByPath },
    ...{ containerDiffState, emptyLabels, theme, childLevelLinks },
    legend: legendOf(options),
  };
}

const asList = (_key, value) => (value instanceof Map || value instanceof Set ? [...value] : value);

function callRender(withPlacement, args) {
  const [slice, modelStyles, serviceIdsWithDeploy, ownerIndex, ...rest] = args;
  const [displayMode, childLevelLinks, options] = rest;
  const { model, viewSlice, styles, cardPaths } = pageOf(slice, modelStyles, options);
  const input = {
    model,
    viewSlice,
    styles,
    serviceIdsWithDeploy,
    // A canvas grouped by team orders its bands by all owners.
    ownerIndex: options?.groupBy === "team" ? ownerIndex : pick(ownerIndex, cardPaths),
    displayMode,
    options: drawingOptionsOf(options, childLevelLinks),
    icons: iconsOf(styles),
    withPlacement,
  };
  return callWithJson("render_view", input, asList);
}

export function renderDeploy(slice, modelStyles, displayMode, options) {
  const styles = deployStylesOf(slice, modelStyles);
  const input = {
    ...deployPageOf(slice),
    styles,
    displayMode,
    options: drawingOptionsOf(options),
    icons: iconsOf(styles),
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

export function renderOrgView(slice, styles, displayMode, childLevelLinks, options = {}) {
  const { page, cards } = orgPageOf(slice);
  const input = {
    ...page,
    teamDiffs: cards.flatMap(({ node, place }) => {
      const own = options.teamDiffState?.get(node);
      return own ? [[place, diffStatesOf(own)]] : [];
    }),
    styles: orgNodeStylesOf(
      styles,
      cards.map(({ node }) => node.id),
      cards.flatMap(({ path }) => (path ? [path] : [])),
    ),
    displayMode,
    childLevelLinks,
    diff: diffStatesOf(options),
    emptyLabels: options.emptyLabels,
    legend: legendOf({ ...options, viewScope: "org" }),
    icons: displayMode === "icon" ? iconsNamed(["team", "member"]) : [],
    theme: options.theme,
  };
  return callWithJson("render_org_view", input, asList);
}

export function renderOrgTreeView(organizations, expandedTeamIds, options = {}) {
  const { styles, forExport, emptyStateLabels, theme } = options;
  const { org } = orgModelOf(organizations);
  const ids = org.nodes.map(({ id }) => id);
  const input = {
    org,
    expandedTeamIds,
    forExport: Boolean(forExport),
    styles: styles && {
      cards: orgNodeStylesOf(styles, ids),
      defaultEdgeStyle: styles.defaultEdgeStyle,
      layoutHints: pick(styles.layoutHints, ids),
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
    teams: report.teams,
    dependencies: report.dependencies,
    unowned: report.unowned.length,
    // A report made for an older version has none.
    overlaps: report.overlaps?.length ?? 0,
    theme: options.theme,
    emptyLabels: options.emptyStateLabels,
  };
  return callWithJson("render_team_graph", input);
}

/** The part of `compile()` that is worked out of the model, with the author's sheets. */
export function compile(krsFile, sheets, options = {}) {
  const icons = [...hostIcons.values()].map(iconOf);
  const { input, tables } = compileInputOf(krsFile, sheets, options, icons);
  return compileResultOf(callWithJson("compile_model", input), krsFile, tables);
}

/**
 * All pages of a model in one SVG, by the name of the function of the core. The check of
 * the model stays with the caller.
 */
export function bundle(krsFile, sheets, options) {
  const icons = [...hostIcons.values()].map(iconOf);
  const { input, tables } = bundleInputOf(krsFile, sheets, options, icons);
  return bundleResultOf(callWithJson("bundle_model", input), tables);
}

/**
 * What differs between two models, drawn. `sheets` are those of the earlier side, then those
 * of the later one. Reading the files and the check of the model stay with the caller.
 */
export function diff(before, after, sheets, options = {}) {
  const icons = [...hostIcons.values()].map(iconOf);
  const { input, tables } = diffInputOf(before, after, sheets, options, icons);
  return diffResultOf(callWithJson("diff_models", input), tables);
}

/** The pages of a model: for the comparison, and gone when `compile` is ported. */
export function systemPages(file, pages) {
  const { file: own, tables } = krsFileOf(file);
  return { ...callWithJson("system_pages", { file: own, pages }), tables };
}

/** {@link systemPages} for the entity view. */
export function entityPages(file, pages) {
  const { file: own, tables } = krsFileOf(file);
  return { ...callWithJson("entity_pages", { file: own, pages }), tables };
}

/** {@link systemPages} for the organization view. */
export function orgPages(file, pages) {
  const { file: own, tables } = krsFileOf(file);
  return { pages: callWithJson("org_pages", { file: own, pages }), tables };
}

/** {@link systemPages} for the deploy view. A page is the id of a block, or `null`. */
export function deployPages(file, pages) {
  const { file: own, tables } = krsFileOf(file);
  return { pages: callWithJson("deploy_pages", { file: own, pages }), tables };
}

/** The tables of a model: for the comparison, and gone when their callers are ported. */
export function modelTables(file, matrixOptions) {
  return callWithJson("tables", { file: krsFileOf(file).file, matrixOptions });
}

/**
 * The styles of a model: for the comparison, and gone when `compile` is ported. `unitsOf`
 * answers the deploy units of the file in the order the deploy view has them.
 */
export function resolvedStyles(file, sheets, options, unitsOf, pages) {
  const { theme, annotationBadgeLabels, displayMode } = options;
  const { file: own, tables } = krsFileOf(file);
  const places = new Map(tables.units.map((unit, at) => [unit, at]));
  const input = {
    file: own,
    sheets: sheets.map(styleSheetOf),
    ...{ theme, annotationBadgeLabels, displayMode, pages },
    units: unitsOf(file).map((unit) => places.get(unit)),
  };
  return { ...callWithJson("resolved_styles", input), tables };
}
