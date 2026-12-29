import type { KrsFile, KrsNode, SystemNode } from "../types/ast.js";
import type { ViewSlice } from "./view-slice.js";

/** Synthetic id used for the pseudo-system that wraps top-level (unassigned) services/domains. */
export const UNASSIGNED_SYSTEM_ID = "__unassigned__";

/** A system, which the pseudo-system is too. */
export interface SystemOfPath {
  readonly id: string;
  /**
   * On the pseudo-system only: the ids of the systems. The path of a child with one
   * of them keeps the pseudo-system's segment ({@link rootPrefixOf}).
   */
  readonly systemIds?: ReadonlySet<string>;
}

/** The part of a file that says which systems it has. */
export interface SystemsOfFile {
  readonly systems: readonly KrsNode[];
  /**
   * In a compare, the ids of the other side's systems: a top-level node has one
   * path on both sides, also where only one of them has a system of its id.
   */
  readonly otherSystemIds?: ReadonlySet<string>;
}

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
export function synthesizeUnassignedSystem(
  krsFile: KrsFile & SystemsOfFile,
): (SystemNode & SystemOfPath) | null {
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
    // All of them, as a compare puts a child of the other side in here too.
    systemIds: new Set([...krsFile.systems.map((s) => s.id), ...(krsFile.otherSystemIds ?? [])]),
  };
}

/**
 * What the paths below each of `roots` (the top-level blocks of a model) start
 * with, before the root's own id: nothing, but the pseudo-system for a node that
 * has the id of a system. `system Web` and a `service Web` beside it both start at
 * `Web`, so without it a child of one read the entries of the other's (#4357).
 * Every index keyed by a node's path is built with this.
 */
export function rootPrefixOf(
  roots: readonly KrsNode[],
  otherSystemIds: ReadonlySet<string> = new Set(),
): (root: KrsNode) => readonly string[] {
  const systemIds = new Set(roots.filter((r) => r.kind === "system").map((r) => r.id));
  return (root) =>
    root.kind !== "system" && (systemIds.has(root.id) || otherSystemIds.has(root.id))
      ? [UNASSIGNED_SYSTEM_ID]
      : [];
}

/** {@link rootPrefixOf} for the top-level blocks of `file`. */
export function rootPrefixIn(file: SystemsOfFile): (root: KrsNode) => readonly string[] {
  return rootPrefixOf(file.systems, file.otherSystemIds);
}

/**
 * The path of a node, in the form every index keyed by path holds it, from the
 * walk that reached it: `path` starts at `system`. A top-level node's leaves the
 * pseudo-system out, unless a system has the node's id ({@link rootPrefixOf}).
 */
export function modelPathIn<P extends readonly string[]>(system: SystemOfPath, path: P): P {
  if (path.length > 1 && system.systemIds?.has(path[1])) return path;
  return withoutUnassignedSegment(path);
}

/** {@link modelPathIn} for a walk of `systems` that kept only the path. */
export function modelPathAmong<P extends readonly string[]>(
  systems: readonly SystemOfPath[],
  path: P,
): P {
  return modelPathIn(systems.find((s) => s.id === path[0]) ?? { id: path[0] }, path);
}

/**
 * Drop the synthetic pseudo-system segment from the front of a node path: the
 * form an edge or a reference names a top-level node in (`["Api", "Parked"]`),
 * which no author can write the segment of (#2933). A path under a real system is
 * returned unchanged. A path that tells two nodes apart is {@link modelPathIn}.
 */
export function withoutUnassignedSegment<P extends readonly string[]>(path: P): P {
  return path[0] === UNASSIGNED_SYSTEM_ID ? (path.slice(1) as unknown as P) : path;
}

/**
 * The path of the node a canvas shows, which the path of each card on it starts
 * with, in the form of the indexes ({@link modelPathIn}, #4357). Empty where no
 * node is open.
 */
export function canvasScopeOf(
  slice: Pick<ViewSlice, "ancestorChain" | "containerNode">,
): readonly string[] {
  return slice.containerNode === null
    ? []
    : chainPathOf([...slice.ancestorChain, slice.containerNode]);
}

/**
 * The path of a card on the canvas of `slice`, from what stands below the open node:
 * the card's id, after the service it is spliced in from by in-place expansion.
 */
export function cardPathIn(
  slice: Pick<ViewSlice, "ancestorChain" | "containerNode">,
  below: readonly string[],
): string[] {
  if (slice.containerNode === null) return [...below];
  const chain = [...slice.ancestorChain, slice.containerNode];
  return modelPathIn(chain[0], [...chain.map((n) => n.id), ...below]);
}

/** The path of the last node of `chain`, which starts at its system. */
export function chainPathOf(chain: readonly KrsNode[]): readonly string[] {
  return modelPathIn(
    chain[0],
    chain.map((n) => n.id),
  );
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
export function isUnassignedSystem(node: SystemOfPath): boolean {
  return node.id === UNASSIGNED_SYSTEM_ID;
}
