import type { KrsNode, KrsEdge, NodeIdPath } from "../types/ast.js";
import { nodePathIdentityKey, nodePathRefId } from "../parser/node-path.js";
import { indexPhysicalTargets, type PhysicalTargetIndex } from "../spec/infra-index.js";
import { freeGhostKey, GHOST_PATH_SEPARATOR } from "./ghost-key.js";
import { withoutUnassignedSegment } from "./unassigned-system.js";
import { derivedEdge, isAnchoredAt, nodeId, withTarget } from "./anchored-edges.js";
import { resolveContainerChain } from "./view-path.js";
import { edgeKey } from "./edge-key.js";
import { mappedTablesOf } from "./mapped-table.js";
import {
  emptySlice,
  type GhostEntity,
  type RespelledEdge,
  type ViewPath,
  type ViewSlice,
} from "./view-slice.js";

interface DomainEntityEntry {
  domain: KrsNode;
  /** The domain's full path within its system (`[systemId, …, domainId]`), for suffix resolution (#2088). */
  path: NodeIdPath;
  /** Label of the node that holds the domain; absent for a domain with no service. */
  ownerLabel?: string;
  entities: Map<string, KrsNode>;
}

const domainEntityIndexCache = new WeakMap<KrsNode, DomainEntityEntry[]>();

/**
 * Index every domain (at any depth) **within one system** by id, with its
 * `entity` children. Resolves qualified `DomainId.EntityId` cross-domain relation
 * targets in the entity view.
 *
 * Scoped to a single system on purpose: `DomainId` is only error-level unique
 * *within* a system, so a model-wide index could not disambiguate a domain id
 * shared by two systems. Cross-**system** entity references are out of scope in
 * v1 (this view is per-domain, cross-**domain**). Memoized per system node so the
 * static bundle (which extracts the entity view of every domain) builds it once.
 */
function buildDomainEntityIndex(system: KrsNode): DomainEntityEntry[] {
  const cached = domainEntityIndexCache.get(system);
  if (cached) return cached;
  // Every domain in the system, each with its full path (#2088 slice D1) —
  // duplicates included: which one a reference means is the resolver's
  // question, not the index's. The old id-keyed `!index.has` build let the
  // first domain with an id occupy the slot even when it lacked the
  // referenced entity, silently dropping a written relation (#2575).
  const index: DomainEntityEntry[] = [];
  const walk = (node: KrsNode, prefix: readonly string[], owner?: KrsNode): void => {
    const path = [...prefix, node.id];
    if (node.kind === "domain") {
      const entities = new Map<string, KrsNode>();
      for (const child of node.children) {
        if (child.kind === "entity") entities.set(child.id, child);
      }
      index.push({
        domain: node,
        path,
        ...(owner ? { ownerLabel: owner.label ?? owner.id } : {}),
        entities,
      });
    }
    for (const child of node.children) walk(child, path, node);
  };
  for (const child of system.children) walk(child, withoutUnassignedSegment([system.id]));
  domainEntityIndexCache.set(system, index);
  return index;
}

/**
 * The tag the store canvas stamps on an edge it derived from an `entity`
 * relation (#2721). System-assigned, in the same register as `[implicit]`:
 * never present in `.krs` source. `[implicit]` rolls domain edges **up** to
 * the service level; `[projected]` rolls entity relations **down** onto the
 * `table` leaves they map to. Colour only in the builtin sheet — line style
 * stays owned by `[sync]` / `[async]` (TPL-510).
 */
const PROJECTED_TAG = "projected";

