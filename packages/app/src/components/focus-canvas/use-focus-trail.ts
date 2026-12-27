import { useCallback, useMemo, useState } from "react";
import { parseNodePathRefId } from "@karasu-tools/core";
import { canFocus, readFocusSource } from "./build.js";
import type { Focus, FocusSource } from "./focus-types.js";

/** A canvas the reader opened, with the path of each card it is about. */
export interface Visit {
  focus: Focus;
  /** Path by card key. A card with no path of its own is absent. */
  paths: ReadonlyMap<string, string>;
}

/** Whether two paths differ only in the system: it is renamed, or wrapped around the nodes. */
function sameBelowSystem(a: string, b: string): boolean {
  const [short, long] = [a, b]
    .map((path) => parseNodePathRefId(path))
    .sort((x, y) => x.length - y.length);
  const below = long.slice(1);
  const other = short.length === long.length ? short.slice(1) : short;
  return below.length === other.length && below.every((id, i) => id === other[i]);
}

/**
 * The key of the card at `path` on this diagram. A key holds for one diagram only: a
 * domain of an expanded service has its id or a longer key, by what else is drawn
 * (#4383). `key` itself where no path is known; the path, which no card is called by,
 * where the card is gone and another node has its key now.
 */
export function cardKeyAt(source: FocusSource, path: string | null | undefined, key: string) {
  if (!path) return key;
  const found = source.keyOfPath.get(path);
  if (found !== undefined) return found;
  const now = source.cards.get(key)?.path;
  return !now || sameBelowSystem(path, now) ? key : path;
}

const keysOf = (focus: Focus) => (focus.kind === "node" ? [focus.id] : [focus.from, focus.to]);

function visitOf(source: FocusSource, focus: Focus): Visit {
  const paths = new Map<string, string>();
  for (const key of keysOf(focus)) {
    const path = source.cards.get(key)?.path;
    if (path) paths.set(key, path);
  }
  return { focus, paths };
}

/** What `visit` is about, by the keys of this diagram. */
function focusOn(source: FocusSource, { focus, paths }: Visit): Focus {
  const now = (key: string) => cardKeyAt(source, paths.get(key), key);
  return focus.kind === "node"
    ? { kind: "node", id: now(focus.id) }
    : { kind: "edge", from: now(focus.from), to: now(focus.to) };
}

/**
 * The canvases the focus canvas (#3031) has shown over the diagram `svg`, oldest
 * first. It is empty when the canvas is closed, and follows each card by its path
 * when an edit or an expanded service redraws the diagram.
 */
export function useFocusTrail(svg: string) {
  const [trail, setTrail] = useState<readonly Visit[]>([]);
  const isOpen = trail.length > 0;
  // Parsed only while the focus canvas is open, and again for each new diagram
  // so the canvas follows an edit.
  const source = useMemo(() => (isOpen ? readFocusSource(svg) : null), [isOpen, svg]);
  const top = trail[trail.length - 1];
  const shown = useMemo(() => {
    if (source === null || top === undefined) return null;
    const focus = focusOn(source, top);
    return canFocus(source, focus) ? { source, focus } : null;
  }, [source, top]);

  /** Opens the canvas on `focus` when the diagram on screen can draw it. */
  const open = useCallback(
    (focus: Focus): boolean => {
      const drawn = readFocusSource(svg);
      if (!canFocus(drawn, focus)) return false;
      setTrail([visitOf(drawn, focus)]);
      return true;
    },
    [svg],
  );
  const move = useCallback(
    (focus: Focus) => {
      if (source) setTrail((visits) => [...visits, visitOf(source, focus)]);
    },
    [source],
  );
  const back = useCallback(() => setTrail((visits) => visits.slice(0, -1)), []);
  const close = useCallback(() => setTrail([]), []);
  return { trail, isOpen, shown, open, move, back, close };
}
