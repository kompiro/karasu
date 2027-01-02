import type { DeployNode } from "../types/ast.js";
import type {
  DeployContainer,
  DeployGhostEdge,
  DeployViewSlice,
} from "../view/deploy-view-extract.js";
import { alignContainerIds } from "./deploy-container-ids.js";
import { pairEdgesOneByOne } from "./pair-edges.js";
import type { DiffState, EdgeDiffMeta, NodeDiffMeta } from "./diff-meta.js";

export interface DiffedDeployView {
  /** Union DeployViewSlice — passed to the existing layout/render pipeline. */
  slice: DeployViewSlice;
  /**
   * Diff state per deploy unit id. A unit drawn as several cards is folded:
   * `changed` when their states differ, as when it moved to another service.
   * The state of one card is in {@link nodesByCard}.
   */
  nodes: Map<string, NodeDiffMeta>;
  /**
   * Diff state per drawn card, keyed as the deploy layout keys it and as
   * `data-node-id` spells it: `<serviceId>::<unitId>`, or the bare unit id for
   * a unit that realizes nothing (#4355).
   */
  nodesByCard: Map<string, NodeDiffMeta>;
  /**
   * Diff state per ghost edge under its `edgeDiffKey`, and per container pair
   * under its `edgeKey` (folded: `changed` when its edges differ), as
   * `DiffedView.edges`.
   */
  edges: Map<string, EdgeDiffMeta>;
  /** Diff state per container keyed by its `serviceId` in {@link slice} (Issue #750). */
  containers: Map<string, DiffState>;
}

