/**
 * How a `database` canvas opens (#4540): which axis groups its tables, and which of the
 * groups are folded. A canvas with many lines opens folded. What the reader does after
 * that is the caller's to keep, per canvas; this file only says what the two add up to.
 */
import type { KrsFile } from "../types/ast.js";
import type { CompileOptions } from "./compile-types.js";
import { groupingOptions } from "./grouping-options.js";
import { canvasEdgesOf } from "../renderer/card-edge.js";
import { canvasMembershipFor } from "../renderer/layout-grouping.js";
import type { LayoutOptions } from "../renderer/layout-types.js";
import type { RenderOptions } from "../renderer/render-options.js";
import { edgeDiffKey } from "../view/edge-key.js";
import type { ComparedSide } from "../view/compare-slices.js";
import { storeDomains, type StoreDomains } from "../view/entity-relations.js";
import { canvasScopeOf } from "../view/unassigned-system.js";
import type { ViewSlice } from "../view/view-slice.js";

/** A `database` canvas with more lines than this opens folded. */
export const MAX_OPEN_DATABASE_LINES = 60;
/** With fewer boundaries than this, the domains of the entities fold the tables. */
export const MIN_BOUNDARIES_TO_FOLD_BY = 4;
/** One card for the whole database says nothing. */
const MIN_GROUPS = 2;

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
  opened: Readonly<Record<DatabaseAxis, readonly string[]>>;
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
  hasDomainAxis: boolean;
  /**
   * The same picture with nothing folded, drawn when called (#2758). It adds nothing to
   * the diagnostics of the one on screen.
   */
  renderUnfolded: () => string;
}

type Membership = ReadonlyMap<string, readonly string[]>;

const groupsIn = (membership: Membership): Set<string> => new Set([...membership.values()].flat());

/** The groups that hold a changed table, or a changed relation between two of their own. */
function changedGroups(
  slice: ViewSlice,
  membership: Membership,
  { nodeDiffState, edgeDiffState }: Pick<LayoutOptions, "nodeDiffState" | "edgeDiffState">,
): string[] {
  const isChange = (state: string | undefined) => state !== undefined && state !== "unchanged";
  const changed = new Set<string>();
  for (const [id, groups] of membership) {
    if (isChange(nodeDiffState?.get(id))) for (const g of groups) changed.add(g);
  }
  for (const edge of canvasEdgesOf(slice)) {
    if (!isChange(edgeDiffState?.get(edgeDiffKey(edge)))) continue;
    const ends = membership.get(edge.to) ?? [];
    for (const g of membership.get(edge.from) ?? []) if (ends.includes(g)) changed.add(g);
  }
  return [...changed];
}

/** Boundary when there are enough of them, else domain; the other one where that has too few groups. */
function foldingAxis(boundaries: number, domains: number): DatabaseAxis | undefined {
  if (boundaries >= MIN_BOUNDARIES_TO_FOLD_BY) return "boundary";
  if (domains >= MIN_GROUPS) return "domain";
  return boundaries >= MIN_GROUPS ? "boundary" : undefined;
}

/**
 * The axis and the folds of a `database` canvas; `undefined` for any other.
 *
 * `groupBy` is the axis chosen on the other levels. A canvas that opened folded does not
 * take it: a team chosen at the root would put every line back.
 */
