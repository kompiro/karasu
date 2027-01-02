import type { ReactNode } from "react";

/**
 * Where a detail panel over the focus canvas goes (#3932): `anchorY` down the pane, or
 * less far when the panel would reach past the pane's end. A panel that did would give
 * the pane a scrollbar, and the canvas under it would be fitted again to what is left.
 */
export function CanvasPanelLayer({ anchorY, children }: { anchorY: number; children: ReactNode }) {
  return (
    <div className="canvas-panel-layer">
      <div style={{ flex: `0 1 ${anchorY}px` }} />
      {children}
    </div>
  );
}
