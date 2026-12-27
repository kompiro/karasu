/**
 * What a reader sees of an edge or a card has to say the same thing wherever the
 * card stands: which end the arrow points at, whether the call is sync or async,
 * which kind a ghost is of (#4019, #4023, #4055, #3495).
 */
import { afterAll, beforeAll, describe, it, expect } from "vitest";
import { buildAllViewsSvg, compile, renderEntityView } from "../index.js";
import { compileSystemDiff } from "../compile/compile-diff.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { registerShape } from "../shapes/shape-registry.js";
import { resetRegistryToBuiltins } from "./shapes.js";
import type { CategoryId } from "./category-collapse.js";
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
});

describe("two edges of one pair never share a line on a root of several systems (#4019)", () => {
  const spans = (body: string) =>
    linesOf(compile(`system Shop { ${body} }\nsystem Other { service X {} }`).svg);
  const places = (lines: Line[]) =>
    lines.map(
      (l) => l.attr("d") ?? l.attr("points") ?? ["x1", "y1", "x2", "y2"].map(l.attr).join(),
    );

  it.each([
    [
      "a path and an ordinary edge",
      `service Api { -> Shop.Web.Catalog "reads" }
       service Web { domain Catalog {} }
       Api --> Web "calls"`,
      2,
    ],
    [
      "and one that comes back",
      `service Api { domain A {} -> Shop.Web.Catalog "reads" }
       service Web { domain Catalog {} --> Shop.Api.A "tells" }
       Api --> Web "calls"`,
      3,
    ],
    [
      "a path past a card in between",
      `service Api { -> Shop.Web.Catalog } service Mid {}
       service Web { domain Catalog {} }
       Api -> Mid
       Mid -> Web`,
      3,
    ],
  ])("%s", (_name, body, count) => {
    const lines = spans(body);
    expect(lines).toHaveLength(count);
    expect(new Set(places(lines)).size).toBe(count);
  });

  describe("in compare mode", () => {
    const svgOf = async (
      before: string,
      after: string,
      options: { collapsedCategories?: ReadonlySet<CategoryId> } = {},
    ) => {
      const fs = new InMemoryFileSystemProvider();
      await fs.writeFile("/before.krs", before);
      await fs.writeFile("/after.krs", after);
      const { svg } = await compileSystemDiff({
        beforeEntryPath: "/before.krs",
        afterEntryPath: "/after.krs",
        fs,
        ...options,
      });
      return svg;
    };
    const states = (svg: string) =>
      [...svg.matchAll(/<g data-edge-from="Api"[^>]*data-diff-state="(\w+)"/g)].map((m) => m[1]);
    const shop = (body: string) => `system Shop { ${body} }`;
    const other = "system Other { service X {} }";
    const api = (path: string) => `service Api { ${path} }`;
    const web = "service Web { domain Catalog {} }";
    const path = "-> Shop.Web.Catalog";
    /** Both ends of every line of a vertical pair, as [width, whether it goes down]. */
    const directions = (svg: string) =>
      linesOf(svg).map((l) => [
        Number(l.attr("x2")) - Number(l.attr("x1")),
        Number(l.attr("y2")) > Number(l.attr("y1")),
      ]);

    it("shows the path edge's own state, not its neighbour's", async () => {
      const [without, withPath] = ["", path].map(
        (p) => `${shop(`${api(p)} ${web} Api -> Web`)}\n${other}`,
      );
      expect(states(await svgOf(without, withPath))).toEqual(["unchanged", "added"]);
      const removed = await svgOf(withPath, without);
      expect(states(removed)).toEqual(["unchanged", "removed"]);
      expect(new Set(places(linesOf(removed))).size).toBe(2);
    });

    it.each([
      ["target", api(""), "first"],
      ["source", web, "first"],
      ["target", api(""), "second"],
      ["source", web, "second"],
    ])("places the edges of a removed %s in the frame (%s, the %s system)", async (...row) => {
      const [, left, position] = row;
      const file = (body: string) =>
        (position === "first" ? [shop(body), other] : [other, shop(body)]).join("\n");
      const svg = await svgOf(file(`${api(path)} ${web} Api -> Web`), file(left));
      expect(states(svg)).toEqual(["removed", "removed"]);
      expect(directions(svg)).toEqual([
        [0, true],
        [0, true],
      ]);
      expect(new Set(places(linesOf(svg))).size).toBe(2);
    });

    it("gives the state of a path edge to the stub its card is folded into", async () => {
      const file = (p: string) =>
        `${shop(`${api(p)} service Web [external] { domain Catalog {} }`)}\n${other}`;
      const collapsedCategories = new Set<CategoryId>(["external"]);
      expect(states(await svgOf(file(""), file(path), { collapsedCategories }))).toEqual(["added"]);
      expect(states(await svgOf(file(path), file(""), { collapsedCategories }))).toEqual([
        "removed",
      ]);
    });
  });

  it("keeps the kinds and the facets of edges folded into another system's stub", () => {
    const { svg } = compile(
      `facet Pii {}
system Portal { service Web {
  -> Shop.Pay "a"
  -> Shop.Pay "b" { facets Pii }
  --> Shop.Pay "c" { facets Pii } } }
system Shop { service Pay [external] {} }`,
      { collapsedCategories: new Set<CategoryId>(["external"]), selectedFacets: ["Pii"] },
    );
    const folded = [...svg.matchAll(/<g data-edge-from="Web"[^>]*>/g)].map(([tag]) => [
      /data-edge-kind="(\w+)"/.exec(tag)?.[1],
      tag.includes('data-facet-member="Pii"'),
    ]);
    expect(folded).toEqual([
      ["sync", true],
      ["async", true],
    ]);
  });

  it("places the two as the same system alone does", () => {
    const body = `service Api { -> Shop.Web.Catalog "reads" }
      service Web { domain Catalog {} }
      Api --> Web "calls"`;
    const shape = (lines: Line[]) =>
      lines.map((l) => {
        const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((name) => Number(l.attr(name)));
        const gap = x1 - Number(lines[0].attr("x1"));
        return [Math.round(gap), x2 - x1, y2 - y1, l.attr("stroke-dasharray")];
      });
    expect(shape(spans(body))).toEqual(shape(linesOf(compile(`system Shop { ${body} }`).svg)));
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

  it("two edges into another system, on the root and on the page of either end", () => {
    const krs = `system Portal { service Web { domain Cart {}
    -> Shop.Checkout "asks"
    --> Shop.Checkout "notifies" } }
system Shop { service Checkout { domain Payment {} } }`;
    const seen = [[], ["Portal", "Web"], ["Shop", "Checkout"]].map((viewPath) =>
      dashes(compile(krs, { viewPath }).svg),
    );
    expect(seen).toEqual([
      [false, true],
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

  it("the same rule reaches a ghost domain and a ghost entity whose key is qualified", () => {
    const styleSource = `edge[from=Orders] { color: #123456; } edge[from=Receipt] { color: #654321; }`;
    const krs = `system S {
  service Api { domain Orders { -> Catalog  entity Receipt { Receipt -> Catalog.Item } } }
  service Web { domain Orders {}  domain Catalog { entity Item {} } }
}`;
    const colours = (svg: string) => linesOf(svg).map((l) => l.attr("stroke"));
    expect(colours(compile(krs, { viewPath: ["S", "Web"], styleSource }).svg)).toEqual(["#123456"]);
    for (const page of [
      ["S", "Api", "Orders"],
      ["S", "Web", "Catalog"],
    ]) {
      expect(colours(renderEntityView(krs, page, styleSource).svg)).toEqual(["#654321"]);
    }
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

describe("an arrow into another system touches the shape it points at (#4023)", () => {
  // No builtin shape is hollow on its left, so one is registered here: its
  // outline is 15 right of the box's corner.
  const whole = { spans: [{ from: 0, to: 1 }], depth: 0 };
  beforeAll(() =>
    registerShape(
      "hollow-left",
      (c) => `<path d="M${c.x} ${c.y} h1"/>`,
      undefined,
      () => ({
        top: whole,
        right: whole,
        bottom: whole,
        left: { ...whole, depth: 15 },
      }),
    ),
  );
  afterAll(resetRegistryToBuiltins);
  const styleSource = `queue { shape: url("hollow-left"); }`;
  const KRS = `system Portal { service Web { domain D {} -> Shop.Q } }
system Shop { queue Q {} }`;
  const PAGES: [name: string, viewPath: string[], id: string][] = [
    ["the root", [], "Q"],
    ["the caller's page", ["Portal", "Web"], "Shop.Q"],
  ];
  it.each(PAGES)("on %s", (_name, viewPath, id) => {
    const { svg } = compile(KRS, { viewPath, styleSource });
    const card = svg.slice(svg.indexOf(`data-node-id="${id}"`));
    const corner = Number(/<path d="M([\d.]+) /.exec(card)![1]);
    expect(Number(linesOf(svg)[0].attr("x2"))).toBe(corner + 15);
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
