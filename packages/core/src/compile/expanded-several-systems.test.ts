import { describe, expect, it } from "vitest";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { compile } from "./compile.js";
import { compileSystemDiff } from "./compile-diff.js";

/**
 * Every system frame of the root expands its own services in place (#4096). Only the
 * canvas of a lone system drew the frame of one, its lines and its ⊖ button, while the
 * app keeps the expanded services as the text is edited: a second system took the
 * service, every line of the view and the way back.
 */

const SHOP = `system Shop {
  user U {}
  service Order {
    domain Cart { Cart -> Item "asks" }
  }
  service Stock {
    domain Item {}
  }
  U -> Order "buys"
}`;
const EXPANDED: ReadonlySet<string> = new Set(["Order", "Stock"]);

const draw = (source: string, expandedContainers: ReadonlySet<string> = EXPANDED) => {
  const result = compile(source, {
    diagramType: "system",
    interactive: true,
    nodeControls: true,
    expandedContainers,
  });
  if (result.diagramType !== "system") throw new Error("not a system diagram");
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return result;
};

const compare = async (
  before: string,
  after: string,
  expandedContainers: ReadonlySet<string> = EXPANDED,
  groupBy?: "team",
): Promise<string> => {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/before.krs", before);
  await fs.writeFile("/after.krs", after);
  const result = await compileSystemDiff({
    beforeEntryPath: "/before.krs",
    afterEntryPath: "/after.krs",
    fs,
    viewPath: [],
    interactive: true,
    nodeControls: true,
    expandedContainers,
    groupBy,
  });
  return result.svg;
};

const all = (svg: string, pattern: RegExp): string[] =>
  [...svg.matchAll(pattern)].map((m) => m[1]).sort();
const cardsOf = (svg: string) => all(svg, / data-node-path="([^"]*)"/g);
const buttonsOf = (svg: string) => all(svg, /aria-label="((?:Expand|Collapse) [^"]*)"/g);
const linesOf = (svg: string) => all(svg, /data-edge-label="([^"]*)"/g);

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The boxes of the frames of `id`, a system or an expanded service, left to right. */
const framesOf = (svg: string, id: string): Box[] =>
  [
    ...svg.matchAll(
      new RegExp(
        `data-container-id="${id}"[^>]*>(?:(?!<g ).)*?<rect x="([\\d.-]+)" y="([\\d.-]+)" width="([\\d.]+)" height="([\\d.]+)"`,
        "gs",
      ),
    ),
  ]
    .map(([, x, y, width, height]) => ({ x: +x, y: +y, width: +width, height: +height }))
    .sort((a, b) => a.x - b.x);

