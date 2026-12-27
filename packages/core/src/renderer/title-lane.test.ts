/**
 * An icon card's title and the corner lane share a row (#2639, #4358). Read
 * from the emitted SVG, so what is asserted is what is drawn (TPL-2385).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import { StyleParser } from "../parser/style-parser.js";
import { getBuiltinStyleSheet } from "../builtins/default-style.js";
import { resolveStyles } from "../resolver/style-resolver.js";
import { extractView } from "../view/view-extract.js";
import type { NodeDiffMeta } from "../diff/view-diff.js";
import type { DisplayMode } from "./layout.js";
import { estimateTextWidth, ICON_LABEL_CHAR_WIDTH } from "./rendering-constants.js";
import { resetRegistryToBuiltins } from "./shapes.js";
import { loadAndRegisterIcon } from "./svg-icon-loader.js";
import { render } from "./svg-renderer.js";

const CARD_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100">
  <g class="krs-pictogram" transform="translate(6, 4)"><rect width="20" height="20"/></g>
  <text class="krs-label" x="30" y="19" text-anchor="start"/>
  <text class="krs-description" x="8" y="44" text-anchor="start"/>
</svg>`;

const SLOTTED = `service { shape: url("card-icon"); font-size: 13px; }`;
const NO_SLOTS = `service { shape: box; font-size: 13px; }`;
/** A CJK glyph is one em wide in every font. */
const CJK_EM = 13;
const LONG = "Old billing with a long name";

interface Case {
  label: string;
  style?: string;
  annotation?: string;
  description?: boolean;
  /** Draw the live viewer's ⓘ (with a description) and D buttons. */
  buttons?: boolean;
  mode?: DisplayMode;
  diff?: NodeDiffMeta;
}

function draw(c: Case): string {
  const krs = `system S { service Svc ${c.annotation ? `@${c.annotation}` : ""} {
    label "${c.label}"
    ${c.description ? 'description "Takes orders"' : ""}
  } }`;
  const { value } = Parser.parse(krs);
  const sheets = [getBuiltinStyleSheet(), StyleParser.parse(c.style ?? SLOTTED).value];
  return render(
    extractView(value.systems, []),
    resolveStyles(value.systems, sheets),
    new Set(["Svc"]),
    value.ownerIndex,
    c.mode ?? "icon",
    undefined,
    {
      nodeControls: c.buttons ?? false,
      ...(c.diff ? { nodeDiffMeta: new Map([["Svc", c.diff]]) } : {}),
    },
  );
}

interface Extent {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The title: the node's first `<text>`. */
function title(svg: string): Extent & { text: string } {
  const group = svg.slice(svg.indexOf('data-node-id="Svc"'));
  const [, attrs, text] = /<text([^>]*)>([^<]*)<\/text>/.exec(group)!;
  const num = (name: string): number => Number(new RegExp(` ${name}="([\\d.]+)`).exec(attrs)![1]);
  const width = estimateTextWidth(text, ICON_LABEL_CHAR_WIDTH, CJK_EM);
  const left = attrs.includes('text-anchor="middle"') ? num("x") - width / 2 : num("x");
  const half = num("font-size") / 2;
  return { text, left, right: left + width, top: num("y") - half, bottom: num("y") + half };
}

/** The chip's pill and every button circle drawn on the node. */
function laneResidents(svg: string): Extent[] {
  const found: Extent[] = [];
  const pill =
    /data-node-badge="Svc"[^>]*><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(
      svg,
    );
  if (pill) {
    const [x, y, w, h] = pill.slice(1).map(Number);
    found.push({ left: x, right: x + w, top: y, bottom: y + h });
  }
  for (const m of svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="8"/g)) {
    const [cx, cy] = [Number(m[1]), Number(m[2])];
    found.push({ left: cx - 8, right: cx + 8, top: cy - 8, bottom: cy + 8 });
  }
  return found;
}

function overlaps(a: Extent, b: Extent): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

describe("an icon card's title beside the corner lane", () => {
  beforeEach(() => {
    resetRegistryToBuiltins();
    loadAndRegisterIcon("card-icon", CARD_ICON, true);
  });

  for (const [name, style] of [
    ["an icon with text slots", SLOTTED],
    ["a shape without text slots", NO_SLOTS],
  ]) {
    it(`never runs under a chip or a button, at any label length: ${name}`, () => {
      for (const annotation of [undefined, "new", "deprecated", "experimental"]) {
        for (const buttons of [false, true]) {
          for (const description of [false, true]) {
            for (const ch of ["a", "名"]) {
              for (let length = 1; length <= 24; length++) {
                const svg = draw({
                  label: ch.repeat(length),
                  style,
                  annotation,
                  buttons,
                  description,
                });
                const residents = laneResidents(svg);
                const expected =
                  (annotation ? 1 : 0) + (buttons ? 1 : 0) + (buttons && description ? 1 : 0);
                expect(residents).toHaveLength(expected);
                const drawn = title(svg);
                const under = residents.filter((r) => overlaps(drawn, r));
                expect({ drawn, under }).toEqual({ drawn, under: [] });
              }
            }
          }
        }
      }
    });
  }

  it("keeps both the title and the chip's label whole when they fit", () => {
    const svg = draw({ label: "Pay", annotation: "deprecated" });
    expect(title(svg).text).toBe("Pay");
    expect(svg).toContain(">Deprecated</text>");
  });

  it("drops the chip's label before it cuts the title", () => {
    const svg = draw({ label: "Old billing", annotation: "deprecated" });
    expect(title(svg).text).toBe("Old billing");
    expect(svg).not.toContain(">Deprecated</text>");
    expect(svg).toContain(">⚠</text>");
  });

  it("cuts a title that does not fit beside the glyph either", () => {
    const svg = draw({ label: LONG, annotation: "deprecated" });
    expect(title(svg).text).toMatch(/^Old billing.*…$/);
    expect(title(svg).text.length).toBeLessThan(title(draw({ label: LONG })).text.length);
  });

  it("cuts the title when the chip has no glyph to fall back on", () => {
    const svg = draw({
      label: LONG,
      annotation: "deprecated",
      buttons: true,
      description: true,
      style: `${SLOTTED} @deprecated { badge-icon: ""; badge-label: "Retired soon"; }`,
    });
    expect(title(svg).text).toBe("…");
    for (const r of laneResidents(svg)) expect(overlaps(title(svg), r)).toBe(false);
  });

  it("clears the ghost chip of a removed annotation", () => {
    const svg = draw({
      label: LONG,
      diff: { state: "changed", changes: { annotations: { added: [], removed: ["new"] } } },
    });
    const [ghost] = laneResidents(svg);
    expect(ghost.right - ghost.left).toBe(26);
    expect(overlaps(title(svg), ghost)).toBe(false);
  });

  it("leaves the title of a card with an empty lane at the card's own width", () => {
    expect(title(draw({ label: LONG })).text).toBe("Old billing wi…");
  });

  it("leaves shape mode alone, where the card is measured from the title", () => {
    const svg = draw({ label: LONG, annotation: "deprecated", mode: "shape", style: NO_SLOTS });
    expect(title(svg).text).toBe(LONG);
    expect(svg).toContain(">Deprecated</text>");
  });

  it("does not cut a title that a custom icon places under the lane", () => {
    loadAndRegisterIcon("corner-icon", CARD_ICON.replace('x="30"', 'x="150"'), true);
    const svg = draw({
      label: "Pay",
      annotation: "new",
      style: `service { shape: url("corner-icon"); }`,
    });
    expect(title(svg).text).toBe("Pay");
    expect(svg).toContain(">NEW</text>");
  });
});
