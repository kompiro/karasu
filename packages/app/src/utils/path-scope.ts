/** Whether `path` is `root` itself or something below it. `/a/src2` is not below `/a/src`. */
export function isAtOrBelow(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

/**
 * Where `path` is after `from` was moved to `to`: below `to` when it was
 * `from` or below it, and unchanged otherwise.
 */
export function pathAfterMove(path: string, from: string, to: string): string {
  return isAtOrBelow(path, from) ? to + path.slice(from.length) : path;
}

/** Moves the entries of `map`, which is keyed by path, along with `from`. */
export function moveKeys<T>(map: Map<string, T>, from: string, to: string): void {
  for (const [path, value] of [...map]) {
    if (!isAtOrBelow(path, from)) continue;
    map.delete(path);
    map.set(pathAfterMove(path, from, to), value);
  }
}
