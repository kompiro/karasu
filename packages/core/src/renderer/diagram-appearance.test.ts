/**
 * What a reader sees of an edge or a card has to say the same thing wherever the
 * card stands: which end the arrow points at, whether the call is sync or async,
 * which kind a ghost is of (#4019, #4023, #4055, #3495).
 */
import { describe, it, expect } from "vitest";
import { buildAllViewsSvg, compile, renderEntityView } from "../index.js";
import type { DiagramTheme } from "./palette.js";

interface Line {
  from: string;
  to: string;
  tag: string;
  attr: (name: string) => string | undefined;
}

/** The visible stroke of every edge, with the ends the edge names. */
function linesOf(svg: string): Line[] {
  return [
    ...svg.matchAll(/<g data-edge-from="([^"]*)" data-edge-to="([^"]*)"[^>]*>([\s\S]*?)<\/g>/g),
  ].map(([, from, to, body]) => {
    const tag = /<(?:line|polyline|path) [^>]*marker-end[^>]*>/.exec(body)![0];
    return {
      from,
      to,
      tag,
      attr: (name) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1],
    };
  });
}

/** The bounding box of a card, from the first rect it draws. */
function cardOf(svg: string, id: string): { x: number; y: number; width: number; height: number } {
  const card = svg.slice(svg.indexOf(`data-node-id="${id}"`));
  const n = (name: string) => Number(new RegExp(`<rect[^>]* ${name}="([^"]+)"`).exec(card)![1]);
  return { x: n("x"), y: n("y"), width: n("width"), height: n("height") };
}

/** The colour a card is filled with. */
function fillOf(svg: string, id: string): string {
  const at = svg.indexOf(`data-node-id="${id}"`);
  expect(at, `no card ${id}`).toBeGreaterThan(-1);
  return /fill="(#[^"]+)"/.exec(svg.slice(at))![1];
}

const SHOP = `system Shop { service Checkout {} }`;
const PORTAL = `system Portal { service Web { -> Shop.Checkout "pays" } }`;

describe("a cross-system edge ends on the side that faces its source (#4019)", () => {
  it.each([
    ["declared after", `${PORTAL}\n${SHOP}`, "right"],
    ["declared before", `${SHOP}\n${PORTAL}`, "left"],
  ])("target system %s the source system", (_name, krs, targetSide) => {
    const { svg } = compile(krs);
    const [line] = linesOf(svg);
    const [web, checkout] = [cardOf(svg, "Web"), cardOf(svg, "Checkout")];
    const [left, right] = targetSide === "right" ? [web, checkout] : [checkout, web];
    const [x1, x2] = [Number(line.attr("x1")), Number(line.attr("x2"))];
    expect(left.x + left.width).toBeLessThan(right.x);
    expect([Math.min(x1, x2), Math.max(x1, x2)]).toEqual([left.x + left.width, right.x]);
    expect(x1 < x2).toBe(targetSide === "right");
  });

  it.each([
    [
      "below",
      "service Api { -> Shop.Web.Catalog }\n service Web { domain Catalog {} }\n Api -> Web",
    ],
    [
      "above",
      "service Web { domain Catalog {} }\n service Api { -> Shop.Web.Catalog }\n Web -> Api",
    ],
  ])("a path into a card %s in the same system leaves by the facing sides", (where, body) => {
    const { svg } = compile(`system Shop { ${body} }\nsystem Other { service X {} }`);
    const line = linesOf(svg).find((l) => l.to === "Shop.Web.Catalog")!;
    const [api, web] = [cardOf(svg, "Api"), cardOf(svg, "Web")];
    const [y1, y2] = [Number(line.attr("y1")), Number(line.attr("y2"))];
    const below = where === "below";
    expect(web.y > api.y).toBe(below);
    expect([y1, y2]).toEqual(below ? [api.y + api.height, web.y] : [api.y, web.y + web.height]);
  });
});

