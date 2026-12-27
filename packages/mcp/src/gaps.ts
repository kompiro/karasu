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
    for (const service of system.children) gaps.push(...domainEdgeGaps(service));
  }
  return gaps;
}

/**
 * The ids in an edge's target, which is an id or a path of them. Not `to` split
 * at its dots: a quoted id may hold one.
 */
const targetIds = ({ to, toPath }: KrsNode["edges"][number]) => toPath ?? [to];

function domainEdgeGaps(service: KrsNode): string[] {
  const domains = service.children.filter((c) => c.kind === "domain");
  const gaps: string[] = [];
  for (const domain of domains) {
    const declared = new Set(domain.edges.map((e) => targetIds(e).at(-1)));
    const implied = new Set<string>();
    for (const entity of domain.children) {
      if (entity.kind !== "entity") continue;
      for (const edge of entity.edges) {
        const owner = targetIds(edge).at(-2);
        if (owner !== undefined && owner !== domain.id) implied.add(owner);
      }
    }
    const missing = [...implied].filter((id) => !declared.has(id));
    if (missing.length > 0) {
      gaps.push(
        `domain ${domain.id}: its entities refer to ${missing.join(", ")}, but it has no domain edge there`,
      );
    }
  }
  const ids = new Set(domains.map((d) => d.id));
  const connected = domains.some((d) => d.edges.some((e) => ids.has(targetIds(e).at(-1)!)));
  const detailed = domains.every((d) => d.children.length > 0);
  if (domains.length > 1 && detailed && !connected) {
    gaps.push(`service ${service.id}: no edge between its ${domains.length} domains`);
  }
  return gaps;
}