/**
 * Project `entity` relations onto a `database` canvas as `table` → `table`
 * edges (#2721, slice A of #2585).
 *
 * A relation projects when **both** endpoints carry a `table <store>.<leaf>`
 * mapping into `store`. Nothing is recorded in the `.krs`: the projection is
 * a render-time derivation, so the store canvas — which drew its leaves with
 * no relations at all — gains the edges with no edit to the model.
 *
 * Endpoint resolution is the entity view's, not a second copy of it: the
 * relation must start at the entity that declares it ({@link isAnchoredAt},
 * the direction rule), a bare target is intra-domain only, and a qualified
 * `DomainId.EntityId` target goes through {@link entityAt}
 * within the same scope (TPL-1936). A relation the entity view would not draw
 * is not projected either, so the two views cannot disagree about one edge.
 *
 * What does **not** project, by design (TPL-2585): a relation whose endpoint
 * has no `table` mapping, and a relation whose endpoints map into two
 * different stores (it appears on neither canvas). The view is therefore not
 * a complete ER diagram of the entity layer; `coverage` counts the tableless
 * remainder.
 *
 * `scopes` are the per-system domain indexes the model resolves relations in
 * (a no-system file reaches this canvas through the `__unassigned__`
 * pseudo-system, so its orphan domains are one such scope).
 *
 * **Union with the recorded edges** (#2722): `recorded` are the edges the
 * `.krs` states on the canvas — hand-written `table` edges, or the foreign
 * keys `translate --from db` emitted. The recorded side is the confirmed
 * one, so a surviving edge takes only the attributes it does not already
 * have:
 *
 * - same ordered pair from both sources → **one** edge, the recorded one,
 *   without `[projected]`; its **label** is taken from the relation only when
 *   the record has none (a written label wins);
 * - `edge.kind` never transfers — the record's `->` / `-->` is always stated,
 *   so a `-->` relation over a `->` record stays solid (the record states a
 *   different fact: a reference the store enforces);
 * - opposite directions (recorded `A -> B`, projected `B -> A`) → the
 *   recorded side only, and the label does **not** move: `"belongs to"` is
 *   direction-dependent, so carrying it across would make it false.
 *
 * Within the projection the first relation per ordered pair wins, in
 * declaration order. Returns the whole edge list for the canvas.
 */
export function unionProjectedRelations(
  recorded: readonly KrsEdge[],
  projected: readonly KrsEdge[],
): KrsEdge[] {
  const edges: KrsEdge[] = [...recorded];
  const pairKey = (from: string, to: string): string => edgeKey({ from, to });
  /** Ordered pair → index of the first recorded edge on it (label transfer target). */
  const recordedAt = new Map<string, number>();
  /** Pairs a recorded edge occupies in either direction (projection is suppressed). */
  const occupied = new Set<string>();
  recorded.forEach((e, i) => {
    const key = pairKey(e.from, e.to);
    if (!recordedAt.has(key)) recordedAt.set(key, i);
    occupied.add(key);
    occupied.add(pairKey(e.to, e.from));
  });
  for (const edge of projected) {
    const key = pairKey(edge.from, edge.to);
    const at = recordedAt.get(key);
    if (at !== undefined) {
      // Same pair, same direction: the record survives; only a missing label
      // is taken from the relation.
      const rec = edges[at];
      if (rec.label === undefined && edge.label !== undefined) {
        edges[at] = { ...rec, label: edge.label };
      }
      continue;
    }
    if (occupied.has(key)) continue; // opposite direction recorded: record only, no label
    edges.push(edge);
  }
  return edges;
}

/**
 * The entity relations that land on `store`'s leaves, as `[projected]` edges —
 * the projected side of the store canvas before the union above, one edge per
 * ordered pair (first relation wins, in declaration order). Every system is a
 * resolution scope: an entity may map into a store declared in another system,
 * and the `__unassigned__` pseudo-system is how a no-system file's orphan
 * domains reach here. Empty for anything but a `database`.
 *
 * Exported for `coverage`, which diffs this set against `containerCanvasEdges`
 * (`anchored-edges.ts`, #2723) — the report and the canvas must read the same
 * projection, or the report would describe edges nobody sees.
 */
export function projectStoreRelations(store: KrsNode, systems: readonly KrsNode[]): KrsEdge[] {
  if (store.kind !== "database") return [];
  const leafIds = new Set(store.children.map(nodeId));
  const leafOf = (entity: KrsNode) => storeLeafOf(entity, store, leafIds);
  const seen = new Set<string>();
  const projected: KrsEdge[] = [];
  for (const system of systems) {
    const index = buildDomainEntityIndex(system);
    for (const entry of index) {
      for (const entity of entry.entities.values()) {
        const from = leafOf(entity);
        if (from === undefined) continue;
        for (const edge of entity.edges) {
          if (!isAnchoredAt(entity, edge)) continue; // #2501: origin = reference holder
          const target = entityAt(edge, index)?.entity;
          if (!target) continue; // dropped, as in the entity view
          const to = leafOf(target);
          if (to === undefined) continue;
          const key = edgeKey({ from, to });
          if (seen.has(key)) continue;
          seen.add(key);
          projected.push(derivedEdge(edge, from, to, [...edge.tags, PROJECTED_TAG]));
        }
      }
    }
  }
  return projected;
}

/** The one domain of each table of a store, and what each domain is called, by its key. */
export interface StoreDomains {
  axis: ReadonlyMap<string, string>;
  labels: ReadonlyMap<string, string>;
}

