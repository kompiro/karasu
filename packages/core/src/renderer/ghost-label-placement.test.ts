/**
 * Ghost edge labels (#4135): each stays with the line it names. They avoid the
 * other ghost lines, and may cross a frame border their own line crosses when
 * no clear seat beside that line is left.
 */
import { describe, it, expect } from "vitest";
import { getBuiltinStyleSheet } from "../builtins/default-style.js";
import { Parser } from "../parser/parser.js";
import { resolveStyles } from "../resolver/style-resolver.js";
import { extractView } from "../view/view-extract.js";
import { frameBordersOf } from "./container-frame.js";
import { segmentCrossesRect, type Point, type Rect } from "./edge-geometry.js";
import { edgeLineKeyOf, resolvedEdgeStyle } from "./edge-line-key.js";
import {
  buildLabelInputs,
  countLabelLinePenetrations,
  countLabelOverlaps,
  countLabelPenetrations,
  edgeLine,
  frameBorder,
  labelBox,
  resolveLabelPlacements,
  type EdgeLine,
  type LabelInput,
} from "./label-placement.js";
import { layout } from "./layout.js";
import { resolvePalette } from "./palette.js";
import { renderFromLayout } from "./svg-renderer.js";

/** A ghost label under `label-display: auto`, 95px wide, at the middle of a horizontal line. */
function ghostLabel(index: number, anchor: Point): LabelInput {
  return {
    index,
    anchor,
    dir: { x: 1, y: 0 },
    width: 95,
    fontSize: 11,
    eligible: true,
    deferrable: true,
    late: true,
  };
}

const realLabel = (index: number, anchor: Point): LabelInput => ({
  ...ghostLabel(index, anchor),
  late: false,
});

const horizontal = (index: number, y: number): EdgeLine =>
  edgeLine(
    index,
    [
      { x: 0, y },
      { x: 400, y },
    ],
    0,
  );

const frameAt = (rect: Rect) => frameBorder({ id: "F", label: "F", ...rect, ghost: false }, 0);

describe("ghost labels and the other ghost lines (#4135)", () => {
  // Ghost edge 1 runs through the default box (y 83..98) of the label on edge 0.
  const ghostLines = [horizontal(0, 100), horizontal(1, 90)];

  it("moves a ghost label off another ghost edge's line, still nearest its own", () => {
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const before = [{ index: 0, box: labelBox(inputs[0].anchor, 95, 11) }];
    expect(countLabelLinePenetrations(before, ghostLines)).toBe(1);

    const anchor = resolveLabelPlacements(inputs, [], [], [], { ghostLines }).get(0)!;
    const after = [{ index: 0, box: labelBox(anchor, 95, 11) }];
    expect(countLabelLinePenetrations(after, ghostLines)).toBe(0);
    expect(Math.abs(anchor.y - 100)).toBeLessThan(Math.abs(anchor.y - 90));
  });

  it("never moves a real label for a ghost line (#2360)", () => {
    const inputs = [realLabel(0, { x: 200, y: 100 })];
    const placed = resolveLabelPlacements(inputs, [], [horizontal(0, 100)], [], {
      ghostLines: [horizontal(1, 90)],
    });
    expect(placed.size).toBe(0);
    expect(inputs[0].deferred).toBeUndefined();
  });

  it("leaves a ghost label clear of every line where it is (byte-stable)", () => {
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const placed = resolveLabelPlacements(inputs, [], [], [], {
      ghostLines: [horizontal(0, 100), horizontal(1, 140)],
    });
    expect(placed.size).toBe(0);
  });
});

