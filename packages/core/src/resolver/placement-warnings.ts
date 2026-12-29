// Checks about a node that no block of the level above holds, and a `handles` whose
// domain is not placed where the declaring node reaches it.

import type { KrsNode, KrsFile, HandlesTarget, NodeIdPath, ResourceNode } from "../types/ast.js";
import { nodePathIdentityKey, nodePathKey, nodePathMatchesSuffix } from "../parser/node-path.js";
import type { Warning } from "../types/warnings.js";
import { targetsMayBeImported } from "./import-coupled.js";
import { childEnd } from "./edge-target.js";
import { buildEntityResolver } from "./resource-entity.js";
import { physicalTargetsOf } from "../spec/infra-index.js";
import { LOGICAL_CONTAINMENT } from "../builtins/reference-data.js";

/** Nodes and references placed where nothing holds them. */
export function placementWarnings(file: KrsFile): Warning[] {
  return [
    ...detectUnassignedDomains(file),
    ...detectUnassignedServices(file),
    ...detectUnassignedClients(file),
    ...detectUnresolvedHandles(file),
    ...detectUnassignedDatabases(file),
    ...detectUnassignedQueues(file),
    ...detectUnassignedStorages(file),
    ...detectUnassignedResources(file),
  ];
}

/**
 * Surface a bare `resource <id>` that resolves to no store: not physical
 * dot-notation, not a unique `entity` (the canonical logical form), and not
 * `[external]` (which intentionally has no store). Resolution is model-wide, so
 * the warning is *promoted away* — with zero edits to the usecase — the moment a
 * matching `entity` is declared anywhere (`docs/adr/1870-domain-entity-modeling.md`).
 *
 * Moved here from the parser (which only sees a single declaration): the
 * entity a bare id resolves to may be declared in another domain / service.
 * An ambiguous bare id (>1 matching entity) stays unresolved and warned here;
 * its root-cause collision is reported separately by
 * `detectEntityAnchorCollisions`.
 */
function detectUnassignedResources(file: KrsFile): Warning[] {
  if (targetsMayBeImported(file)) return [];
  const roots = [...file.systems, ...file.services, ...file.domains];
  const resolver = buildEntityResolver(roots, physicalTargetsOf(file));
  const warnings: Warning[] = [];

  function walk(node: KrsNode): void {
    if (node.kind === "resource") {
      const res = node as ResourceNode;
      if (
        !res.ref &&
        !res.tags.includes("external") &&
        resolver.resolve(res).entityId === undefined
      ) {
        warnings.push({
          kind: "unassigned-resource",
          params: { resourceId: res.id },
          loc: res.loc,
        });
      }
    }
    for (const child of node.children) walk(child);
  }

  for (const root of [...file.systems, ...file.services, ...file.clients, ...file.domains]) {
    walk(root);
  }
  return warnings;
}

/**
 * Node kinds that may hold a `domain` yet leave it unassigned — every kind whose
 * `canContain` lists `domain`, minus `service` (a domain under a service *is*
 * assigned). Derived from `LOGICAL_CONTAINMENT` rather than naming `system`
 * directly, so adding a domain parent to `canContain` cannot leave this detector
 * behind (TPL-2165 / TPL-2184). Today the set is exactly `{ system }`.
 */
const UNASSIGNING_DOMAIN_PARENTS: ReadonlySet<string> = new Set(
  [...LOGICAL_CONTAINMENT.entries()]
    .filter(([parent, children]) => parent !== "service" && children.has("domain"))
    .map(([parent]) => parent),
);

/**
 * A `domain` is unassigned when its parent is not a `service` — which is what
 * the warning says ("is not assigned to any service"), so the scan range is
 * decided by parent kind, not by which AST slot the node landed in.
 *
 * Two placements express that state: the file top level, licensed by the
 * top-level grammar (`top-level-declaration`, ADR-1639), and a block parent
 * drawn from `canContain` (ADR-2165) — today only `system`. Both spell the same
 * thing, so both warn: the author picks the spelling, not the meaning (#2184).
 *
 * Rendering is unaffected: the `(Unassigned)` pseudo-system still wraps only the
 * top-level form, because it gives a container to nodes that have none, and a
 * system-nested domain already has one (ADR-681).
 *
 * Nestings outside `canContain` (`client { domain … }`) already report
 * `node-not-in-context`; they are deliberately not reported twice here.
 */
