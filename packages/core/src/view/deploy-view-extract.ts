import type {
  DeployBlock,
  DeployNode,
  Diagnostic,
  KrsEdge,
  KrsFile,
  KrsNode,
  NodeIdPath,
  SystemNode,
} from "../types/ast.js";
import type { EdgeKind } from "../types/ast.js";
import { INFRA_KIND_SET } from "../types/ast.js";
import { childEnd, holdsPath } from "../resolver/edge-target.js";
import { assignEdgeCanonicalIds } from "../resolver/canonical-id.js";
import { buildEntityResolver } from "../resolver/resource-entity.js";
import {
  indexPhysicalTargets,
  physicalTargetsOf,
  type PhysicalTargetIndex,
} from "../spec/infra-index.js";
import {
  isUnassignedSystem,
  UNASSIGNED_SYSTEM_ID,
  withUnassignedSystem,
} from "./unassigned-system.js";
import { anchoredEdgesOf, drawnEdgeKey, withTarget } from "./anchored-edges.js";
import { deriveInfraEdges } from "./derived-edges.js";
import { edgeKey, edgeOwnStyleKey } from "./edge-key.js";
import { bareIdView, nodePathIdentityKey, nodePathRefId } from "../parser/node-path.js";
import {
  collectRealizesTargets,
  countOf,
  groupByRealizes,
  type RealizesGroup,
  type RealizesTarget,
} from "./realizes-groups.js";

export interface DeployContainer {
  /** The service id that these units realize */
  serviceId: string;
  /**
   * The realized node's own id, set only when that id names this container's
   * nodes and nothing else.
   *
   * A consumer that matches a container against the node it realizes — the
   * system view's deploy-jump button — keys on this, not on {@link serviceId}. `serviceId` is the container's identity,
   * and identity can need spelling a node's own id space has no word for: a
   * qualified path when two containers share the bare id (#2549), quotes when
   * a segment carries the separator (#2714).
   *
   * Unset where the ref names no node ({@link unresolvedRef}), and in the
   * cases where a bare id would over-answer:
   *
   * - another container answers to the same bare id (the case #2549 qualified),
   * - the ref **narrowed** to one of several same-named nodes
   *   (`realizes Shop.Api` while an `Admin.Api` also exists), whether or not
   *   that other node is deployed. Matching on the bare id would light both,
   * - the ref names a domain in a service while a container-level node has its id.
   *
   * A bare ref that resolves to several same-named nodes keeps its id: that is
   * broadcast (ADR-927 / ADR-1566), and the container does realize them all.
   */
  nodeId?: string;
  /**
   * The full path of the realized node, set whenever the ref names exactly one,
   * shared id or not (#2935): what a viewer needs to reach that node's own card
   * where {@link nodeId} has no answer. A top-level node's path is its id alone,
   * as on its card. Unset for a broadcast ref and for one that names no
   * container-level node.
   */
  nodePath?: NodeIdPath;
  /**
   * The full path of the one node that stands for the container: the label is
   * its label, and what an export says about the frame (tags, annotations) is
   * read from it (#4499). {@link nodePath} where that is set. Of the several nodes
   * of a broadcast ref it is the one `KrsFile.nodePathRanking` puts first. Unset
   * where the ref names no node, and where two refs that share the container do not
   * name the same domains (`A.Pay` beside `B.Pay` or `Pay`).
   */
  describedBy?: NodeIdPath;
  /**
   * The ref as written, set when it names no node (KRS043). The container then
   * takes nothing from a node that only shares the last segment: its id and its
   * label are the ref (#4499).
   */
  unresolvedRef?: NodeIdPath;
  /**
   * The full path of every node the container stands for, first the one its frame takes
   * its style from (#4505): {@link describedBy} where that is set. Empty where the ref
   * names no node.
   */
  realizedPaths?: readonly NodeIdPath[];
  /** The refs that put a unit here, as written, in the form of `nodePathRefId`. */
  refs?: ReadonlySet<string>;
  /** Human-readable label resolved from the system hierarchy */
  serviceLabel: string;
  units: DeployNode[];
  /**
   * Kind band this container belongs to, when every unit is the same terminal
   * kind. Currently only `job`: a container whose units are all `kind: "job"`
   * is pulled out of the dependency DAG and clustered into a dedicated job band
   * (#1738), so scheduled jobs read as one operational group instead of
   * scattering by the dependency depth of the domain they realize. `undefined`
   * for ordinary (compute / mixed) containers that stay on the DAG.
   */
  kindBand?: "job";
}

