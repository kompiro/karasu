// @vitest-environment jsdom
import { expect, it } from "vitest";
import { listedTwinOf } from "./edge-detail.js";

/** A diagram with a line that lists its relations for each pair of ends. */
function drawing(...ends: [from: string, to: string][]): Element {
  const layer = document.createElement("div");
  layer.innerHTML = `<svg>${ends
    .map(
      ([from, to]) =>
        `<g class="krs-edge" data-edge-from="${from}" data-edge-to="${to}" data-edge-kind="sync">` +
        `<g data-folded-relations="[]"></g></g>`,
    )
    .join("")}</svg>`;
  return layer;
}

it("finds the label of the same line in a new drawing, also when ids have spaces", () => {
  const before = drawing(["A", "B C"], ["A B", "C"]);
  const now = drawing(["A B", "C"], ["A", "B C"]);
  const labels = [...now.querySelectorAll("[data-folded-relations]")];
  const pressed = before.querySelectorAll("[data-folded-relations]");
  expect(listedTwinOf(pressed[0], now)).toBe(labels[1]);
  expect(listedTwinOf(pressed[1], now)).toBe(labels[0]);
});
