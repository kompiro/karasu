import type { KrsNode, ResourceNode, ClientResource, ClientResourceKind } from "../types/ast.js";
import {
  clientStorageKey,
  physicalTargetRoots,
  resolvePhysicalRef,
  type PhysicalTargetIndex,
} from "../spec/infra-index.js";
import { buildEntityResolver } from "../resolver/resource-entity.js";
import type { KrsFile } from "../types/ast.js";

/** A client's storage line as the detail panel shows it (#3794). */
export type ClientStorageEntry = ClientResource & {
  /**
   * The usecases whose `resource <ClientId>.<Id>` resolves to it, by label, one
   * entry per usecase. Where two have the same label, each also names its domain,
   * as `Save (Orders)` (#4550).
   */
  usecases?: string[];
};

/** The client storage a promoted `resource <ClientId>.<Id>` node names (#3794). */
export interface ClientStorageTarget {
  clientId: string;
  storageId: string;
  storageKind: ClientResourceKind;
  name: string;
}

interface ReferencingUsecase {
  label: string;
  /** The label of the domain holding it; a usecase outside a domain is an error. */
  domainLabel: string | undefined;
}

/** What node metadata needs to describe client storages: built once per compile. */
export interface ClientStorageContext {
  targets: PhysicalTargetIndex;
  /**
   * The usecases per {@link clientStorageKey}, in model order. Each usecase is
   * counted by its `loc`: a label may be another usecase's too, and the copies an
   * import makes of one usecase for several systems share their `loc` (#4106).
   */
  usecasesByStorage: Map<string, Map<KrsNode["loc"], ReferencingUsecase>>;
}

export function buildClientStorageContext(
  file: KrsFile,
  targets: PhysicalTargetIndex,
): ClientStorageContext {
  const roots = physicalTargetRoots(file);
  const resolver = buildEntityResolver(roots, targets);
  const usecasesByStorage: ClientStorageContext["usecasesByStorage"] = new Map();
  const walk = (node: KrsNode, domainLabel?: string): void => {
    if (node.kind === "usecase") {
      for (const child of node.children) {
        if (child.kind !== "resource") continue;
        const storage = resolver.resolve(child as ResourceNode).clientStorage;
        if (!storage) continue;
        const key = clientStorageKey(storage.clientId, storage.storageId);
        const usecases =
          usecasesByStorage.get(key) ?? new Map<KrsNode["loc"], ReferencingUsecase>();
        usecases.set(node.loc, { label: node.label ?? node.id, domainLabel });
        usecasesByStorage.set(key, usecases);
      }
    }
    const innerLabel = node.kind === "domain" ? (node.label ?? node.id) : domainLabel;
    for (const child of node.children) walk(child, innerLabel);
  };
  for (const root of roots) walk(root);
  return { targets, usecasesByStorage };
}

/** One text per usecase, with the domain's label where the usecase's repeats. */
function usecaseTexts(usecases: readonly ReferencingUsecase[]): string[] {
  const count = new Map<string, number>();
  for (const { label } of usecases) count.set(label, (count.get(label) ?? 0) + 1);
  return usecases.map(({ label, domainLabel }) =>
    domainLabel !== undefined && count.get(label)! > 1 ? `${label} (${domainLabel})` : label,
  );
}

/**
 * The client-storage fields of a node's metadata: a client's storage lines
 * with the usecases that reference each, or the storage a promoted resource
 * node names. Empty for every other node.
 */
export function clientStorageMetadata(
  node: KrsNode,
  ctx: ClientStorageContext | undefined,
): { resources?: ClientStorageEntry[]; clientStorage?: ClientStorageTarget } {
  if (node.kind === "client") {
    if (node.properties.resources.length === 0) return {};
    // Only the first storage of an id is what a reference resolves to; a later
    // duplicate (`client-resource-duplicate-id`) is used by nobody.
    const seen = new Set<string>();
    return {
      resources: node.properties.resources.map((res) => {
        const first = res.id !== undefined && !seen.has(res.id);
        if (res.id !== undefined) seen.add(res.id);
        const usecases =
          first && res.id !== undefined && ctx?.targets.clients.has(node.id)
            ? ctx.usecasesByStorage.get(clientStorageKey(node.id, res.id))
            : undefined;
        return usecases ? { ...res, usecases: usecaseTexts([...usecases.values()]) } : { ...res };
      }),
    };
  }
  const ref = node.kind === "resource" ? (node as ResourceNode).ref : undefined;
  if (!ref || !ctx) return {};
  const target = resolvePhysicalRef(ctx.targets, ref.parent, ref.child);
  if (target.kind !== "client") return {};
  const { clientId, storageId, storageKind, name } = target.storage;
  return { clientStorage: { clientId, storageId, storageKind, name } };
}