function deployNodeChanges(
  before: DeployNode,
  after: DeployNode,
): NodeDiffMeta["changes"] | undefined {
  const out: NonNullable<NodeDiffMeta["changes"]> = {};
  if ((before.label ?? "") !== (after.label ?? "")) {
    out.label = { before: before.label, after: after.label };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function diffDeployUnits(
  before: readonly DeployNode[],
  after: readonly DeployNode[],
  diff: Map<string, NodeDiffMeta>,
): DeployNode[] {
  const beforeById = new Map(before.map((n) => [n.id, n]));
  const merged: DeployNode[] = [];
  const seen = new Set<string>();

  for (const unit of after) {
    const prev = beforeById.get(unit.id);
    if (prev === undefined) {
      diff.set(unit.id, { state: "added" });
    } else {
      const changes = deployNodeChanges(prev, unit);
      diff.set(unit.id, { state: changes ? "changed" : "unchanged", changes });
    }
    merged.push(unit);
    seen.add(unit.id);
  }
  for (const unit of before) {
    if (seen.has(unit.id)) continue;
    diff.set(unit.id, { state: "removed" });
    merged.push(unit);
  }
  return merged;
}

/** The key `layoutDeploy` stores a container's unit under. */
function cardKey(serviceId: string, unitId: string): string {
  return `${serviceId}::${unitId}`;
}

/** The states of one unit's cards as a single entry under its bare id. */
function foldCards(cards: readonly NodeDiffMeta[]): NodeDiffMeta {
  if (cards.every((card) => card.state === cards[0].state)) return cards[0];
  const changes = cards.find((card) => card.changes !== undefined)?.changes;
  return { state: "changed", ...(changes === undefined ? {} : { changes }) };
}

function diffContainers(
  before: readonly DeployContainer[],
  after: readonly DeployContainer[],
  recordCard: (serviceId: string, unitId: string, meta: NodeDiffMeta) => void,
  containerDiff: Map<string, DiffState>,
): DeployContainer[] {
  const beforeByService = new Map(before.map((c) => [c.serviceId, c]));
  const merged: DeployContainer[] = [];
  const seen = new Set<string>();

  for (const container of after) {
    const prev = beforeByService.get(container.serviceId);
    if (prev === undefined) {
      // Whole container is new — mark every unit as added.
      for (const unit of container.units) {
        recordCard(container.serviceId, unit.id, { state: "added" });
      }
      containerDiff.set(container.serviceId, "added");
      merged.push(container);
    } else {
      const unitDiffs = new Map<string, NodeDiffMeta>();
      const mergedUnits = diffDeployUnits(prev.units, container.units, unitDiffs);
      let anyChanged = false;
      for (const [id, meta] of unitDiffs) {
        recordCard(container.serviceId, id, meta);
        if (meta.state !== "unchanged") anyChanged = true;
      }
      containerDiff.set(container.serviceId, anyChanged ? "changed" : "unchanged");
      merged.push({ ...container, units: mergedUnits });
    }
    seen.add(container.serviceId);
  }
  for (const container of before) {
    if (seen.has(container.serviceId)) continue;
    for (const unit of container.units) {
      recordCard(container.serviceId, unit.id, { state: "removed" });
    }
    containerDiff.set(container.serviceId, "removed");
    merged.push(container);
  }
  return merged;
}

function diffGhostEdges(
  before: readonly DeployGhostEdge[],
  after: readonly DeployGhostEdge[],
  diff: Map<string, EdgeDiffMeta>,
): DeployGhostEdge[] {
  // One by one, as the system view (#4175): each edge is a line of its own
  // (#4497), so a relabelled one is the old line and a new one. Each line carries its own state, because an old
  // and a new line share their two ends, and may share their kind, so the
  // renderer could not tell one from the other by the key.
  return pairEdgesOneByOne(before, after, diff, (line) => line.modelEdge).map(
    ({ edge, state }) => ({
      ...edge,
      diffState: state,
    }),
  );
}

/**
 * Produce a union DeployViewSlice of two deploy views plus per-element diff state.
 *
 * Containers are matched by the node they realize (`alignContainerIds`), deploy units by their id within one
 * container (so a unit that moved is removed from one and added to the other), ghost edges
 * one by one by `edgeDiffKey` (endpoints, kind and label). The "after" elements appear first so the union layout reflects the
 * new structure; removed elements are appended in their original order so the
 * reader still sees what disappeared.
 *
 * Selecting which deploy block to compare is the caller's responsibility — pass
 * the slices already extracted from the matching block id on each side.
 */
export function diffDeployViewSlices(
  beforeSlice: DeployViewSlice,
  afterSlice: DeployViewSlice,
): DiffedDeployView {
  const { before, after } = alignContainerIds(beforeSlice, afterSlice);
  const nodesByCard = new Map<string, NodeDiffMeta>();
  const cardsByUnit = new Map<string, NodeDiffMeta[]>();
  const record = (key: string, unitId: string, meta: NodeDiffMeta): void => {
    nodesByCard.set(key, meta);
    const cards = cardsByUnit.get(unitId);
    if (cards) cards.push(meta);
    else cardsByUnit.set(unitId, [meta]);
  };
  const edgeDiff = new Map<string, EdgeDiffMeta>();
  const containerDiff = new Map<string, DiffState>();

  const containers = diffContainers(
    before.containers,
    after.containers,
    (serviceId, unitId, meta) => record(cardKey(serviceId, unitId), unitId, meta),
    containerDiff,
  );
  const unclassifiedDiff = new Map<string, NodeDiffMeta>();
  const unclassifiedUnits = diffDeployUnits(
    before.unclassifiedUnits,
    after.unclassifiedUnits,
    unclassifiedDiff,
  );
  for (const [id, meta] of unclassifiedDiff) record(id, id, meta);
  const ghostEdges = diffGhostEdges(before.ghostEdges, after.ghostEdges, edgeDiff);

  const slice: DeployViewSlice = {
    deployLabel: after.deployLabel || before.deployLabel,
    containers,
    unclassifiedUnits,
    ghostEdges,
    edgeDiagnostics: [...(before.edgeDiagnostics ?? []), ...(after.edgeDiagnostics ?? [])],
  };

  const nodes = new Map([...cardsByUnit].map(([id, cards]) => [id, foldCards(cards)]));

  return { slice, nodes, nodesByCard, edges: edgeDiff, containers: containerDiff };
}
