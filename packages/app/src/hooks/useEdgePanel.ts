import { useCallback, useMemo, type RefObject } from "react";
import { canFocus, edgesBetween, readFocusSource } from "../components/focus-canvas/build.js";
import type { Focus } from "../components/focus-canvas/focus-types.js";
import { lineInfoKey } from "../components/focus-canvas/info-button.js";
import { followVisit, type Visit, visitOf } from "../components/focus-canvas/use-focus-trail.js";
import { takesFocus } from "../keyboard/return-place.js";
import {
  lineAt,
  listedTwinOf,
  readEdgeList,
  type EdgeDetails,
  type EdgeLine,
} from "../utils/edge-detail.js";
import type { DetailPanelState, PanelPlace } from "./detail-panel-state.js";
import type { OpenedFocus, PlaceOnCanvas } from "./useOverCanvas.js";

interface UseEdgePanelArgs {
  svg: string;
  systems: ReadonlySet<string>;
  calcAnchor: (target: Element) => PanelPlace | null;
  detailPanel: DetailPanelState | null;
  setDetailPanel: (panel: DetailPanelState) => void;
  focusRequestsRef: RefObject<number>;
}

/**
 * `pair` for the next redraw, from `visit`, the same on a diagram with no edge between the
 * cards. With the edge, the ghost at its end may be gone too, and `visit` is then at another
 * ghost of the node. So only the paths move on: the old keys, on the diagram they were read
 * from, still tell which ghost it was.
 */
function withoutEdge(pair: Visit, visit: Visit): Visit {
  if (pair.focus.kind !== "edge" || visit.focus.kind !== "edge") return visit;
  const paths = new Map(pair.paths);
  for (const end of ["from", "to"] as const) {
    const path = visit.paths.get(visit.focus[end]);
    if (path) paths.set(pair.focus[end], path);
  }
  return { ...pair, paths, drawn: visit.drawn };
}

/** The detail panel of an edge, and its way to the focus canvas of the two cards (#3058). */
export function useEdgePanel({
  svg,
  systems,
  calcAnchor,
  detailPanel,
  setDetailPanel,
  focusRequestsRef,
}: UseEdgePanelArgs) {
  const panel = detailPanel?.kind === "edge" ? detailPanel : null;
  const drawn = panel?.svg;
  const pair = panel?.pair ?? null;
  /** `pair` on the diagram on screen; null while that has no such cards. */
  const followed = useMemo(() => {
    if (pair === null) return null;
    const source = readFocusSource(svg);
    const visit = followVisit(source, pair, systems);
    return visit?.focus.kind === "edge" ? { visit, focus: visit.focus, source } : null;
  }, [pair, svg, systems]);
  /** The same, null also while the diagram has no edge between the cards. */
  const now = followed && canFocus(followed.source, followed.focus) ? followed : null;
  // During render, as for a node: each redraw is followed from the one before it, with an
  // edge between the cards or not. A pair that is gone is kept, and an edit may bring it back.
  if (panel !== null && drawn !== svg) {
    const next = now?.visit ?? (pair && followed ? withoutEdge(pair, followed.visit) : pair);
    setDetailPanel({ ...panel, svg, pair: next });
  }

  const openEdgePanel = useCallback(
    (
      details: EdgeDetails,
      line: EdgeLine | null,
      target: Element,
      over?: { focus: OpenedFocus; place?: PlaceOnCanvas },
    ) => {
      const anchor = calcAnchor(over?.place?.at ?? target);
      if (!anchor) return;
      const source = readFocusSource(svg);
      const focus: Focus | null = line && { kind: "edge", from: line.from, to: line.to };
      setDetailPanel({
        kind: "edge",
        details,
        line,
        pair: focus && canFocus(source, focus) ? visitOf(source, focus, systems) : null,
        svg,
        focus: over?.focus,
        ...anchor,
        ...(over?.place && { overCanvas: over.place.overCanvas }),
      });
    },
    [calcAnchor, setDetailPanel, svg, systems],
  );

  /** Opens what the line with the label `label` stands for. `byKey`: focus moves in, and back to it. */
  const openEdgeList = useCallback(
    (label: Element, byKey: boolean) => {
      const list = readEdgeList(label);
      if (!list) return;
      const layer = label.closest("svg")?.parentElement ?? null;
      const giveBack = () => takesFocus(listedTwinOf(label, layer));
      const focus = byKey && { id: (focusRequestsRef.current += 1), returnTo: label, giveBack };
      openEdgePanel(list, lineAt(label), label, focus ? { focus } : undefined);
    },
    [openEdgePanel, focusRequestsRef],
  );

  return {
    openEdgePanel,
    openEdgeList,
    /** What the ⓘ of the panel's line is found by, on the canvas on screen. */
    edgeInfoKey:
      panel?.line && now
        ? lineInfoKey({ ...panel.line, ...now.focus, kind: panel.line.kind })
        : undefined,
    /** The canvas of the panel's pair and how many lines it draws; null when there is none. */
    edgeRelations: now && {
      focus: now.focus,
      count: edgesBetween(now.source, now.focus.from, now.focus.to).length,
    },
  };
}
