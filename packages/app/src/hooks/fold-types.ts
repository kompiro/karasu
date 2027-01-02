import type { GroupByMode } from "../state/group-by-mode.js";

/** What is folded in a drawing of the system view, as one value (#4479). */
export interface Folds {
  /**
   * False while a change of the folds, or of what the view groups by, is not drawn yet,
   * and while the source has errors: folds changed then would blank the last picture.
   */
  readonly areDrawn: boolean;
  /**
   * Opens what can hold a node that is not drawn: the groups of a table on a `database`
   * canvas (#4540), the frame of a foreign entity in the entity view (#4541), else every
   * fold, drawn or not.
   */
  readonly unfold: (nodeId: string, nodePath: string | null) => void;
  /**
   * Whether a card that a fold can hide is drawn, or is in a folded group, and then
   * whether the reader folded it or the canvas did as it opened: a table on a `database`
   * canvas, a foreign entity in the entity view. `undefined` for a node that no group of
   * the canvas holds, and on any other canvas.
   */
  readonly cardState: (
    nodeId: string,
    nodePath: string | null,
  ) => "drawn" | "folded" | "folded-by-reader" | undefined;
  /** What the `database` canvas on screen is grouped by. */
  readonly axis: GroupByMode | undefined;
}
