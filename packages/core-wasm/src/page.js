// What a drawing function is handed of the model and its styles: what the Rust reads
// for this one page. The export of all views draws hundreds of pages of one model, and
// each call is given all of it (#4257). A key too many does no harm, one that is
// missing changes the drawing.

/** The names the drawing gives by itself, to a stub or the frame of a group, have this. */
const OWN_NAME = "__";
/** `UNASSIGNED` of `layout_multi_system.rs`: its cards have a path without it. */
const UNASSIGNED = "__unassigned__";

const quoted = (id) => `"${id.replace(/["\\]/g, "\\$&")}"`;

/** One segment of `node_path_ref_id` of `node_path.rs`. */
const pathSegment = (id) => (id === "" || /["\\.]/.test(id) ? quoted(id) : id);
const pathKey = (path) => path.map(pathSegment).join(".");

/** One end of `edge_key` of `edge_key.rs`. */
const edgeEnd = (id) => (/->|["\\#]/.test(id) ? quoted(id) : id);

/** What `node_style_key` of `node_style.rs` puts after the id. */
const annotationSuffix = (annotations) => `@${[...annotations].sort().join(",")}`;

/** The entries of `map` with these keys, and with `ownNames` those the drawing may name. */
export function pick(map, keys, ownNames = false) {
  if (!map) return undefined;
  const picked = new Map();
  for (const key of keys) {
    const value = map.get(key);
    if (value !== undefined) picked.set(key, value);
  }
  if (ownNames) {
    map.forEach((value, key) => {
      if (key.includes(OWN_NAME)) picked.set(key, value);
    });
  }
  return picked;
}

/**
 * The styles of `edges`, after one of each look the lines of the model have: the
 * drawing has an arrowhead for each look, in the order they first appear.
 */
function edgeStylesOf(styles, edges, ownNames) {
  const picked = new Map();
  const looks = new Map();
  let last;
  styles.forEach((style, key) => {
    const { color, strokeWidth } = style;
    // Most lines look like the one before.
    if (last && last.color === color && last.strokeWidth === strokeWidth) return;
    last = style;
    const widths = looks.get(color) ?? new Set();
    if (widths.has(strokeWidth)) return;
    looks.set(color, widths.add(strokeWidth));
    picked.set(key, style);
  });
  const keys = edges.flatMap(({ from, to, kind }) => {
    const key = `${edgeEnd(from)}->${edgeEnd(to)}`;
    return kind ? [key, `${key}#${kind}`] : [key];
  });
  pick(styles, keys, ownNames).forEach((style, key) => picked.set(key, style));
  return picked;
}

/**
 * The styles of a page. `cards` and `frames` name what is on it, each by its `path`
 * where the drawing knows one, and by the `ids` it looks for where no style has that
 * path. `ownNames` says whether the page may have names of the drawing's own.
 */
function stylesOf(styles, { cards, frames, edges, ownNames }) {
  const pickNamed = (byId, byPath, items) => {
    const ids = [];
    const paths = [];
    for (const item of items) {
      if (item.path !== undefined && byPath?.has(item.path)) paths.push(item.path);
      else ids.push(...item.ids);
    }
    return [pick(byId, ids, ownNames), pick(byPath, paths, ownNames)];
  };
  const all = [...cards, ...frames];
  const [nodes, nodesByPath] = pickNamed(styles.nodes, styles.nodesByPath, all);
  // The frames alone ask which colours a rule names, and by the path where the style
  // was found by it.
  const isStyled = ({ path }) => path !== undefined && styles.nodesByPath?.has(path);
  const paintedPaths = frames.filter(isStyled).map(({ path }) => path);
  const paintedIds = frames.filter((frame) => !isStyled(frame)).flatMap(({ ids }) => ids);
  const [layoutHints, layoutHintsByPath] = pickNamed(
    styles.layoutHints,
    styles.layoutHintsByPath,
    all,
  );
  return {
    nodes,
    nodesByPath,
    paintedColors: pick(styles.paintedColors, paintedIds, ownNames),
    paintedColorsByPath: pick(styles.paintedColorsByPath, paintedPaths),
    defaultNodeStyle: styles.defaultNodeStyle,
    edges: edgeStylesOf(styles.edges, edges, ownNames),
    defaultEdgeStyle: styles.defaultEdgeStyle,
    layoutHints,
    layoutHintsByPath,
    boundaryFrames: styles.boundaryFrames,
    teamFrames: styles.teamFrames,
  };
}

/**
 * The nodes in `roots` a card may take annotations from or lose them by, with all
 * around them: `inherited_annotations.rs` goes by the bare id, and another node of the
 * id of a card may stand anywhere below.
 */
function inheritanceWithin(roots, isOnPage) {
  const found = roots.map((node) => ({ node, holder: undefined }));
  // The list grows by the children of the nodes the loop comes by.
  for (const { node } of found) {
    for (const child of node.children) found.push({ node: child, holder: node });
  }
  const kept = new Set();
  // Backwards, so that a node comes after all that is in it.
  for (const { node, holder } of found.reverse()) {
    if (!kept.has(node) && (node.annotations?.length || !isOnPage(node.id))) continue;
    kept.add(node);
    if (holder) kept.add(holder);
  }
  return kept;
}

/** The objects of one kind in the order they are met, each named by its place. */
export function tableOf() {
  const rows = [];
  const places = new Map();
  const placeOf = (row) => {
    if (!places.has(row)) places.set(row, rows.push(row) - 1);
    return places.get(row);
  };
  return { rows, placeOf, has: (row) => places.has(row) };
}

/** What `KrsNode` of `model.rs` has of a node that is no card. */
const outlineOf = ({ kind, id, label, annotations }) => ({ kind, id, label, annotations });

/** What `KrsNode` has of a card. */
function cardOf(node, storageAt) {
  const { description, links, role, resources, capabilities } = node.properties;
  return {
    ...outlineOf(node),
    tags: node.tags,
    hasChildren: node.children.length > 0,
    properties: {
      ...{ description, links, role, capabilities },
      resources: resources?.map(storageAt),
    },
  };
}

/** What the drawing reads of an edge: `KrsEdge` of `model.rs`. */
function edgeOf(edge) {
  const { from, to, target, label, kind, tags, cyclic } = edge;
  const { description, links, facets, canonicalId, syntheticLabel } = edge;
  return {
    ...{ from, to, target, label, kind, tags, cyclic },
    ...{ description, links, facets, canonicalId, syntheticLabel },
  };
}

/** The paths of the cards and frames of a slice, as `CanvasScope` gives them. */
function pathsOf(viewSlice) {
  const { containerNode, ancestorChain, childNodes, systems, expandedFrames } = viewSlice;
  const cards = [];
  const frames = [];
  const addCanvas = (around, nodes, expanded) => {
    const prefix = around.map((id) => `${pathSegment(id)}.`).join("");
    const holders = new Map();
    for (const { containerId, memberIds } of expanded) {
      for (const id of memberIds) holders.set(id, `${pathSegment(containerId)}.`);
    }
    for (const node of nodes) {
      cards.push({ node, path: prefix + (holders.get(node.id) ?? "") + pathSegment(node.id) });
    }
  };
  const nest = containerNode ? [...ancestorChain, containerNode] : [];
  const around = nest.map((node) => node.id);
  nest.forEach((node, depth) => {
    frames.push({ node, path: pathKey(around.slice(0, depth + 1)) });
  });
  addCanvas(around, childNodes, expandedFrames);
  systems.forEach((system, at) => {
    frames.push({ node: system, path: pathKey([system.id]) });
    addCanvas(
      system.id === UNASSIGNED ? [] : [system.id],
      at === 0 ? childNodes : system.children,
      at === 0 ? expandedFrames : [],
    );
  });
  return { cards, frames };
}

/**
 * What `render_view` reads of a slice and the styles. The nodes and edges are places in
 * two tables: a deep model is then no deep JSON, and an edge the slice holds twice is
 * still one edge.
 */
export function pageOf(viewSlice, styles, options = {}) {
  const { containerNode, childNodes, ghostUsers, systems, expandedFrames } = viewSlice;
  const { systemEdges, ghostDomains, ghostEntities } = viewSlice;
  const { collapsedCategories, collapsedGroups, groupBy } = options;
  const ownNames = Boolean(
    collapsedCategories?.size || collapsedGroups?.size || groupBy || expandedFrames.length,
  );

  const { cards, frames } = pathsOf(viewSlice);
  const ghostSystems = [...viewSlice.ghostSystems, ...viewSlice.callerGhostSystems];
  const ghosts = [
    ...ghostSystems.flatMap(({ visibleServices }) => visibleServices),
    ...ghostDomains,
    ...ghostEntities,
  ];
  cards.push(...ghosts.map(({ node, path }) => ({ node, path: pathKey(path) })));
  cards.push(...ghostUsers.map((node) => ({ node })));
  frames.push(...ghostSystems.map(({ systemNode }) => ({ node: systemNode })));

  const cardNodes = new Set(cards.map(({ node }) => node));
  const cardIds = new Set(cards.map(({ node }) => node.id));
  const isOnPage = (id) => cardIds.has(id) || (ownNames && id.startsWith(OWN_NAME));
  const kept = inheritanceWithin(containerNode ? [containerNode] : systems, isOnPage);

  const nodes = tableOf();
  const edges = tableOf();
  const storages = tableOf();
  const nodesAt = (list) => list.map(nodes.placeOf);
  const edgesAt = (list) => list.map(edges.placeOf);
  const withNode = (ghost) => ({ ...ghost, node: nodes.placeOf(ghost.node) });
  const systemAt = ({ systemNode, visibleServices }) => ({
    systemNode: nodes.placeOf(systemNode),
    visibleServices: visibleServices.map(withNode),
  });
  const frameAt = ([key, frame]) => [key, { ...frame, edges: edgesAt(frame.edges) }];
  const slice = {
    containerNode: containerNode && nodes.placeOf(containerNode),
    childNodes: nodesAt(childNodes),
    childEdges: edgesAt(viewSlice.childEdges),
    ancestorChain: nodesAt(viewSlice.ancestorChain),
    ghostUsers: nodesAt(ghostUsers),
    ghostUserEdges: edgesAt(viewSlice.ghostUserEdges),
    systems: nodesAt(systems),
    crossSystemEdges: edgesAt(viewSlice.crossSystemEdges),
    ghostSystems: viewSlice.ghostSystems.map(systemAt),
    ghostSystemEdges: edgesAt(viewSlice.ghostSystemEdges),
    callerGhostSystems: viewSlice.callerGhostSystems.map(systemAt),
    callerGhostSystemEdges: edgesAt(viewSlice.callerGhostSystemEdges),
    ghostDomains: ghostDomains.map(withNode),
    ghostDomainEdges: edgesAt(viewSlice.ghostDomainEdges),
    ghostEntities: ghostEntities.map(withNode),
    ghostEntityEdges: edgesAt(viewSlice.ghostEntityEdges),
    resourceLabelMap: pick(viewSlice.resourceLabelMap, cardIds, ownNames),
    implicitEdgeDetails: viewSlice.implicitEdgeDetails ?? [],
    systemEdges: systemEdges && [...systemEdges].map(frameAt),
    expandedFrames,
  };

  // The frame of a system asks for all in it, and for the edges declared there.
  const systemNodes = new Set(systems);
  const inSystems = new Set(systems.flatMap((system) => system.children));
  const childrenOf = (node) => {
    if (systemNodes.has(node)) return node.children;
    return kept.has(node) ? node.children.filter((child) => kept.has(child)) : [];
  };
  const edgesIn = (node) => {
    if (systemNodes.has(node)) return node.edges;
    return inSystems.has(node) ? node.edges.filter(({ from }) => from === node.id) : [];
  };
  const rows = [];
  // The table grows by the children of the nodes the loop comes by.
  for (const node of nodes.rows) {
    rows.push({
      ...(cardNodes.has(node) ? cardOf(node, storages.placeOf) : outlineOf(node)),
      children: nodesAt(childrenOf(node)),
      edges: edgesAt(edgesIn(node)),
    });
  }

  // A card has its own annotations, or those of a node around one of its id.
  const inherited = new Set();
  for (const { annotations } of kept) {
    if (annotations?.length) inherited.add(annotationSuffix(annotations));
  }
  const withIds = ({ node, path }) => {
    const { id, annotations } = node;
    const suffixes = annotations?.length ? [annotationSuffix(annotations)] : [...inherited];
    return { path, ids: [id, ...suffixes.map((suffix) => id + suffix)] };
  };
  return {
    viewSlice: slice,
    model: { nodes: rows, edges: edges.rows.map(edgeOf), storages: storages.rows },
    styles: stylesOf(styles, {
      cards: cards.map(withIds),
      frames: frames.map(({ node, path }) => ({ path, ids: [node.id] })),
      edges: edges.rows,
      ownNames,
    }),
    cardPaths: cards.flatMap(({ path }) => (path === undefined ? [] : [path])),
  };
}

/** The styles `render_deploy` reads: its units and containers have no path. */
export function deployStylesOf({ containers, unclassifiedUnits, ghostEdges }, styles) {
  const inContainers = containers.flatMap(({ serviceId, units }) =>
    units.map(({ id }) => ({ ids: [`${serviceId}::${id}`, id] })),
  );
  return stylesOf(styles, {
    cards: [...inContainers, ...unclassifiedUnits.map(({ id }) => ({ ids: [id] }))],
    frames: containers.map(({ serviceId }) => ({ ids: [serviceId] })),
    edges: ghostEdges,
    ownNames: true,
  });
}

/** The styles of teams and members: `OrgNodeStyles` of `org_card.rs`. */
export function orgNodeStylesOf(styles, ids, paths) {
  const { nodes, orgNodesByPath, defaultNodeStyle } = styles;
  return {
    nodes: pick(nodes, ids),
    orgNodesByPath: paths ? pick(orgNodesByPath, paths.map(pathKey)) : orgNodesByPath,
    defaultNodeStyle,
  };
}
