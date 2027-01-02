import { useCallback, useMemo } from "react";
import {
  parseNodePathRefId,
  type EntityViewCompileResult,
  type EntityViewOpening,
  type EntityViewReader,
} from "@karasu-tools/core";
import { extractCollapsibles } from "../utils/collapsibles.js";
import { useCanvasFolds, type FoldedCanvas } from "./useCanvasFolds.js";
import type { Folds } from "./fold-types.js";

const UNTOUCHED: EntityViewReader = {};
const NO_FRAMES: readonly string[] = [];

/** Which foreign domains of each entity view are folded (#4541). */
export const useEntityFolds = (canvas: FoldedCanvas) =>
  useCanvasFolds<EntityViewOpening, EntityViewReader>(canvas, UNTOUCHED);

/** What folds and opens the foreign domains of the entity view on screen. */
export interface EntityFoldControls {
  toggleGroup: (frameId: string) => void;
  folds: Folds;
  /** Whether any foreign domain has a frame, or the card it folds to. */
  anyCollapsible: boolean;
  allCollapsed: boolean;
  onCollapseAllToggle: () => void;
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
  { isFolded, isFoldedByReader, setFolded, foldAll }: ReturnType<typeof useEntityFolds>,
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
  const areDrawn =
    isLive && isSettled && !view?.diagnostics.some(({ severity }) => severity === "error");
  const anyCollapsible = frames.length > 0;
  const allCollapsed = anyCollapsible && frames.every(isFrameFolded);
  const toggleGroup = useCallback(
    (id: string) => {
      if (isLive) setFolded([id], !isFrameFolded(id));
    },
    [isLive, setFolded, isFrameFolded],
  );
  const onCollapseAllToggle = useCallback(() => {
    if (isLive) foldAll(!allCollapsed);
  }, [isLive, foldAll, allCollapsed]);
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
  const getExportSvg = useCallback(() => exportOf(svg), [exportOf, svg]);
  return useMemo(
    () => ({
      toggleGroup,
      folds,
      anyCollapsible,
      allCollapsed,
      onCollapseAllToggle,
      getExportSvg,
    }),
    [toggleGroup, folds, anyCollapsible, allCollapsed, onCollapseAllToggle, getExportSvg],
  );
}