export interface DeployGhostEdge {
  from: string;
  to: string;
  label?: string;
  kind: EdgeKind;
  /**
   * The edge the line stands for, its ends spelled as the system view spells them
   * and not as containers: what the style of the line is resolved from (#4497).
   */
  modelEdge?: KrsEdge;
  /**
   * Set only on the union slice of a compare (`diffDeployViewSlices`): the
   * line's own diff state, since two lines of one container pair share their
   * endpoints (#4175).
   */
  diffState?: string;
}

export interface DeployViewSlice {
  /** Label of the deploy block (e.g., "本番環境") */
  deployLabel: string;
  /** Groups of deploy units by realized service */
  containers: DeployContainer[];
  /** Units with no realizes property */
  unclassifiedUnits: DeployNode[];
  /** Edges from the system diagram, between realized services */
  ghostEdges: DeployGhostEdge[];
  /** `ambiguous-edge-base` of the lines whose `edge#<id>` names several of them. */
  edgeDiagnostics?: Diagnostic[];
}

/**
 * Whether a system before this one drew `line` already; counts it where none did.
 *
 * A broadcast container stands for a node in each of several systems. An edge that says
 * the same in two of them is one line, and a system that writes it twice has two: as many
 * lines as the system that writes it most, whatever the order of the systems (#4497).
 *
 * @param copies - the equal edges of this system so far
 */
function isDrawnFor(line: string, drawn: Map<string, number>, copies = new Map<string, number>()) {
  const nth = countOf(copies, line) + 1;
  copies.set(line, nth);
  if (nth <= countOf(drawn, line)) return true;
  drawn.set(line, nth);
  return false;
}

/**
 * {@link extractDeployView} over a parsed or merged file: its deploy blocks, its
 * systems with top-level nodes wrapped (so `realizes` reaches them), and the
 * model-wide `<Parent>.<Child>` target index (#3794).
 */
export function extractModelDeployView(
  krsFile: KrsFile,
  selectedId?: string,
  marksCycles = true,
): DeployViewSlice {
  return extractDeployView(
    krsFile.deploys,
    withUnassignedSystem(krsFile),
    selectedId,
    physicalTargetsOf(krsFile),
    krsFile.nodePathRanking,
    marksCycles,
  );
}

/**
 * The nodes outside every system that a frame can stand for (a client there has no
 * card), for the same style pass: a frame that realizes one
 * is drawn in its style, which it looks up by path (#4505).
 */
export function deployStyleNodes(krsFile: KrsFile): KrsNode[] {
  const { services, domains, databases, queues, storages } = krsFile;
  return [...services, ...domains, ...databases, ...queues, ...storages];
}

/**
 * The edges written from a child of `system` to another one or to a node of another
 * system, spelled and deduplicated as the canvas of a system draws its own: the edges of
 * the system, and those a service block declares from the service itself (#2223), of
 * which one that repeats an edge already drawn adds no line. A block's edge from another
 * source is the parser's `edge-source-mismatch`.
 *
 * Without the marks of the cycles, two edges that only a mark tells apart are one line
 * (`pushGhost`): a cycle that opens elsewhere then adds no line to a compare.
 */
function writtenPeerEdges(
  system: SystemNode,
  topLevelDomains: ReadonlySet<string>,
  marksCycles: boolean,
): KrsEdge[] {
  // The end is the node the edge settled on when that is a child of the
  // system or a top-level node, else the bare id, which `containerIdFor`
  // looks up outside the system as the system-scope spelling always has. A
  // bare id the source service holds itself names its own child, a domain,
  // which no container realizes: taken bare, it would fall through to another
  // system's same-named node (#4140).
  const endOf = (edge: KrsEdge): string | undefined => {
    const settled = childEnd(edge, [system.id]);
    if (settled !== undefined) return settled;
    if (edge.target?.length === 1) return edge.target[0];
    const source = system.children.find((c) => c.id === edge.from);
    return source && holdsPath(source, [edge.to]) ? undefined : edge.to;
  };
  const spelled = (edges: KrsEdge[]): KrsEdge[] =>
    edges.flatMap((edge) => {
      const to = endOf(edge);
      return to === undefined ? [] : [withTarget(edge, to)];
    });
  // An edge from another node is `edge-endpoint-not-at-scope`: no view draws it.
  const sourceIds = new Set([...system.children.map((c) => c.id), ...topLevelDomains]);
  const scopeEdges = spelled(system.edges.filter((edge) => sourceIds.has(edge.from)));
  // `"X.Stock"` and `X.Stock` read the same, and are two nodes.
  const keyOf = (edge: KrsEdge) => JSON.stringify([drawnEdgeKey(edge), edge.target ?? null]);
  const drawn = new Set(scopeEdges.map(keyOf));
  const anchored = spelled(system.children.flatMap(anchoredEdgesOf)).filter((edge) => {
    const key = keyOf(edge);
    if (drawn.has(key)) return false;
    drawn.add(key);
    return true;
  });
  const written = [...scopeEdges, ...anchored];
  return marksCycles ? written : written.map(({ cyclic: _cyclic, ...edge }) => edge);
}