describe("a ghost card takes the colours of the node it shows (#4023)", () => {
  const MODEL = `system Portal {
  service Web {
    domain Cart {}
    -> Shop.Checkout "orders"
    -> Shop.Checkout.Payment "pays"
  }
}
system Shop {
  service Checkout { domain Payment { entity Receipt { Receipt -> Billing.Invoice } } domain Billing { entity Invoice {} } }
  service Desk { domain Help {} -> Portal.Web "opens" }
}`;
  const THEMES: DiagramTheme[] = ["dark", "light"];

  it.each(THEMES)("a ghost system's cards, %s theme", (theme) => {
    const page = (viewPath: string[]) => compile(MODEL, { viewPath, theme }).svg;
    const web = page(["Portal", "Web"]);
    const root = page([]);
    expect(fillOf(web, "Shop.Checkout")).toBe(fillOf(root, "Checkout"));
    // The caller frame on the left of the page is the same kind of frame.
    expect(fillOf(web, "Shop.Desk")).toBe(fillOf(root, "Desk"));
    const checkout = page(["Shop", "Checkout"]);
    expect(fillOf(web, "Shop.Checkout.Payment")).toBe(fillOf(checkout, "Payment"));
  });

  it.each(THEMES)("a ghost entity, %s theme", (theme) => {
    const page = (domain: string) =>
      renderEntityView(MODEL, ["Shop", "Checkout", domain], undefined, undefined, undefined, theme)
        .svg;
    expect(fillOf(page("Payment"), "Billing.Invoice")).toBe(fillOf(page("Billing"), "Invoice"));
  });

  it("a rule of the author's sheet reaches the ghost, in the all-views file too", () => {
    const styleSource = `#Payment { background-color: #123456; }`;
    const { svg } = compile(MODEL, { viewPath: ["Portal", "Web"], styleSource });
    expect(fillOf(svg, "Shop.Checkout.Payment")).toBe("#123456");
    expect(fillOf(buildAllViewsSvg(MODEL, styleSource).svg!, "Shop.Checkout.Payment")).toBe(
      "#123456",
    );
  });
});

describe("a ghost edge keeps its arrow (#4055)", () => {
  const dashes = (svg: string) => linesOf(svg).map((l) => l.attr("stroke-dasharray") !== undefined);

  it.each([
    ["->", "-->", [false, true]],
    ["-->", "->", [true, false]],
  ])("two edges to one ghost domain: %s then %s", (first, second, expected) => {
    const { svg } = compile(
      `system Shop {
  service Api { domain Orders { Orders ${first} Catalog "a"
      Orders ${second} Catalog "b" } }
  service Web { domain Catalog {} }
}`,
      { viewPath: ["Shop", "Api"] },
    );
    expect(dashes(svg)).toEqual(expected);
  });

  it("two edges to one card of a ghost system, seen from either end", () => {
    const krs = `system Portal { service Web { domain Cart {}
    -> Shop.Checkout "asks"
    --> Shop.Checkout "notifies" } }
system Shop { service Checkout { domain Payment {} } }`;
    const seen = [
      ["Portal", "Web"],
      ["Shop", "Checkout"],
    ].map((viewPath) => dashes(compile(krs, { viewPath }).svg));
    expect(seen).toEqual([
      [false, true],
      [false, true],
    ]);
  });

  it("the author's rule for an edge reaches it on the page of the service it calls", () => {
    const krs = `system Portal { service Web { -> Shop.Checkout "asks" } }
system Shop { service Checkout { domain Payment {} } service Web { -> Checkout } }`;
    const styleSource = `edge[from=Web][to=Shop.Checkout] { color: #123456; }`;
    const ghostColour = (svg: string) =>
      linesOf(svg).flatMap((l) => (l.from === "Portal.Web" ? l.attr("stroke") : []));
    const page = compile(krs, { viewPath: ["Shop", "Checkout"], styleSource }).svg;
    expect(ghostColour(page)).toEqual(["#123456"]);
    expect(ghostColour(buildAllViewsSvg(krs, styleSource).svg!)).toEqual(["#123456"]);
  });

  it.each([
    ["Buyer -> Mail", "right"],
    ["Mail -> Buyer", "left"],
  ])("%s points at its target beside the service's frame", (edge, direction) => {
    const { svg } = compile(`system S { user Buyer {}\n service Mail { domain D {} }\n ${edge} }`, {
      viewPath: ["S", "Mail"],
    });
    const [line] = linesOf(svg);
    // The user stands on the left of the frame.
    expect(Number(line.attr("x1")) < Number(line.attr("x2"))).toBe(direction === "right");
  });
});

describe("an arrowhead keeps its size when its line is widened (#3495)", () => {
  const markersOf = (svg: string) =>
    new Map(
      [...svg.matchAll(/<marker id="([^"]+)"[^>]*>/g)].map(([tag, id]) => [
        id,
        Object.fromEntries([...tag.matchAll(/ (marker\w+)="([^"]+)"/g)].map((m) => [m[1], m[2]])),
      ]),
    );

  it("is sized in user units, 8 times the line's own width", () => {
    const { svg } = compile(
      `system S { service A {} service B {} service C {} A -> B "x"\n B -> C "y" }`,
      { styleSource: `edge[to=B] { stroke-width: 4px; }` },
    );
    const markers = markersOf(svg);
    const sizes = linesOf(svg).map((l) => {
      const marker = markers.get(/url\(#([^)]+)\)/.exec(l.attr("marker-end")!)![1])!;
      expect(marker.markerUnits).toBe("userSpaceOnUse");
      expect(marker.markerWidth).toBe(marker.markerHeight);
      return [Number(l.attr("stroke-width")), Number(marker.markerWidth)];
    });
    expect(sizes).toEqual([
      [4, 32],
      [1.5, 12],
    ]);
  });
});
