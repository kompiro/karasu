import { useCallback, useMemo, useState } from "react";
import { parseNodePathRefId, withoutUnassignedSegment } from "@karasu-tools/core";
import { canFocus, readFocusSource } from "./build.js";
import type { Focus, FocusSource } from "./focus-types.js";

/** The nodes of one diagram, by their paths, and the systems of its model, by their ids. */
export interface DrawnNodes {
  paths: ReadonlySet<string>;
  systems: ReadonlySet<string>;
}

/** A canvas the reader opened, with the path of each card it is about. */
interface Visit {
  focus: Focus;
  /** Path by card key. A card with no path of its own is absent. */
  paths: ReadonlyMap<string, string>;
  /** The diagram the keys were read from, and its nodes. */
  source: FocusSource;
  drawn: DrawnNodes;
}

/** The segments of a card's path, without the pseudo-system a top-level node may be under. */
const segmentsOf = (path: string) => withoutUnassignedSegment(parseNodePathRefId(path));

/**
 * Whether the path `a` became the path `b` with its system: one renamed, put around the
 * nodes or taken away, with the rest of the path the same. The system of `a` is then gone
 * and that of `b` is new; else `b` is another node (#4414). A service outside a system is
 * no such segment: what is in another service is another node.
 */
function movedWithSystem(a: string, before: DrawnNodes, b: string, now: DrawnNodes): boolean {
  const [pathA, pathB] = [a, b].map(segmentsOf);
  const inSystemA = before.systems.has(pathA[0]);
  const inSystemB = now.systems.has(pathB[0]);
  if (!inSystemA && !inSystemB) return false;
  if (inSystemA && now.systems.has(pathA[0])) return false;
  if (inSystemB && before.systems.has(pathB[0])) return false;
  const belowA = inSystemA ? pathA.slice(1) : pathA;
  const belowB = inSystemB ? pathB.slice(1) : pathB;
  return (
    belowA.length > 0 &&
    belowA.length === belowB.length &&
    belowA.every((id, i) => id === belowB[i])
  );
}

/**
 * The path in `now` of the node that was at `path` in `before`; null when it is gone. A
 * path can change with its system, renamed or wrapped around the nodes. The node is then
 * the only new one with the same path below the system.
 */
export function pathNow(path: string, now: DrawnNodes, before: DrawnNodes): string | null {
  if (now.paths.has(path)) return path;
  const moved = [...now.paths].filter(
    (p) => !before.paths.has(p) && movedWithSystem(path, before, p, now),
  );
  // Renamed rather than unwrapped, when it can be either.
  const depth = segmentsOf(path).length;
  const renamed = moved.filter((p) => segmentsOf(p).length === depth);
  const [first, ...others] = renamed.length > 0 ? renamed : moved;
  return first === undefined || others.length > 0 ? null : first;
}

const hasLineOut = (source: FocusSource, key: string) => source.edges.some((e) => e.from === key);

/** A card of one diagram: the path of its node, and what the edges call it. */
interface CardOn {
  source: FocusSource;
  path: string;
  key: string;
}

/**
 * The key on the diagram `now` of the card at `path`, which was the card `was`; null when
 * there is none. The old key says little about it: a domain of an expanded service has its
 * id or a longer key, by what else is drawn (#4383). Two ghosts of one node are told apart
 * by which of them has a line out, where that did so before.
 */
export function cardAt(now: FocusSource, path: string, was: CardOn): string | null {
  const keys = now.keysOfPath.get(path) ?? [];
  const calls = hasLineOut(was.source, was.key);
  const told = was.source.keysOfPath
    .get(was.path)
    ?.some((k) => k !== was.key && hasLineOut(was.source, k) !== calls);
  const alike = told ? keys.filter((k) => hasLineOut(now, k) === calls) : [];
  const among = alike.length > 0 ? alike : keys;
  return among.includes(was.key) ? was.key : (among[0] ?? null);
}

const keysOf = (focus: Focus) => (focus.kind === "node" ? [focus.id] : [focus.from, focus.to]);

const isRemoved = (source: FocusSource, key: string) => source.cards.get(key)?.removed === true;

/** The nodes of the model on the diagram: not one that a compare draws as removed. */
const nodesOf = (source: FocusSource, systems: ReadonlySet<string>): DrawnNodes => ({
  paths: new Set(
    [...source.keysOfPath]
      .filter(([, keys]) => keys.some((key) => !isRemoved(source, key)))
      .map(([path]) => path),
  ),
  systems,
});

