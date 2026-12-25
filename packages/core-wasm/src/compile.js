// The way of a whole model to `CompileCall` of `compile_call.rs` and back (#4257). The
// Rust names a node, an edge or a storage by its place, and the answer has the object of
// the caller there.
import { krsFileOf } from "./krs-file.js";
import { styleSheetOf } from "./style-sheet.js";

/** `Settings` of `settings.rs`. */
export function settingsOf(options) {
  const { theme, displayMode, annotationBadgeLabels, emptyStateLabels } = options;
  const { groupBy, selectedFacets } = options;
  return {
    ...{ theme, displayMode, annotationBadgeLabels, emptyStateLabels },
    ...{ groupBy, selectedFacets },
  };
}

/** What the caller chose, as far as the Rust has to know. */
export function choicesOf(options) {
  const { diagramType, viewPath, selectedDeployId, expandedContainers } = options;
  const { collapsedCategories, collapsedGroups, interactive, nodeControls } = options;
  return {
    settings: settingsOf(options),
    page: {
      ...{ diagramType, viewPath, selectedDeployId },
      expandedContainers: expandedContainers && [...expandedContainers],
      collapsedCategories: collapsedCategories && [...collapsedCategories],
      collapsedGroups: collapsedGroups && [...collapsedGroups],
      interactive: Boolean(interactive),
      nodeControls: Boolean(nodeControls),
    },
  };
}

/** What the Rust reads, and the tables behind its places. */
export function compileInputOf(krsFile, sheets, options, icons) {
  const { file, tables } = krsFileOf(krsFile);
  const input = { file, sheets: sheets.map(styleSheetOf), icons, ...choicesOf(options) };
  return { input, tables };
}

const STYLE_MAPS = [
  ...["nodes", "nodesByPath", "paintedColors", "paintedColorsByPath"],
  ...["layoutHints", "layoutHintsByPath", "orgNodesByPath", "orgLayoutHintsByPath"],
];

// JSON has no infinity.
const edgeStyleOf = (style) => ({ ...style, labelMaxChars: style.labelMaxChars ?? Infinity });
export const edgeStylesOf = (entries) =>
  new Map(entries.map(([key, style]) => [key, edgeStyleOf(style)]));

/** `ResolvedStyles` of the answer: a map comes as a list of its entries. */
export function resolvedStylesOf(answer) {
  const styles = { ...answer };
  for (const name of STYLE_MAPS) styles[name] = new Map(answer[name]);
  for (const name of ["boundaryFrames", "teamFrames"]) {
    styles[name] = { ...answer[name], byId: new Map(answer[name].byId) };
  }
  styles.edges = edgeStylesOf(answer.edges);
  styles.defaultEdgeStyle = edgeStyleOf(answer.defaultEdgeStyle);
  return styles;
}

/** `DeclaredClientStorage` of `infra-index.ts`. */
function storageOf(clientId, declaration) {
  const { id: storageId, storageKind, name } = declaration;
  return { clientId, storageId, storageKind, name, declaration };
}

/** `PhysicalTargetIndex` of `infra-index.ts`. */
function physicalTargetsOf({ infra, infraKinds, clients, unidentified, shadowedClients }, tables) {
  const { nodes, storages } = tables;
  const blockOf = ([infraId, leaves]) => {
    const leafIds = leaves.map(([id]) => id);
    const block = {
      ...{ infraId, kind: infraKinds[infraId], leafIds, leaves: new Set(leafIds) },
      leafLabels: new Map(leaves.map(([id, at]) => [id, nodes[at].label ?? id])),
      leafKinds: new Map(leaves.map(([id, at]) => [id, nodes[at].kind])),
    };
    return [infraId, block];
  };
  const withoutId = new Map(unidentified);
  const clientOf = ([clientId, own]) => {
    const client = {
      clientId,
      storages: new Map(
        own.map(([id, places]) => [id, places.map((at) => storageOf(clientId, storages[at]))]),
      ),
      unidentified: withoutId.get(clientId).map((at) => storages[at]),
    };
    return [clientId, client];
  };
  return {
    infra: new Map(infra.map(blockOf)),
    clients: new Map(clients.map(clientOf)),
    shadowedClients: new Set(shadowedClients),
  };
}

