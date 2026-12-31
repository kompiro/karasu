// @vitest-environment jsdom
import { expect, it } from "vitest";
import { panelAnchor } from "./panel-anchor.js";

const at = (left: number, top: number, width: number, height: number): Element => {
  const el = document.createElement("div");
  el.getBoundingClientRect = () => new DOMRect(left, top, width, height);
  return el;
};
const PANE = at(100, 50, 1000, 600);

it.each([
  ["right of the card", at(200, 150, 100, 60), { anchorX: 208, anchorY: 100, endsAtAnchor: false }],
  [
    "left of a card near the right edge",
    at(900, 150, 100, 60),
    { anchorX: 792, anchorY: 100, endsAtAnchor: true },
  ],
  [
    "right of a card with more room there, though a wide panel does not fit",
    at(420, 150, 340, 60),
    { anchorX: 668, anchorY: 100, endsAtAnchor: false },
  ],
  [
    "left of a card that fills the pane, where it can be as narrow as its text",
    at(210, 150, 730, 60),
    { anchorX: 102, anchorY: 100, endsAtAnchor: true },
  ],
  [
    "left of a card with some room on the right, but more on the left",
    at(600, 150, 200, 60),
    { anchorX: 492, anchorY: 100, endsAtAnchor: true },
  ],
  [
    "inside, for a card above the pane",
    at(200, -400, 100, 60),
    { anchorX: 208, anchorY: 0, endsAtAnchor: false },
  ],
  [
    "inside, for a card below the pane",
    at(200, 2000, 100, 60),
    { anchorX: 208, anchorY: 552, endsAtAnchor: false },
  ],
  [
    "inside, for a card far left",
    at(-900, 150, 100, 60),
    { anchorX: 8, anchorY: 100, endsAtAnchor: false },
  ],
  [
    "inside, for a card far right",
    at(3000, 150, 100, 60),
    { anchorX: 992, anchorY: 100, endsAtAnchor: true },
  ],
])("puts the panel %s", (_, card, anchor) => {
  expect(panelAnchor(card, PANE)).toEqual(anchor);
});
