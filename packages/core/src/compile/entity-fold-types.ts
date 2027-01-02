/** What a caller says and hears about the folded frames of an entity view (#4541). */

/**
 * Whether an entity view opened with its foreign domains folded. The caller hands it back,
 * so that an edit across the limit does not fold or open the picture the reader looks at.
 */
export interface EntityViewOpening {
  folded: boolean;
}

/** What the reader folded and opened since, on one entity view. */
export interface EntityViewReader {
  /** What "Collapse all" and "Expand all" left. */
  foldsAll?: boolean;
  /** The frames folded (`true`) or opened since, by id. */
  groups?: ReadonlyMap<string, boolean>;
}

export interface EntityViewFoldOptions {
  /** Absent on the first draw, which decides it. */
  opening?: EntityViewOpening;
  reader?: EntityViewReader;
}

/** The folds an entity view was drawn with. */
export interface EntityViewFolds {
  opening: EntityViewOpening;
  foldedFrames: readonly string[];
  /** The frame of each foreign entity that has one, by the path of the entity (`nodePathRefId`). */
  frameOf: ReadonlyMap<string, string>;
  /**
   * The same picture with nothing folded, drawn when called (#2758). It adds nothing to
   * the diagnostics of the one on screen.
   */
  renderUnfolded: () => string;
}
