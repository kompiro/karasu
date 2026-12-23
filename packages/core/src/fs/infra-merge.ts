import { INFRA_KIND_SET, type InfraKind, type KrsNode } from "../types/ast.js";

/** A top-level or system-level infra block: the nodes S4.5 reopens across files. */
export type InfraNode = Extract<KrsNode, { kind: InfraKind }>;

export function isInfra<T extends KrsNode>(node: T): node is T & { kind: InfraKind } {
  return INFRA_KIND_SET.has(node.kind);
}

/** Every key of every infra node type, not only the keys they share. */
type KeysOfUnion<T> = T extends unknown ? keyof T : never;
type InfraField = KeysOfUnion<InfraNode>;

/**
 * How a field of a reopened infra block is merged (spec S4.5):
 *
 * - `identity`: what makes two declarations the same block; equal by construction.
 * - `kept`: the block the merge lands on keeps its own.
 * - `closest`: the declaration closest to the entry wins, and one that leaves it
 *   unset is filled in from a deeper one, silently, unlike S3 (TPL-1385, #4234).
 * - `union`: every declaration contributes.
 * - `by-key`: each key of the object has a rule of its own.
 */
export type InfraMergeRule = "identity" | "kept" | "closest" | "union" | "by-key";

/**
 * Every field of an infra block, with its rule. `satisfies` over the node's own
 * keys makes a field added to the node fail to compile until it is classified,
 * and the merges of the content (`node-arrival.ts`) and of the lists
 * (`reopened-lists.ts`) take their fields from here, so none can be left out
 * (#2754 merged the leaves and dropped the edges).
 */
export const INFRA_MERGE_POLICY = {
  id: "identity",
  kind: "identity",
  loc: "kept",
  label: "closest",
  tags: "union",
  annotations: "union",
  // One entry per annotation; the same annotation's come from the closest.
  annotationParams: "union",
  properties: "by-key",
  facets: "union",
  children: "union",
  edges: "union",
  boundaries: "union",
} as const satisfies Record<InfraField, InfraMergeRule>;

/** The same for the keys of `properties`. */
export const INFRA_PROPERTY_POLICY = {
  description: "closest",
  links: "union",
} as const satisfies Record<keyof InfraNode["properties"], "closest" | "union">;

type MergedKeyOf<P> = {
  [K in keyof P]: P[K] extends "closest" | "union" ? K : never;
}[keyof P];

/** What a reopen merges: fields of the block, and keys of its `properties`. */
export type InfraMergedField =
  | MergedKeyOf<typeof INFRA_MERGE_POLICY>
  | MergedKeyOf<typeof INFRA_PROPERTY_POLICY>;

/**
 * The fields that hold what is inside the block. A path import through it does
 * not name them, so it brings only the others: what the block says of itself.
 */
export type InfraContentField = "children" | "edges" | "boundaries";
