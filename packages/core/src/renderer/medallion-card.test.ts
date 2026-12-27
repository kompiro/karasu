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

/**
 * What a pictogram's elements measure at full size: the points they pass
 * through, from the medallion's centre, and the radii of their arcs.
 */
function geometryOf(drawn: ReturnType<typeof draw>) {
  const cx = attr(drawn.medallion, "cx");
  const cy = attr(drawn.medallion, "cy");
  const s = attr(drawn.medallion, "r") / MEDALLION_R;
  const points: [number, number][] = [];
  const radii: [number, number][] = [];
  const add = (x: number, y: number) => points.push([(x - cx) / s, (y - cy) / s]);
  for (const tag of drawn.pictogram) {
    if (tag.startsWith("<path")) {
      const d = / d="([^"]*)"/.exec(tag)![1];
      let [px, py] = [0, 0];
      for (const [, command, args] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
        if (command === "Z") continue;
        if (!"MLAa".includes(command)) throw new Error(`unread path command ${command}`);
        const numbers = args
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        const [x, y] = numbers.slice(-2);
        [px, py] = command === "a" ? [px + x, py + y] : [x, y];
        add(px, py);
        if (numbers.length === 7) radii.push([numbers[0] / s, numbers[1] / s]);
      }
    } else {
      const [x, y] = [attr(tag, "cx"), attr(tag, "cy")];
      const circle = tag.startsWith("<circle");
      const [rx, ry] = circle
        ? [attr(tag, "r"), attr(tag, "r")]
        : [attr(tag, "rx"), attr(tag, "ry")];
      add(x - rx, y);
      add(x + rx, y);
      add(x, y - ry);
      add(x, y + ry);
    }
  }
  return { points, radii };
}

function expectSameGeometry(a: ReturnType<typeof draw>, b: ReturnType<typeof draw>): void {
  const flat = (drawn: ReturnType<typeof draw>) => {
    const { points, radii } = geometryOf(drawn);
    return [...points, ...radii].flat();
  };
  const [actual, reference] = [flat(a), flat(b)];
  expect(actual).toHaveLength(reference.length);
  actual.forEach((n, i) => expect(Math.abs(n - reference[i])).toBeLessThan(0.02));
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
    for (const [x, y] of geometryOf(drawn).points) {
      expect(Math.hypot(x, y)).toBeLessThan(MEDALLION_R - 1);
    }
    for (const tag of drawn.pictogram) expect(tag).toContain('fill="#123456"');
  });
});

describe("what a store's card carries stays clear of its medallion", () => {
  const KRS = `system S {
  service Api { label "Api" }
  database Db [index] { label "Orders" description "Every order and its lines, payments and refunds" }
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
        estimateTextWidth(tag.slice(tag.indexOf(">") + 1), (CHAR_WIDTH * size) / 14);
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
