import { describe, expect, it } from "vitest";
import { getShapePortFrame } from "../shapes/shape-registry.js";
import { renderShape } from "./shapes.js"; // also registers the builtin shapes
import type { ResolvedNodeStyle } from "../types/style.js";
import { portPoint, type Side } from "./port-frame.js";

/**
 * #2422: a shape says where its outline actually is, so an edge stops on the
 * drawn body instead of on the bounding box. The fence is geometric — for each
 * builtin, sample ports along every side and check the point against the
 * shape's own equations — because the numbers in the frame are only correct
 * relative to the render function they mirror.
 */

const W = 200;
const H = 100;
const BOX = { x: 0, y: 0, width: W, height: H };
const SIDES: Side[] = ["top", "right", "bottom", "left"];
/** Sample positions along a side. Endpoints included: corners are where it breaks. */
const TS = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1];
/** Ports may sit on the outline, so containment is checked with a tolerance. */
const EPS = 0.5;

function portsOf(shape: string, side: Side): { x: number; y: number }[] {
  const frame = getShapePortFrame(shape)!(W, H);
  return TS.map((t) => portPoint(BOX, side, t, frame));
}

describe("builtin port frames", () => {
  it("declares one for every non-rectangular builtin, and none for box", () => {
    expect(getShapePortFrame("box")).toBeUndefined();
    for (const name of ["user", "cylinder", "queue", "hexagon", "cloud"]) {
      expect(getShapePortFrame(name)).toBeDefined();
    }
  });

  describe.each(["user", "cylinder", "queue", "cloud"])("%s (a medallion card)", (shape) => {
    // Read from the drawn markup, not re-derived from the box: a frame and a
    // figure that drift together would agree with each other (TPL-2385).
    const svg = renderShape(0, 0, W, H, {
      shape,
      borderWidth: 1,
      borderStyle: "solid",
    } as unknown as ResolvedNodeStyle);
    const attrsOf = (tag: string): Record<string, number> =>
      Object.fromEntries(
        [...new RegExp(`<${tag} ([^>]*)>`).exec(svg)![1].matchAll(/([\w-]+)="([\d.]+)"/g)].map(
          (m) => [m[1], Number(m[2])],
        ),
      );
    const card = attrsOf("rect");
    const medallion = attrsOf("circle");
    const fromCentre = (p: { x: number; y: number }): number =>
      Math.hypot(p.x - medallion.cx, p.y - medallion.cy);

    it("lands an edge on the centre of the top on the medallion's crown", () => {
      const centre = portPoint(BOX, "top", 0.5, getShapePortFrame(shape)!(W, H));
      expect(centre.x).toBeCloseTo(medallion.cx, 6);
      expect(centre.y).toBeCloseTo(medallion.cy - medallion.r, 6);
    });

    it("puts every top port on the medallion or on the card's border clear of it", () => {
      const frame = getShapePortFrame(shape)!(W, H);
      const ports = Array.from({ length: 101 }, (_v, i) => portPoint(BOX, "top", i / 100, frame));
      // The upper part of the circle only, where it is flat enough for an arrowhead.
      const onCrown = ports.filter(
        (p) => Math.abs(fromCentre(p) - medallion.r) < 1e-6 && p.y < medallion.r / 2,
      );
      // Half of the default 12px arrowhead stays clear of the medallion.
      const onBorder = ports.filter(
        (p) =>
          Math.abs(p.y - card.y) < 1e-6 && Math.abs(p.x - medallion.cx) >= medallion.r + 6 - 1e-6,
      );
      expect(ports.filter((p) => !onCrown.includes(p) && !onBorder.includes(p))).toEqual([]);
      expect(onCrown.length).toBeGreaterThan(0);
      expect(onBorder.length).toBeGreaterThan(0);
    });

    it("offers the crown alone on a card too narrow for a port beside the medallion", () => {
      const narrow = { ...BOX, width: 40 };
      const frame = getShapePortFrame(shape)!(narrow.width, H);
      for (const t of TS) {
        const p = portPoint(narrow, "top", t, frame);
        expect(Math.hypot(p.x - 20, p.y - medallion.r)).toBeCloseTo(medallion.r, 6);
      }
    });

    it("keeps the side and bottom ports on the card's straight borders", () => {
      for (const side of ["left", "right"] as Side[]) {
        for (const p of portsOf(shape, side)) {
          expect(p.x).toBeCloseTo(side === "left" ? card.x : card.x + card.width, 6);
          expect(p.y).toBeGreaterThanOrEqual(card.y + card.ry - 1e-6);
          expect(p.y).toBeLessThanOrEqual(card.y + card.height - card.ry + 1e-6);
        }
      }
      for (const p of portsOf(shape, "bottom")) {
        expect(p.y).toBeCloseTo(card.y + card.height, 6);
        expect(p.x).toBeGreaterThanOrEqual(card.x + card.rx - 1e-6);
        expect(p.x).toBeLessThanOrEqual(card.x + card.width - card.rx + 1e-6);
      }
    });
  });

  describe("hexagon", () => {
    const notch = W * 0.2;

    it("uses the flat spans only, skipping the cut corners", () => {
      for (const side of ["top", "bottom"] as Side[]) {
        for (const p of portsOf("hexagon", side)) {
          expect(p.x).toBeGreaterThanOrEqual(notch - EPS);
          expect(p.x).toBeLessThanOrEqual(W - notch + EPS);
        }
      }
    });

    it("collapses each side to its vertex", () => {
      for (const p of portsOf("hexagon", "left")) {
        expect(p).toEqual({ x: 0, y: H / 2 });
      }
      for (const p of portsOf("hexagon", "right")) {
        expect(p).toEqual({ x: W, y: H / 2 });
      }
    });

    it("puts every port on the drawn polygon", () => {
      const vertices = [
        [notch, 0],
        [W - notch, 0],
        [W, H / 2],
        [W - notch, H],
        [notch, H],
        [0, H / 2],
      ];
      const onEdge = (p: { x: number; y: number }): boolean =>
        vertices.some((a, i) => {
          const b = vertices[(i + 1) % vertices.length];
          const cross = (b[0] - a[0]) * (p.y - a[1]) - (b[1] - a[1]) * (p.x - a[0]);
          if (Math.abs(cross) > 1) return false;
          const dot = (p.x - a[0]) * (b[0] - a[0]) + (p.y - a[1]) * (b[1] - a[1]);
          const len = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
          return dot >= -1 && dot <= len + 1;
        });
      const off = SIDES.flatMap((side) => portsOf("hexagon", side)).filter((p) => !onEdge(p));
      expect(off).toEqual([]);
    });
  });
});
