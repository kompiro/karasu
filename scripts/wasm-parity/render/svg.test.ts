import { describe, expect, it } from "vitest";
import { differences } from "./compare.ts";
import { svgParts } from "./svg.ts";

const compare = (a: string, b: string) =>
  differences(svgParts(a), svgParts(b), 5, 0.02 + 1e-6);

describe("svgParts", () => {
  it("keeps every element, attribute and text", () => {
    expect(
      svgParts('<g class="a b"><path d="M1,-2.5L.5 3e-1"/>x &lt; y</g>'),
    ).toEqual([
      { g: { class: "a b" }, order: "class" },
      { "path/": { d: ["M", 1, ",", -2.5, "L", 0.5, " ", 0.3] }, order: "d" },
      { text: "x &lt; y" },
      { "/g": {}, order: "" },
    ]);
  });

  it("lets coordinates differ by a rounding step only", () => {
    expect(compare('<rect x="1.01"/>', '<rect x="1.02"/>')).toEqual([]);
    expect(compare('<rect x="1.01"/>', '<rect x="1.05"/>')).toHaveLength(1);
    expect(compare('<path d="M1 2"/>', '<path d="M1 2L3 4"/>')).not.toEqual([]);
  });

  it.each([
    ["a colour", '<rect fill="#111"/>', '<rect fill="#112"/>'],
    [
      "a number in an id",
      '<g data-node-id="a1.00"/>',
      '<g data-node-id="a1.01"/>',
    ],
    ["a missing attribute", '<rect x="1" rx="2"/>', '<rect x="1"/>'],
    ["the order of attributes", '<rect x="1" y="2"/>', '<rect y="2" x="1"/>'],
    ["a text", "<text>a</text>", "<text>b</text>"],
    ["an element's place", "<g/><rect/>", "<rect/><g/>"],
    ["a self-closed element", "<g/>", "<g></g>"],
    ["what is no tag", "<g/>", '<g/><rect x="1'],
  ])("sees %s", (_, a, b) => {
    expect(compare(a, b)).not.toEqual([]);
  });

  it("weighs a scale more than a coordinate", () => {
    expect(svgParts('<g transform="translate(3,4) scale(1.5,2)">')).toEqual([
      {
        g: {
          transform: ["translate(", 3, ",", 4, ") scale(", 150, ",", 200, ")"],
        },
        order: "transform",
      },
    ]);
  });
});
