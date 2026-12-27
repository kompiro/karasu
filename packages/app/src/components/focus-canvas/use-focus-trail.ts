import { useCallback, useMemo, useState } from "react";
import { parseNodePathRefId } from "@karasu-tools/core";
import { canFocus, readFocusSource } from "./build.js";
import type { Focus, FocusSource } from "./focus-types.js";

/** The paths of the cards of one diagram: a set of them, or a map by them. */
type DrawnPaths = Pick<ReadonlySet<string>, "has">;

/** A canvas the reader opened, with the path of each card it is about. */
export interface Visit {
  focus: Focus;
  /** Path by card key. A card with no path of its own is absent. */
  paths: ReadonlyMap<string, string>;
  /** The paths drawn when it was opened. */
  drawn: DrawnPaths;
}

/** Whether two paths are equal but for the first segment, or for one more in front. */
function sameBelowSystem(a: string, b: string): boolean {
  const [short, long] = [a, b]
    .map((path) => parseNodePathRefId(path))
    .sort((x, y) => x.length - y.length);
  const below = long.slice(1);
  const other = short.length === long.length ? short.slice(1) : short;
  return below.length === other.length && below.every((id, i) => id === other[i]);
}

/**
 * The path and the key on this diagram of the card that was at `path`, among the cards
 * `drawn`; null when it is gone. A card with no path is known by its `key` alone. The old key says
 * nothing about the others: a domain of an expanded service has its id or a longer key,
 * by what else is drawn (#4383).
 *
 * A path can change with its system, renamed or wrapped around the nodes. The card is
 * then the only new one with the same path below the system.
 */
export function cardAt(
  source: FocusSource,
  path: string | null | undefined,
  key: string,
  drawn: DrawnPaths,
): { path: string | null; key: string } | null {
  if (!path) return { path: null, key };
  const found = source.keyOfPath.get(path);
  if (found !== undefined) return { path, key: found };
  const moved = [...source.keyOfPath].filter(
    ([now]) => !drawn.has(now) && sameBelowSystem(path, now),
  );
  return moved.length === 1 ? { path: moved[0][0], key: moved[0][1] } : null;
}

const keysOf = (focus: Focus) => (focus.kind === "node" ? [focus.id] : [focus.from, focus.to]);

function visitOf(source: FocusSource, focus: Focus): Visit {
  const paths = new Map<string, string>();
  for (const key of keysOf(focus)) {
    const path = source.cards.get(key)?.path;
    if (path) paths.set(key, path);
  }
  return { focus, paths, drawn: source.keyOfPath };
}

/** What `visit` is about, by the keys of this diagram; null when a card of it is gone. */
function focusOn(source: FocusSource, { focus, paths, drawn }: Visit): Focus | null {
  const now = (key: string) => cardAt(source, paths.get(key), key, drawn)?.key ?? null;
  if (focus.kind === "node") {
    const id = now(focus.id);
    return id === null ? null : { kind: "node", id };
  }
  const from = now(focus.from);
  const to = now(focus.to);
  return from === null || to === null ? null : { kind: "edge", from, to };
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
    return focus !== null && canFocus(source, focus) ? { source, focus } : null;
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
