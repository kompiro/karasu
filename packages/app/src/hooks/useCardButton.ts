import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { NodeMetadata } from "@karasu-tools/core";
import { openDocument } from "../state/open-document.js";
import { readableDocumentsOfCard } from "../utils/linked-documents.js";
import { takesFocus } from "../keyboard/return-place.js";
import { cardKeyOf } from "../components/focus-canvas/edge-selectors.js";
import { detailsPathOf } from "../utils/node-card.js";
import type { OpenedFocus } from "./useOverCanvas.js";
import type { PanelFocus } from "./usePanelFocus.js";

interface UseCardButtonArgs {
  metadataAt: (nodeId: string, nodePath: string | null) => NodeMetadata | undefined;
  nodeMetadataByPath: ReadonlyMap<string, NodeMetadata>;
  /** The key (`cardKeyOf`) of the open panel's card, now: an edit may give it another. */
  panelKey: string | undefined;
  focusRequestsRef: RefObject<number>;
  /** Opens the detail panel of `card`. `focus`: from the keyboard. */
  open: (nodeId: string, card: Element, focus?: OpenedFocus) => void;
}

/** The controls of a card that open something beside the diagram. */
export const CARD_BUTTONS = ["data-info-button", "data-link-button", "data-document-button"];

/** Back to `button` when the panel closes, or to what an edit has drawn for it on the card `key`. */
function backTo(button: Element, key: RefObject<string>): PanelFocus {
  const layer = button.closest("svg")?.parentElement;
  const kind = CARD_BUTTONS.find((name) => button.hasAttribute(name));
  const giveBack = () => {
    const cards = [...(layer?.querySelectorAll("[data-node-id]") ?? [])];
    const again = cards.find((el) => cardKeyOf(el) === key.current);
    return takesFocus(again?.querySelector(`[${kind}]`));
  };
  return { returnTo: button, giveBack };
}

/** Answers a click, or a key (`byKey`), on a card's ⓘ, 🔗 or 📖; `false` when `target` is in none of them. */
export function useCardButton({
  metadataAt,
  nodeMetadataByPath,
  panelKey,
  focusRequestsRef,
  open,
}: UseCardButtonArgs) {
  // Kept for the panel that has just closed.
  const lastKey = useRef("");
  useEffect(() => {
    if (panelKey !== undefined) lastKey.current = panelKey;
  }, [panelKey]);
  return useCallback(
    (target: Element, byKey: boolean): boolean => {
      const button = target.closest(CARD_BUTTONS.map((name) => `[${name}]`).join(", "));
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
        const [only, ...others] = metadata ? readableDocumentsOfCard(metadata) : [];
        // Several documents: the panel lists them.
        if (only && others.length === 0) {
          openDocument(only.path);
          return true;
        }
      }
      if (!byKey) open(nodeId, card);
      else open(nodeId, card, { ...backTo(button, lastKey), id: (focusRequestsRef.current += 1) });
      return true;
    },
    [metadataAt, nodeMetadataByPath, focusRequestsRef, open],
  );
}
