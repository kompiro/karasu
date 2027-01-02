/** What a caller says and hears about the folds of a `database` canvas (#4540). */
import type { CategoryId } from "../renderer/category-collapse.js";

/** An axis that can fold a `database` canvas from the start. */
export type DatabaseAxis = "boundary" | "domain";

/**
 * How a `database` canvas was when it was first drawn. The caller hands it back, so that
 * an edit across the limit does not fold or open the picture the reader looks at.
 */
export interface DatabaseOpening {
  /** The axis it opened folded by; absent when it opened as any other canvas does. */
  axis?: DatabaseAxis;
  /** The groups that were open from the start, because a compare shows a change in them. */
  opened: Readonly<Record<DatabaseAxis | "team", readonly string[]>>;
}

/** What the reader changed on one `database` canvas. */
export interface DatabaseReader {
  groupBy?: "none" | "team" | DatabaseAxis;
  /** What "Collapse all" and "Expand all" left. */
  foldsAll?: boolean;
  /** The groups folded (`true`) or opened since. */
  groups?: ReadonlyMap<string, boolean>;
}

export interface DatabaseFoldOptions {
  /** Absent on the first draw, which decides it. */
  opening?: DatabaseOpening;
  reader?: DatabaseReader;
}

/** What a `database` canvas was drawn with. */
export interface DatabaseView {
  opening: DatabaseOpening;
  groupBy?: "team" | DatabaseAxis;
  /** The ids of the folded groups of that axis. */
  foldedGroups: readonly string[];
  /** The groups of each table, on the axis drawn. */
  groupsOf: ReadonlyMap<string, readonly string[]>;
  /** The category of each table that has one: it hides the table when it is folded. */
  categoryOf: ReadonlyMap<string, CategoryId>;
  hasDomainAxis: boolean;
  /**
   * The same picture with nothing folded, drawn when called (#2758). It adds nothing to
   * the diagnostics of the one on screen.
   */
  renderUnfolded: () => string;
}
