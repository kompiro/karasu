// Checks about a domain or a store that more than one owner shares.

import type { KrsNode, KrsFile, ResourceNode, EntityNode } from "../types/ast.js";
import { INFRA_KIND_SET } from "../types/ast.js";
import { isWriteOperation, isReadOperation } from "../spec/operations.js";
import type { Warning } from "../types/warnings.js";
import { buildEntityResolver } from "./resource-entity.js";
import { physicalTargetsOf } from "../spec/infra-index.js";
import { REFERENCE_DATA } from "../builtins/reference-data.js";

/** Domains and stores more than one owner shares. */
export function sharingWarnings(file: KrsFile): Warning[] {
  return [
    ...detectDomainDispersal(file),
    ...detectSharedInfraFanIn(file),
    ...detectCrossDomainStoreAccess(file),
  ];
}

function detectDomainDispersal(file: KrsFile): Warning[] {
  const warnings: Warning[] = [];

  // Analyze one scope unit (a system's children, or all top-level services).
  // Detection is keyed by domain id — label is a display name and must not affect identity.
  // Each system is an organizational boundary; cross-system domains are intentional.
  function detectInScope(nodes: KrsNode[]): void {
    const domainToServices = new Map<string, Set<string>>();
    // Record the location of the *last* occurrence of each dispersed domain id
    // so the warning can be anchored in the editor (LSP / Monaco) instead of
    // collapsing to the document start. The last occurrence is the one a
    // reader would treat as the "duplicate".
    const domainToLoc = new Map<string, KrsNode["loc"]>();

    function walk(node: KrsNode, parentServiceId?: string): void {
      if (node.kind === "service") {
        parentServiceId = node.id;
      }
      if (node.kind === "domain" && parentServiceId) {
        if (!domainToServices.has(node.id)) {
          domainToServices.set(node.id, new Set());
        }
        domainToServices.get(node.id)!.add(parentServiceId);
        domainToLoc.set(node.id, node.loc);
      }
      for (const child of node.children) {
        walk(child, parentServiceId);
      }
    }

    for (const node of nodes) {
      walk(node);
    }

    for (const [domainId, services] of domainToServices) {
      if (services.size > 1) {
        warnings.push({
          kind: "domain-dispersal",
          params: { domainId, services: Array.from(services) },
          loc: domainToLoc.get(domainId),
        });
      }
    }
  }

  for (const system of file.systems) {
    detectInScope(system.children);
  }
  if (file.services.length > 0) {
    detectInScope(file.services);
  }

  return warnings;
}

/** Kind + declaration location of an in-scope infra block, keyed by id. */
type InfraInScope = Map<string, { kind: "database" | "queue" | "storage"; loc: KrsNode["loc"] }>;

/**
 * The store-role tags: each one declares that the store is *not* the system of
 * record (`[index]` = derived for search, `[cache]` = recoverable by rebuilding,
 * `[analytics]` = ingested for analysis). The shared-store smells are about a
 * shared system of record, so a role-tagged store is out of scope for all of
 * them — several services reading one search index, one asset/session cache or
 * one warehouse is a normal shape, not Database-per-Service (Issues #1733,
 * #2172).
 */
const NON_SOR_ROLE_TAGS = ["index", "cache", "analytics"];

/**
 * True when the node carries a role tag *on a kind that tag applies to*. The
 * `appliesTo` check matters: `[cache]` on a `queue` already reports
 * `tag-not-applicable` ("this tag does nothing here"), and if the tag also
 * suppressed the shared-store smells it would do something after all —
 * silently, and only on the kinds where we told the author it was inert.
 */
function hasNonSorRole(node: KrsNode): boolean {
  return REFERENCE_DATA.tags.some(
    (tag) =>
      NON_SOR_ROLE_TAGS.includes(tag.name) &&
      tag.appliesTo.includes(node.kind) &&
      node.tags.includes(tag.name),
  );
}

/**
 * Collect the infra blocks (`database` / `queue` / `storage`) reachable in a
 * scope, excluding `[external]` stores and every store carrying a
 * {@link NON_SOR_ROLE_TAGS} role tag. Shared by the shared-store
 * diagnostics (`detectSharedInfraFanIn`, `detectCrossDomainStoreAccess`) so the
 * exclusion rule and the kind narrowing live in exactly one place
 * (TPL-1720 — keep the resource→store target set synchronized across
 * every consumer).
 *
 * `[external]`: the smell is about owning a shared store, not depending on a
 * managed third-party one.
 */
function collectInfraInScope(nodes: KrsNode[]): InfraInScope {
  const infra: InfraInScope = new Map();
  function walk(node: KrsNode): void {
    if (INFRA_KIND_SET.has(node.kind) && !node.tags.includes("external") && !hasNonSorRole(node)) {
      infra.set(node.id, { kind: node.kind as "database" | "queue" | "storage", loc: node.loc });
    }
    for (const child of node.children) walk(child);
  }
  for (const node of nodes) walk(node);
  return infra;
}