/** The first and the last point of the line labelled `label`. */
const endsOf = (svg: string, label: string): number[][] => {
  const [, line] = svg.match(
    new RegExp(`data-edge-label="${label}"[^>]*><(?:line|polyline) ([^>]*)`),
  )!;
  const points = (line.match(/points="([^"]*)"/)?.[1] ?? line.match(/x1=.*?y2="[^"]*"/)![0])
    .match(/(?<=[ ,"]|^)-?[\d.]+/g)!
    .map(Number);
  return [points.slice(0, 2), points.slice(-2)];
};

const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

describe("a service expanded in place, on a canvas of several systems (#4096)", () => {
  it.each([
    ["a second system", `${SHOP}\nsystem Admin { service Console {} }`],
    ["a system before it", `system Admin { service Console {} }\n${SHOP}`],
    ["a top-level service", `${SHOP}\nservice Console {}`],
  ])("keeps its frame, its lines and its ⊖ beside %s", (_, source) => {
    const alone = draw(SHOP).svg;
    const { svg, nodeMetadataByPath } = draw(source);
    for (const id of ["Order", "Stock"]) {
      const [frame, ...rest] = framesOf(svg, `__group_${id}__`);
      expect(rest).toEqual([]);
      expect(inside(frame, framesOf(svg, "Shop")[0])).toBe(true);
    }
    expect(cardsOf(svg)).toEqual(expect.arrayContaining(cardsOf(alone)));
    expect(cardsOf(svg)).not.toContain("Shop.Order");
    expect(linesOf(svg)).toEqual(linesOf(alone));
    expect(linesOf(svg)).toEqual(["asks", "buys"]);
    expect(buttonsOf(svg)).toEqual(["Collapse Order", "Collapse Stock"]);
    for (const path of cardsOf(svg)) expect(nodeMetadataByPath.has(path)).toBe(true);
  });

  it("opens in each system that has a service of the id, each by itself", () => {
    const { svg, nodeMetadataByPath } = draw(
      `${SHOP}
system Admin {
  user Boss {}
  service Order { domain Cart { label "Admin's cart" } }
  Boss -> Order "checks"
}`,
    );
    const frames = framesOf(svg, "__group_Order__");
    expect(frames).toHaveLength(2);
    expect(inside(frames[0], framesOf(svg, "Shop")[0])).toBe(true);
    expect(inside(frames[1], framesOf(svg, "Admin")[0])).toBe(true);
    expect(cardsOf(svg)).toEqual(
      expect.arrayContaining(["Shop.Order.Cart", "Admin.Order.Cart", "Shop.Stock.Item"]),
    );
    expect(linesOf(svg)).toEqual(["asks", "buys", "checks"]);
    expect(nodeMetadataByPath.get("Admin.Order.Cart")?.label).toBe("Admin's cart");
    expect(nodeMetadataByPath.get("Shop.Order.Cart")?.label).toBe("Cart");
  });

  it("can be opened from its card in any system, and closed again", () => {
    const source = `${SHOP}\nsystem Admin { service Console { domain Log {} } }`;
    expect(buttonsOf(draw(source, new Set()).svg)).toEqual([
      "Expand Console",
      "Expand Order",
      "Expand Stock",
    ]);
    const { svg } = draw(source, new Set(["Console"]));
    expect(cardsOf(svg)).toEqual(["Admin.Console.Log", "Shop.Order", "Shop.Stock", "Shop.U"]);
    expect(buttonsOf(svg)).toEqual(["Collapse Console", "Expand Order", "Expand Stock"]);
  });

  it("is where a line from another system ends, and where its own line to one starts", () => {
    const { svg } =
      draw(`${SHOP.replace("}\n  service Stock", 'Order -> Admin.Console "logs"\n  }\n  service Stock')}
system Admin {
  service Console {
    Console -> Shop.Order "reads"
    Console -> Shop.Order.Cart "looks into"
  }
}`);
    expect(linesOf(svg)).toEqual(["asks", "buys", "logs", "looks into", "reads"]);
    const [frame] = framesOf(svg, "__group_Order__");
    // On the side of the frame that faces the other system.
    const [side, middle] = [frame.x + frame.width, frame.y + frame.height / 2];
    expect(endsOf(svg, "logs")[0]).toEqual([side, middle]);
    expect(endsOf(svg, "reads")[1]).toEqual([side, middle]);
    expect(endsOf(svg, "looks into")[1]).toEqual([side, middle]);
  });

  it("has a line to its own domain as a loop on its frame, as its card has", () => {
    const own = SHOP.replace(
      "domain Cart {",
      'Order -> Shop.Order.Cart "opens"\n    domain Cart {',
    );
    const { svg } = draw(`${own}\nsystem Admin { service Console {} }`);
    const [frame] = framesOf(svg, "__group_Order__");
    const [from, to] = endsOf(svg, "opens");
    for (const [x, y] of [from, to]) {
      const onSide = x === frame.x || x === frame.x + frame.width;
      const onTop = y === frame.y || y === frame.y + frame.height;
      expect(onSide || onTop).toBe(true);
    }
  });

  it.each([
    ["a service without a domain", "service Order {}", ["Order"]],
    ["a domain of another service", "service Sales { domain Order {} }", ["Order", "Sales"]],
  ])("leaves its lines to its frame beside %s of its id", (_, content, expanded) => {
    const { svg } = draw(`${SHOP}\nsystem Admin { ${content} }`, new Set(expanded));
    // The line names the frame by the bare id, so the card of that id has a key.
    expect(svg).toMatch(/<g data-edge-from="U" data-edge-to="Order"(?![^>]*data-edge-to-key)/);
    const card = svg.match(/<g data-node-id="Order"[^>]*>/g)!;
    expect(card).toHaveLength(1);
    expect(card[0]).toMatch(/data-node-key="Admin(\.Sales)?\/Order"/);
  });

  const GROUPED = `${SHOP}
system Admin {
  user Boss {}
  service Sales { domain Lead {} }
  Boss -> Sales "checks"
}
organization O { team T { owns Order owns Sales } }`;

  const expectClosed = (svg: string) => {
    expect(cardsOf(svg)).toEqual([
      "Admin.Boss",
      "Admin.Sales",
      "Shop.Order",
      "Shop.Stock",
      "Shop.U",
    ]);
    expect(linesOf(svg)).toEqual(expect.arrayContaining(["buys", "checks"]));
    expect(svg).not.toContain("data-expanded");
  };
  const expandedContainers = new Set([...EXPANDED, "Sales"]);

  it.each(["team", "boundary"] as const)("stays a card under Group by %s", (groupBy) => {
    const result = compile(GROUPED, { diagramType: "system", groupBy, expandedContainers });
    if (result.diagramType !== "system") throw new Error("not a system diagram");
    expectClosed(result.svg);
  });

  it("stays a card under Group by in a compare", async () => {
    expectClosed(await compare(GROUPED, GROUPED, expandedContainers, "team"));
  });
});

describe("a service expanded in place, in a compare of several systems (#4096)", () => {
  /** The state of each card, by its path. */
  const statesOf = (svg: string): Record<string, string> =>
    Object.fromEntries(
      [...svg.matchAll(/<g data-node-id="[^>]*>/g)].map(([tag]) => [
        tag.match(/data-node-path="([^"]*)"/)?.[1],
        tag.match(/data-diff-state="([^"]*)"/)?.[1],
      ]),
    );
  const ADMIN = "system Admin { service Order { domain Cart {} domain Log {} } }";

  it.each([
    ["a second system is added", SHOP, `${SHOP}\n${ADMIN}`, "unchanged", "added"],
    ["a second system is removed", `${SHOP}\n${ADMIN}`, SHOP, "unchanged", "removed"],
    ["the first system is removed", `${ADMIN}\n${SHOP}`, SHOP, "unchanged", "removed"],
    ["a model of two systems is removed", `${SHOP}\n${ADMIN}`, "", "removed", "removed"],
  ])("draws both frames where %s", async (_, before, after, shop, admin) => {
    const svg = await compare(before, after);
    expect(statesOf(svg)).toMatchObject({
      "Shop.Order.Cart": shop,
      "Shop.Stock.Item": shop,
      "Admin.Order.Cart": admin,
      "Admin.Order.Log": admin,
    });
    expect(framesOf(svg, "__group_Order__")).toHaveLength(2);
    expect(linesOf(svg)).toEqual(["asks", "buys"]);
    expect(cardsOf(svg)).not.toContain("Shop.Order");
    expect(cardsOf(svg)).not.toContain("Admin.Order");
  });

  it("draws a renamed system as two, each with its services open", async () => {
    const svg = await compare(SHOP, SHOP.replace("system Shop", "system Store"));
    expect(statesOf(svg)).toMatchObject({
      "Shop.Order.Cart": "removed",
      "Store.Order.Cart": "added",
    });
    expect(linesOf(svg)).toEqual(["asks", "asks", "buys", "buys"]);
  });

  it.each([
    ["first", true],
    ["last", false],
  ])(
    "keeps a removed line from a system whose service shares its id with a domain, %s",
    async (_, first) => {
      const source = (line: string) => {
        const systems = [
          `system Admin { service Console { ${line} } }`,
          "system Shop { service Order { domain Console {} } }",
        ];
        return (first ? systems : systems.reverse()).join("\n");
      };
      const svg = await compare(source('Console -> Shop.Order "reads"'), source(""));
      expect(linesOf(svg)).toEqual(["reads"]);
    },
  );

  it("holds a removed domain, and a service that lost its last one, in a later frame", async () => {
    const source = (services: string) => `${SHOP}\nsystem Admin { ${services} }`;
    const svg = await compare(
      source("service Order { domain Cart {} domain Log {} } service Stock { domain Shelf {} }"),
      source("service Order { domain Cart {} } service Stock {}"),
    );
    expect(statesOf(svg)).toMatchObject({
      "Admin.Order.Cart": "unchanged",
      "Admin.Order.Log": "removed",
      "Admin.Stock.Shelf": "removed",
    });
    expect(cardsOf(svg)).not.toContain("Admin.Stock");
    const admin = framesOf(svg, "Admin")[0];
    expect(inside(framesOf(svg, "__group_Order__")[1], admin)).toBe(true);
    expect(inside(framesOf(svg, "__group_Stock__")[1], admin)).toBe(true);
  });
});
