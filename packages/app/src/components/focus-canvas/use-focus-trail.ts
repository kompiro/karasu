import { useCallback, useMemo, useState } from "react";
import { nodePathRefId, parseNodePathRefId, UNASSIGNED_SYSTEM_ID } from "@karasu-tools/core";
import { canFocus, readFocusSource } from "./build.js";
import type { Focus, FocusSource } from "./focus-types.js";
import { useRevealRequest } from "../../state/preview-reveal.js";

/** The nodes of one diagram, by their paths, and the systems of its model, by their ids. */
export interface DrawnNodes {
  paths: ReadonlySet<string>;
  systems: ReadonlySet<string>;
}

/** A canvas the reader opened, with the path of each card it is about. */
export interface Visit {
  focus: Focus;
  /** Path by card key, on the diagram of `drawn`. A card with no path of its own is absent. */
  paths: ReadonlyMap<string, string>;
  /** The diagram the keys were read from. */
  source: FocusSource;
  /** The nodes of the last diagram the cards were found on: that of `source`, or a later one. */
  drawn: DrawnNodes;
}

/**
 * The segments of a card's path from its system on. A top-level node's path leaves its
 * pseudo-system out, unless a system has its id (#4357): it is written out here, so a
 * node has one spelling whatever systems the model has.
 */
function segmentsOf(path: string, { systems }: DrawnNodes): readonly string[] {
  const segments = parseNodePathRefId(path);
  const isWhole = segments[0] === UNASSIGNED_SYSTEM_ID || systems.has(segments[0]);
  return isWhole ? segments : [UNASSIGNED_SYSTEM_ID, ...segments];
}

/**
 * Whether the path `a` became the path `b` with its system: one renamed, put around the
 * nodes or taken away, with the rest of the path the same. The system of `a` is then gone
 * and that of `b` is new; else `b` is another node (#4414). A service outside a system is
 * no such segment: what is in another service is another node.
 */
function movedWithSystem(a: string, before: DrawnNodes, b: string, now: DrawnNodes): boolean {
  const [systemA, ...belowA] = segmentsOf(a, before);
  const [systemB, ...belowB] = segmentsOf(b, now);
  const isKept = (system: string, on: DrawnNodes) =>
    system !== UNASSIGNED_SYSTEM_ID && on.systems.has(system);
  if (systemA !== systemB && (isKept(systemA, now) || isKept(systemB, before))) return false;
  return belowA.length === belowB.length && belowA.every((id, i) => id === belowB[i]);
}

/**
 * The path in `now` of the node that was at `path` in `before`; null when it is gone. A
 * path can change with its system, renamed or wrapped around the nodes, or with a system
 * that takes the id of a top-level node. The node is then the only new one with the same
 * path below the system.
 */
export function pathNow(path: string, now: DrawnNodes, before: DrawnNodes): string | null {
  const nodeAt = (p: string, on: DrawnNodes) => nodePathRefId(segmentsOf(p, on));
  const same = [...now.paths].find((p) => nodeAt(p, now) === nodeAt(path, before));
  if (same !== undefined) return same;
  const nodesBefore = new Set([...before.paths].map((p) => nodeAt(p, before)));
  const moved = [...now.paths].filter(
    (p) => !nodesBefore.has(nodeAt(p, now)) && movedWithSystem(path, before, p, now),
  );
  return moved.length === 1 ? moved[0] : null;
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

export function visitOf(source: FocusSource, focus: Focus, systems: ReadonlySet<string>): Visit {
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
    const wasRemoved = isRemoved(visit.source, key);
    const moved = wasRemoved ? null : pathNow(path, drawn, visit.drawn);
    // The node is gone, and another one has its path.
    if (moved === null && !wasRemoved && drawn.paths.has(path)) return null;
    // One that is gone from the model may still be drawn as removed, and cardAt finds it.
    const was = visit.source.cards.get(key)?.path ?? path;
    return cardAt(source, moved ?? path, { source: visit.source, path: was, key });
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
 * `visit` on the diagram of `source`; null when a card of it is gone. The diagram may still
 * have no line to draw for it, which `canFocus` tells.
 */
export function followVisit(
  source: FocusSource,
  visit: Visit,
  systems: ReadonlySet<string>,
): Visit | null {
  const focus = focusOn(source, visit, systems);
  return focus && visitOf(source, focus, systems);
}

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
    const followed = followVisit(source, visit, systems);
    return followed && canFocus(source, followed.focus) ? followed : null;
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
  // A document's link shows a card of the diagram, which the canvas covers (#4479).
  const reveal = useRevealRequest();
  const [answered, setAnswered] = useState(reveal);
  if (answered !== reveal) {
    setAnswered(reveal);
    if (reveal?.nodePath) setTrail([]);
  }
  return { step, canGoBack: trail.length > 1, isOpen, shown, open, move, back, close };
}
