import { nodePathRefId } from "../parser/node-path.js";
import { resolvePhysicalRef, type PhysicalTargetIndex } from "../spec/infra-index.js";
import type { EntityNode, KrsNode } from "../types/ast.js";
import type { LinkEntry } from "../types/common.js";

/** The infra leaf that an `entity` maps to with `table` (#4532). */
export interface MappedTable {
  /** The reference as `.krs` spells it: `OrderDB.orders`. */
  ref: string;
  /**
   * `missing`: no infra leaf has the path, as `unresolved-table-ref` reports. `external`:
   * none has it, and the entity is `[external]`, whose store may be outside the model.
   */
  status: "found" | "missing" | "external";
  /** `table`, `queue-item` or `bucket`. Only when found, as the two below. */
  kind?: string;
  /** The leaf's own label; absent when it declares none. */
  label?: string;
  /** What the leaf links to, without the documents that the entity links to itself. */
  links: readonly LinkEntry[];
}

/**
 * The table of `node`; `undefined` unless it is an entity with a `table`. A client's
 * storage is no target of it, as in `validatePhysicalRefs`.
 */
export function mappedTableOf(
  node: KrsNode,
  targets: PhysicalTargetIndex,
): MappedTable | undefined {
  if (node.kind !== "entity") return undefined;
  const { tableRef, tags, properties } = node as EntityNode;
  if (!tableRef) return undefined;
  const { parent, child } = tableRef;
  const ref = nodePathRefId([parent, child]);
  const target = resolvePhysicalRef(targets, parent, child);
  if (target.kind !== "infra") {
    return { ref, status: tags.includes("external") ? "external" : "missing", links: [] };
  }
  const block = targets.infra.get(parent)!;
  const own = new Set(properties.links.flatMap(({ document }) => document?.path ?? []));
  const label = block.leafLabels.get(child);
  return {
    ref,
    status: "found",
    kind: block.leafKinds.get(child),
    ...(label !== undefined && label !== child ? { label } : {}),
    links: (block.leafLinks.get(child) ?? []).filter(
      ({ document }) => document === undefined || !own.has(document.path),
    ),
  };
}

/** {@link mappedTableOf} for each of `nodes` that has one. */
export function mappedTablesOf(
  nodes: readonly KrsNode[],
  targets: PhysicalTargetIndex,
): ReadonlyMap<KrsNode, MappedTable> {
  const found = new Map<KrsNode, MappedTable>();
  for (const node of nodes) {
    const table = mappedTableOf(node, targets);
    if (table) found.set(node, table);
  }
  return found;
}
