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

/**
 * An end of a drawn edge as the model names it, for a reader. The key of a ghost may
 * go on into the system that holds the top-level nodes ({@link freeGhostKey}): that
 * part keeps two cards apart and names nothing (#4347).
 */
export function ghostKeyName(key: string): string {
  const inUnassigned = `${UNASSIGNED_SYSTEM_ID}.`;
  let name = key;
  while (name.startsWith(inUnassigned)) name = name.slice(inUnassigned.length);
  return name;
}

/**
 * The keys given out on the canvas of one service. The two sides of a compare share
 * one, as both are drawn on one canvas (#4346): a card of either side holds its id
 * against the ghosts of both, and a user has one key on both sides.
 */
export interface GhostKeys {
  /** The ids and keys no further ghost may have. */
  readonly taken: Set<string>;
  /** The key of each user, by its path and its place among the users of that path. */
  readonly users: Map<string, string>;
}

/** Keys for one canvas, on which cards with `cardIds` are drawn too. */
export function createGhostKeys(cardIds: Iterable<string> = []): GhostKeys {
  return { taken: new Set(cardIds), users: new Map() };
}
