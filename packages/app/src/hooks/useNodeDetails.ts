import { useCallback } from "react";
import type { NodeMetadata } from "@karasu-tools/core";
import { detailsPathOf } from "../utils/node-card.js";

/** The details of the nodes on the diagram, for a detail panel. */
export function useNodeDetails(
  nodeMetadata: ReadonlyMap<string, NodeMetadata>,
  nodeMetadataByPath: ReadonlyMap<string, NodeMetadata>,
) {
  // Of a card with a path, only what is under that path: the bare id may be another node's.
  const metadataAt = useCallback(
    (nodeId: string, nodePath: string | null) =>
      nodePath === null ? nodeMetadata.get(nodeId) : nodeMetadataByPath.get(nodePath),
    [nodeMetadata, nodeMetadataByPath],
  );
  /** Whether `card` has details to open here. */
  const hasDetails = useCallback(
    (card: Element) => {
      const nodeId = card.getAttribute("data-node-id");
      const nodePath = detailsPathOf(card, nodeMetadataByPath);
      return nodeId !== null && nodePath !== undefined && !!metadataAt(nodeId, nodePath);
    },
    [metadataAt, nodeMetadataByPath],
  );
  return { metadataAt, hasDetails };
}
