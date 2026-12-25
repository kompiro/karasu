// Checks about an id that more than one node uses.

import type { KrsNode, KrsFile } from "../types/ast.js";
import type { Warning } from "../types/warnings.js";

/** Ids that more than one node uses. */
export function identityWarnings(file: KrsFile): Warning[] {
  return [...detectEntityAnchorCollisions(file)];
}

/**
 * The `entity` deep-link view token addresses a model-wide namespace of
 * {all domain ids} ∪ {all entity ids} (a domain id opens that domain's entity
 * view; an entity id focuses that entity). An id claimed by two targets in
 * that namespace makes `#krs-entity-<id>` ambiguous and produces duplicate DOM
 * ids in the bundled static SVG. Flag it — but only when an entity is involved
 * (two same-id domains across services are the existing domain-dispersal fact,
 * addressed elsewhere), and only for a genuine cross-domain clash: two same-id
 * entities under ONE domain are already a `duplicate-node-id-parent` error, so
 * they are not double-reported here.
 */
function detectEntityAnchorCollisions(file: KrsFile): Warning[] {
  const domainIds = new Set<string>();
  // entity id -> its owning domains' DISTINCT declarations, by `loc`: one id in
  // two systems is two anchors, one definition placed in both is one (#4106).
  const entityOwnerNodes = new Map<string, Set<KrsNode["loc"]>>();
  const entityFirstLoc = new Map<string, KrsNode["loc"]>();

  const visit = (node: KrsNode, parentDomain: KrsNode | undefined): void => {
    if (node.kind === "domain") {
      domainIds.add(node.id);
    } else if (node.kind === "entity") {
      let owners = entityOwnerNodes.get(node.id);
      if (!owners) {
        owners = new Set<KrsNode["loc"]>();
        entityOwnerNodes.set(node.id, owners);
        entityFirstLoc.set(node.id, node.loc);
      }
      if (parentDomain !== undefined) owners.add(parentDomain.loc);
    }
    const childDomain = node.kind === "domain" ? node : parentDomain;
    for (const child of node.children) visit(child, childDomain);
  };

  for (const system of file.systems) {
    for (const child of system.children) visit(child, undefined);
  }
  for (const service of file.services) visit(service, undefined);
  for (const domain of file.domains) visit(domain, undefined);

  const warnings: Warning[] = [];
  for (const [id, loc] of entityFirstLoc) {
    // Two same-id entities under ONE domain node are already a
    // duplicate-node-id-parent error — count DISTINCT owning domains so
    // we warn only on a genuine cross-domain / entity-vs-domain anchor clash.
    const spansMultipleDomains = (entityOwnerNodes.get(id)?.size ?? 0) > 1;
    const clashesWithDomain = domainIds.has(id);
    if (spansMultipleDomains || clashesWithDomain) {
      warnings.push({ kind: "entity-anchor-collision", params: { id }, loc });
    }
  }
  return warnings;
}