export function resolveDatabaseFolds(
  slice: ViewSlice,
  domains: StoreDomains,
  groupBy: "team" | "boundary" | undefined,
  layout: LayoutOptions,
  { opening: known, reader = {} }: DatabaseFoldOptions,
): (Omit<DatabaseView, "renderUnfolded"> & { domains: StoreDomains }) | undefined {
  if (slice.containerNode?.kind !== "database") return undefined;
  const tables = new Set(slice.childNodes.map((n) => n.id));
  const boundaryAxis = canvasMembershipFor(canvasScopeOf(slice), {
    ...layout,
    groupBy: "boundary",
  });
  const byAxis: Record<DatabaseAxis, Membership> = {
    boundary: new Map([...(boundaryAxis ?? [])].filter(([id]) => tables.has(id))),
    domain: new Map([...domains.axis].map(([id, group]) => [id, [group]])),
  };

  const decide = (): DatabaseOpening => {
    const isDense = canvasEdgesOf(slice).length > MAX_OPEN_DATABASE_LINES;
    const axis = isDense
      ? foldingAxis(groupsIn(byAxis.boundary).size, groupsIn(byAxis.domain).size)
      : undefined;
    const opened = {
      boundary: changedGroups(slice, byAxis.boundary, layout),
      domain: changedGroups(slice, byAxis.domain, layout),
    };
    return axis === undefined ? { opened } : { axis, opened };
  };
  const opening = known ?? decide();

  const chosen = reader.groupBy ?? opening.axis ?? groupBy;
  const axis = chosen === "none" ? undefined : chosen;
  const foldable = axis === "boundary" || axis === "domain" ? axis : undefined;
  const groupsOf: Membership = foldable ? byAxis[foldable] : new Map();
  const opened = foldable ? opening.opened[foldable] : [];
  const isFolded = (group: string): boolean =>
    reader.groups?.get(group) ??
    reader.foldsAll ??
    (opening.axis !== undefined && !opened.includes(group));
  return {
    opening,
    ...(axis ? { groupBy: axis } : {}),
    foldedGroups: [...groupsIn(groupsOf)].filter(isFolded),
    groupsOf,
    hasDomainAxis: domains.labels.size > 0,
    domains,
  };
}

type Resolved = NonNullable<ReturnType<typeof resolveDatabaseFolds>>;

/** What `render` takes for the folds, over what it takes for the axes of the other levels. */
function foldedOptions({ domains, groupBy, foldedGroups }: Resolved): RenderOptions {
  return {
    groupBy,
    collapsedGroups: new Set(foldedGroups),
    ...(groupBy === "domain"
      ? {
          storeDomains: domains,
          declaredGroupOrder: [...domains.labels.keys()],
          groupLabels: { model: new Map(domains.labels), scoped: new Map() },
        }
      : {}),
  };
}

/** Draws the canvas with its folds, and says what it was drawn with. */
export function drawDatabase(
  folds: Resolved,
  draw: (options: RenderOptions) => string,
): { svg: string; databaseView: DatabaseView } {
  const options = foldedOptions(folds);
  const { domains: _domains, ...view } = folds;
  return {
    svg: draw(options),
    databaseView: {
      ...view,
      renderUnfolded: () =>
        draw({
          ...options,
          collapsedGroups: undefined,
          collapsedCategories: undefined,
          diagnosticSink: [],
        }),
    },
  };
}

/** Draws the canvas of a level: a `database` with its folds, any other as `opts` groups it. */
export function drawCanvas(
  { krsFile, slice, systems }: { krsFile: KrsFile } & ComparedSide,
  { groupBy, collapsedGroups, databaseFolds }: CompileOptions,
  draw: (options: RenderOptions) => string,
): { svg: string; databaseView?: DatabaseView } {
  const folds =
    databaseFolds &&
    resolveDatabaseFolds(
      slice,
      storeDomains(slice.containerNode, systems),
      groupBy,
      krsFile,
      databaseFolds,
    );
  if (!folds) return { svg: draw(groupingOptions(krsFile, groupBy, collapsedGroups)) };
  const axis = groupingOptions(krsFile, folds.groupBy, undefined);
  return drawDatabase(folds, (options) => draw({ ...axis, ...options }));
}

/** The domains of a compare: the after model's, and for a removed table the one it had. */
export function mergeStoreDomains(
  before: ComparedSide,
  after: ComparedSide,
  nodeDiffState: ReadonlyMap<string, string>,
): StoreDomains {
  const [former, current] = [before, after].map(({ slice, systems }) =>
    storeDomains(slice.containerNode, systems),
  );
  const axis = new Map(current.axis);
  const labels = new Map(current.labels);
  for (const [table, group] of former.axis) {
    if (nodeDiffState.get(table) !== "removed") continue;
    axis.set(table, group);
    if (!labels.has(group)) labels.set(group, former.labels.get(group) ?? group);
  }
  return { axis, labels };
}