function detectUnassignedDomains(file: KrsFile): Warning[] {
  const unassigned: KrsNode[] = [...file.domains];

  function walk(node: KrsNode): void {
    if (UNASSIGNING_DOMAIN_PARENTS.has(node.kind)) {
      for (const child of node.children) {
        if (child.kind === "domain") unassigned.push(child);
      }
    }
    for (const child of node.children) walk(child);
  }
  for (const root of [
    ...file.systems,
    ...file.services,
    ...(file.clients ?? []),
    ...file.domains,
  ]) {
    walk(root);
  }

  // Report in source order: `file.domains` and the nested hits come from
  // separate AST slots, so concatenating them would surface a top-level domain
  // ahead of a system-nested one declared earlier in the file.
  return unassigned
    .sort((a, b) => (a.loc?.start.offset ?? 0) - (b.loc?.start.offset ?? 0))
    .map((domain) => ({
      kind: "unassigned-domain" as const,
      params: {
        domainId: domain.id,
        ...(domain.label ? { label: domain.label } : {}),
      },
      loc: domain.loc,
    }));
}

function detectUnassignedServices(file: KrsFile): Warning[] {
  return file.services.map((service) => ({
    kind: "unassigned-service" as const,
    params: {
      serviceId: service.id,
      ...(service.label ? { label: service.label } : {}),
    },
    loc: service.loc,
  }));
}

function detectUnassignedClients(file: KrsFile): Warning[] {
  return (file.clients ?? []).map((client) => ({
    kind: "unassigned-client" as const,
    params: {
      clientId: client.id,
      ...(client.label ? { label: client.label } : {}),
    },
    loc: client.loc,
  }));
}

/**
 * Validate `handles` cross-references for `client` and `service` nodes.
 *
 * Expose rule (one-hop, recursive):
 *   A node N exposes domain D iff:
 *     1. N has a child `domain D` (self-owned), OR
 *     2. N declares `handles D` AND at least one of N's outgoing communication
 *        edges targets a node that exposes D.
 *
 * For each `handles D` declaration whose D cannot be resolved through the
 * rule, emit an `unresolved-handles` warning. The rule mirrors how the
 * design doc describes the BFF passthrough chain (client → BFF.handles →
 * backend.owns).
 *
 * Implementation notes:
 * - Operates per-system: only edges declared at the same system scope are
 *   considered. Top-level clients/services (file.clients / file.services)
 *   already produce `unassigned-*` warnings; their `handles` declarations
 *   simply have no edges to resolve through.
 * - The nodes that expose a domain are collected from its owners outward, against
 *   the edges, so a cycle of re-exports ends by itself and the order the edges
 *   are written in does not matter (#4335).
 * - `delivers` is a service-side property and not an edge, so it does not
 *   participate.
 */
