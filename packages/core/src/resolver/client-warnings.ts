// Checks about client nodes: one client's own lines compared, and the
// clients a service delivers.

import type { KrsFile, KrsNode } from "../types/ast.js";
import type { Warning } from "../types/warnings.js";
import { targetsMayBeImported } from "./import-coupled.js";

/** Clients that repeat themselves, and `delivers` targets that are no client. */
export function clientWarnings(file: KrsFile): Warning[] {
  return [
    ...detectDeliversTargetNotClient(file),
    ...detectDuplicateClientCapabilities(file),
    ...detectDuplicateClientResourceIds(file),
  ];
}

/** A client declares the same capability name twice. */
function detectDuplicateClientCapabilities(file: KrsFile): Warning[] {
  const warnings: Warning[] = [];
  const visit = (node: KrsNode): void => {
    if (node.kind === "client") {
      const seen = new Map<string, true>();
      for (const cap of node.properties.capabilities) {
        if (seen.has(cap.name)) {
          warnings.push({
            kind: "client-capability-duplicate",
            params: { clientId: node.id, name: cap.name },
            loc: cap.loc,
          });
        } else {
          seen.set(cap.name, true);
        }
      }
    }
    for (const child of node.children) visit(child);
  };
  for (const system of file.systems) for (const child of system.children) visit(child);
  for (const client of file.clients) visit(client);
  for (const service of file.services) visit(service);
  return warnings;
}

/**
 * Two storages of one client node with the same id (#3794). Only the first is
 * what `resource <ClientId>.<Id>` resolves to, so the rest are reported. One
 * client node at a time, like `client-capability-duplicate`: same-id client
 * nodes are separate nodes (KRS018 / KRS030), and their clash is
 * `resource-target-ambiguous` at the reference.
 */
function detectDuplicateClientResourceIds(file: KrsFile): Warning[] {
  const warnings: Warning[] = [];
  const visit = (node: KrsNode): void => {
    if (node.kind === "client") {
      const seen = new Set<string>();
      for (const res of node.properties.resources) {
        if (res.id === undefined) continue;
        if (seen.has(res.id)) {
          warnings.push({
            kind: "client-resource-duplicate-id",
            params: { clientId: node.id, id: res.id },
            loc: res.loc,
          });
        } else {
          seen.add(res.id);
        }
      }
    }
    for (const child of node.children) visit(child);
  };
  for (const system of file.systems) for (const child of system.children) visit(child);
  for (const client of file.clients) visit(client);
  for (const service of file.services) visit(service);
  return warnings;
}

/** A service `delivers` a target that is not a client in the model. */
function detectDeliversTargetNotClient(file: KrsFile): Warning[] {
  if (targetsMayBeImported(file)) return [];
  const clientIds = new Set<string>();
  const services: KrsNode[] = [];

  function walk(nodes: KrsNode[]): void {
    for (const node of nodes) {
      if (node.kind === "client") clientIds.add(node.id);
      if (node.kind === "service") services.push(node);
      walk(node.children);
    }
  }
  for (const system of file.systems) walk(system.children);
  walk(file.services);
  for (const client of file.clients) clientIds.add(client.id);

  const warnings: Warning[] = [];
  for (const service of services) {
    const delivers = (service as KrsNode & { properties: { delivers?: string[] } }).properties
      .delivers;
    if (!delivers) continue;
    for (const targetId of delivers) {
      if (!clientIds.has(targetId)) {
        warnings.push({
          kind: "delivers-target-not-client",
          params: { serviceId: service.id, targetId },
          loc: service.loc,
        });
      }
    }
  }
  return warnings;
}
