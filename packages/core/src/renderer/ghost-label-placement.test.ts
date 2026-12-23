/**
 * Ghost edge labels (#4135): each stays with the line it names. They avoid the
 * other ghost lines, and when no clear seat beside their own line is left may
 * cross a frame border that line crosses, then another ghost line.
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

/**
 * Upright ghost lines from y 80 to 120, closer together than a 95px label is
 * wide: they cut every seat beside a horizontal line at y 100.
 */
const upright = Array.from({ length: 9 }, (_, i) => {
  const x = 155 + (i - 4) * 90;
  return edgeLine(
    i + 1,
    [
      { x, y: 80 },
      { x, y: 120 },
    ],
    0,
  );
});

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

  it("keeps a ghost label beside its line, across the others, when no seat clears them", () => {
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    // One line every 10px over the whole reach of the search: no gap fits the text.
    const crowd = Array.from({ length: 40 }, (_, i) => horizontal(i + 1, i * 10 - 95));
    const lines = [horizontal(0, 100), ...crowd];
    const placed = resolveLabelPlacements(inputs, [], [], [], { ghostLines: lines });
    expect(inputs[0].deferred).toBeUndefined();
    expect(placed.size).toBe(0);
  });

  it("crosses another ghost line rather than stand away from its own", () => {
    // The first seat above the upright lines is clear, and nearest the label's own
    // line, but stands two steps off it.
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const placed = resolveLabelPlacements(inputs, [], [], [], {
      ghostLines: [horizontal(0, 100), ...upright],
    });
    expect(inputs[0].deferred).toBeUndefined();
    expect(placed.size).toBe(0);
  });

  it("keeps a clear seat beside its line over an equal one across another ghost line", () => {
    // Under the card only seats below the line are left, all nearer the other line.
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const placed = resolveLabelPlacements(
      inputs,
      [{ x: -400, y: 0, width: 1200, height: 92 }],
      [],
      [],
      { ghostLines: [horizontal(0, 100), horizontal(1, 106)] },
    );
    expect(placed.get(0)).toEqual({ x: 200, y: 130 });
  });

  it("slides along its line to a clear seat rather than cross another ghost line", () => {
    // The nearest clear seat stands above the uprights' ends; four steps back
    // along the line another is clear and beside it.
    const pair = [169, 231].map((x, i) =>
      edgeLine(
        i + 1,
        [
          { x, y: 80 },
          { x, y: 120 },
        ],
        0,
      ),
    );
    const inputs = [{ ...ghostLabel(0, { x: 200, y: 100 }), width: 60 }];
    const placed = resolveLabelPlacements(inputs, [], [], [], {
      ghostLines: [horizontal(0, 100), ...pair],
    });
    const box = labelBox(placed.get(0)!, 60, 11);
    expect(placed.get(0)!.y).toBe(100);
    expect(countLabelLinePenetrations([{ index: 0, box }], pair)).toBe(0);
  });

  it("moves a ghost label off the line of an edge that is not a ghost", () => {
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const real = horizontal(1, 90);
    const placed = resolveLabelPlacements(inputs, [], [real], [], {
      ghostLines: [horizontal(0, 100)],
    });
    const box = labelBox(placed.get(0)!, 95, 11);
    expect(countLabelLinePenetrations([{ index: 0, box }], [real])).toBe(0);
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

  const through = (xs: number[]) =>
    edgeLine(
      0,
      xs.map((x) => ({ x, y: 100 })),
      0,
    );

  it("counts a line that bends exactly on a border as crossing it", () => {
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const placed = resolveLabelPlacements(inputs, [], [], [from, to], {
      ghostLines: [through([120, 160, 240, 280])],
    });
    expect(placed.size).toBe(0);
  });

  it("does not count a line that ends on a border as crossing it", () => {
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const placed = resolveLabelPlacements(inputs, [], [], [from, to], {
      ghostLines: [through([160, 240])],
    });
    expect(placed.get(0)).toEqual({ x: 200, y: 40 });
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
    // The line passes just under the strip, whose right border runs through the
    // default box. The seat inside it is one step back along the line.
    const strip = frameAt({ x: 130, y: 40, width: 115, height: 59 });
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const placed = resolveLabelPlacements(inputs, [], [], [from, to, strip], {
      ghostLines: [line],
    });
    expect(placed.get(0)).toEqual({ x: 185, y: 100 });
  });

  it("crosses the border and another ghost line together when only that stays beside", () => {
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const placed = resolveLabelPlacements(inputs, [], [], [from, to], {
      ghostLines: [line, ...upright],
    });
    expect(inputs[0].deferred).toBeUndefined();
    expect(placed.size).toBe(0);
  });
});

describe("which seat beside the line a ghost label takes (#4135)", () => {
  const line = horizontal(0, 100);
  const narrow = (): LabelInput => ({ ...ghostLabel(0, { x: 200, y: 100 }), width: 36 });

  it("slides further along the line rather than cross, when the nearest clear seat is off it", () => {
    // A thin card and a frame leave no clear seat within three steps but one above the line.
    const inputs = [narrow()];
    const frame = frameAt({ x: 100, y: 60, width: 90, height: 80 });
    const placed = resolveLabelPlacements(
      inputs,
      [{ x: 225, y: 60, width: 5, height: 80 }],
      [],
      [frame],
      { ghostLines: [line] },
    );
    expect(placed.get(0)).toEqual({ x: 260, y: 100 });
  });

  it("does not cross for a seat that is no better than one that keeps off the border", () => {
    // The other ghost line is as near as its own everywhere above the card.
    const inputs = [narrow()];
    const frame = frameAt({ x: 0, y: 0, width: 215, height: 300 });
    const placed = resolveLabelPlacements(
      inputs,
      [{ x: 0, y: 101, width: 400, height: 199 }],
      [],
      [frame],
      { ghostLines: [line, horizontal(1, 90)] },
    );
    const box = labelBox(placed.get(0)!, 36, 11);
    expect(box.x + box.width).toBeLessThanOrEqual(215);
  });

  it("does not cross for a seat that is not beside the line", () => {
    // A card covers every seat beside the line. The seat at y 70 crosses both
    // frames and still stands off the line; the one above them stays the pick.
    const inputs = [ghostLabel(0, { x: 200, y: 100 })];
    const frames = [
      frameAt({ x: 0, y: 40, width: 160, height: 120 }),
      frameAt({ x: 240, y: 40, width: 160, height: 120 }),
    ];
    const placed = resolveLabelPlacements(
      inputs,
      [{ x: 0, y: 70, width: 400, height: 90 }],
      [],
      frames,
      { ghostLines: [line] },
    );
    expect(placed.get(0)).toEqual({ x: 200, y: 40 });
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

  function placed(viewPath: string[], text = source) {
    const parsed = Parser.parse(text);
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

  it("counts the line of an edge without a label too", () => {
    const unlabelled = source.replace(' "sends the receipt"', "");
    const { labels, ghostLines } = placed(["Portal", "Web"], unlabelled);
    expect(labels.map((l) => l.text)).toEqual(["pays now"]);
    expect(ghostLines).toHaveLength(2);
    expect(linesNear(labels[0].box, ghostLines, 2)).toEqual([labels[0].index]);
  });
});
