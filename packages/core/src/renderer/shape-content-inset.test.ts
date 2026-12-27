import { describe, it, expect } from "vitest";
import { getShapeContentInset } from "../shapes/shape-registry.js";
import "./shapes.js"; // auto-registers builtin shapes
import { Parser } from "../parser/parser.js";
import { extractView } from "../view/view-extract.js";
import { layout } from "./layout.js";

/**
 * #2366 proposal F: shapes declare a content inset mirroring their drawn
 * geometry, the renderer's text layout clamps clearance to
 * max(padding, inset), and measureNode (given a shapeForNode hook) grows
 * cards whose insets exceed the base padding.
 */
describe("shape content insets", () => {
  it("registers insets for the non-rectangular builtins and none for box", () => {
    expect(getShapeContentInset("box")).toBeUndefined();
    for (const name of ["user", "cylinder", "queue", "hexagon", "cloud"]) {
      expect(getShapeContentInset(name)).toBeDefined();
    }
  });

  it("mirrors each shape's drawn geometry (content-safe boundaries)", () => {
    // user: full 13px medallion + a padding of breathing room below it
    expect(getShapeContentInset("user")!(200, 100)).toEqual({
      top: 13 + 24,
      right: 0,
      bottom: 0,
      left: 0,
    });
    // icon-mode height 56: the medallion scales down (56 * 0.18 = 10.08)
    expect(getShapeContentInset("user")!(160, 56).top).toBeCloseTo(10.08 + 24, 5);
    // The other medallion cards share the user card's geometry (#4376).
    for (const name of ["cylinder", "queue", "cloud"]) {
      for (const [w, h] of [
        [200, 100],
        [160, 56],
      ] as const) {
        expect(getShapeContentInset(name)!(w, h)).toEqual(getShapeContentInset("user")!(w, h));
      }
    }
    // hexagon: 20% side notches
    expect(getShapeContentInset("hexagon")!(200, 100)).toEqual({
      top: 0,
      right: 40,
      bottom: 0,
      left: 40,
    });
  });
});

describe("measureNode inset surplus (via layout shapeForNode hook)", () => {
  const src = `system S {
  service Wide {
    label "A service with a rather long label indeed"
  }
}`;

  function widthOf(shape: string | undefined): number {
    const krsFile = Parser.parse(src).value;
    const slice = extractView(krsFile.systems, []);
    const res = layout(slice, shape ? { shapeForNode: () => shape } : {});
    return res.nodes.get("Wide")!.width;
  }

  it("hexagon cards grow so the 20% notches leave the measured content width", () => {
    const boxWidth = widthOf("box");
    const hexWidth = widthOf("hexagon");
    // Content width the box card provides between its 40px paddings:
    const content = boxWidth - 80;
    // The hexagon's usable width between max(padding, 20% inset) clearances
    // must not undercut that content (fixed-point tolerance: 3px).
    const usable = hexWidth - 2 * Math.max(40, hexWidth * 0.2);
    expect(hexWidth).toBeGreaterThan(boxWidth);
    expect(usable).toBeGreaterThanOrEqual(content - 3);
  });

  it("without a hook, measurement keeps the padding-only width (pre-F behavior)", () => {
    expect(widthOf(undefined)).toBe(widthOf("box"));
  });

  it.each(["user", "cylinder", "queue", "cloud"])(
    "%s cards keep their width; height grows by the medallion inset",
    (shape) => {
      const slice = extractView(Parser.parse(src).value.systems, []);
      const cardOf = (name: string) =>
        layout(slice, { shapeForNode: () => name }).nodes.get("Wide")!;
      expect(cardOf(shape).width).toBe(cardOf("box").width);
      expect(cardOf(shape).height).toBeCloseTo(cardOf("box").height + 13, 0);
    },
  );
});
