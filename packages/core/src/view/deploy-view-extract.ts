import type {
  DeployBlock,
  DeployNode,
  KrsEdge,
  KrsFile,
  KrsNode,
  NodeIdPath,
  SystemNode,
} from "../types/ast.js";
import type { EdgeKind } from "../types/ast.js";
import { INFRA_KIND_SET, REALIZES_TARGET_KIND_SET } from "../types/ast.js";
import { childEnd, holdsPath } from "../resolver/edge-target.js";
import { buildEntityResolver } from "../resolver/resource-entity.js";
import {
  indexPhysicalTargets,
  physicalTargetsOf,
  type PhysicalTargetIndex,
} from "../spec/infra-index.js";
import {
  modelPathIn,
  synthesizeUnassignedSystem,
  withUnassignedSystem,
} from "./unassigned-system.js";
import { anchoredEdgesOf, isAnchoredAt } from "./anchored-edges.js";
import { deriveInfraEdges } from "./derived-edges.js";
import {
  bareIdView,
  nodePathIdentityKey,
  nodePathRefId,
  resolveNodePathBySuffix,
} from "../parser/node-path.js";

export interface DeployContainer {
  /** The service id that these units realize */
  serviceId: string;
  /**
   * The realized node's own id, set only when that id names this container's
   * nodes and nothing else.
   *
   * A consumer that matches a container against the node it realizes — the
   * system view's deploy-jump button, the draw.io metadata lookup — keys on
   * this, not on {@link serviceId}. `serviceId` is the container's identity,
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
   * read from it (#4499). {@link nodePath} where that is set. Of several nodes (a
   * broadcast ref, or domains of one id in different services) it is the one
   * `KrsFile.nodePathRanking` puts first. Unset where the ref names no node.
   */
  describedBy?: NodeIdPath;
  /**
   * The ref as written, set when it names no node (KRS043). The container then
   * takes nothing from a node that only shares the last segment: its id and its
   * label are the ref (#4499).
   */
  unresolvedRef?: NodeIdPath;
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
}

/**
 * {@link extractDeployView} over a parsed or merged file: its deploy blocks, its
 * systems with top-level nodes wrapped (so `realizes` reaches them), and the
 * model-wide `<Parent>.<Child>` target index (#3794).
 */
export function extractModelDeployView(krsFile: KrsFile, selectedId?: string): DeployViewSlice {
  return extractDeployView(
    krsFile.deploys,
    withUnassignedSystem(krsFile),
    selectedId,
    physicalTargetsOf(krsFile),
    krsFile.nodePathRanking,
  );
}

/**
 * The systems to resolve the styles of the deploy view from: those of the file, and
 * a stand-in for "Unassigned" that holds the edges between its nodes, as a line may
 * stand for one of them (#4446). It leaves the nodes out, so that they do not answer
 * for the frame of a system's node that has their id.
 *
 * It comes first. Edge styles are held by the ids of the two ends and the last
 * system to have the pair wins, so an edge written in a system keeps its own style.
 * A line derived from a `resource` has none, and takes that of an edge outside with
 * the same two ids.
 */
export function deployStyleSystems(krsFile: KrsFile): SystemNode[] {
  const unassigned = synthesizeUnassignedSystem(krsFile);
  if (!unassigned) return krsFile.systems;
  const edges = unassigned.children.flatMap(anchoredEdgesOf);
  return [{ ...unassigned, children: [], edges }, ...krsFile.systems];
}

/**
 * Extracts a DeployViewSlice from deploy blocks + system nodes.
 * Groups deploy units by their `realizes` value and derives ghost edges
 * from system-level edges between the realized services.
 *
 * @param selectedId - id of the deploy block to render; falls back to the first block if not found
 */
