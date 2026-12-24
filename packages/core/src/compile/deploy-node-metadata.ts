import type { DeployNode } from "../types/ast.js";
import { nodePathKey } from "../parser/node-path.js";
import type { DeployViewSlice } from "../view/deploy-view-extract.js";
import type { NodeMetadata } from "./compile-types.js";

export function buildDeployNodeMetadata(deploySlice: DeployViewSlice): Map<string, NodeMetadata> {
  const map = new Map<string, NodeMetadata>();

  function makeEntry(unit: DeployNode): NodeMetadata {
    return {
      kind: unit.kind,
      label: unit.id,
      links: [],
      tags: [],
      annotations: [],
      hasChildren: false,
      runtime: unit.properties.runtime,
      type: unit.properties.type,
      image: unit.properties.image,
      schedule: unit.properties.schedule,
      // Author notation, joined (#2088): a path ref reads back as written.
      realizes: unit.properties.realizes?.map((target) => nodePathKey(target.path)),
    };
  }

  // Classified units: key is "${serviceId}::${unit.id}" to match the layout node key,
  // allowing the same unit to appear in multiple containers with distinct keys.
  for (const container of deploySlice.containers) {
    for (const unit of container.units) {
      map.set(`${container.serviceId}::${unit.id}`, makeEntry(unit));
    }
  }
  // Unclassified units appear exactly once: key is unit.id.
  for (const unit of deploySlice.unclassifiedUnits) {
    map.set(unit.id, makeEntry(unit));
  }

  return map;
}
