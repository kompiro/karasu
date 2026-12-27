import type { DomainEdgeDetail } from "@karasu-tools/core";
import type { SingleEdgeDetail } from "./EdgeDetailPanel.js";

/** What the detail panel of the preview shows, and where. */
export type DetailPanelState =
  | {
      kind: "node";
      nodeId: string;
      nodePath: string | null;
      /** The paths of the cards that were drawn when the panel was opened. */
      drawnPaths: ReadonlySet<string>;
      anchorX: number;
      anchorY: number;
    }
  | { kind: "edge"; domainEdges: DomainEdgeDetail[]; anchorX: number; anchorY: number }
  | { kind: "single-edge"; edge: SingleEdgeDetail; anchorX: number; anchorY: number };
