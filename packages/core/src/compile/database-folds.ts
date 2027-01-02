/**
 * How a `database` canvas opens (#4540): which axis groups its tables, and which of the
 * groups are folded. A canvas with many lines opens folded. What the reader does after
 * that is the caller's to keep, per canvas; this file only says what the two add up to.
 */
import type { KrsFile, KrsNode } from "../types/ast.js";
import type { CompileOptions } from "./compile-types.js";
import type { DatabaseAxis, DatabaseOpening, DatabaseView } from "./database-fold-types.js";
import { groupingOptions } from "./grouping-options.js";
import { canvasEdgesOf } from "../renderer/card-edge.js";
import { categoryOf } from "../renderer/category-collapse.js";
import {
  canvasMembershipFor,
  projectPathIndexOntoCanvas,
  resolveCanvasAxis,
} from "../renderer/layout-grouping.js";
import { declaredGroupOrderOf } from "../renderer/group-labels.js";
import type { LayoutOptions } from "../renderer/layout-types.js";
import type { RenderOptions } from "../renderer/render-options.js";
import { edgeDiffKey } from "../view/edge-key.js";
import type { ComparedSide } from "../view/compare-slices.js";
import { storeDomains, type StoreDomains } from "../view/entity-relations.js";
import { canvasScopeOf } from "../view/unassigned-system.js";
import type { ViewSlice } from "../view/view-slice.js";

/** A `database` canvas with more lines than this opens folded. */
const MAX_OPEN_DATABASE_LINES = 60;
/** With fewer boundaries than this, the domains of the entities fold the tables. */
const MIN_BOUNDARIES_TO_FOLD_BY = 4;
/** One card for the whole database says nothing. */
const MIN_GROUPS = 2;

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

/**
 * The boundaries of each table that have a frame on this canvas (#2176). One without a
 * frame has no control to fold it either, so it must not count as open.
 */
function framedBoundariesOf(slice: ViewSlice, layout: LayoutOptions): Membership {
  const scope = canvasScopeOf(slice);
  const options = { ...layout, groupBy: "boundary" } as const;
  const membership = canvasMembershipFor(scope, options);
  const isShown = (node: KrsNode) => {
    const category = categoryOf(node);
    return category === null || !layout.collapsedCategories?.has(category);
  };
  const shown = new Set(slice.childNodes.filter(isShown).map((n) => n.id));
  const { groupIndex } = resolveCanvasAxis(membership, shown, options, scope);
  const framed = new Set(groupIndex?.values());
  return new Map(
    slice.childNodes.flatMap(({ id }) => {
      const groups = membership?.get(id)?.filter((group) => framed.has(group)) ?? [];
      return groups.length > 0 ? [[id, groups] as const] : [];
    }),
  );
}

/** A table that a team owns is a finding (`invalid-owns`), but it is framed, and can fold. */
function teamsOf(
  tables: ReadonlySet<string>,
  slice: ViewSlice,
  { ownerIndex }: Pick<LayoutOptions, "ownerIndex">,
): Membership {
  const teams = ownerIndex && projectPathIndexOntoCanvas(ownerIndex, canvasScopeOf(slice));
  return new Map(
    [...(teams ?? [])].filter(([id]) => tables.has(id)).map(([id, team]) => [id, [team]]),
  );
}

/** How many boundaries hold a table of this canvas, with a frame here or without one. */
function boundariesWithTables(slice: ViewSlice, layout: LayoutOptions): number {
  const membership = canvasMembershipFor(canvasScopeOf(slice), { ...layout, groupBy: "boundary" });
  return new Set(slice.childNodes.flatMap(({ id }) => membership?.get(id) ?? [])).size;
}

/**
 * Boundary when enough of them hold a table, else domain; the other one where that gives
 * too few groups. Only a boundary with a frame is a group.
 */
