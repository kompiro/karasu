import { describe, expect, it } from "vitest";
import { compile } from "../index.js";
import type { ResolvedNodeStyle } from "../types/style.js";
import { CHAR_WIDTH, estimateTextWidth } from "./rendering-constants.js";
import { renderShape } from "./shapes.js";

/**
 * #4376: `cylinder`, `queue` and `cloud` are drawn like `user`: a rounded card
 * with a pictogram of fixed proportions in a medallion on its top edge.
 */

const SHAPES = ["user", "cylinder", "queue", "cloud"];
const MEDALLION_R = 13;

const attr = (tag: string, name: string): number =>
  Number(new RegExp(` ${name}="(-?[\\d.]+)"`).exec(tag)![1]);

function draw(shape: string, width: number, height: number, x = 0) {
  const [card, medallion, ...pictogram] = renderShape(x, 0, width, height, {
    shape,
    borderWidth: 2,
    borderStyle: "solid",
    color: "#123456",
  } as unknown as ResolvedNodeStyle).split("\n");
  return { card, medallion, pictogram };
}

type Point = [number, number];

/** Points along an SVG arc from `from` to `to`, the end included (SVG 2, appendix B.2.4). */
function alongArc(from: Point, args: number[]): Point[] {
  const [rx0, ry0, , large, sweep, x, y] = args;
  const [hx, hy] = [(from[0] - x) / 2, (from[1] - y) / 2];
  const grow = Math.max(1, Math.hypot(hx / rx0, hy / ry0));
  const [rx, ry] = [rx0 * grow, ry0 * grow];
  const chord = (rx * hy) ** 2 + (ry * hx) ** 2;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * ry) ** 2 - chord) / chord);
  const [ox, oy] = [(k * rx * hy) / ry, (-k * ry * hx) / rx];
  const start = Math.atan2((hy - oy) / ry, (hx - ox) / rx);
  let turn = Math.atan2((-hy - oy) / ry, (-hx - ox) / rx) - start;
  if (sweep === 1 && turn < 0) turn += 2 * Math.PI;
  if (sweep === 0 && turn > 0) turn -= 2 * Math.PI;
  return Array.from({ length: 12 }, (_, i) => {
    const angle = start + (turn * (i + 1)) / 12;
    return [
      (from[0] + x) / 2 + ox + rx * Math.cos(angle),
      (from[1] + y) / 2 + oy + ry * Math.sin(angle),
    ];
  });
}

/** Points along the outline of a pictogram's elements, from the medallion's centre, at full size. */
function pointsOf(drawn: ReturnType<typeof draw>): Point[] {
  const cx = attr(drawn.medallion, "cx");
  const cy = attr(drawn.medallion, "cy");
  const s = attr(drawn.medallion, "r") / MEDALLION_R;
  const points: Point[] = [];
  for (const tag of drawn.pictogram) {
    if (tag.startsWith("<path")) {
      let at: Point = [0, 0];
      for (const [, command, args] of / d="([^"]*)"/
        .exec(tag)![1]
        .matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
        if (command === "Z") continue;
        if (!"MLAa".includes(command)) throw new Error(`unread path command ${command}`);
        const numbers = args
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        const [x, y] = numbers.splice(-2);
        const to: Point = command === "a" ? [at[0] + x, at[1] + y] : [x, y];
        points.push(...(numbers.length > 0 ? alongArc(at, [...numbers, ...to]) : [to]));
        at = to;
      }
    } else {
      const [x, y] = [attr(tag, "cx"), attr(tag, "cy")];
      const circle = tag.startsWith("<circle");
      const [rx, ry] = [attr(tag, circle ? "r" : "rx"), attr(tag, circle ? "r" : "ry")];
      points.push([x - rx, y], [x + rx, y], [x, y - ry], [x, y + ry]);
    }
  }
  expect(points.length, "the pictogram is drawn").toBeGreaterThan(0);
  return points.map(([x, y]) => [(x - cx) / s, (y - cy) / s]);
}

function expectSameGeometry(a: ReturnType<typeof draw>, b: ReturnType<typeof draw>): void {
  const [actual, reference] = [pointsOf(a).flat(), pointsOf(b).flat()];
  expect(actual).toHaveLength(reference.length);
  actual.forEach((n, i) => expect(Math.abs(n - reference[i])).toBeLessThan(0.05));
}

describe.each(SHAPES)("the %s card", (shape) => {
  it("draws the same pictogram on a narrow card and on a wide one", () => {
    const reference = draw(shape, 100, 100);
    for (const width of [160, 300, 640]) {
      expectSameGeometry(draw(shape, width, 100, 37), reference);
    }
  });

  it("scales both axes together on a short card", () => {
    // 56 is the icon-mode card, whose medallion is smaller than the full 13px.
    const short = draw(shape, 160, 56);
    expect(attr(short.medallion, "r")).toBeLessThan(MEDALLION_R);
    expectSameGeometry(short, draw(shape, 160, 100));
  });

  it("keeps the pictogram inside the medallion, in the text color", () => {
    const drawn = draw(shape, 200, 100);
    for (const [x, y] of pointsOf(drawn)) {
      expect(Math.hypot(x, y)).toBeLessThan(MEDALLION_R - 1);
    }
    for (const tag of drawn.pictogram) expect(tag).toContain('fill="#123456"');
  });
});

