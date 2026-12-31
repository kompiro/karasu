import { useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { usePanelFocus, type PanelFocus } from "../hooks/usePanelFocus.js";
import { useTranslation } from "../i18n/index.js";

/** Where a detail panel stands, and what every one of them takes. */
export interface DetailPanelPlace {
  anchorX: number;
  anchorY: number;
  onClose: () => void;
  /** Opened from the focus canvas: `CanvasPanelLayer` has its height in the pane and its layer. */
  isOverCanvas?: boolean;
  /** Opened from the keyboard or the focus canvas: where focus goes, on open and on close (#3083). */
  focus?: PanelFocus;
}

interface DetailPanelFrameProps extends Omit<DetailPanelPlace, "onClose"> {
  /** The id of the element with the panel's title. */
  titleId: string;
  children: ReactNode;
}

/** The box of a detail panel, of a node or of an edge. */
export function DetailPanelFrame({
  anchorX,
  anchorY,
  isOverCanvas,
  focus,
  titleId,
  children,
}: DetailPanelFrameProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  usePanelFocus(panelRef, focus);
  return (
    <div
      ref={panelRef}
      className="node-detail-panel"
      tabIndex={-1}
      // A named landmark (TPL-1399). Not `dialog`: an inline side panel that leaves
      // the diagram usable, and a second `dialog` role would collide with any shadcn
      // Dialog open at the time.
      role="region"
      aria-labelledby={titleId}
      // Opts this subtree out of the diagram's wheel zoom, so that the panel's own
      // overflow scrolls. That listener is native, on the ancestor container: React's
      // stopPropagation can't stop it, so it reads this attribute instead (#1537).
      data-wheel-zoom-ignore
      style={{
        maxWidth: 360,
        ...(isOverCanvas
          ? // The pane may be narrower than when it opened, and the layer cuts off what leaves it.
            { marginLeft: `max(8px, min(${anchorX}px, 100% - 368px))` }
          : {
              position: "absolute",
              left: anchorX,
              top: anchorY,
              maxHeight: 400,
              zIndex: "var(--z-floating-panel)",
            }),
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

/** How many edges the focus canvas of the panel's subject draws, and how to open it. */
export interface Relations {
  count: number;
  onOpen: () => void;
}

/** The entry from a detail panel to the focus canvas (#3057, #3058). Nothing to show, no button. */
export function RelationsSection({ relations }: { relations: Relations | undefined }) {
  const { t } = useTranslation();
  if (!relations || relations.count === 0) return null;
  return (
    <div className="node-detail-section">
      {/* The panel's older nav buttons predate the shadcn Button
          (`.claude/rules/app-ui.md`); this one uses it, laid out like
          them: full width, label at the start. */}
      <Button className="w-full justify-start" onClick={relations.onOpen}>
        {t("focusCanvas.relations", { count: relations.count })}
      </Button>
    </div>
  );
}
