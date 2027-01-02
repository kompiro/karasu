import { useCallback, useMemo, useRef, useState } from "react";

/** One opening of a file, one level in it, and what it is compared with. */
export interface FoldedCanvas {
  /** Which opening of a file, and the level in it. The reader's choices are kept for each. */
  canvas: readonly unknown[];
  /** What it is compared with, by identity: with another one, all is decided again. */
  comparedWith: readonly unknown[];
}

/** What the reader folded and opened among the groups of a canvas. */
export interface ReaderFolds {
  foldsAll?: boolean;
  groups?: ReadonlyMap<string, boolean>;
}

/**
 * What a canvas that can open folded keeps, for as long as the file is open (#4540): each
 * level its own.
 *
 * Core decides how one opens; that is remembered from the first picture without errors,
 * so that an edit does not fold what the reader looks at. What the reader does is kept
 * apart from it, because a compare decides the first picture again.
 */
export function useCanvasFolds<Opening, Reader extends ReaderFolds>(
  { canvas, comparedWith }: FoldedCanvas,
  untouched: Reader,
) {
  const canvasKey = JSON.stringify(canvas);
  const [readers, setReaders] = useState<ReadonlyMap<string, Reader>>(new Map());
  const reader = readers.get(canvasKey) ?? untouched;
  // Not state: a picture that decides it is already drawn with it.
  const openings = useRef({ comparedWith, byCanvas: new Map<string, Opening>() });

  const change = useCallback(
    (update: (prev: Reader) => Reader) => {
      setReaders((prev) => {
        const next = new Map(prev);
        next.set(canvasKey, update(prev.get(canvasKey) ?? untouched));
        return next;
      });
    },
    [canvasKey, setReaders, untouched],
  );
  const foldAll = useCallback(
    (foldsAll: boolean) => change((prev) => ({ ...prev, foldsAll, groups: undefined })),
    [change],
  );
  const setFolded = useCallback(
    (groups: readonly string[], isFolded: boolean) =>
      change((prev) => ({
        ...prev,
        groups: new Map([...(prev.groups ?? []), ...groups.map((id) => [id, isFolded] as const)]),
      })),
    [change],
  );

  return {
    reader,
    canvasKey,
    change,
    /** Changes with what the reader folded and opened on this canvas. */
    key: useMemo(() => JSON.stringify([reader.foldsAll, [...(reader.groups ?? [])]]), [reader]),
    /** What to compile with. Read when compiling, not when rendering. */
    options: (): { opening?: Opening; reader: Reader } => {
      // Not a key beside the canvas: the same path can name other content later, as it
      // does for each pasted model.
      if (comparedWith.some((part, i) => part !== openings.current.comparedWith[i])) {
        openings.current = { comparedWith, byCanvas: new Map() };
      }
      return { opening: openings.current.byCanvas.get(canvasKey), reader };
    },
    /** Takes note of how the canvas opened, from a picture without errors. */
    remember: (drawn: { opening: Opening } | undefined): void => {
      if (drawn) openings.current.byCanvas.set(canvasKey, drawn.opening);
    },
    /** Whether `group` is folded, in a picture that has `drawn` folded, once what the reader did is drawn. */
    isFolded: useCallback(
      (drawn: readonly string[], group: string): boolean =>
        reader.groups?.get(group) ?? reader.foldsAll ?? drawn.includes(group),
      [reader],
    ),
    /** Whether the reader folded `group`, and not how the canvas opened. */
    isFoldedByReader: useCallback(
      (group: string): boolean => reader.groups?.get(group) ?? reader.foldsAll ?? false,
      [reader],
    ),
    foldAll,
    setFolded,
  };
}