function visitOf(source: FocusSource, focus: Focus, systems: ReadonlySet<string>): Visit {
  const paths = new Map<string, string>();
  for (const key of keysOf(focus)) {
    const path = source.cards.get(key)?.path;
    if (path) paths.set(key, path);
  }
  return { focus, paths, source, drawn: nodesOf(source, systems) };
}

/** What `visit` is about, by the keys of this diagram; null when a card of it is gone. */
function focusOn(source: FocusSource, visit: Visit, systems: ReadonlySet<string>): Focus | null {
  const { focus } = visit;
  if (source === visit.source) return focus;
  const drawn = nodesOf(source, systems);
  const now = (key: string) => {
    const path = visit.paths.get(key);
    // A card with no path is known by its key alone.
    if (!path) return key;
    const moved = isRemoved(visit.source, key) ? null : pathNow(path, drawn, visit.drawn);
    // One that is gone from the model may still be drawn as removed, and cardAt finds it.
    return cardAt(source, moved ?? path, { source: visit.source, path, key });
  };
  if (focus.kind === "node") {
    const id = now(focus.id);
    return id === null ? null : { kind: "node", id };
  }
  const from = now(focus.from);
  const to = now(focus.to);
  return from === null || to === null ? null : { kind: "edge", from, to };
}

const sameFocus = (a: Focus, b: Focus) => keysOf(a).join("\n") === keysOf(b).join("\n");

/**
 * `visits` on the diagram of `source`, less the ones whose card is gone, and
 * a canvas that then follows itself. They stay as they
 * are when the last one, the canvas on screen, is among those: the pane then closes it.
 */
function follow(
  source: FocusSource,
  visits: readonly Visit[],
  systems: ReadonlySet<string>,
): readonly Visit[] {
  const now = visits.map((visit) => {
    const focus = focusOn(source, visit, systems);
    return focus !== null && canFocus(source, focus) ? visitOf(source, focus, systems) : null;
  });
  if (now.at(-1) == null) return visits;
  return now
    .filter((visit) => visit !== null)
    .filter((visit, i, all) => i === 0 || !sameFocus(all[i - 1].focus, visit.focus));
}

/**
 * The canvases the focus canvas (#3031) has shown over the diagram `svg`, oldest
 * first. It is empty when the canvas is closed, and follows each card by its path
 * when an edit or an expanded service redraws the diagram. `systems` has the ids of the
 * systems of the model.
 */
export function useFocusTrail(svg: string, systems: ReadonlySet<string>) {
  const [trail, setTrail] = useState<readonly Visit[]>([]);
  const [step, setStep] = useState(0);
  const isOpen = trail.length > 0;
  // Parsed only while the focus canvas is open, and again for each new diagram
  // so the canvas follows an edit.
  const source = useMemo(() => (isOpen ? readFocusSource(svg) : null), [isOpen, svg]);
  // Each redraw starts from the one before it, so a card drawn then is not taken for new.
  const [trailSvg, setTrailSvg] = useState(svg);
  if (trailSvg !== svg) {
    setTrailSvg(svg);
    if (source !== null) setTrail(follow(source, trail, systems));
  }
  const top = trail[trail.length - 1];
  const shown = useMemo(() => {
    if (source === null || top === undefined) return null;
    const focus = focusOn(source, top, systems);
    return focus !== null && canFocus(source, focus) ? { source, focus } : null;
  }, [source, top, systems]);

  /** Opens the canvas on `focus` when the diagram on screen can draw it. */
  const open = useCallback(
    (focus: Focus): boolean => {
      const drawn = readFocusSource(svg);
      if (!canFocus(drawn, focus)) return false;
      setTrail([visitOf(drawn, focus, systems)]);
      setStep((n) => n + 1);
      return true;
    },
    [svg, systems],
  );
  const move = useCallback(
    (focus: Focus) => {
      if (!source) return;
      setTrail((visits) => [...visits, visitOf(source, focus, systems)]);
      setStep((n) => n + 1);
    },
    [source, systems],
  );
  const back = useCallback(() => {
    setTrail((visits) => visits.slice(0, -1));
    setStep((n) => n + 1);
  }, []);
  const close = useCallback(() => setTrail([]), []);
  return { step, canGoBack: trail.length > 1, isOpen, shown, open, move, back, close };
}
