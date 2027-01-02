import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import {
  attachNodeFocus,
  type NodeFocus,
  type NodeFocusOptions,
} from "../components/focus-canvas/node-focus.js";
import { useTranslation } from "../i18n/index.js";
import type { PaneTransform } from "../utils/pane-transform.js";

interface UseNodeFocusArgs {
  clipRef: RefObject<HTMLElement | null>;
  transform: PaneTransform;
  /** Opens the focus canvas of the card with this key. */
  onRelations: (id: string) => void;
  /** The focus canvas covers the diagram. */
  isSuspended: boolean;
}

/**
 * Node focus and the Relations pill of the diagram (#3031). Attached once; the options
 * read the latest callbacks through a ref so a re-render never re-attaches.
 */
export function useNodeFocus({ clipRef, transform, onRelations, isSuspended }: UseNodeFocusArgs) {
  const { t } = useTranslation();
  const options = useRef<NodeFocusOptions | null>(null);
  useEffect(() => {
    options.current = {
      relationsLabel: (count) => t("focusCanvas.relations", { count }),
      onRelations,
      isSuspended: () => isSuspended,
    };
  });
  const nodeFocus = useRef<NodeFocus | null>(null);
  useEffect(() => {
    const el = clipRef.current;
    if (!el) return;
    const attached = attachNodeFocus(el, {
      relationsLabel: (count) => options.current!.relationsLabel(count),
      onRelations: (id) => options.current!.onRelations(id),
      isSuspended: () => options.current!.isSuspended(),
    });
    nodeFocus.current = attached;
    return attached.detach;
  }, [clipRef]);
  // A zoom or a pan moves the cards under a still pointer, and the browser
  // sends no `mouseover` for that (#3883).
  useLayoutEffect(() => {
    nodeFocus.current?.refresh();
    // `transform` is the trigger: `refresh` reads where the cards are drawn.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [transform]);
}
