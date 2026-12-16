import type { KrsFile, KrsNode, NodeIdPath } from "../types/ast.js";
import type { Warning, WarningParamsByKind } from "../types/warnings.js";
import type { DeclaredNodePath } from "../parser/reference-validation.js";
import { edgeArrow } from "../types/edge.js";
import { nodePathIdentityKey, nodePathKey } from "../parser/node-path.js";
import { isChildPath, ORIGIN_SCOPED_KINDS, type EdgeEndpointIndex } from "./edge-endpoint.js";
import { edgeScopeFix, readEdgeSource, type EdgeScopeReading } from "./edge-scope-hint.js";
import { readEdgeTarget } from "./edge-target.js";

type ScopeParams = WarningParamsByKind["edge-endpoint-not-at-scope"];

/** What a report says besides the edge, the endpoint and the block. */
type EndpointReport = Pick<ScopeParams, "qualified" | "pathSource"> & EdgeScopeReading["change"];

/**
 * Whether a view draws the block `from` where the edge is written: the declaring
 * block or a node beside it, or a child of it when the target is another child.
 */
function standsAtScope(
  index: EdgeEndpointIndex,
  container: KrsNode,
  from: string,
  targets: readonly NodeIdPath[],
): boolean {
  const peers = index.peers(container);
  // Beside a `usecase` an entity is a peer too, but only the entity view draws it.
  const isDrawn = (m: DeclaredNodePath) => m.kind !== "entity" || container.kind === "entity";
  const named = index.declared.get(from) ?? [];
  if (named.some((m) => peers.has(index.keyOf(m.path)) && isDrawn(m))) return true;
  const path = index.pathOf(container);
  return index.drawnChildIds(container).has(from) && targets.some((t) => isChildPath(t, path));
}

/**
 * An authored edge renders only where its endpoints stand side by side: the
 * view of the block it is declared in, or — for an edge anchored inside a
 * child block — the view that draws that child as a node (`anchored-edges.ts`,
 * `collectAnchoredPeerEdges`; ADR-2223). Either way extraction keeps the edges
 * whose two endpoints are peers at that scope, so an endpoint resolving to a
 * node *outside* the peer set drops the edge from every view. Before #2075 the
 * drop was silent; this surfaces it.
 *
 * Which targets a view reaches from which block is `drawsEdgeTarget`'s answer
 * (`edge-endpoint.ts`), the rule the views follow. The other condition
 * extraction applies — the edge must start at the block that declares it —
 * already has its diagnostic upstream (`edge-source-mismatch`, raised by the
 * parser; ADR-2501).
 *
 * The peer set is per **node instance**, mirroring what the renderer does:
 * `layout.ts`'s multi-system path draws a system's edge only when both
 * endpoints are in that system's own `idSet`. Unioning peers by id would hide
 * two real drops — two same-id `system` blocks in one file (they stay separate
 * AST nodes; only *imported* ones merge into one node via `import-resolver.ts`,
 * where per-instance peers are already correct), and the same `domain` id
 * dispersed across two services, which the entity view keeps distinct by node
 * identity.
 *
 * Skips (owned by other detectors) and the exemptions are documented on
 * `WarningParamsByKind["edge-endpoint-not-at-scope"]`.
 */
export function detectEdgeEndpointsNotAtScope(
  file: KrsFile,
  scopeIndex: () => EdgeEndpointIndex,
): Warning[] {
  const warnings: Warning[] = [];

  const topLevel = [
    ...file.services,
    ...file.domains,
    ...file.clients,
    ...file.databases,
    ...file.queues,
    ...file.storages,
  ];

  // What an edge reaches is `drawsEdgeTarget`'s answer (`edge-endpoint.ts`), read
  // through `readEdgeTarget` as the views read it; what its source names is
  // `readEdgeSource`'s (`edge-scope-hint.ts`).
  const check = (container: KrsNode): void => {
    for (const edge of container.edges) {
      const scope = scopeIndex();
      const { resolution, target } = readEdgeTarget(scope, container, edge);
      const report = (
        endpointId: string,
        at: DeclaredNodePath,
        { placement, ...rest }: EndpointReport,
      ): void => {
        const owner = rest.qualified || rest.pathSource ? undefined : scope.ownerOf(at);
        warnings.push({
          kind: "edge-endpoint-not-at-scope",
          params: {
            from: edge.from,
            to: edge.to,
            endpointId,
            endpointKind: at.kind,
            ...(owner !== undefined ? { ownerId: owner.id, ownerKind: owner.kind } : {}),
            scopeId: container.id,
            scopeKind: container.kind,
            ...rest,
            ...(placement ? { placement: { ...placement, arrow: edgeArrow(edge.kind) } } : {}),
          },
          loc: edge.loc,
        });
      };

      // The node the target settled on, or else every node it can mean.
      const end = target && nodePathIdentityKey(target);
      const ends = resolution.matches.filter((m) => !end || scope.keyOf(m.path) === end);
      let reading: EdgeScopeReading | undefined;
      const fix = () => (reading ??= edgeScopeFix(scope, container, edge, resolution.ref, ends));

      // Set when the report on the source says all there is to say: the hint for a
      // path source spells the whole edge, and a source that names nothing
      // (`detectUnresolvedEdgeEndpoints`) has to be fixed before its target is judged.
      let isSettled = false;
      const endPaths = ends.map((m) => m.path);
      if (!standsAtScope(scope, container, edge.from, endPaths)) {
        const source = readEdgeSource(scope, container, edge.from);
        const [first] = source.matches;
        // In these the parser has reported a source that is not the block itself.
        const bareDomain = !source.isPath && first?.kind === "domain";
        const told =
          (container.kind === "domain" && bareDomain) ||
          (source.isPath && ORIGIN_SCOPED_KINDS.has(container.kind));
        isSettled = first === undefined || (source.isPath && !told);
        if (first !== undefined && !told) {
          const pathSource = source.isPath ? { pathSource: true as const } : {};
          report(edge.from, fix().source ?? first, { ...pathSource, ...fix().change });
        }
      }

      const { ref } = resolution;
      if (resolution.ambiguous) {
        warnings.push({
          kind: "edge-target-ambiguous",
          params: {
            path: nodePathKey(ref),
            candidates: resolution.ambiguous.map((c) => ({
              kind: c.kind,
              path: nodePathKey(c.path),
            })),
          },
          loc: edge.loc,
        });
      }
      if (target || resolution.matches.length === 0 || isSettled) continue;
      // Each end is described as the node the hint takes it for, so the message
      // and the hint name one node.
      const qualified = ref.length > 1 ? { qualified: true as const } : {};
      report(edge.to, fix().target ?? resolution.matches[0], { ...qualified, ...fix().change });
    }
    for (const child of container.children) check(child);
  };
  for (const system of file.systems) check(system);
  for (const node of topLevel) check(node);

  return warnings;
}
