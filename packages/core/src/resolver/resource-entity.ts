import type { KrsNode, ResourceNode, EntityNode } from "../types/ast.js";
import {
  indexPhysicalTargets,
  resolvePhysicalRef,
  type DeclaredClientStorage,
  type PhysicalTargetIndex,
} from "../spec/infra-index.js";

/**
 * The outcome of resolving a `resource` reference to the infra store it
 * ultimately depends on. A resource reaches a store in one of two ways:
 *
 * - **physical**: dot-notation `resource OrderDB.orders` → `ref.parent` is the
 *   infra block id directly.
 * - **logical (canonical)**: a bare `resource Order` resolves to a unique
 *   `entity Order`; its `table OrderDB.orders` physical mapping supplies the
 *   store. This is the design's canonical form — the usecase thinks in terms of
 *   the entity, and the physical table is derived transitively
 *   (`usecase → entity → table → database`). See
 *   `docs/adr/1870-domain-entity-modeling.md`.
 */
interface ResolvedResourceRef {
  /**
   * Infra block id the resource ultimately targets (physical dot-notation, or
   * an entity-mediated `tableRef.parent`). Undefined when the bare id does not
   * resolve to a unique entity, or when the resolved entity has no physical
   * `tableRef` yet (the legitimate forward-design intermediate state).
   */
  infraParentId?: string;
  /**
   * Leaf sub-resource id the resource targets (the `child` of a physical
   * dot-notation ref or an entity's `tableRef`). Paired with `infraParentId`
   * it forms the table-granular key `parent.child`. Undefined whenever
   * `infraParentId` is (unresolved bare id, or a resolved entity with no
   * physical mapping yet).
   */
  infraChildId?: string;
  /** Entity id when a bare resource resolved to a unique entity. */
  entityId?: string;
  /**
   * The client storage a dotted reference names (#3794). Set only then, and
   * `infraParentId` is undefined: a client's storage is not an infra store.
   */
  clientStorage?: DeclaredClientStorage;
  /**
   * True when a bare id matched more than one entity declaration model-wide. Such a
   * reference is left unresolved (the root cause is separately surfaced by the
   * `entity-anchor-collision` warning).
   */
  ambiguous: boolean;
}

export interface EntityResolver {
  resolve(resource: ResourceNode): ResolvedResourceRef;
}

/**
 * Index every `entity` of the subtree by id (ids may collide). One declaration
 * placed in several systems is one entity, so it is counted by its `loc`, which
 * the copies made for each place share (#4106, #4127).
 */
function collectEntities(node: KrsNode, out: Map<string, EntityNode[]>): void {
  if (node.kind === "entity") {
    const declared = out.get(node.id);
    if (!declared) out.set(node.id, [node as EntityNode]);
    else if (!declared.some((e) => e.loc === node.loc)) declared.push(node as EntityNode);
  }
  for (const child of node.children) collectEntities(child, out);
}

/**
 * Build a resolver over the given model roots. Entity ids form a flat,
 * model-wide namespace (a bare `resource Order` may resolve to an `entity Order`
 * declared in another domain / service), so callers pass the whole model scope,
 * not a single container's children.
 *
 * Resolution requires a **unique** entity match: an entity id declared twice is
 * ambiguous and left unresolved, mirroring the unique-target requirement the
 * design specifies (`docs/adr/1870-domain-entity-modeling.md`, §resource 解決).
 */
export function buildEntityResolver(
  roots: KrsNode[],
  /**
   * Model-wide `<Parent>.<Child>` targets (#3794). Callers build the resolver
   * over different roots, so a client the roots do not hold is still known as
   * a client here. Defaults to an index of `roots`.
   */
  physicalTargets: PhysicalTargetIndex = indexPhysicalTargets(roots),
): EntityResolver {
  const index = new Map<string, EntityNode[]>();
  for (const root of roots) collectEntities(root, index);

  return {
    resolve(resource: ResourceNode): ResolvedResourceRef {
      // Physical dot-notation wins directly; no entity lookup needed.
      if (resource.ref) {
        const target = resolvePhysicalRef(physicalTargets, resource.ref.parent, resource.ref.child);
        if (target.kind === "client") return { clientStorage: target.storage, ambiguous: false };
        // An infra leaf, or nothing: the parent stays the infra id, as before,
        // and each reader checks it against the infra blocks in its own scope.
        return {
          infraParentId: resource.ref.parent,
          infraChildId: resource.ref.child,
          ambiguous: false,
        };
      }
      const matches = index.get(resource.id);
      if (!matches || matches.length === 0) {
        return { ambiguous: false };
      }
      if (matches.length > 1) {
        return { ambiguous: true };
      }
      const entity = matches[0];
      // Resolved logically. `infraParentId` / `infraChildId` stay undefined when
      // the entity has no physical mapping yet — the resource is still resolved
      // (no unassigned-resource warning), it just derives no service→database edge.
      return {
        entityId: entity.id,
        infraParentId: entity.tableRef?.parent,
        infraChildId: entity.tableRef?.child,
        ambiguous: false,
      };
    },
  };
}
