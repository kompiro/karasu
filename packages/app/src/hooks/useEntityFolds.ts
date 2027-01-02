import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  parseNodePathRefId,
  type EntityViewCompileResult,
  type EntityViewOpening,
  type EntityViewReader,
} from "@karasu-tools/core";
import { extractCollapsibles } from "../utils/collapsibles.js";
import { useCanvasFolds, type FoldedCanvas } from "./useCanvasFolds.js";
import { useUnfoldHighlighted } from "./useUnfoldHighlighted.js";
import type { Folds } from "./fold-types.js";

const UNTOUCHED: EntityViewReader = {};
const NO_FRAMES: readonly string[] = [];

/**
 * Which foreign domains of each entity view are folded (#4541). Every compile of a domain
 * has its entity view, also while another drawing is on screen, so how one opens is kept
 * only from when the reader has seen it.
 */
export function useEntityFolds(canvas: FoldedCanvas) {
  const folds = useCanvasFolds<EntityViewOpening, EntityViewReader>(canvas, UNTOUCHED);
  const { canvasKey, options } = folds;
  const seen = useRef(new Set<string>());
  return {
    ...folds,
    options: () => {
      const { opening, reader } = options();
      return seen.current.has(canvasKey) ? { opening, reader } : { reader };
    },
    markSeen: useCallback(() => void seen.current.add(canvasKey), [canvasKey]),
  };
}

/**
 * Keeps how the entity view on screen opened, and opens the domain of a highlighted entity.
 * A shared link names an entity by its id alone, and a foreign one is found by its path.
 */
export function useEntityFoldsOnScreen(
  highlighted: Omit<Parameters<typeof useUnfoldHighlighted>[0], "folds">,
  { folds, foreignPathOf, isOnScreen, markSeen }: EntityFoldControls,
): void {
  const { nodeId, nodePath, isShown, dispatch } = highlighted;
  useEffect(() => {
    if (isShown && isOnScreen) markSeen();
  }, [isShown, isOnScreen, markSeen]);
  const path =
    isShown && folds.areDrawn && nodeId !== null && nodePath === null
      ? foreignPathOf(nodeId)
      : undefined;
  useEffect(() => {
    if (path !== undefined) dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId, nodePath: path });
  }, [path, nodeId, dispatch]);
  useUnfoldHighlighted({ ...highlighted, folds });
}

/** What folds and opens the foreign domains of the entity view on screen. */
export interface EntityFoldControls {
  toggleGroup: (frameId: string) => void;
  folds: Folds;
  /** The path of the one foreign entity with this id, unless the domain has one too. */
  foreignPathOf: (nodeId: string) => string | undefined;
  /** Whether any foreign domain has a frame, or the card it folds to. */
  anyCollapsible: boolean;
  allCollapsed: boolean;
  onCollapseAllToggle: () => void;
  /** Whether there is a picture of the level that is open, and not of the one before. */
  isOnScreen: boolean;
  /** Keeps how the view opened, through the edits from here on. */
  markSeen: () => void;
  /** The picture to export: the one on screen with every foreign entity. */
  getExportSvg: () => string;
}

interface EntityDrawing {
  view: EntityViewCompileResult | undefined;
  /** Whether it is of the file and the level that are open now. A press on another is void. */
  isLive: boolean;
  /** Whether it has every fold made so far. */
  isSettled: boolean;
  /** See `useLastEntityView`. */
  exportOf: (svg: string) => string;
}

/** The controls over those folds, for the drawing on screen. */
export function useEntityFoldControls(
  { isFolded, isFoldedByReader, setFolded, foldAll, markSeen }: ReturnType<typeof useEntityFolds>,
  { view, isLive, isSettled, exportOf }: EntityDrawing,
): EntityFoldControls {
  const svg = view?.svg ?? "";
  const frameOf = view?.folds?.frameOf;
  const drawnFolded = view?.folds?.foldedFrames ?? NO_FRAMES;
  const frames = useMemo(() => extractCollapsibles(svg).groupIds, [svg]);
  const isFrameFolded = useCallback(
    (id: string) => isFolded(drawnFolded, id),
    [isFolded, drawnFolded],
  );
  // With errors, other folds than the last picture has would take it off the screen.
  const canFold = isLive && !view?.diagnostics.some(({ severity }) => severity === "error");
  const isOnScreen = isLive && svg !== "";
  const areDrawn = canFold && isSettled;
  const anyCollapsible = frames.length > 0;
  const allCollapsed = anyCollapsible && frames.every(isFrameFolded);
  const toggleGroup = useCallback(
    (id: string) => {
      if (canFold) setFolded([id], !isFrameFolded(id));
    },
    [canFold, setFolded, isFrameFolded],
  );
  const onCollapseAllToggle = useCallback(() => {
    if (canFold) foldAll(!allCollapsed);
  }, [canFold, foldAll, allCollapsed]);
  const folds = useMemo<Folds>(() => {
    /** Only a path names a foreign entity: another domain may have one of its id. */
    const frameAt = (nodeId: string, nodePath: string | null) =>
      nodePath !== null && parseNodePathRefId(nodePath).at(-1) === nodeId
        ? frameOf?.get(nodePath)
        : undefined;
    return {
      areDrawn,
      axis: undefined,
      unfold: (nodeId, nodePath) => {
        const frame = frameAt(nodeId, nodePath);
        if (frame !== undefined) setFolded([frame], false);
      },
      cardState: (nodeId, nodePath) => {
        const frame = frameAt(nodeId, nodePath);
        if (frame === undefined) return undefined;
        if (!isFrameFolded(frame)) return "drawn";
        return isFoldedByReader(frame) ? "folded-by-reader" : "folded";
      },
    };
  }, [areDrawn, frameOf, setFolded, isFrameFolded, isFoldedByReader]);
  const foreignPathOf = useCallback(
    (nodeId: string) => {
      if (view?.nodeMetadata.has(nodeId)) return undefined;
      const named = [...(frameOf?.keys() ?? [])].filter(
        (path) => parseNodePathRefId(path).at(-1) === nodeId,
      );
      return named.length === 1 ? named[0] : undefined;
    },
    [view, frameOf],
  );
  const getExportSvg = useCallback(() => exportOf(svg), [exportOf, svg]);
  return useMemo(
    () => ({
      toggleGroup,
      folds,
      foreignPathOf,
      anyCollapsible,
      allCollapsed,
      onCollapseAllToggle,
      isOnScreen,
      markSeen,
      getExportSvg,
    }),
    [
      toggleGroup,
      folds,
      foreignPathOf,
      anyCollapsible,
      allCollapsed,
      onCollapseAllToggle,
      isOnScreen,
      markSeen,
      getExportSvg,
    ],
  );
}
