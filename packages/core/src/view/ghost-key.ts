import { nodePathRefId } from "../parser/node-path.js";
import type { NodeIdPath } from "../types/ast.js";
import { UNASSIGNED_SYSTEM_ID } from "./unassigned-system.js";

/** The separator between the labels of a path on the line under a ghost card. */
export const GHOST_PATH_SEPARATOR = " › ";

/**
 * The layout key of a ghost at `path`: the shortest tail of the path, at least
 * `depth` segments long, that no card in `taken` has. The key is added to `taken`.
 *
 * A whole path can be taken as well: a top-level domain has nothing above it to
 * add, and a quoted id may spell any path. The key then goes on into the system
 * that holds the top-level nodes, which no path of the model names (#3490).
 */
export function freeGhostKey(path: NodeIdPath, depth: number, taken: Set<string>): string {
  let segments: readonly string[] = path;
  let n = depth;
  const spell = (): string =>
    n === 1 ? segments[segments.length - 1] : nodePathRefId(segments.slice(-n));
  while (taken.has(spell())) {
    n++;
    if (n > segments.length) segments = [UNASSIGNED_SYSTEM_ID, ...segments];
  }
  const key = spell();
  taken.add(key);
  return key;
}
