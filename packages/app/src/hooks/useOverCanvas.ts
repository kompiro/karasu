import { useCallback, useEffect, useRef, type RefObject } from "react";
import { returnPlaceOf, takesFocus } from "../keyboard/return-place.js";
import type { PanelFocus } from "./usePanelFocus.js";

/** `id` is another one for each panel that is opened. */
export type OpenedFocus = PanelFocus & { id: number };

/** Over the canvas `overCanvas`, beside `at`, the copy of the card there or the ⓘ of a line. */
export interface PlaceOnCanvas {
  at: Element;
  overCanvas: number | null;
}

interface UseOverCanvasArgs {
  containerRef: RefObject<HTMLElement | null>;
  canvas: number | null;
  /** Which ⓘ is that of the open panel (its `data-focus-info`), now. */
  infoKey: string | undefined;
  focusRequestsRef: RefObject<number>;
}

/**
 * For a panel that opens over the focus canvas from `info`, the ⓘ of a card (#3932) or a
 * line (#3058): where it goes, and where focus goes when it closes.
 */
export function useOverCanvas({
  containerRef,
  canvas,
  infoKey,
  focusRequestsRef,
}: UseOverCanvasArgs) {
  // Kept for the panel that has just closed.
  const lastKey = useRef("");
  useEffect(() => {
    if (infoKey !== undefined) lastKey.current = infoKey;
  }, [infoKey]);
  return useCallback(
    (info: Element, byKey: boolean): { focus: OpenedFocus; place: PlaceOnCanvas } => {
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
          const again = [...(root?.querySelectorAll("[data-focus-info]") ?? [])].filter(
            (el) => el.getAttribute("data-focus-info") === lastKey.current,
          );
          const same = again.find((el) => el.getAttribute("data-focus-side") === side) ?? again[0];
          return (byKey && takesFocus(same)) || takesFocus(root);
        },
      };
      // A card's copy is drawn just before its ⓘ. The group of a line reaches across the canvas.
      const at = info.hasAttribute("data-focus-edge") ? info : info.previousElementSibling;
      return { focus, place: { at: at ?? info, overCanvas: canvas } };
    },
    [canvas, containerRef, focusRequestsRef],
  );
}
