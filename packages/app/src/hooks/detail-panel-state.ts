import { readFocusSource } from "../components/focus-canvas/build.js";
import {
  cardAt,
  pathNow,
  type DrawnNodes,
  type Visit,
} from "../components/focus-canvas/use-focus-trail.js";
import type { EdgeDetails, EdgeLine } from "../utils/edge-detail.js";
import type { PanelAnchor } from "../utils/panel-anchor.js";
import type { OpenedFocus } from "./useOverCanvas.js";

/** What every detail panel has; `overCanvas` when it was opened from the focus canvas. */
export interface PanelPlace extends PanelAnchor {
  /**
   * The canvas it stands over (`step` of `useFocusTrail`), which it closes with; null
   * for a panel opened from the diagram.
   */
  overCanvas: number | null;
}

export type DetailPanelState =
  | ({
      kind: "node";
      nodeId: string;
      nodePath: string | null;
      /** What the edges call the card the panel was opened at (`cardKeyOf`). */
      cardKey: string;
      /** The diagram the three above were read from. */
      svg: string;
      /**
       * The nodes with details there: not of a card drawn as removed, and also of a
       * service that is expanded in place, which has a frame and no card.
       */
      drawn: DrawnNodes;
      /** Set when the keyboard opened it (#3083), or the ⓘ of the focus canvas. */
      focus?: OpenedFocus;
    } & PanelPlace)
  | ({
      kind: "edge";
      /** As they were when it opened: the panel does not follow an edit. */
      details: EdgeDetails;
      /** The edge itself; null when it does not run between two cards. */
      line: EdgeLine | null;
      /** The canvas of its two cards on the diagram `svg`; null when none can be drawn. */
      pair: Visit | null;
      svg: string;
      /** Set when the keyboard opened it, or the ⓘ of the focus canvas. */
      focus?: OpenedFocus;
    } & PanelPlace);

export type NodePanelState = Extract<DetailPanelState, { kind: "node" }>;

/**
 * `panel` on the diagram `svg`; null when its node is gone. The bare id does not keep it
 * open: it may be the id of another node (#4383).
 */
export function followed(
  panel: NodePanelState,
  svg: string,
  drawn: DrawnNodes,
): NodePanelState | null {
  if (panel.nodePath === null) return { ...panel, svg, drawn };
  const nodePath = pathNow(panel.nodePath, drawn, panel.drawn);
  if (nodePath === null) return null;
  const now = readFocusSource(svg);
  const card = cardAt(now, nodePath, {
    source: readFocusSource(panel.svg),
    path: panel.nodePath,
    key: panel.cardKey,
  });
  return { ...panel, svg, drawn, nodePath, cardKey: card ?? panel.cardKey };
}
