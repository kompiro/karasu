import type { ResolvedEdgeStyle } from "../types/style.js";
import { el } from "./svg-builder.js";

/** What an arrowhead takes from the line it ends. */
type ArrowLine = Pick<ResolvedEdgeStyle, "color" | "strokeWidth">;

/**
 * The id of the arrowhead of a line. It is made from what the arrowhead looks like
 * alone: a file of all pages is one document, where a browser takes the first
 * definition of an id, so an id counted per page could give a line the arrowhead of
 * another page.
 */
export function arrowMarkerId({ color, strokeWidth }: ArrowLine): string {
  const word = (text: string) =>
    text.replace(/[^A-Za-z0-9]/g, (c) => `_${c.charCodeAt(0).toString(16)}`);
  return `arrow-${word(color)}-${word(String(strokeWidth))}`;
}

/**
 * The arrowhead of a line, 8 times as wide as the line at rest. Sized in user
 * units: in the default unit, the stroke width, it grew with a stroke the app
 * widens on hover (#3495).
 */
function renderArrowMarker(line: ArrowLine): string {
  const size = 8 * line.strokeWidth;
  return el(
    "marker",
    {
      id: arrowMarkerId(line),
      viewBox: "0 0 10 10",
      refX: 10,
      refY: 5,
      markerUnits: "userSpaceOnUse",
      markerWidth: size,
      markerHeight: size,
      orient: "auto-start-reverse",
    },
    el("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: line.color }),
  );
}

/**
 * The arrowheads of these lines, one per color and width, in the order each is first
 * seen. A page gets the lines of the whole model, which share a few looks, so the
 * repeats are dropped before any arrowhead is built (#4272).
 */
export function renderArrowMarkers(lines: Iterable<ArrowLine>): string[] {
  const looks = new Map<string, ArrowLine>();
  for (const line of lines) {
    const look = `${line.strokeWidth} ${line.color}`;
    if (!looks.has(look)) looks.set(look, line);
  }
  return [...looks.values()].map(renderArrowMarker);
}