export function extractDeployView(
  deploys: DeployBlock[],
  systems: SystemNode[],
  selectedId?: string,
  /** Model-wide `<Parent>.<Child>` targets; defaults to an index of `systems`. */
  physicalTargets: PhysicalTargetIndex = indexPhysicalTargets(systems),
  /** Which of several same-named nodes stands for a broadcast ref. */
  nodePathRanking: KrsFile["nodePathRanking"] = new Map(),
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

  // The nodes a `realizes` ref can name. A system-level child comes first: only a
  // ref that names none of them is looked up below, where a domain in a service
  // can be. Keyed by full path, so two systems' same-named services are two nodes,
  // which is what lets a qualified ref pick one of them.
  interface Candidate {
    path: NodeIdPath;
    modelPath: NodeIdPath;
    label: string;
  }
  const candidates: Candidate[] = [];
  const nestedCandidates: Candidate[] = [];
  // How many of them answer to each bare id — what decides whether a bare id
  // can be handed to a consumer that matches nodes by it (see `nodeId`).
  const candidatesByBareId = new Map<string, number>();
  const countOf = (counts: Map<string, number>, id: string): number => counts.get(id) ?? 0;
  for (const system of systems) {
    const candidateOf = (node: KrsNode, path: NodeIdPath): Candidate => ({
      path,
      modelPath: modelPathIn(system, path),
      label: node.label ?? node.id,
    });
    const walkBelow = (parent: KrsNode, parentPath: NodeIdPath): void => {
      for (const node of parent.children) {
        const path = [...parentPath, node.id];
        if (REALIZES_TARGET_KIND_SET.has(node.kind)) {
          nestedCandidates.push(candidateOf(node, path));
        }
        walkBelow(node, path);
      }
    };
    for (const child of system.children) {
      const path = [system.id, child.id];
      candidates.push(candidateOf(child, path));
      candidatesByBareId.set(child.id, countOf(candidatesByBareId, child.id) + 1);
      walkBelow(child, path);
    }
  }
  const rankedFirst = (nodes: readonly Candidate[]): Candidate | undefined => {
    const byPath = new Map(nodes.map((n) => [nodePathRefId(n.modelPath), n]));
    return [...bareIdView(byPath, nodePathRanking).values()][0];
  };

  // Group units by realizes target
  interface RealizesGroup {
    /** Last segment of the ref — the container's display id when nothing collides. */
    bareId: string;
    /** Full path of the node the ref resolved to, when it named exactly one. */
    path?: NodeIdPath;
    /** The container-level nodes its refs name. */
    matches: Candidate[];
    /** The nodes below that level its refs name. */
    nestedMatches: Candidate[];
    /** The ref, when it names no node. */
    unresolvedRef?: NodeIdPath;
    units: DeployNode[];
  }
  const groupedByRealizes = new Map<string, RealizesGroup>();
  const unclassifiedUnits: DeployNode[] = [];
  // `${unit index}\u0000${container key}` for every membership already made,
  // so the guard below costs one lookup instead of a scan of the container's
  // units — the same shape `deriveDeliversEdges` uses for `service -> client`.
  const seenMembership = new Set<string>();

  for (const [unitIndex, unit] of deployBlock.nodes.entries()) {
    const realizes = unit.properties.realizes;
    if (realizes && realizes.length > 0) {
      for (const target of realizes) {
        // Containers group by the node a ref RESOLVES to, not by the ref's
        // last segment (#2549): grouping by id merged `realizes TenantA.Api`
        // and `realizes TenantB.Api` into one container carrying whichever
        // label was walked last, so the narrowing the qualified form exists to
        // express was inert in the view that consumes `realizes`. A ref that
        // resolves to several nodes (uniform broadcast), or to a domain inside a
        // service, still groups by id. One that resolves to nothing groups by the
        // ref itself, so that it neither joins nor is taken for a node that shares
        // its last segment (#4499).
        const bareId = target.path[target.path.length - 1];
        const matches = resolveNodePathBySuffix(target.path, candidates);
        const nestedMatches =
          matches.length === 0 ? resolveNodePathBySuffix(target.path, nestedCandidates) : [];
        const isUnresolved = matches.length === 0 && nestedMatches.length === 0;
        const resolved = matches.length === 1 ? matches[0] : undefined;
        const key = resolved
          ? nodePathIdentityKey(resolved.path)
          : nodePathRefId(isUnresolved ? target.path : [bareId]);
        let group = groupedByRealizes.get(key);
        if (!group) {
          group = {
            bareId,
            path: resolved?.path,
            matches: [],
            nestedMatches: [],
            unresolvedRef: isUnresolved ? target.path : undefined,
            units: [],
          };
          groupedByRealizes.set(key, group);
        }
        group.matches.push(...matches);
        group.nestedMatches.push(...nestedMatches);
        // One unit joins one container once (#2552). The parser already drops
        // a target spelled identically twice, but the key here is the node a
        // ref RESOLVES to, so two refs it cannot collapse — `realizes Api` and
        // `realizes Shop.Api`, each carrying its own range for
        // `unresolved-realizes` / `realizes-target-ambiguous` — still arrive
        // at one container. Membership is idempotent, the way
        // `deriveDeliversEdges` keeps one `service -> client` edge per pair.
        const membership = `${unitIndex}\u0000${key}`;
        if (seenMembership.has(membership)) continue;
        seenMembership.add(membership);
        group.units.push(unit);
      }
    } else {
      unclassifiedUnits.push(unit);
    }
  }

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
  for (const group of groupedByRealizes.values()) {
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
  // Containers whose ref named no single node (a broadcast over same-named
  // nodes), by bare id. The only containers that realize a node the path
  // lookup cannot reach.
  const unpathedContainerIdByBareId = new Map<string, string>();
  for (const group of groupedByRealizes.values()) {
    const serviceId = containerIdOf(group);
    if (group.path) containerIdByPath.set(nodePathIdentityKey(group.path), serviceId);
    else if (group.matches.length > 0) unpathedContainerIdByBareId.set(group.bareId, serviceId);
    if (hasBareId(group) && !containerIdByBareId.has(group.bareId)) {
      containerIdByBareId.set(group.bareId, serviceId);
    }
    const node = rankedFirst(group.matches.length > 0 ? group.matches : group.nestedMatches);
    // A container is a job band member only when *every* unit is a `job`. A
    // mixed container (job + other kinds) stays on the dependency DAG so its
    // `realizes`-labelled cluster is not split (#1738).
    const isJobOnly = group.units.length > 0 && group.units.every((u) => u.kind === "job");
    containers.push({
      serviceId,
      ...(matchableNodeIdOf(group) === undefined ? {} : { nodeId: group.bareId }),
      ...(group.path && node ? { nodePath: node.modelPath } : {}),
      ...(node ? { describedBy: node.modelPath } : {}),
      ...(group.unresolvedRef ? { unresolvedRef: group.unresolvedRef } : {}),
      serviceLabel: node?.label ?? (hasBareId(group) ? group.bareId : serviceId),
      units: group.units,
      ...(isJobOnly ? { kindBand: "job" as const } : {}),
    });
  }

  // Build ghost edges between realized targets. Two sources are merged:
  //   1. the system's service→service edges, those written in a service block
  //      included (as the system view lifts them, #2223, #4140), and
  //   2. synthesized `service → infra` dependency edges (`deriveInfraEdges`,
  //      from usecase `resource <Infra>.<Sub>` refs) — so a service container
  //      connects to the realized store's container (#1658). The same helper
  //      backs the system view, keeping both views' dependency sets in sync.
  // Both endpoints must be realized (have a deploy unit); dedup by `from->to`.
  const ghostEdges: DeployGhostEdge[] = [];
  const seenGhost = new Set<string>();

  // An endpoint is a bare id in its system's scope, so it addresses a
  // container by path first: the id alone cannot tell two systems' same-named
  // services apart.
  //
  // When the path misses, what may answer depends on whether the system
  // declares the id itself. If it does, the endpoint IS that node, so only a
  // container realizing it without a path (a broadcast) is a match; another
  // system's same-named container is not, and would draw `B.Api` depending on
  // `A.Db` when only `A.Db` is deployed. If it does not, the endpoint lives
  // outside the system (shared infra declared at the top level, or a store
  // another system declares), and the id is the only handle left. That handle
  // answers only while one container holds the id: with `B.Db` and `C.Db` both
  // deployed, a service in A that declares no `Db` names neither, and picking
  // the first would draw a dependency the model never states.
  const declaredPaths = new Set(candidates.map((c) => nodePathIdentityKey(c.path)));
  const containerIdFor = (endpointId: string, systemId: string): string | undefined => {
    const pathKey = nodePathIdentityKey([systemId, endpointId]);
    const byPath = containerIdByPath.get(pathKey);
    if (byPath !== undefined) return byPath;
    if (declaredPaths.has(pathKey)) return unpathedContainerIdByBareId.get(endpointId);
    return groupsByBareId.get(endpointId) === 1 ? containerIdByBareId.get(endpointId) : undefined;
  };

  const pushGhost = (
    edge: { from: string; to: string; label?: string; kind: EdgeKind },
    systemId: string,
  ): void => {
    const from = containerIdFor(edge.from, systemId);
    const to = containerIdFor(edge.to, systemId);
    if (from === undefined || to === undefined) return;
    // `\u0000` and not `->`: both halves are author-chosen ids, and an id may
    // contain the arrow (`service "b->c"` needs no quoting, holding no `.`).
    const key = `${from}\u0000${to}`;
    if (seenGhost.has(key)) return;
    seenGhost.add(key);
    ghostEdges.push({ from, to, label: edge.label, kind: edge.kind });
  };

  for (const system of systems) {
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
    // The system's edges, and the edges a service block declares from the
    // service itself (`isAnchoredAt`), as the system view lifts them (#2223).
    // A block's edge from another source is the parser's `edge-source-mismatch`.
    const written = [
      ...system.edges,
      ...system.children.flatMap((child) => child.edges.filter((e) => isAnchoredAt(child, e))),
    ];
    for (const edge of written) {
      const to = endOf(edge);
      if (to === undefined) continue;
      pushGhost({ from: edge.from, to, label: edge.label, kind: edge.kind }, system.id);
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
      pushGhost({ from: edge.from, to: edge.to, kind: edge.kind }, system.id);
    }
  }

  return {
    deployLabel: deployBlock.label ?? deployBlock.id,
    containers,
    unclassifiedUnits,
    ghostEdges,
  };
}