describe("what a store's card carries stays clear of its medallion", () => {
  const KRS = `system S {
  service Api { label "Api" }
  database Db [index] { label "Orders" description "注文と明細、支払いと返金の記録をすべて保存し、会計と在庫の両方から参照される" }
  database Plain { label "DB" }
  queue Jobs { label "Jobs" description "Work that is waiting" }
  storage Media [cache] { label "Media" }
  storage Exports [analytics] { label "Exports" description "Monthly reports for accounting" }
  storage Narrow [analytics] { label "DW" description "Monthly" }
  database Old @deprecated { label "DB" description "x" }
  Api -> Db "reads"
}`;

  it.each(["dark", "light"] as const)("text, chips and buttons in the %s theme", (theme) => {
    const { svg } = compile(KRS, { theme, nodeControls: true });
    const overlapping: string[] = [];
    const seen = { centred: 0, inCorner: 0, chips: 0, buttons: 0 };
    for (const id of ["Db", "Plain", "Jobs", "Media", "Exports", "Narrow", "Old"]) {
      const start = svg.indexOf(`data-node-id="${id}"`);
      const next = svg.indexOf("data-node-id=", start + 1);
      const group = svg.slice(start, next === -1 ? undefined : next);
      const tags = [...group.matchAll(/<(?:rect|circle|text)\b[^>]*>[^<]*/g)].map((m) => m[0]);
      // The card and the medallion come first; the rest is what the card carries.
      const card = tags.find((t) => t.startsWith("<rect"))!;
      const medallion = tags.find((t) => t.startsWith("<circle"))!;
      const [cx, cy, r] = ["cx", "cy", "r"].map((n) => attr(medallion, n));
      const top = attr(card, "y");
      const right = attr(card, "x") + attr(card, "width");
      const bottom = top + attr(card, "height");
      const textWidth = (tag: string, size: number) =>
        estimateTextWidth(tag.slice(tag.indexOf(">") + 1), (CHAR_WIDTH * size) / 13);
      for (const tag of tags.filter((t) => t !== card && t !== medallion)) {
        let clear: boolean;
        if (tag.startsWith("<text") && Math.abs(attr(tag, "x") - cx) < 1) {
          // The label and the description sit under the medallion, inside the border.
          const size = Number(/ font-size="([\d.]+)px"/.exec(tag)![1]);
          clear =
            attr(tag, "y") - size / 2 > cy + r &&
            attr(tag, "y") + size / 2 < bottom &&
            textWidth(tag, size) < attr(card, "width");
          seen.centred++;
        } else if (tag.startsWith("<text")) {
          clear = attr(tag, "x") > cx + r && attr(tag, "x") < right;
          seen.inCorner++;
        } else if (tag.startsWith("<rect")) {
          const x = attr(tag, "x");
          // A chip is a pill: its left end is a half circle, a stroke clear of the medallion.
          const end = attr(tag, "height") / 2;
          const away = Math.hypot(x + end - cx, attr(tag, "y") + end - cy) - end - r;
          clear = away >= 1 && x + attr(tag, "width") < right && attr(tag, "y") > top;
          seen.chips++;
        } else {
          const [bx, by, br] = ["cx", "cy", "r"].map((n) => attr(tag, n));
          clear = bx - br > cx + r && bx + br < right && by - br > top;
          seen.buttons++;
        }
        if (!clear) overlapping.push(`${id}: ${tag}`);
      }
    }
    expect(overlapping).toEqual([]);
    // Five cards draw a chip, and five described cards an info button.
    expect(seen).toMatchObject({ chips: 5, buttons: 5 });
    expect(seen.centred).toBeGreaterThanOrEqual(8);
  });

  it.each([1, 4, 8, 16])("a chip beside a medallion with a border of %ipx", (border) => {
    const { svg } = compile('system S { storage Dw [analytics] { label "DW" } }', {
      styleSource: `storage { border-width: ${border}px; }`,
    });
    const group = svg.slice(svg.indexOf('data-node-id="Dw"'));
    const medallion = /<circle[^>]*>/.exec(group)![0];
    const [cx, cy, r] = ["cx", "cy", "r"].map((n) => attr(medallion, n));
    expect(attr(medallion, "stroke-width")).toBe(border);
    const chip = [...group.matchAll(/<rect[^>]*>/g)][1][0];
    const end = attr(chip, "height") / 2;
    const away = Math.hypot(attr(chip, "x") + end - cx, attr(chip, "y") + end - cy) - end;
    expect(away - r - border / 2).toBeGreaterThanOrEqual(0.5);
  });
});
