import type { DomainEdgeDetail } from "@karasu-tools/core";
import type { SingleEdgeDetail } from "./EdgeDetailPanel.js";

/** What the detail panel of the preview shows, and where. */
export type DetailPanelState =
  | { kind: "node"; nodeId: string; nodePath: string | null; anchorX: number; anchorY: number }
  | { kind: "edge"; domainEdges: DomainEdgeDetail[]; anchorX: number; anchorY: number }
  | { kind: "single-edge"; edge: SingleEdgeDetail; anchorX: number; anchorY: number };