interface ContainerIndex {
  /** The paths of the children of every system. */
  declaredPaths: ReadonlySet<string>;
  containerIdByPath: ReadonlyMap<string, string>;
  broadcastIdByPath: ReadonlyMap<string, string>;
  uniqueIdByBareId: (id: string) => string | undefined;
}

/** Which container answers for the end of an edge that a system holds. */
function containerLookup(index: ContainerIndex) {
  const { declaredPaths, containerIdByPath, broadcastIdByPath, uniqueIdByBareId } = index;

  // An endpoint is a bare id in its system's scope, so it addresses a
  // container by path first: the id alone cannot tell two systems' same-named
  // services apart.
  //
  // When the path misses, what may answer depends on whether the system
  // declares the id itself. If it does, the endpoint IS that node, so only a
  // container of a broadcast ref that stands for it is a match; another
  // system's same-named container is not, and would draw `B.Api` depending on
  // `A.Db` when only `A.Db` is deployed. If it does not, the endpoint lives
  // outside the system (shared infra declared at the top level, or a store
  // another system declares), and the id is the only handle left. That handle
  // answers only while one container holds the id: with `B.Db` and `C.Db` both
  // deployed, a service in A that declares no `Db` names neither, and picking
  // the first would draw a dependency the model never states.
  const containerIdFor = (endpointId: string, systemId: string): string | undefined => {
    const pathKey = nodePathIdentityKey([systemId, endpointId]);
    const byPath = containerIdByPath.get(pathKey) ?? broadcastIdByPath.get(pathKey);
    return byPath ?? (declaredPaths.has(pathKey) ? undefined : uniqueIdByBareId(endpointId));
  };
  // An edge into another system settled on the node it names there, so no container
  // but one that realizes that node may answer (#4512).
  const targetContainerIdFor = (edge: KrsEdge, systemId: string): string | undefined => {
    const { target } = edge;
    if (target === undefined || target.length === 1 || childEnd(edge, [systemId]) !== undefined) {
      return containerIdFor(edge.to, systemId);
    }
    // A path that ends below a service.
    if (target.length > 2 || !declaredPaths.has(nodePathIdentityKey(target))) return undefined;
    return containerIdFor(target[1], target[0]);
  };
  return { containerIdFor, targetContainerIdFor };
}

/**
 * A container is a job band member only when *every* unit is a `job`. A mixed container
 * (job + other kinds) stays on the dependency DAG so its `realizes`-labelled cluster is
 * not split (#1738).
 */
function isJobOnly({ units }: RealizesGroup): boolean {
  return units.length > 0 && units.every((u) => u.kind === "job");
}

/**
 * Extracts a DeployViewSlice from deploy blocks + system nodes.
 * Groups deploy units by their `realizes` value and derives ghost edges
 * from system-level edges between the realized services.
 *
 * @param selectedId - id of the deploy block to render; falls back to the first block if not found
 * @param marksCycles - `false` for a side of a compare, which draws no cycle (#2791)
 */
