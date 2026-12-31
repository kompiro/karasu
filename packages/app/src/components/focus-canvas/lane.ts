// One edge as a row of a focus canvas: its label, and how much room that takes.

import type { FocusEdge } from "./focus-types.js";
import { LINE_INFO_ROOM } from "./info-button.js";
import { labelDrawnWidth, labelRoom, wrapLabel } from "./label.js";

export const LINE_HEIGHT = 16;
/** A lane is its label block plus this much above it and below its line. */
const LANE_PAD = 10;

export interface Lane {
  edge: FocusEdge;
  lines: string[];
  /** The room in front of the label for the ⓘ of an edge with details; 0 for one without. */
  indent: number;
  height: number;
}

/** `hasInfo`: whether the canvas opens details. A lane with an ⓘ and no label is as high as one line. */
export function laneOf(edge: FocusEdge, hasInfo: boolean): Lane {
  const lines = edge.label ? wrapLabel(edge.label) : [];
  const indent = hasInfo && edge.details ? LINE_INFO_ROOM : 0;
  const rows = Math.max(lines.length, indent > 0 ? 1 : 0);
  return { edge, lines, indent, height: rows * LINE_HEIGHT + LANE_PAD * 2 };
}

export const lanesHeight = (lanes: Lane[]) => lanes.reduce((sum, l) => sum + l.height, 0);

/** The width of the column the labels of these lanes are written in. */
export const roomOf = (lanes: Lane[]): number =>
  Math.max(
    labelRoom([]),
    ...lanes.map((l) => Math.ceil(l.indent + Math.max(0, ...l.lines.map(labelDrawnWidth)))),
  );

/** The top of each lane and the y of its line, for lanes stacked from `top`. */
export function stackLanes(lanes: Lane[], top: number): { top: number; y: number }[] {
  let t = top;
  return lanes.map((lane) => {
    const placed = { top: t, y: t + lane.height - LANE_PAD };
    t += lane.height;
    return placed;
  });
}
