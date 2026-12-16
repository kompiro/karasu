/**
 * The inside of a deploy container: how large a unit's card is, and how the
 * units of one container wrap into rows. `deploy-layout.ts` places the
 * containers these grids size.
 */
import type { DeployNode } from "../types/ast.js";
import {
  CHAR_WIDTH,
  NODE_PADDING_X,
  NODE_PADDING_Y,
  LINE_HEIGHT,
  DESCRIPTION_FONT_RATIO,
  DESC_MAX_CONTENT_WIDTH,
  DESC_MAX_LINES,
  estimateTextWidth,
} from "./rendering-constants.js";
import { wrapToWidth } from "./svg-builder.js";
import { GRID_COLUMN_CAP, rowsCutByWidth, wrapLayerIntoRows } from "./layer-layout-logics.js";

export const NODE_GAP = 16;
export const CONTAINER_PADDING_X = 20;
export const CONTAINER_PADDING_TOP = 36; // room for container label
export const CONTAINER_PADDING_BOTTOM = 20;

/**
 * A container with this many units or fewer keeps its single column. See
 * {@link layoutContainerUnits} for the sweep that picked it.
 */
const MAX_SINGLE_COLUMN_UNITS = 3;

/**
 * The single description line shown under a deploy unit. `runtime` is the
 * primary form for code artifacts; kinds without a runtime fall back to their
 * defining property so e.g. a `store` shows its `type` ("Aurora PostgreSQL 15")
 * instead of an empty card.
 */
export function deployUnitDescription(unit: DeployNode): string | undefined {
  const p = unit.properties;
  return p.runtime ?? p.type ?? p.image ?? p.schedule;
}

/**
 * Cache for {@link measureDeployUnit}. A unit's card size depends only on its
 * own text, never on the budget, so one entry serves every candidate run of
 * the canvas search — and within a run the same unit is measured by the wrap
 * pass, the row-dimension pass and the placement loop (#2593).
 */
const unitSizes = new WeakMap<DeployNode, { width: number; height: number }>();

export function measureDeployUnit(unit: DeployNode): { width: number; height: number } {
  const cached = unitSizes.get(unit);
  if (cached) return cached;
  const measured = measureDeployUnitUncached(unit);
  unitSizes.set(unit, measured);
  return measured;
}

function measureDeployUnitUncached(unit: DeployNode): { width: number; height: number } {
  const labelWidth = estimateTextWidth(unit.label ?? unit.id, CHAR_WIDTH);
  const desc = deployUnitDescription(unit);
  // Same width/wrap rules as measureNode (#2366 C): the shared renderer
  // wraps the description into up to DESC_MAX_LINES lines, so the card must
  // reserve the same line count or the padding silently absorbs the overflow.
  const descWidth = desc
    ? Math.min(estimateTextWidth(desc, CHAR_WIDTH * DESCRIPTION_FONT_RATIO), DESC_MAX_CONTENT_WIDTH)
    : 0;
  const width = Math.max(labelWidth, descWidth, 80) + NODE_PADDING_X * 2;
  let height = NODE_PADDING_Y * 2 + LINE_HEIGHT;
  if (desc) {
    const descLines = wrapToWidth(
      desc,
      width - NODE_PADDING_X * 2,
      CHAR_WIDTH * DESCRIPTION_FONT_RATIO,
      DESC_MAX_LINES,
    ).length;
    height += LINE_HEIGHT * descLines;
  }
  return { width, height };
}

/** Units of one container, wrapped into rows, with the box that holds them. */
interface UnitGrid {
  rows: DeployNode[][];
  width: number;
  height: number;
  /** Whether the width budget, not the column count, broke a row of units. */
  widthBound: boolean;
}

/**
 * Wrap a container's units into a balanced grid instead of one column (#2593).
 *
 * ADR-1737 gridded the deploy *containers* but left the units inside each one
 * stacked vertically, so a container that realizes a fan of interchangeable
 * services — dify's `VectorStore` carries a dozen vector-database images —
 * measures one card wide and a dozen cards tall. That single ribbon then sets
 * the height of its whole row and pushes every later layer past it, which is
 * where most of the deploy canvas's empty space comes from.
 *
 * A container grids only once it would otherwise read as a ribbon: up to
 * {@link MAX_SINGLE_COLUMN_UNITS} units keep the single column they have always
 * had, and beyond that they wrap into `ceil(sqrt(n))` columns (capped at
 * {@link GRID_COLUMN_CAP}) row-major in declaration order, wrapping early if a
 * row would exceed the width budget.
 *
 * The threshold is the point of the change, not a detail. Gridding *every*
 * container widens the small ones, which widens their row and then the canvas.
 * Swept against the 20 bundled deploy views and the dify model:
 *
 * | grid from n > | bundled views that grew | dify deploy canvas |
 * | --- | --- | --- |
 * | 1 | 6 (one pushed outside the aspect band, +29%) | 2.83 Mpx |
 * | 2 | 2 | 3.11 Mpx |
 * | **3** | **0** | **3.11 Mpx** |
 * | 4 | 0 | 3.39 Mpx |
 *
 * Three is where no existing diagram pays for the fix and the ribbon still
 * gets caught — dify's `VectorStore` carries a dozen vector-database images
 * and measured one card wide by a dozen tall, which set its row's height and
 * pushed every later layer past it (4.69 Mpx on main).
 *
 * Deliberately not `gridColumnCount` either: its `n <= cap → n columns` branch
 * would put a 5-unit container on one *row*, which is the opposite of what a
 * container needs.
 */
export function layoutContainerUnits(
  units: DeployNode[],
  label: string,
  widthBudget: number,
): UnitGrid {
  const labelWidth = estimateTextWidth(label, CHAR_WIDTH) + CONTAINER_PADDING_X * 2 + 24;
  const columnCount =
    units.length <= MAX_SINGLE_COLUMN_UNITS
      ? 1
      : Math.min(Math.ceil(Math.sqrt(units.length)), GRID_COLUMN_CAP);
  const rows = wrapLayerIntoRows(
    units,
    (unit) => measureDeployUnit(unit).width,
    columnCount,
    Math.max(80, widthBudget - CONTAINER_PADDING_X * 2),
    NODE_GAP,
  );

  let contentWidth = 80;
  let contentHeight = 0;
  for (const [index, row] of rows.entries()) {
    const dims = row.map((unit) => measureDeployUnit(unit));
    const rowWidth = dims.reduce((sum, d) => sum + d.width, 0) + (row.length - 1) * NODE_GAP;
    contentWidth = Math.max(contentWidth, rowWidth);
    contentHeight += Math.max(...dims.map((d) => d.height));
    if (index > 0) contentHeight += NODE_GAP;
  }

  return {
    rows,
    width: Math.max(contentWidth + CONTAINER_PADDING_X * 2, labelWidth),
    height: CONTAINER_PADDING_TOP + contentHeight + CONTAINER_PADDING_BOTTOM,
    widthBound: rowsCutByWidth(rows, columnCount),
  };
}