/**
 * Surface the shared-store "fan-in": ≥2 services with a resolved `resource`
 * dependency on the same `database` / `queue` / `storage` within one system
 * scope. Symmetric with `detectDomainDispersal` (same id under ≥2 services),
 * info-register per ADR-1386 — it states a fact (the Database-per-Service
 * smell), it is not a defect.
 *
 * Keyed on *actual sharing*, so — unlike `infra-redeclared-across-files`, which
 * keys on multi-file declaration redundancy — detection is independent of how
 * many files declared the store: `analyze()` runs on the merged `KrsFile`.
 * `[external]` stores are excluded: depending on a managed third-party store is
 * not the Database-per-Service smell.
 */
function detectSharedInfraFanIn(file: KrsFile): Warning[] {
  const warnings: Warning[] = [];
  // A bare `resource Order` backed by `entity Order { table OrderDB.orders }` counts
  // like `resource OrderDB.orders`. An entity id names one entity in the whole model,
  // so this is built from every root and not per scope: the entity may sit in a
  // top-level domain, or in another system than the service (#4334, TPL-1720).
  const resolver = buildEntityResolver(
    [...file.systems, ...file.services, ...file.domains],
    physicalTargetsOf(file),
  );
  // Each system is an organizational boundary; cross-system sharing of a store
  // is intentional and not surfaced. Top-level services form their own scope.
  function detectInScope(nodes: KrsNode[]): void {
    // Infra ids in this scope, `[external]` and role-tagged stores excluded
    // (see collectInfraInScope for the rationale).
    const infraInScope = collectInfraInScope(nodes);
    const infraToServices = new Map<string, Set<string>>();

    function collectRefs(node: KrsNode, parentServiceId?: string): void {
      if (node.kind === "service") {
        parentServiceId = node.id;
      }
      if (node.kind === "resource" && parentServiceId) {
        const targetId = resolver.resolve(node as ResourceNode).infraParentId;
        if (targetId !== undefined && infraInScope.has(targetId)) {
          if (!infraToServices.has(targetId)) {
            infraToServices.set(targetId, new Set());
          }
          infraToServices.get(targetId)!.add(parentServiceId);
        }
      }
      for (const child of node.children) {
        collectRefs(child, parentServiceId);
      }
    }

    for (const node of nodes) {
      collectRefs(node);
    }

    for (const [infraId, services] of infraToServices) {
      if (services.size > 1) {
        const entry = infraInScope.get(infraId)!;
        warnings.push({
          kind: "shared-infra-fan-in",
          params: { infraId, infraKind: entry.kind, services: Array.from(services) },
          loc: entry.loc,
        });
      }
    }
  }

  for (const system of file.systems) {
    detectInScope(system.children);
  }
  // Top-level (system-less) scope: services live in `file.services`, but
  // top-level infra is bucketed separately in `file.databases` / `queues` /
  // `storages` (not under any service subtree), so feed both in. Without the
  // infra buckets the canonical "top-level store shared by several services"
  // idiom (docs/spec/syntax.md) would never be collected. Each system's own
  // scope already has both, since infra and services are alike `system.children`.
  if (file.services.length > 0) {
    detectInScope([...file.services, ...file.databases, ...file.queues, ...file.storages]);
  }

  return warnings;
}

/**
 * Cross-domain store access (info): a `usecase` in domain A reads/writes an
 * infra leaf owned by a *different* domain B.
 *
 * Ownership is derived from the logical layer — a leaf `infraId.tableId` is
 * owned by every `domain` whose `entity` maps it via `table <InfraId>.<subId>`
 * (ADR-1870). No new syntax: the entity layer is the source of truth,
 * and the physical `table` never carries a domain. Keying is at **leaf
 * granularity** because sibling tables in one `database` can belong to
 * different domains — keying on the whole store would let a reach-in into a
 * co-owned store's foreign table hide behind the accessor being *an* owner of
 * *some* table there.
 *
 * Ownership is a **set** of domains: `owners(leaf) = { D : entity∈D maps leaf }`.
 * The warning fires when `accessingDomain ∉ owners(leaf)` — a single-owner
 * reach-in and a third domain touching a co-owned leaf both fire, while a
 * co-owned leaf's own owners are exempt. `[external]` and role-tagged stores
 * are excluded (symmetric with `shared-infra-fan-in`). Detection runs on the merged
 * `KrsFile` (view-independent) and is scoped per system.
 *
 * Both ownership and access key on the domain **id**, consistent with how the
 * whole model treats domain identity (domain edges, ghost domains, `handles`).
 * A consequence: when the *same* domain id is dispersed across services in one
 * system (the `domain-dispersal` info fact — allowed, not an error), the two
 * dispersed halves are treated as one logical domain, so a usecase in one half
 * reaching into a leaf owned by the other half does **not** fire here (the
 * dispersal itself is what `domain-dispersal` surfaces). Cross-*system* access
 * is out of scope: per-system scoping keeps the id comparison within a single
 * system so identical ids in different systems never conflate (ADR-1911).
 *
 * Paired with but **orthogonal** to `shared-infra-fan-in`: that keys on how
 * many services share a store; this keys on crossing an ownership boundary. The
 * two fire independently on the same store — no double counting, no mutual
 * suppression. The resource→store resolution reuses `buildEntityResolver`, as
 * `deriveInfraEdges` / `detectSharedInfraFanIn` / `detectUnassignedResources` do
 * (TPL-1720). They look an entity up in the whole model; this one looks only in
 * the scope whose ownership it compares.
 * See ADR-1819 (docs/adr/1819-domain-store-ownership-diagnostic.md).
 */
