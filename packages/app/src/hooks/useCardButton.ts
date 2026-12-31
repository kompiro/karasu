import { useCallback } from "react";
import type { NodeMetadata } from "@karasu-tools/core";
import { openDocument } from "../state/open-document.js";
import { readableDocumentsOf } from "../utils/linked-documents.js";
import { detailsPathOf } from "../utils/node-card.js";

interface UseCardButtonArgs {
  metadataAt: (nodeId: string, nodePath: string | null) => NodeMetadata | undefined;
  nodeMetadataByPath: ReadonlyMap<string, NodeMetadata>;
  /** Opens the detail panel of `card`. */
  open: (nodeId: string, card: Element) => void;
}

/** Answers a click on a card's ⓘ, 🔗 or 📖; `false` when `target` is in none of them. */
export function useCardButton({ metadataAt, nodeMetadataByPath, open }: UseCardButtonArgs) {
  return useCallback(
    (target: Element): boolean => {
      const button = target.closest(
        "[data-info-button], [data-link-button], [data-document-button]",
      );
      if (!button) return false;
      const card = button.closest("[data-node-id]") ?? button;
      const nodeId =
        button.getAttribute("data-info-button") ??
        button.getAttribute("data-link-button") ??
        button.getAttribute("data-document-button");
      if (!nodeId) return true;
      if (button.hasAttribute("data-document-button")) {
        const nodePath = detailsPathOf(card, nodeMetadataByPath);
        const metadata = nodePath === undefined ? undefined : metadataAt(nodeId, nodePath);
        const [only, ...others] = readableDocumentsOf(metadata?.links);
        // Several documents: the panel lists them.
        if (only && others.length === 0) {
          openDocument(only.path);
          return true;
        }
      }
      open(nodeId, card);
      return true;
    },
    [metadataAt, nodeMetadataByPath, open],
  );
}
