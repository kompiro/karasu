import { useCallback, type RefObject } from "react";
import { panelAnchor } from "../utils/panel-anchor.js";
import type { PanelPlace } from "./detail-panel-state.js";

/** Where a detail panel opened from the diagram stands beside its target; null without a pane. */
export function usePanelAnchor(containerRef: RefObject<HTMLElement | null>) {
  return useCallback(
    (target: Element): PanelPlace | null =>
      containerRef.current && { ...panelAnchor(target, containerRef.current), overCanvas: null },
    [containerRef],
  );
}