export function extractDeployView(
  deploys: DeployBlock[],
  systems: SystemNode[],
  selectedId?: string,
  /** Model-wide `<Parent>.<Child>` targets; defaults to an index of `systems`. */
  physicalTargets: PhysicalTargetIndex = indexPhysicalTargets(systems),
  /** Which of several same-named nodes stands for a broadcast ref. */
  nodePathRanking: KrsFile["nodePathRanking"] = new Map(),
  marksCycles = true,
): DeployViewSlice {
  const empty: DeployViewSlice = {
    deployLabel: "",
    containers: [],
    unclassifiedUnits: [],
    ghostEdges: [],
  };

  if (deploys.length === 0) return empty;

  const deployBlock = selectedId
    ? (deploys.find((d) => d.id === selectedId) ?? deploys[0])
    : deploys[0];

  const targets = collectRealizesTargets(systems);
  const { systemChildren, candidatesByBareId } = targets;
  const { groups, unclassifiedUnits } = groupByRealizes(deployBlock.nodes, targets);
  const rankedFirst = (nodes: readonly RealizesTarget[]): RealizesTarget | undefined => {
    const byPath = new Map(nodes.map((n) => [nodePathRefId(n.modelPath), n]));
    return [...bareIdView(byPath, nodePathRanking).values()][0];
  };

  // A container's id is the bare node id, which is what the deploy view has
  // always drawn and what its anchors are built from. Only when two containers
  // would answer to the same bare id does the qualified path take over, and
  // only for those two: an unqualified model keeps every id it had.
  //
  // Both forms are emitted through `nodePathRefId`, not a plain join: the id
  // is what tells two containers apart (`containerCenterX`, the SVG's
  // `data-container-id`, the diff's per-container key), so the way a path is
  // flattened into it has to be injective. A plain join is not — a quoted id
  // that itself contains a dot spells the same string as a qualified path, and
  // `realizes "Shop.Api"` then landed on the container `realizes Shop.Api`
  // built (#2714). Quoting only the segments that would make the join
  // ambiguous costs nothing anywhere else: a non-empty id with no `.`, `"` or
  // `\` in it is emitted exactly as before.
  const groupsByBareId = new Map<string, number>();
  // A qualified ref that names no node is spelled in full, and leaves the bare id
  // to the containers of the nodes that have it.
  const hasBareId = (group: RealizesGroup): boolean => (group.unresolvedRef?.length ?? 1) === 1;
  for (const group of groups) {
    if (!hasBareId(group)) continue;
    groupsByBareId.set(group.bareId, countOf(groupsByBareId, group.bareId) + 1);
  }
  const qualifyingPathOf = (group: RealizesGroup): NodeIdPath | undefined =>
    group.path !== undefined && (groupsByBareId.get(group.bareId) ?? 0) > 1
      ? group.path
      : undefined;
  const containerIdOf = (group: RealizesGroup): string =>
    nodePathRefId(qualifyingPathOf(group) ?? group.unresolvedRef ?? [group.bareId]);
  // The bare id a consumer may match a *node* by, or undefined when it would
  // answer for more nodes than this container realizes. A narrowing ref is the
  // case counting containers misses: `realizes Shop.Api` with no `Admin.Api`
  // container still must not light `Admin.Api`'s deploy button, because the id
  // `Api` reaches both nodes and only one of them is deployed.
  const matchableNodeIdOf = (group: RealizesGroup): string | undefined => {
    if (group.unresolvedRef || qualifyingPathOf(group) !== undefined) return undefined;
    const sameNamed = countOf(candidatesByBareId, group.bareId);
    if (group.matches.length === 0) return sameNamed > 0 ? undefined : group.bareId;
    const narrowsToOneOfSeveral = group.path !== undefined && sameNamed > 1;
    return narrowsToOneOfSeveral ? undefined : group.bareId;
  };

  // Build containers
  const containers: DeployContainer[] = [];
  const containerIdByPath = new Map<string, string>();
  const containerIdByBareId = new Map<string, string>();
  // The same for the nodes that a container of a broadcast ref stands for, a container
  // of one of them alone first.
  const broadcastIdByPath = new Map<string, string>();
  for (const group of groups) {
    const serviceId = containerIdOf(group);
    if (group.path) containerIdByPath.set(nodePathIdentityKey(group.path), serviceId);
    else
      for (const { path } of group.matches)
        broadcastIdByPath.set(nodePathIdentityKey(path), serviceId);
    if (hasBareId(group) && !containerIdByBareId.has(group.bareId)) {
      containerIdByBareId.set(group.bareId, serviceId);
    }
    const realized = group.matches.length > 0 ? group.matches : group.nestedMatches;
    const first = rankedFirst(realized);
    const node = group.matches.length === 0 && group.hasMixedDomains ? undefined : first;
    containers.push({
      serviceId,
      ...(matchableNodeIdOf(group) === undefined ? {} : { nodeId: group.bareId }),
      ...(group.path && node ? { nodePath: node.modelPath } : {}),
      ...(node ? { describedBy: node.modelPath } : {}),
      ...(group.unresolvedRef ? { unresolvedRef: group.unresolvedRef } : {}),
      realizedPaths: first ? [...new Set([first, ...realized])].map((n) => n.modelPath) : [],
      refs: group.refs,
      serviceLabel: node?.label ?? (hasBareId(group) ? group.bareId : serviceId),
      units: group.units,
      ...(isJobOnly(group) ? { kindBand: "job" as const } : {}),
    });
  }

  // Build ghost edges between realized targets. Two sources are merged:
  //   1. the system's service→service edges, those written in a service block
  //      included (as the system view lifts them, #2223, #4140), and
  //   2. synthesized `service → infra` dependency edges (`deriveInfraEdges`,
  //      from usecase `resource <Infra>.<Sub>` refs) — so a service container
  //      connects to the realized store's container (#1658). The same helper
  //      backs the system view, keeping both views' dependency sets in sync.
  // Both endpoints must be realized (have a deploy unit). Each written edge is a line
  // of its own, as in the system view (#4497). A derived one is drawn only between two
  // containers that have no line yet.
  const ghostEdges: DeployGhostEdge[] = [];
  const joinedPairs = new Set<string>();
  const drawnOfLine = new Map<string, number>();

  const declaredPaths = new Set(systemChildren.map((c) => nodePathIdentityKey(c.path)));
  const { containerIdFor, targetContainerIdFor } = containerLookup({
    declaredPaths,
    containerIdByPath,
    broadcastIdByPath,
    // Only while one container holds the id does the id alone name it.
    uniqueIdByBareId: (id) =>
      groupsByBareId.get(id) === 1 ? containerIdByBareId.get(id) : undefined,
  });

  /** `copies` counts the equal edges of one system; a derived edge has none. */
  const pushGhost = (edge: KrsEdge, system: SystemNode, copies?: Map<string, number>): void => {
    const isChild = declaredPaths.has(nodePathIdentityKey([system.id, edge.from]));
    const from = containerIdFor(edge.from, isChild ? system.id : UNASSIGNED_SYSTEM_ID);
    const to = targetContainerIdFor(edge, system.id);
    if (from === undefined || to === undefined) return;
    const pair = edgeKey({ from, to });
    if (!copies && joinedPairs.has(pair)) return;
    const line = JSON.stringify([pair, edgeOwnStyleKey(edge)]);
    if (isDrawnFor(line, drawnOfLine, copies)) return;
    joinedPairs.add(pair);
    ghostEdges.push({ from, to, label: edge.label, kind: edge.kind, modelEdge: { ...edge } });
  };

  // A system may write an edge from a domain outside every system.
  const topLevel = systems.find(isUnassignedSystem)?.children ?? [];
  const topLevelDomains = new Set(topLevel.filter((n) => n.kind === "domain").map((n) => n.id));
  for (const system of systems) {
    const copies = new Map<string, number>();
    for (const edge of writtenPeerEdges(system, topLevelDomains, marksCycles)) {
      pushGhost(edge, system, copies);
    }
  }

  // Derive service→infra dependencies one system's services at a time, against
  // the infra of EVERY system: shared infra is commonly declared at the top
  // level (a dedicated infra file) and referenced by services inside a
  // `system`, so the service and the infra node live in different `children`
  // lists, and a merged infra list lets that canonical pattern resolve. The
  // services stay per system so each edge keeps the system it came from:
  // derived over one merged list, the edges carried bare ids only, and a second
  // system's same-named `Api -> Db` resolved to the first system's containers
  // and was deduped away (#2817). Entity ids are one model-wide namespace
  // (ADR-1870), so a single resolver serves every system.
  const allChildren = systems.flatMap((s) => s.children);
  const allInfra = allChildren.filter((n) => INFRA_KIND_SET.has(n.kind));
  const entityResolver = buildEntityResolver(allChildren, physicalTargets);
  for (const system of systems) {
    const services = system.children.filter((n) => n.kind === "service");
    for (const edge of deriveInfraEdges([...services, ...allInfra], entityResolver)) {
      pushGhost(edge, system);
    }
  }

  // For `edge#<id>` rules.
  const edgeDiagnostics = assignEdgeCanonicalIds(ghostEdges.flatMap((l) => l.modelEdge ?? []));

  return {
    deployLabel: deployBlock.label ?? deployBlock.id,
    containers,
    unclassifiedUnits,
    ghostEdges,
    edgeDiagnostics,
  };
}