/** `NodeMetadata` of `compile-types.ts` for a card of the system view. */
function nodeMetadataOf(own, { nodes, storages }) {
  const node = nodes[own.node];
  const { description, links, role, resources, capabilities } = node.properties;
  const { team, clientStorage: stored } = own;
  const metadata = {
    kind: node.kind,
    label: node.label ?? node.id,
    ...{ description, descriptionSummary: own.descriptionSummary, links },
    ...(team && { team: team.id, teamPath: team.path, teamLabel: team.label }),
    role: node.kind === "user" ? role : undefined,
    tags: own.tags ?? [...node.tags],
    annotations: [...node.annotations],
    ...{ migrationIntent: own.migrationIntent, draft: own.draft },
    hasChildren: node.children.length > 0,
  };
  if (own.usecases) {
    metadata.resources = resources.map((resource, at) => {
      const usecases = own.usecases[at];
      return usecases ? { ...resource, usecases } : { ...resource };
    });
  }
  if (stored) {
    const { declaration: _, ...target } = storageOf(stored.clientId, storages[stored.storage]);
    metadata.clientStorage = target;
  }
  metadata.capabilities =
    node.kind === "client" && capabilities.length > 0 ? [...capabilities] : undefined;
  metadata.hasDeployContainer = own.hasDeployContainer;
  metadata.viewPath = own.viewPath;
  return metadata;
}

/** `NodeMetadata` for a deploy unit. */
function unitMetadataOf({ runtime, type, image, schedule, realizes, ...unit }) {
  return { ...unit, runtime, type, image, schedule, realizes };
}

const START = { line: 0, column: 0, offset: 0 };

/** The systems of the file, and the frame of the blocks without one if there is any. */
function systemsOf(krsFile, unassigned, { nodes }) {
  if (!unassigned) return krsFile.systems;
  const frame = {
    ...{ kind: "system", id: unassigned.id, label: unassigned.label },
    children: unassigned.children.map((at) => nodes[at]),
    ...{ edges: [], tags: [], annotations: [], properties: { links: [] } },
    loc: { start: { ...START }, end: { ...START } },
  };
  return [...krsFile.systems, frame];
}

function systemResultOf(answer, krsFile, tables) {
  const { metadata, physicalTargets, unassigned, canonicalIds, ...facts } = answer;
  // As `assignEdgeCanonicalIds()` leaves them.
  for (const [at, id] of canonicalIds) tables.edges[at].canonicalId = id ?? undefined;
  const cards = metadata.byPath.map(([path, own]) => [path, nodeMetadataOf(own, tables)]);
  const { nodePathIndex } = krsFile;
  const nodeMetadata = metadata.byId.map(([id, at]) => [
    id,
    { ...cards[at][1], viewPath: nodePathIndex?.get(id) },
  ]);
  return {
    ...facts,
    nodeMetadata: new Map(nodeMetadata),
    nodeMetadataByPath: new Map(cards),
    physicalTargets: physicalTargetsOf(physicalTargets, tables),
    systems: systemsOf(krsFile, unassigned, tables),
  };
}

export const diagnosticsOf = (diagnostics, { locs }) =>
  diagnostics.map(({ loc: at, ...diagnostic }) => {
    const loc = locs[at];
    return loc === undefined ? diagnostic : { ...diagnostic, loc };
  });

export const styleWarningsOf = (warnings) =>
  warnings.map(({ kind, ...params }) => ({ kind, params }));

/**
 * The part of `CompileResult` the answer is for. The caller adds what it has already:
 * the check of the model, the indexes of the file (`ownerIndex`, `orgFileIndexByPath`,
 * `nodeFileIndex`, `nodePathIndex`), its `organizations` and `deployTree`, and the
 * dependencies of the teams, which are worked out when they are asked for.
 */
export function compileResultOf(answer, krsFile, tables) {
  const { svg, styleWarnings, ...own } = answer;
  const result = {
    svg,
    diagnostics: diagnosticsOf(own.diagnostics, tables),
    styleWarnings: styleWarningsOf(styleWarnings),
  };
  delete own.diagnostics;
  if (own.metadata) return { ...result, ...systemResultOf(own, krsFile, tables) };
  if (own.styles) {
    const { styles, anchorIds, systemAnchorPaths } = own;
    return {
      ...result,
      ...{ styles: resolvedStylesOf(styles), anchorIds },
      systemAnchorPaths: new Map(systemAnchorPaths),
    };
  }
  const cards = own.nodeMetadata.map(([key, unit]) => [key, unitMetadataOf(unit)]);
  return { ...result, ...own, nodeMetadata: new Map(cards) };
}
