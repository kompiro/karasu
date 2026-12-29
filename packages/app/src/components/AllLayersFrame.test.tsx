// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { LocaleProvider } from "../i18n/index.js";
import { AllLayersFrame } from "./AllLayersFrame.js";
import { attachEdgeMarkDim } from "./focus-canvas/node-focus.js";

// Vitest empties every stylesheet it imports, so the file's text stands in here;
// at-3253 checks the rules themselves in a browser.
vi.mock("../styles/components/edge-hover.css?raw", () => ({ default: "/* edge-hover.css */" }));

afterEach(cleanup);

const styles = (path: string) => readFileSync(resolve(__dirname, "../styles", path), "utf8");

function renderFrame(svg: string, locale: "en" | "ja" = "en"): HTMLIFrameElement {
  const { container } = render(
    <LocaleProvider initialLocale={locale}>
      <AllLayersFrame svg={svg} />
    </LocaleProvider>,
  );
  return container.querySelector("iframe")!;
}

describe("AllLayersFrame", () => {
  it.each([
    ["en", "Full diagram view"],
    ["ja", "全レイヤーの図"],
  ] as const)("names the frame in the selected locale (%s) (#3834)", (locale, title) => {
    expect(renderFrame("<svg></svg>", locale).title).toBe(title);
  });

  it("puts the preview's own edge hover rules in with the diagram (#3253)", () => {
    expect(renderFrame('<svg id="d"></svg>').srcdoc).toBe(
      '<style>/* edge-hover.css */</style><div class="preview-container"><svg id="d"></svg></div>',
    );
    // The preview reads the same file, and keeps no edge hover rule beside it.
    expect(styles("index.css")).toContain('@import "./components/edge-hover.css";');
    expect(styles("components/preview.css")).not.toMatch(/krs-edge[^{}*]*:hover/);
  });

  it("carries only rules that hold inside the frame", () => {
    const rules = styles("components/edge-hover.css").replace(/\/\*[\s\S]*?\*\//g, "");
    // The frame defines no custom property and offers no menu to point at.
    expect(rules).not.toMatch(/var\(|cursor/);
  });
});

describe("attachEdgeMarkDim (#3253)", () => {
  /** Two layers whose edges reuse the same index, as each layer is drawn on its own. */
  function twoLayers(): Document {
    const layer = (name: string) =>
      `<svg id="${name}">` +
      `<g class="krs-edge" data-edge-index="0"><line id="${name}-e0"/></g>` +
      `<g class="krs-edge" data-edge-index="1"><line id="${name}-e1"/></g>` +
      `<g class="krs-edge"><line id="${name}-plain"/></g>` +
      `<path id="${name}-m0" data-edges="0"/><path id="${name}-m1" data-edges="1"/>` +
      `<circle id="${name}-m01" data-edges="0 1"/></svg>`;
    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = `<div class="preview-container"><svg>${layer("a")}${layer("b")}</svg></div>`;
    attachEdgeMarkDim(doc);
    return doc;
  }

  const over = (doc: Document, id: string) =>
    doc.getElementById(id)!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));

  /** The marks the written rules dim. */
  const dimmed = (doc: Document): string[] => {
    const css = doc.head.querySelector("style")!.textContent!;
    const ids = [...css.matchAll(/([^{}]+)\{opacity:0\.25 !important\}/g)].flatMap((m) =>
      [...doc.querySelectorAll(m[1])].map((el) => el.id),
    );
    return ids.sort();
  };

  it("keeps the hovered edge's marks in its own layer and dims every other mark", () => {
    const doc = twoLayers();
    over(doc, "a-e0");
    expect(dimmed(doc)).toEqual(["a-m1", "b-m0", "b-m01", "b-m1"]);
    over(doc, "b-e1");
    expect(dimmed(doc)).toEqual(["a-m0", "a-m01", "a-m1", "b-m0"]);
  });

  it("dims every mark for an edge that has none", () => {
    const doc = twoLayers();
    over(doc, "a-plain");
    expect(dimmed(doc)).toHaveLength(6);
  });

  it("brings the marks back when the pointer leaves the edge or the frame", () => {
    const doc = twoLayers();
    over(doc, "a-e0");
    over(doc, "a");
    expect(dimmed(doc)).toEqual([]);
    over(doc, "a-e0");
    doc.documentElement.dispatchEvent(new MouseEvent("mouseleave"));
    expect(dimmed(doc)).toEqual([]);
  });
});
