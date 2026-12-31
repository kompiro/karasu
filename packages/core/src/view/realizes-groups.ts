import type { DeployNode, KrsNode, NodeIdPath, SystemNode } from "../types/ast.js";
import { REALIZES_TARGET_KIND_SET } from "../types/ast.js";
import {
  nodePathIdentityKey,
  nodePathRefId,
  resolveNodePathBySuffix,
} from "../parser/node-path.js";
import { modelPathIn } from "./unassigned-system.js";

/** A node a `realizes` ref can name. */
export interface RealizesTarget {
  path: NodeIdPath;
  /** The same as the indexes spell it. */
  modelPath: NodeIdPath;
  label: string;
}

/** The targets of `systems`, by how a ref reaches them. */
interface RealizesTargets {
  /** System-level children, those of a kind no unit realizes (a `user`) included. */
  systemChildren: RealizesTarget[];
  /** Those of them a unit can realize. */
  candidates: RealizesTarget[];
  /** The nodes below them of a kind a unit can realize. */
  nestedCandidates: RealizesTarget[];
  candidatesByBareId: Map<string, number>;
}

/** The entry of `id` in a map of counts, 0 where it has none. */
export function countOf(counts: ReadonlyMap<string, number>, id: string): number {
  return counts.get(id) ?? 0;
}

export function collectRealizesTargets(systems: readonly SystemNode[]): RealizesTargets {
  // The nodes a `realizes` ref can name. A system-level child comes first: only a
  // ref that names none of them is looked up below, where a domain in a service
  // can be. Keyed by full path, so two systems' same-named services are two nodes,
  // which is what lets a qualified ref pick one of them.
  const systemChildren: RealizesTarget[] = [];
  const candidates: RealizesTarget[] = [];
  const nestedCandidates: RealizesTarget[] = [];
  // How many of the candidates answer to each bare id — what decides whether a bare id
  // can be handed to a consumer that matches nodes by it (see `nodeId`).
  const candidatesByBareId = new Map<string, number>();
  for (const system of systems) {
    const candidateOf = (node: KrsNode, path: NodeIdPath): RealizesTarget => ({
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
      const candidate = candidateOf(child, path);
      systemChildren.push(candidate);
      if (REALIZES_TARGET_KIND_SET.has(child.kind)) {
        candidates.push(candidate);
        candidatesByBareId.set(child.id, countOf(candidatesByBareId, child.id) + 1);
      }
      walkBelow(child, path);
    }
  }
  return { systemChildren, candidates, nestedCandidates, candidatesByBareId };
}

/** The units whose refs share one container. */
export interface RealizesGroup {
  /** Last segment of the ref — the container's display id when nothing collides. */
  bareId: string;
  /** Full path of the node the ref resolved to, when it named exactly one. */
  path?: NodeIdPath;
  /** The container-level nodes its refs name. */
  matches: RealizesTarget[];
  /** The nodes below that level its refs name, of all the refs. */
  nestedMatches: RealizesTarget[];
  /** Whether two of its refs name different nodes below that level. */
  hasMixedDomains: boolean;
  /** Its refs as written, as `nodePathRefId` spells them. */
  refs: Set<string>;
  /** The ref, when it names no node. */
  unresolvedRef?: NodeIdPath;
  units: DeployNode[];
}

/** Whether refs to different domains of one id share `group`, and another domain has the id too. */
export function leavesOutDomain(
  { hasMixedDomains, bareId, nestedMatches }: RealizesGroup,
  { nestedCandidates }: RealizesTargets,
): boolean {
  return (
    hasMixedDomains &&
    nestedCandidates.some((n) => n.path.at(-1) === bareId && !nestedMatches.includes(n))
  );
}

/** Group `units` by what they realize, and set apart those that realize nothing. */
export function groupByRealizes(
  units: readonly DeployNode[],
  { candidates, nestedCandidates }: RealizesTargets,
): { groups: RealizesGroup[]; unclassifiedUnits: DeployNode[] } {
  const groupedByRealizes = new Map<string, RealizesGroup>();
  const unclassifiedUnits: DeployNode[] = [];
  // `${unit index}\u0000${container key}` for every membership already made,
  // so the guard below costs one lookup instead of a scan of the container's
  // units — the same shape `deriveDeliversEdges` uses for `service -> client`.
  const seenMembership = new Set<string>();

  for (const [unitIndex, unit] of units.entries()) {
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
            nestedMatches,
            refs: new Set(),
            hasMixedDomains: false,
            unresolvedRef: isUnresolved ? target.path : undefined,
            units: [],
          };
          groupedByRealizes.set(key, group);
        }
        group.refs.add(nodePathRefId(target.path));
        group.matches.push(...matches);
        if (nestedMatches.length > 0) {
          const known = new Set(group.nestedMatches);
          const isSame =
            known.size === nestedMatches.length && nestedMatches.every((n) => known.has(n));
          group.hasMixedDomains ||= known.size > 0 && !isSame;
          group.nestedMatches = [...new Set([...group.nestedMatches, ...nestedMatches])];
        }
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

  return { groups: [...groupedByRealizes.values()], unclassifiedUnits };
}
