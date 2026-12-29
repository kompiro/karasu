import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compile } from "../compile/compile.js";
import type { DisplayMode } from "./layout-types.js";
import {
  CHAR_WIDTH,
  DESC_MAX_CONTENT_WIDTH,
  DESC_MAX_LINES,
  DESCRIPTION_FONT_RATIO,
  LINE_HEIGHT,
  estimateTextWidth,
} from "./rendering-constants.js";

// A card's description is cut by the lines the card lays out for it and by
// nothing before that (#3035): a fixed 50-character cap used to run first and
// left the second line three quarters empty.

const lineWidth = (text: string) => estimateTextWidth(text, CHAR_WIDTH * DESCRIPTION_FONT_RATIO);

interface DrawnCard {
  lines: string[];
  width: number;
  height: number;
}

/** The card drawn for `id`: its description lines (the smaller text) and its box. */
function drawnCard(svg: string, id: string): DrawnCard {
  const start = svg.indexOf(`data-node-id="${id}"`);
  if (start < 0) throw new Error(`no card for ${id}`);
  const next = svg.indexOf("data-node-id=", start + 1);
  const card = svg.slice(start, next < 0 ? undefined : next);
  const slotted = [...card.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)];
  const texts =
    slotted.length > 0
      ? slotted
      : [...card.matchAll(/<text[^>]*font-size="1[01]px"[^>]*>([^<]*)</g)];
  const box = /<rect[^>]*?\swidth="([\d.]+)"[^>]*?\sheight="([\d.]+)"/.exec(card);
  if (!box) throw new Error(`no box for ${id}`);
  return { lines: texts.map((t) => t[1]), width: Number(box[1]), height: Number(box[2]) };
}

function drawService(description: string, displayMode?: DisplayMode, label = "A"): DrawnCard {
  const source = `system S { service A { label "${label}" description "${description}" } }`;
  return drawnCard(compile(source, { displayMode }).svg, "A");
}

const WORDS = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");

describe("a node card's description", () => {
  it.each([
    ["Latin", WORDS],
    ["CJK", "注文を受け付けて在庫を引き当てる".repeat(12)],
  ])("fills every line before it is cut (%s)", (_name, text) => {
    const { lines } = drawService(text);
    expect(lines).toHaveLength(DESC_MAX_LINES);
    const last = lines[lines.length - 1];
    expect(last.endsWith("…")).toBe(true);
    // Room for the next character (at most one CJK glyph) is all that is left.
    expect(lineWidth(last)).toBeLessThanOrEqual(DESC_MAX_CONTENT_WIDTH);
    expect(lineWidth(last)).toBeGreaterThan(DESC_MAX_CONTENT_WIDTH - 2 * CHAR_WIDTH * 1.5);
  });

  it("is drawn whole when it is over 50 characters and fits", () => {
    const text = "Collects page views and custom events from every tracked site";
    expect(text.length).toBeGreaterThan(50);
    expect(drawService(text).lines.join(" ")).toBe(text);
  });

  it("is drawn whole when it is short", () => {
    expect(drawService("Takes orders").lines).toEqual(["Takes orders"]);
  });

  it("shows only its first line", () => {
    expect(drawService("Takes orders\\nand ships them").lines).toHaveLength(1);
  });

  it("fills the three lines of an icon-mode card", () => {
    const { lines } = drawService(WORDS, "icon");
    const text = lines.join(" ");
    expect(text.endsWith("…")).toBe(true);
    expect(text.length).toBeGreaterThan(51);
  });

  it("does not make a card larger however long it is", () => {
    const short = drawService("Collects page views and custom events from a site");
    const long = drawService(WORDS);
    expect(short.lines).toHaveLength(DESC_MAX_LINES);
    expect([long.width, long.height]).toEqual([short.width, short.height]);
  });

  it("takes the second line, and its height, on a card its label made wide", () => {
    const label = "A service whose label is far wider than any description line";
    const one = drawService("Takes orders", undefined, label);
    const two = drawService(WORDS, undefined, label);
    expect([one.lines.length, two.lines.length]).toEqual([1, DESC_MAX_LINES]);
    expect(two.width).toBe(one.width);
    expect(two.height).toBe(one.height + LINE_HEIGHT);
  });

  it("fills both lines on the canvas the gap was measured on", () => {
    const source = readFileSync(
      new URL("./fixtures/dense-domain-canvas.krs", import.meta.url),
      "utf8",
    );
    const { svg } = compile(source, { viewPath: ["Umami", "UmamiApp"] });
    const drawn = drawnCard(svg, "SessionReplay").lines;
    expect(drawn).toHaveLength(DESC_MAX_LINES);
    expect(drawn.join(" ").length).toBeGreaterThan(65);
  });
});