function foldingAxis(
  boundaries: number,
  groups: Readonly<Record<DatabaseAxis, number>>,
): DatabaseAxis | undefined {
  const order: readonly DatabaseAxis[] =
    boundaries >= MIN_BOUNDARIES_TO_FOLD_BY ? ["boundary", "domain"] : ["domain", "boundary"];
  return order.find((axis) => groups[axis] >= MIN_GROUPS);
}

type FoldChoices = Pick<CompileOptions, "groupBy" | "collapsedCategories" | "databaseFolds">;

/**
 * The axis and the folds of a `database` canvas; `undefined` for any other, and without
 * `databaseFolds`, as the CLI compiles.
 *
 * `groupBy` is the axis chosen on the other levels. A canvas that opened folded does not
 * take it: a team chosen at the root would put every line back.
 */
export function resolveDatabaseFolds(
  slice: ViewSlice,
  domains: StoreDomains,
  layout: LayoutOptions,
  { groupBy, collapsedCategories, databaseFolds }: FoldChoices,
): (Omit<DatabaseView, "renderUnfolded"> & { domains: StoreDomains }) | undefined {
  if (!databaseFolds || slice.containerNode?.kind !== "database") return undefined;
  const { opening: known, reader = {} } = databaseFolds;
  const tables = new Set(slice.childNodes.map((n) => n.id));
  const byAxis: Record<DatabaseAxis | "team", Membership> = {
    boundary: framedBoundariesOf(slice, { ...layout, collapsedCategories }),
    domain: new Map([...domains.axis].map(([id, group]) => [id, [group]])),
    team: teamsOf(tables, slice, layout),
  };

  const decide = (): DatabaseOpening => {
    const isDense = canvasEdgesOf(slice).length > MAX_OPEN_DATABASE_LINES;
    const axis = isDense
      ? foldingAxis(boundariesWithTables(slice, layout), {
          boundary: groupsIn(byAxis.boundary).size,
          domain: groupsIn(byAxis.domain).size,
        })
      : undefined;
    const opened = {
      boundary: changedGroups(slice, byAxis.boundary, layout),
      domain: changedGroups(slice, byAxis.domain, layout),
      team: changedGroups(slice, byAxis.team, layout),
    };
    return axis === undefined ? { opened } : { axis, opened };
  };
  const opening = known ?? decide();

  const chosen = reader.groupBy ?? opening.axis ?? groupBy;
  const axis = chosen === "none" ? undefined : chosen;
  const groupsOf: Membership = axis === undefined ? new Map() : byAxis[axis];
  const opened = axis === undefined ? [] : opening.opened[axis];
  const isFolded = (group: string): boolean =>
    reader.groups?.get(group) ??
    reader.foldsAll ??
    (opening.axis !== undefined && !opened.includes(group));
  return {
    opening,
    ...(axis ? { groupBy: axis } : {}),
    foldedGroups: [...groupsIn(groupsOf)].filter(isFolded),
    groupsOf,
    categoryOf: new Map(
      slice.childNodes.flatMap((node) => {
        const category = categoryOf(node);
        return category === null ? [] : [[node.id, category] as const];
      }),
    ),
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
  options: CompileOptions,
  draw: (options: RenderOptions) => string,
): { svg: string; databaseView?: DatabaseView } {
  const { groupBy, collapsedGroups } = options;
  const folds =
    options.databaseFolds &&
    resolveDatabaseFolds(
      slice,
      storeDomains(slice.containerNode, systems),
      {
        ...krsFile,
        ownerIndex: krsFile.ownerTeamKeys,
        declaredGroupOrder: declaredGroupOrderOf(krsFile, "boundary"),
      },
      options,
    );
  if (!folds) return { svg: draw(groupingOptions(krsFile, groupBy, collapsedGroups)) };
  const axis = groupingOptions(krsFile, folds.groupBy, undefined);
  return drawDatabase(folds, (folded) => draw({ ...axis, ...folded }));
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
