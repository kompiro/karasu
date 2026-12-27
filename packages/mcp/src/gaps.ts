import {
  extractCoverage,
  type KrsNode,
  type PhysicalTargetIndex,
  type SystemNode,
} from "@karasu-tools/core";

/**
 * What a detailed model still lacks, although it is valid: the mechanical
 * checks of `reverse-architecture` (Phase 3 steps 6-8, Phase 4 steps 1 and 3).
 * Empty until some domain has a usecase or an entity.
 */
export function findGaps(systems: SystemNode[], targets: PhysicalTargetIndex): string[] {
  const report = extractCoverage(systems, {}, targets);
  if (!report.domains.some((d) => d.usecases + d.entities > 0)) return [];
  const gaps: string[] = [];
  // One line for all: while the agent digs domain by domain, this is most of them.
  const undetailed: string[] = [];

  for (const d of report.domains) {
    if (d.usecases === 0 && d.entities === 0) undetailed.push(d.domainId);
    else if (d.usecases === 0) gaps.push(`domain ${d.domainId}: no usecase`);
    else if (d.entities === 0) gaps.push(`domain ${d.domainId}: no entity`);
    else if (d.thin) {
      gaps.push(
        `domain ${d.domainId}: thin next to the others (${d.usecases} usecases, ${d.entities} entities, ${d.resourceRefs} resources)`,
      );
    }
  }
  if (undetailed.length > 0) gaps.push(`not detailed yet: ${undetailed.join(", ")}`);
  for (const infra of report.physical.infra) {
    if (infra.kind === "database" && infra.unmappedButReferenced.length > 0) {
      gaps.push(
        `${infra.infraId}: a usecase touches ${infra.unmappedButReferenced.join(", ")}, but no entity has its \`table\` line`,
      );
    }
    if (infra.unreferenced.length > 0 && undetailed.length === 0) {
      gaps.push(`${infra.infraId}: nothing uses ${infra.unreferenced.join(", ")}`);
    }
  }
  for (const system of systems) {
    // The stand-in system of a service outside any is in no path.
    const systemPath = system.id === "__unassigned__" ? [] : [system.id];
    for (const service of system.children) {
      gaps.push(...domainEdgeGaps(service, [...systemPath, service.id]));
    }
  }
  return gaps;
}

/**
 * Compared by the path core settled each target to, never by the written text:
 * one id may be in two services, and a quoted one may hold a dot. An edge
 * without a target is one core already warns about.
 */
const key = (path: readonly string[]): string => JSON.stringify(path);

function domainEdgeGaps(service: KrsNode, servicePath: string[]): string[] {
  const domains = service.children.filter((c) => c.kind === "domain");
  const siblings = new Set(domains.map((d) => key([...servicePath, d.id])));
  const gaps: string[] = [];
  let connected = false;
  for (const domain of domains) {
    const own = key([...servicePath, domain.id]);
    const declared = new Set(domain.edges.map((e) => key(e.target ?? [])));
    connected ||= [...declared].some((target) => target !== own && siblings.has(target));
    const missing = new Map<string, string>();
    for (const entity of domain.children) {
      if (entity.kind !== "entity") continue;
      for (const { target } of entity.edges) {
        if (!target) continue;
        const owner = target.slice(0, -1);
        const to = key(owner);
        if (to === own || declared.has(to)) continue;
        // As the edge has to name it: outside any system, only the bare id will do.
        const bare = siblings.has(to) || servicePath.length === 1;
        missing.set(to, bare ? owner.at(-1)! : owner.join("."));
      }
    }
    if (missing.size > 0) {
      gaps.push(
        `domain ${domain.id}: its entities refer to ${[...missing.values()].join(", ")}, but it has no domain edge there`,
      );
    }
  }
  const detailed = domains.every((d) => d.children.length > 0);
  if (domains.length > 1 && detailed && !connected) {
    gaps.push(`service ${service.id}: no edge between its ${domains.length} domains`);
  }
  return gaps;
}