function detectCrossDomainStoreAccess(file: KrsFile): Warning[] {
  const warnings: Warning[] = [];
  const targets = physicalTargetsOf(file); // one model-wide index for every scope
  function detectInScope(nodes: KrsNode[]): void {
    const resolver = buildEntityResolver(nodes, targets);

    // Infra blocks in scope, `[external]` and role-tagged stores excluded
    // (shared with fan-in via collectInfraInScope). Excluded stores also contribute no
    // ownership, so an entity mapping such a leaf yields no owner and never fires.
    const infraInScope = collectInfraInScope(nodes);

    // owners: leaf key `infraId.tableId` -> set of owning domain ids.
    const owners = new Map<string, Set<string>>();
    function collectOwners(node: KrsNode, domainId?: string): void {
      const nextDomain = node.kind === "domain" ? node.id : domainId;
      if (node.kind === "entity" && nextDomain !== undefined) {
        const tableRef = (node as EntityNode).tableRef;
        if (tableRef !== undefined && infraInScope.has(tableRef.parent)) {
          const key = `${tableRef.parent}.${tableRef.child}`;
          let set = owners.get(key);
          if (!set) owners.set(key, (set = new Set()));
          set.add(nextDomain);
        }
      }
      for (const child of node.children) collectOwners(child, nextDomain);
    }
    for (const node of nodes) collectOwners(node);

    // Aggregate crossing accesses by (accessingDomain, leaf). Multiple usecases
    // in one domain touching the same foreign leaf collapse to one warning; the
    // read/write mode is the union of their accesses.
    interface Agg {
      accessingDomain: string;
      owningDomains: string[];
      infraId: string;
      infraKind: "database" | "queue" | "storage";
      tableId: string;
      hasRead: boolean;
      hasWrite: boolean;
      loc: KrsNode["loc"];
    }
    const agg = new Map<string, Agg>();

    function collectAccess(node: KrsNode, domainId?: string): void {
      const nextDomain = node.kind === "domain" ? node.id : domainId;
      if (node.kind === "resource" && nextDomain !== undefined) {
        const resolved = resolver.resolve(node as ResourceNode);
        const { infraParentId: parent, infraChildId: child } = resolved;
        if (parent !== undefined && child !== undefined && infraInScope.has(parent)) {
          const leafKey = `${parent}.${child}`;
          const ownerSet = owners.get(leafKey);
          if (ownerSet && ownerSet.size > 0 && !ownerSet.has(nextDomain)) {
            const aggKey = `${nextDomain}\0${leafKey}`;
            const ops = (node as ResourceNode).properties.operations;
            let entry = agg.get(aggKey);
            if (!entry) {
              entry = {
                accessingDomain: nextDomain,
                owningDomains: Array.from(ownerSet).sort(),
                infraId: parent,
                infraKind: infraInScope.get(parent)!.kind,
                tableId: child,
                hasRead: false,
                hasWrite: false,
                loc: node.loc,
              };
              agg.set(aggKey, entry);
            }
            entry.hasWrite = entry.hasWrite || isWriteOperation(ops);
            entry.hasRead = entry.hasRead || isReadOperation(ops);
            // Point at the last crossing occurrence (mirrors domain-dispersal).
            entry.loc = node.loc;
          }
        }
      }
      for (const child of node.children) collectAccess(child, nextDomain);
    }
    for (const node of nodes) collectAccess(node);

    for (const entry of agg.values()) {
      const mode =
        entry.hasWrite && entry.hasRead ? "readwrite" : entry.hasWrite ? "write" : "read";
      warnings.push({
        kind: "cross-domain-store-access",
        params: {
          accessingDomain: entry.accessingDomain,
          owningDomains: entry.owningDomains,
          infraId: entry.infraId,
          infraKind: entry.infraKind,
          tableId: entry.tableId,
          mode,
        },
        loc: entry.loc,
      });
    }
  }

  for (const system of file.systems) {
    detectInScope(system.children);
  }
  // Top-level (system-less) scope: a top-level domain's usecase can reach into
  // another top-level domain's store, so include `file.domains` alongside the
  // services and the separately-bucketed top-level infra.
  if (file.services.length > 0 || file.domains.length > 0) {
    detectInScope([
      ...file.services,
      ...file.domains,
      ...file.databases,
      ...file.queues,
      ...file.storages,
    ]);
  }

  return warnings;
}
