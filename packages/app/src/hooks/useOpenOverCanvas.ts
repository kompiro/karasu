import { useCallback, useEffect, useRef, type RefObject } from "react";
import { returnPlaceOf, takesFocus } from "../keyboard/return-place.js";
import type { PanelFocus } from "./usePanelFocus.js";

/** `id` is another one for each panel that is opened. */
export type OpenedFocus = PanelFocus & { id: number };

/** Over the canvas `overCanvas`, beside `at`, the copy of the card there. */
export interface PlaceOnCanvas {
  at: Element;
  overCanvas: number | null;
}

interface UseOpenOverCanvasArgs {
  containerRef: RefObject<HTMLElement | null>;
  canvas: number | null;
  /** The key of the open panel's card. */
  cardKey: string | undefined;
  focusRequestsRef: RefObject<number>;
  open: (nodeId: string, card: Element, focus: OpenedFocus, place: PlaceOnCanvas) => void;
}

/**
 * Opens the details of a card of the main canvas over the focus canvas (#3932), from
 * `info`, the ⓘ of its copy there, and says where focus goes when they close.
 */
export function useOpenOverCanvas({
  containerRef,
  canvas,
  cardKey,
  focusRequestsRef,
  open,
}: UseOpenOverCanvasArgs) {
  // Kept for the panel that has just closed.
  const lastCardKey = useRef("");
  useEffect(() => {
    if (cardKey !== undefined) lastCardKey.current = cardKey;
  }, [cardKey]);
  return useCallback(
    (card: Element, info: Element, byKey: boolean) => {
      const nodeId = card.getAttribute("data-node-id");
      if (nodeId === null) return;
      focusRequestsRef.current += 1;
      const side = info.getAttribute("data-focus-side");
      const focus = {
        id: focusRequestsRef.current,
        byPointer: !byKey,
        // Where the canvas returns focus to, for when it closes along with the panel.
        returnTo: returnPlaceOf(info),
        // An edit may have redrawn the ⓘ or taken it away.
        giveBack: () => {
          const root = containerRef.current?.querySelector(".focus-canvas__panel");
          const ofCard = `[data-focus-info="${CSS.escape(lastCardKey.current)}"]`;
          const again = [...(root?.querySelectorAll(ofCard) ?? [])];
          const same = again.find((el) => el.getAttribute("data-focus-side") === side) ?? again[0];
          return (byKey && takesFocus(same)) || takesFocus(root);
        },
      };
      // The card's copy is drawn just before its ⓘ.
      open(nodeId, card, focus, { at: info.previousElementSibling ?? info, overCanvas: canvas });
    },
    [canvas, containerRef, focusRequestsRef, open],
  );
}
