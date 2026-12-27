import type { KrsFile, KrsNode, SystemNode } from "../types/ast.js";

/** Synthetic id used for the pseudo-system that wraps top-level (unassigned) services/domains. */
export const UNASSIGNED_SYSTEM_ID = "__unassigned__";

/** Label rendered in the SVG for the pseudo-system container. */
const UNASSIGNED_SYSTEM_LABEL = "Unassigned";

/**
 * Build a synthetic `system` node that wraps every top-level `service` / `domain` /
 * `database` / `queue` / `storage` declaration (those that live outside any real
 * `system` block). Returns null when the file has no orphans — in that case callers
 * should continue with the original systems list untouched.
 *
 * The synthetic node is what makes the renderer draw a dedicated frame labeled
 * "Unassigned" instead of merging orphans into a real system's area.
 */
export function synthesizeUnassignedSystem(krsFile: KrsFile): SystemNode | null {
  const services = krsFile.services ?? [];
  const databases = krsFile.databases ?? [];
  const queues = krsFile.queues ?? [];
  const storages = krsFile.storages ?? [];
  const domains = krsFile.domains ?? [];
  const children: KrsNode[] = [...services, ...databases, ...queues, ...storages, ...domains];
  if (children.length === 0) return null;

  const zeroLoc = {
    start: { line: 0, column: 0, offset: 0 },
    end: { line: 0, column: 0, offset: 0 },
  };

  return {
    kind: "system",
    id: UNASSIGNED_SYSTEM_ID,
    label: UNASSIGNED_SYSTEM_LABEL,
    children,
    edges: [],
    tags: [],
    annotations: [],
    properties: { links: [] },
    loc: zeroLoc,
  };
}

/**
 * Drop the synthetic pseudo-system segment from the front of a node path, so a
 * top-level node reads as `["Api", "Parked"]`, the form `nodePathIndex` records
 * it in, however the walk that produced the path reached it (#2933). A path
 * under a real system is returned unchanged.
 */
export function withoutUnassignedSegment<P extends readonly string[]>(path: P): P {
  return path[0] === UNASSIGNED_SYSTEM_ID ? (path.slice(1) as unknown as P) : path;
}

/**
 * The path of the node a canvas shows, which the path of each card on it starts
 * with: every index keyed by path leaves the pseudo-system out, so a canvas below
 * a top-level node starts at that node (#4357). Empty where no node is open.
 */
export function canvasScopeOf(slice: {
  readonly ancestorChain: readonly { readonly id: string }[];
  readonly containerNode: { readonly id: string } | null;
}): readonly string[] {
  if (slice.containerNode === null) return [];
  return withoutUnassignedSegment([...slice.ancestorChain, slice.containerNode].map((n) => n.id));
}

/**
 * Return the original systems plus a pseudo-system for orphans, or the original
 * list unchanged when the file has none. Convenience wrapper used by the entry
 * points that need to drive the renderer.
 */
export function withUnassignedSystem(krsFile: KrsFile): SystemNode[] {
  const pseudo = synthesizeUnassignedSystem(krsFile);
  return pseudo ? [...krsFile.systems, pseudo] : krsFile.systems;
}

/**
 * Whether `node` is the synthetic pseudo-system {@link synthesizeUnassignedSystem}
 * wraps top-level declarations in, so readers test for it without spelling
 * out its id (#3113).
 */
export function isUnassignedSystem(node: { readonly id: string }): boolean {
  return node.id === UNASSIGNED_SYSTEM_ID;
}