function detectUnresolvedHandles(file: KrsFile): Warning[] {
  const warnings: Warning[] = [];

  for (const system of file.systems) {
    // Build node lookup and the index of edge sources keyed by target id.
    const nodeById = new Map<string, KrsNode>();
    for (const child of system.children) {
      nodeById.set(child.id, child);
    }
    const sourcesByTarget = new Map<string, string[]>();
    for (const edge of system.edges) {
      const target = childEnd(edge, [system.id]) ?? edge.to;
      const sources = sourcesByTarget.get(target);
      if (sources) sources.push(edge.from);
      else sourcesByTarget.set(target, [edge.from]);
    }

    // A `handles` ref is a node reference path (#2088), and the expose rule is
    // evaluated against the nodes it RESOLVES to, not the path text: a direct
    // child domain matches when the ref suffixes its full path
    // `[system, host, domain]`, and two refs name the same target when their
    // resolved sets overlap. Candidate paths of every domain directly under a
    // system-level child, computed once per system.
    const domainPaths: NodeIdPath[] = [];
    for (const host of system.children) {
      for (const child of host.children) {
        if (child.kind === "domain") domainPaths.push([system.id, host.id, child.id]);
      }
    }
    // Resolution memoized per ref: the expose rule asks for it at every edge it
    // follows, and each answer is a linear scan of the system's domains.
    const resolvedByRef = new Map<string, ReadonlySet<string>>();
    const resolvedKeys = (ref: NodeIdPath): ReadonlySet<string> => {
      const key = nodePathIdentityKey(ref);
      let keys = resolvedByRef.get(key);
      if (!keys) {
        keys = new Set(
          domainPaths.filter((path) => nodePathMatchesSuffix(ref, path)).map(nodePathIdentityKey),
        );
        resolvedByRef.set(key, keys);
      }
      return keys;
    };
    const sameTarget = (a: NodeIdPath, b: NodeIdPath): boolean => {
      const bKeys = resolvedKeys(b);
      for (const key of resolvedKeys(a)) {
        if (bKeys.has(key)) return true;
      }
      return false;
    };

    function ownsDomain(node: KrsNode, ref: NodeIdPath): boolean {
      return node.children.some(
        (c) => c.kind === "domain" && nodePathMatchesSuffix(ref, [system.id, node.id, c.id]),
      );
    }

    function declaredHandles(node: KrsNode): HandlesTarget[] | undefined {
      if (node.kind === "client" || node.kind === "service") {
        return node.properties.handles;
      }
      return undefined;
    }

    // The ids of the nodes that expose what a ref names. The key is the injective
    // encoding, not `nodePathKey`'s dotted join: `handles "a.b"` and `handles a.b`
    // are different refs that resolve differently, and one shared key would answer
    // for whichever was written first (TPL-1352).
    const exposersByRef = new Map<string, ReadonlySet<string>>();
    function exposersOf(ref: NodeIdPath): ReadonlySet<string> {
      const refKey = nodePathIdentityKey(ref);
      const cached = exposersByRef.get(refKey);
      if (cached) return cached;

      const exposers = new Set<string>();
      // Rule 1: own — a direct child domain the ref resolves to.
      for (const [id, node] of nodeById) {
        if (ownsDomain(node, ref)) exposers.add(id);
      }
      // Rule 2: re-export — a node with an edge to one that exposes the target,
      // which declares a `handles` ref naming the same target. The loop also
      // visits the ids added while it runs.
      for (const id of exposers) {
        for (const from of sourcesByTarget.get(id) ?? []) {
          const source = nodeById.get(from);
          if (source && declaredHandles(source)?.some((own) => sameTarget(own.path, ref))) {
            exposers.add(from);
          }
        }
      }
      exposersByRef.set(refKey, exposers);
      return exposers;
    }

    // Check every client / service in this system that declares `handles`.
    for (const node of system.children) {
      if (node.kind !== "client" && node.kind !== "service") continue;
      const handles = node.properties.handles;
      if (!handles || handles.length === 0) continue;

      for (const target of handles) {
        if (exposersOf(target.path).has(node.id)) continue;

        warnings.push({
          kind: "unresolved-handles",
          params: {
            nodeId: node.id,
            nodeKind: node.kind,
            domainId: nodePathKey(target.path),
          },
          // The reference's own range, not the node's: `handles A, B` must
          // point at the entry that failed the expose rule, exactly as
          // `unresolved-realizes` points at one target of a comma list.
          loc: target.loc,
        });
      }
    }
  }

  return warnings;
}

function detectUnassignedDatabases(file: KrsFile): Warning[] {
  return (file.databases ?? []).map((db) => ({
    kind: "unassigned-database" as const,
    params: {
      databaseId: db.id,
      ...(db.label ? { label: db.label } : {}),
    },
    loc: db.loc,
  }));
}

function detectUnassignedQueues(file: KrsFile): Warning[] {
  return (file.queues ?? []).map((q) => ({
    kind: "unassigned-queue" as const,
    params: {
      queueId: q.id,
      ...(q.label ? { label: q.label } : {}),
    },
    loc: q.loc,
  }));
}

function detectUnassignedStorages(file: KrsFile): Warning[] {
  return (file.storages ?? []).map((s) => ({
    kind: "unassigned-storage" as const,
    params: {
      storageId: s.id,
      ...(s.label ? { label: s.label } : {}),
    },
    loc: s.loc,
  }));
}