/**
 * The domain whose entities map to each table of `store` (#4540), keyed by the domain's
 * path. A table that entities of several domains map to has none: to pick one would say
 * that this domain owns it, which the model does not.
 */
export function storeDomains(store: KrsNode | null, systems: readonly KrsNode[]): StoreDomains {
  if (store?.kind !== "database") return { axis: new Map(), labels: new Map() };
  const leafIds = new Set(store.children.map(nodeId));
  // By its path: a system written in two blocks has an entry for each part of the domain.
  const entriesOf = new Map<string, Map<string, DomainEntityEntry>>();
  for (const entry of systems.flatMap(buildDomainEntityIndex)) {
    for (const entity of entry.entities.values()) {
      const leaf = storeLeafOf(entity, store, leafIds);
      if (leaf === undefined) continue;
      const entries = entriesOf.get(leaf) ?? new Map<string, DomainEntityEntry>();
      entriesOf.set(leaf, entries.set(nodePathRefId(entry.path), entry));
    }
  }
  const single = [...entriesOf].flatMap(([leaf, entries]) =>
    entries.size === 1 ? [...entries].map(([group, entry]) => ({ leaf, group, entry })) : [],
  );
  const drawn = new Map(single.map(({ group, entry }) => [group, entry]));
  return {
    axis: new Map(single.map(({ leaf, group }) => [leaf, group])),
    labels: new Map(
      [...drawn].map(([group, e]) => [group, ghostDomainLabel(e, [...drawn.values()])]),
    ),
  };
}

/** The leaf of `store` that an entity is recorded in. */
function storeLeafOf(
  entity: KrsNode,
  store: KrsNode,
  leafIds: ReadonlySet<string>,
): string | undefined {
  const ref = entity.kind === "entity" ? entity.tableRef : undefined;
  return ref?.parent === store.id && leafIds.has(ref.child) ? ref.child : undefined;
}

/** The entity an edge's `target` names, among the domains of one system. */
function entityAt(
  edge: KrsEdge,
  index: readonly DomainEntityEntry[],
): (DomainEntityEntry & { entity: KrsNode }) | undefined {
  const { target } = edge;
  const entityId = target?.[target.length - 1];
  if (!target || entityId === undefined) return undefined;
  const key = nodePathIdentityKey(target);
  const entry = index.find((e) => nodePathIdentityKey([...e.path, entityId]) === key);
  const entity = entry?.entities.get(entityId);
  return entry && entity && { ...entry, entity };
}

/**
 * What the band prints for the domain of a ghost entity: under a lone card, or
 * as the title of the frame around several. It is the domain's label, with the
 * service in front (`Web › Account`) where another domain on the canvas, that of
 * other ghosts or the viewed one, prints the same label and has a service of
 * another label, or none (#3490). A top-level domain has no service and keeps its label alone.
 */
function ghostDomainLabel(
  entry: DomainEntityEntry,
  onCanvas: readonly DomainEntityEntry[],
): string {
  const ownLabel = ({ domain }: DomainEntityEntry): string => domain.label ?? domain.id;
  const label = ownLabel(entry);
  const { ownerLabel } = entry;
  const shared = onCanvas.some((o) => ownLabel(o) === label && o.ownerLabel !== ownerLabel);
  return shared && ownerLabel !== undefined
    ? `${ownerLabel}${GHOST_PATH_SEPARATOR}${label}`
    : label;
}

/**
 * Extract the **entity view** of a domain: its `entity` children and their
 * relation edges — an alternative drill-down to the domain's usecase view.
 * Returns an empty slice when the path does not resolve to a domain or the
 * domain owns no entities.
 *
 * Relations:
 * - **intra-domain** — a bare `edge.to` matching a local entity id.
 * - **cross-domain** — a qualified `DomainId.EntityId` target. The foreign
 *   entity is surfaced as a muted **ghost** ({@link GhostEntity}), keyed by the
 *   qualified id (entity ids are only warning-level unique, so a bare id can't
 *   disambiguate), and by more of its path where another card has that id: two
 *   services may each declare the domain (#3490). Both outgoing (this domain → foreign) and incoming (foreign →
 *   this domain) directions are collected, mirroring the ghost-domain view
 *   (ADR-460). Bare cross-domain references, and qualified references to
 *   a resource / unknown target, are dropped.
 */
