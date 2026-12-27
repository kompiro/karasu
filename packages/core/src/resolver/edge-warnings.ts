// Checks about an edge: what its ends name, and the cycles edges make.

import type { KrsNode, KrsEdge, KrsFile, NodeIdPath } from "../types/ast.js";
import { nodePathMatchesSuffix } from "../parser/node-path.js";
import { findCyclicDependencies } from "../parser/cyclic-dependencies.js";
import type { Warning } from "../types/warnings.js";
import { buildEdgeEndpointIndex, type EdgeEndpointIndex } from "./edge-endpoint.js";
import { detectEdgeEndpointsNotAtScope } from "./edge-scope-warnings.js";
import { targetReadings } from "./edge-target.js";

/** Edges that a view cannot draw as written, and cyclic dependencies. */
export function edgeWarnings(file: KrsFile): Warning[] {
  // One scope walk shared by the two endpoint detectors, and lazy: a file with
  // no dotted target and no out-of-scope endpoint never needs it.
  let index: EdgeEndpointIndex | undefined;
  const scopeIndex = (): EdgeEndpointIndex => (index ??= buildEdgeEndpointIndex(file));
  return [
    ...detectImplicitExternalRefs(file),
    ...detectUnresolvedEdgeEndpoints(file, scopeIndex),
    ...detectEdgeEndpointsNotAtScope(file, scopeIndex),
    ...findCyclicDependencies(file).warnings,
  ];
}

/**
 * A qualified target on a `system`-scope edge that resolves into another
 * top-level system, judged against the shared endpoint rule (#2577) rather than
 * against `split(".")` into exactly two.
 *
 * A path that resolves inside the declaring system is not one: it simply
 * renders. One that resolves nowhere is `detectUnresolvedEdgeEndpoints`', and
 * one the scope cannot reach is `edge-endpoint-not-at-scope`'s.
 */
function detectImplicitExternalRefs(file: KrsFile): Warning[] {
  const warnings: Warning[] = [];

  for (const system of file.systems) {
    // Build set of system IDs with [external] tag explicitly declared as children of this system.
    // A child node with the same ID as the referenced system suppresses the implicit-external warning.
    const explicitExternalIds = new Set(
      system.children.filter((c) => c.tags.includes("external")).map((c) => c.id),
    );

    for (const edge of system.edges) {
      const targetSystemId = edge.target?.[0];
      if (targetSystemId === undefined || targetSystemId === system.id) continue;
      // Suppressed if the referenced system ID is explicitly declared as [external] in the source system
      if (explicitExternalIds.has(targetSystemId)) continue;
      if (file.systems.some((s) => s.id === targetSystemId)) {
        warnings.push({
          kind: "cross-system-ref-implicit-external",
          params: {
            ref: edge.to,
            sourceSystemId: system.id,
            sourceNodeId: edge.from,
            targetSystemId,
          },
          loc: edge.loc,
        });
      }
    }
  }

  return warnings;
}

/**
 * §S6: an authored edge whose endpoint names nothing in the merged model is
 * dropped during view extraction (the resolved endpoint node is kept,
 * TPL-2170). This surfaces that otherwise-silent drop, in every block that can
 * hold an edge: a bare id as `unresolved-edge-endpoint`, a dotted path as
 * `cross-system-ref-unresolved` (#3655).
 *
 * Only authored edges are inspected: synthetic edges (implicit service edges,
 * usecase→resource edges) are produced during view extraction and never appear
 * on `KrsFile`.
 */
function detectUnresolvedEdgeEndpoints(
  file: KrsFile,
  scopeIndex: () => EdgeEndpointIndex,
): Warning[] {
  const warnings: Warning[] = [];

  // Universe of every node id in the merged model, all kinds, all depths.
  // `nodePathIndex` can't be reused here — it only indexes service / domain.
  const allIds = new Set<string>();
  const collectIds = (node: KrsNode): void => {
    allIds.add(node.id);
    for (const child of node.children) collectIds(child);
  };
  for (const node of [
    ...file.systems,
    ...file.services,
    ...file.domains,
    ...file.clients,
    ...file.databases,
    ...file.queues,
    ...file.storages,
  ]) {
    collectIds(node);
  }

  const checkEdges = (edges: KrsEdge[]): void => {
    for (const edge of edges) {
      for (const side of ["from", "to"] as const) {
        const endpoint = edge[side];
        const refs = targetReadings(side === "to" ? edge : { to: endpoint });
        const names = (ref: NodeIdPath) =>
          ref.length === 1
            ? allIds.has(ref[0])
            : scopeIndex()
                .declared.get(ref[ref.length - 1])
                ?.some((c) => nodePathMatchesSuffix(ref, c.path));
        if (refs.some(names)) continue;
        if (!endpoint.includes(".")) {
          warnings.push({
            kind: "unresolved-edge-endpoint",
            params: { from: edge.from, to: edge.to, unresolvedId: endpoint },
            loc: edge.loc,
          });
          continue;
        }
        warnings.push({
          kind: "cross-system-ref-unresolved",
          params: { ref: endpoint },
          loc: edge.loc,
        });
      }
    }
  };
  const walkEdges = (node: KrsNode): void => {
    checkEdges(node.edges);
    for (const child of node.children) walkEdges(child);
  };
  for (const system of file.systems) {
    checkEdges(system.edges);
    for (const child of system.children) walkEdges(child);
  }
  for (const node of [
    ...file.services,
    ...file.domains,
    ...file.clients,
    ...file.databases,
    ...file.queues,
    ...file.storages,
  ]) {
    walkEdges(node);
  }

  return warnings;
}