describe("ghost labels and the borders their own line crosses (#4135)", () => {
  // Two system frames 80px apart, narrower than the label's box (99px): the
  // only seats clear of both are above or below them, four steps off the line.
  const from = frameAt({ x: 0, y: 40, width: 160, height: 120 });
  const to = frameAt({ x: 240, y: 40, width: 160, height: 120 });
  const line = horizontal(0, 100);

  it("crosses such a border to stay beside its line", () => {
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const placed = resolveLabelPlacements(inputs, [], [], [from, to], { ghostLines: [line] });
    expect(inputs[0].deferred).toBeUndefined();
    expect(placed.size).toBe(0);
  });

  it("keeps a real label off the same borders (#3155)", () => {
    const inputs = [realLabel(0, { x: 200, y: 100 })];
    const placed = resolveLabelPlacements(inputs, [], [line], [from, to]);
    expect(placed.get(0)).toEqual({ x: 200, y: 40 });
  });

  it("keeps a ghost label off the border while a clear seat beside the line exists", () => {
    // One frame whose right border the line crosses 15px off the label's middle:
    // slid along the line, the label clears it.
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const one = frameAt({ x: 0, y: 0, width: 185, height: 300 });
    const placed = resolveLabelPlacements(inputs, [], [], [one], { ghostLines: [line] });
    const box = labelBox(placed.get(0)!, 95, 11);
    expect(box.x).toBeGreaterThanOrEqual(185);
    expect(placed.get(0)!.y).toBe(100);
  });

  it("still keeps to its side of a border its own line does not cross", () => {
    // The strip holds the default box's centre and its lower border runs through
    // that box; the line passes under the strip. The seat inside it is one step up.
    const strip = frameAt({ x: 150, y: 60, width: 100, height: 32 });
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const placed = resolveLabelPlacements(inputs, [], [], [from, to, strip], {
      ghostLines: [line],
    });
    expect(placed.get(0)).toEqual({ x: 200, y: 85 });
  });
});

describe("two labelled edges to one ghost card (#4135)", () => {
  const source = `
system Portal {
  service Web {
    domain Cart {}
    -> Shop.Checkout "pays now"
    --> Shop.Checkout "sends the receipt"
  }
}
system Shop {
  service Checkout {}
}
`;

  function placed(viewPath: string[]) {
    const parsed = Parser.parse(source);
    expect(parsed.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    const { systems, ownerIndex } = parsed.value;
    const styles = resolveStyles(systems, [getBuiltinStyleSheet()]);
    const res = layout(extractView(systems, viewPath), {
      ownerIndex,
      layoutHints: styles.layoutHints,
      edgeDirections: new Map(),
      edgeLineKey: edgeLineKeyOf(styles, undefined),
    });
    const { inputs, nodeRects, edgeLines, ghostLines } = buildLabelInputs(
      res.edges,
      res.nodes,
      (e) => resolvedEdgeStyle(styles, e),
    );
    const moved = resolveLabelPlacements(
      inputs,
      nodeRects,
      edgeLines,
      frameBordersOf(res, styles, resolvePalette()),
      { ghostLines },
    );
    const labels = inputs.map((l) => {
      const anchor = moved.get(l.index) ?? l.anchor;
      return {
        index: l.index,
        text: res.edges[l.index].label,
        anchor,
        deferred: l.deferred === true,
        defaultBox: labelBox(l.anchor, l.width, l.fontSize),
        box: labelBox(anchor, l.width, l.fontSize),
      };
    });
    return { labels, nodeRects, ghostLines, svg: renderFromLayout(res, styles) };
  }

  /** The indexes of the lines that pass within `reach` of `box`. */
  const linesNear = (box: Rect, lines: EdgeLine[], reach: number) => {
    const grown = {
      x: box.x - reach,
      y: box.y - reach,
      width: box.width + reach * 2,
      height: box.height + reach * 2,
    };
    return lines
      .filter((l) => l.points.slice(1).some((p, i) => segmentCrossesRect(l.points[i], p, grown)))
      .map((l) => l.index);
  };

  for (const viewPath of [
    ["Portal", "Web"],
    ["Shop", "Checkout"],
  ]) {
    it(`draws each label on or beside its own line only (${viewPath.join("/")})`, () => {
      const { labels, nodeRects, ghostLines, svg } = placed(viewPath);
      expect(labels.map((l) => l.text)).toEqual(["pays now", "sends the receipt"]);
      expect(ghostLines).toHaveLength(2);
      // Precondition: at the defaults a label lies across the other line.
      expect(
        countLabelLinePenetrations(
          labels.map((l) => ({ index: l.index, box: l.defaultBox })),
          ghostLines,
        ),
      ).toBeGreaterThan(0);

      expect(labels.some((l) => l.deferred)).toBe(false);
      for (const l of labels) expect(linesNear(l.box, ghostLines, 2)).toEqual([l.index]);
      const boxes = labels.map((l) => l.box);
      expect(countLabelPenetrations(boxes, nodeRects)).toBe(0);
      expect(countLabelOverlaps(boxes)).toBe(0);
      // The canvas draws them there: the baseline is 6px above the anchor.
      for (const { anchor } of labels) {
        expect(svg).toContain(`x="${anchor.x}" y="${anchor.y - 6}" text-anchor="middle"`);
      }
    });
  }
});