export function extractEntityView(
  systems: KrsNode[],
  path: ViewPath,
  /** The targets of the whole model; those under `systems` when omitted. */
  physicalTargets?: PhysicalTargetIndex,
): ViewSlice {
  const empty = emptySlice();

  const resolved = resolveContainerChain(systems, path);
  if (!resolved) return empty;
  const { ancestorChain } = resolved;
  // ancestorChain[0] is the owning system (resolveContainerChain always seeds it
  // first). Cross-domain resolution is scoped to it — see buildDomainEntityIndex.
  const owningSystem = ancestorChain[0];
  const domain = ancestorChain.pop()!;
  if (domain.kind !== "domain") return empty;

  const entities = domain.children.filter((c) => c.kind === "entity");
  if (entities.length === 0) return empty;

  const childNodes: KrsNode[] = [...entities];
  const childEdges: KrsEdge[] = [];

  const index = buildDomainEntityIndex(owningSystem);
  const ghostMap = new Map<KrsNode, Omit<GhostEntity, "parentDomainLabel">>();
  const ghostEntityEdges: RespelledEdge[] = [];
  /** The domains whose entities are ghosts here, by the key each goes by. */
  const ghostDomains = new Map<string, DomainEntityEntry>();
  const domainKeys = new Map<KrsNode, string>();
  const takenDomainKeys = new Set<string>();
  const takenKeys = new Set(entities.map(nodeId));
  /** The key of the foreign entity's ghost, which is made on first use. */
  const ghostKeyOf = (entry: DomainEntityEntry, foreignEntity: KrsNode): string => {
    const { domain: foreignDomain, path: domainPath } = entry;
    const known = ghostMap.get(foreignEntity);
    if (known) return known.key;
    let domainKey = domainKeys.get(foreignDomain);
    if (domainKey === undefined) {
      domainKey = freeGhostKey(domainPath, 1, takenDomainKeys);
      domainKeys.set(foreignDomain, domainKey);
      ghostDomains.set(domainKey, entry);
    }
    const entityPath = [...domainPath, foreignEntity.id];
    const key = freeGhostKey(entityPath, 2, takenKeys);
    ghostMap.set(foreignEntity, {
      node: foreignEntity,
      parentDomainId: domainKey,
      key,
      path: entityPath,
    });
    return key;
  };

  // Outgoing: this domain's entities → other-domain entities. Bare targets are
  // intra-domain (or dropped); qualified `Other.Foreign` targets become ghosts.
  for (const entity of entities) {
    for (const edge of entity.edges) {
      // The origin-scope rule is what enforces the relation direction here
      // (origin = the reference holder), so a mismatched source is not merely
      // misplaced — it names the wrong end. Drawing it would show a reference
      // the model does not contain, and the ghost branch below would restate
      // it as `entity.id -> …`, fabricating a source the author never wrote
      // (#2501).
      if (!isAnchoredAt(entity, edge)) continue;
      const foreign = entityAt(edge, index);
      if (!foreign) continue;
      if (foreign.domain === domain) {
        childEdges.push(withTarget(edge, foreign.entity.id));
        continue;
      }
      const key = ghostKeyOf(foreign, foreign.entity);
      // `written`: a rule may name the target as the author spells it.
      // Its id names the target as the page of the other domain does, below.
      const idTo = nodePathRefId([foreign.domain.id, foreign.entity.id]);
      ghostEntityEdges.push({ ...edge, from: entity.id, to: key, written: edge, idTo });
    }
  }

  // Incoming: other-domain entities → this domain's entities (qualified `D.local`).
  for (const entry of index) {
    if (entry.domain === domain) continue; // node identity, robust to id collisions
    for (const foreignEntity of entry.entities.values()) {
      for (const edge of foreignEntity.edges) {
        if (!isAnchoredAt(foreignEntity, edge)) continue; // #2501, as above
        const target = entityAt(edge, index);
        if (target?.domain !== domain) continue;
        ghostEntityEdges.push({
          ...edge,
          from: ghostKeyOf(entry, foreignEntity),
          to: target.entity.id,
          // As the page of the entity that holds the reference spells it.
          written: { ...edge, to: nodePathRefId([domain.id, target.entity.id]) },
        });
      }
    }
  }

  const onCanvas = index.filter((e) => e.domain === domain || domainKeys.has(e.domain));
  return {
    ...empty,
    containerNode: domain,
    childNodes,
    childEdges,
    ancestorChain,
    ghostEntities: Array.from(ghostMap.values(), (ghost) => ({
      ...ghost,
      parentDomainLabel: ghostDomainLabel(ghostDomains.get(ghost.parentDomainId)!, onCanvas),
    })),
    ghostEntityEdges,
    mappedTables: mappedTablesOf(
      [...entities, ...ghostMap.keys()],
      physicalTargets ?? indexPhysicalTargets(systems),
    ),
  };
}
