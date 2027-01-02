import { describe, expect, it } from "vitest";
import { buildDrawio } from "../exporter/drawio/build-drawio-project.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { Parser } from "../parser/parser.js";
import { layout } from "../renderer/layout.js";
import type { LayoutOptions } from "../renderer/layout-types.js";
import { extractView } from "../view/view-extract.js";
import { compile, compileProject } from "./compile.js";
import { compileSystemDiff } from "./compile-diff.js";

/**
 * In the view of a service, a user and the service itself may each have the id of
 * a domain of the service (#4345). All three are held by one key space, and the
 * domain used to take the user's place, or the end of an edge to the service.
 */

/** `from | to` of each drawn edge. */
const edgeEnds = (svg: string): string[] =>
  [...svg.matchAll(/<g data-edge-from="([^"]*)" data-edge-to="([^"]*)"/g)]
    .map(([, from, to]) => `${from} | ${to}`)
    .sort();

const drawnCards = (svg: string): string[] =>
  [...svg.matchAll(/data-node-id="([^"]*)"[^>]*?data-node-kind="([^"]*)"/g)]
    .map(([, id, kind]) => `${kind} ${id}`)
    .sort();

function laidOut(src: string, path: string[], options: LayoutOptions = {}) {
  const { systems, ownerIndex } = Parser.parse(src).value;
  const result = layout(extractView(systems, path), { ownerIndex, ...options });
  const frame = result.containers.find((c) => !c.ghost && c.id === path[path.length - 1])!;
  return { ...result, frame };
}

describe("a user with the id of a domain of the service (#4345)", () => {
  const model = (domain: string, more = ""): string => `
system Shop {
  user Order { label "Order desk" description "Takes the orders" }
  Order -> Sales "asks"
  Sales -> Order "answers"
  service Sales ${more} {
    ${domain}
  }
}
`;
  const SRC = model('domain Order { label "Order domain" }');
  const viewPath = ["Shop", "Sales"];

  it("draws both cards, and the user's edges end on the user", () => {
    const { svg } = compile(SRC, { viewPath });
    expect(svg).toContain(">Order desk<");
    expect(svg).toContain(">Order domain<");
    expect(drawnCards(svg)).toEqual(["domain Order", "user Shop.Order"]);
    expect(edgeEnds(svg)).toEqual(["Sales | Shop.Order", "Shop.Order | Sales"]);
  });

  it("keeps the bare id when no card of the service has it", () => {
    const { svg } = compile(model("domain Pay {}"), { viewPath });
    expect(drawnCards(svg)).toEqual(["domain Pay", "user Order"]);
    expect(edgeEnds(svg)).toEqual(["Order | Sales", "Sales | Order"]);
  });

  it("styles the card and the edges by the rules that name the user", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/index.krs", `@import "a.krs.style"\n${SRC}`);
    await fs.writeFile(
      "/p/a.krs.style",
      `user { background-color: #111111; }
domain { background-color: #222222; }
edge[from=Order] { color: #333333; }`,
    );
    const { svg } = await compileProject("/p/index.krs", fs, { viewPath });
    const card = (id: string): string =>
      new RegExp(`data-node-id="${id}"[^]*?fill="([^"]*)"`).exec(svg)?.[1] ?? "";
    expect(card("Shop\\.Order")).toBe("#111111");
    expect(card("Order")).toBe("#222222");
    expect(svg).toMatch(/data-edge-from="Shop\.Order"[^]*?stroke="#333333"/);
  });

  it("gives the user's details under the id of its card", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/index.krs", SRC);
    const result = await compileProject("/p/index.krs", fs, {
      diagramType: "system",
      viewPath,
    });
    if (result.diagramType !== "system") throw new Error("expected the system view");
    expect(result.nodeMetadata.get("Shop.Order")).toMatchObject({
      kind: "user",
      description: "Takes the orders",
    });
  });

  it("gives the user's own details where a service of another system has its id", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      "/p/index.krs",
      `system Shop { user Order { label "Desk" } Order -> Sales
  service Sales { domain Pay {} Sales -> Web.Order } }
system Web { service Order { label "WebOrder" domain D {} } }`,
    );
    const result = await compileProject("/p/index.krs", fs, { diagramType: "system", viewPath });
    if (result.diagramType !== "system") throw new Error("expected the system view");
    expect(result.nodeMetadata.get("Order")).toMatchObject({
      kind: "user",
      label: "Desk",
      // The outline drills by the bare id, which never leads to a user.
      viewPath: ["Web", "Order"],
    });
  });

  it("gives a user no view to drill to", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/index.krs", model("domain Pay {}"));
    const result = await compileProject("/p/index.krs", fs, { diagramType: "system", viewPath });
    if (result.diagramType !== "system") throw new Error("expected the system view");
    expect(result.nodeMetadata.get("Order")?.kind).toBe("user");
    expect(result.nodeMetadata.get("Order")?.viewPath).toBeUndefined();
  });

  it("exports the user's own tags to draw.io", () => {
    const krs = Parser.parse(
      `system Shop { user Order [vip] {} Order -> Sales service Sales { domain Order [core] {} } }`,
    ).value;
    const page = /<diagram id="system_Shop_Sales"[^]*?<\/diagram>/.exec(
      buildDrawio(krs, { view: "system" }),
    )![0];
    const tags = [...page.matchAll(/data-karasu-id="([^"]*)"[^>]*data-karasu-tags="([^"]*)"/g)];
    expect(tags.map(([, id, tag]) => `${id} ${tag}`).sort()).toEqual([
      "Order core",
      "Shop.Order vip",
    ]);
  });

  it("does not pass an annotation the domain inherits on to the user", () => {
    const { nodes } = laidOut(model("domain Order {}", "@deprecated"), viewPath);
    expect(nodes.get("Order")!.annotations).toEqual(["deprecated"]);
    expect(nodes.get("Shop.Order")!.annotations).toEqual([]);
  });

  it("stays unchanged in a compare that adds the domain", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/before.krs", model("domain Pay {}"));
    await fs.writeFile("/p/after.krs", model("domain Pay {} domain Order {}"));
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/p/before.krs",
      afterEntryPath: "/p/after.krs",
      fs,
      viewPath,
    });
    const states = (what: string): string[] =>
      [...svg.matchAll(new RegExp(`${what}="([^"]*)"[^>]*?data-diff-state="([^"]*)"`, "g"))]
        .map(([, id, state]) => `${id} ${state}`)
        .sort();
    expect(states("data-node-id")).toEqual([
      "Order added",
      "Pay unchanged",
      "Shop.Order unchanged",
    ]);
    expect(states("data-edge-from")).toEqual(["Sales unchanged", "Shop.Order unchanged"]);
  });
});

describe("a compare that gives the user another key (#4345)", () => {
  it("keeps the colour a rule gives the user's edges, on both sides", async () => {
    const model = (label: string, domain: string): string => `@import "a.krs.style"
system Shop { user Order {} Order -> Sales "${label}" service Sales { domain Pay {} ${domain} } }`;
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/a.krs.style", "edge[from=Order] { color: #ff0000; }");
    await fs.writeFile("/p/before.krs", model("x", ""));
    await fs.writeFile("/p/after.krs", model("y", "domain Order {}"));
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/p/before.krs",
      afterEntryPath: "/p/after.krs",
      fs,
      viewPath: ["Shop", "Sales"],
    });
    const edges = svg.split('<g data-edge-from="').slice(1);
    expect(edges).toHaveLength(2);
    for (const edge of edges) expect(edge).toMatch(/^Shop\.Order"[^]*?stroke="#ff0000"/i);
  });
});

describe("a removed user in a compare (#4345)", () => {
  it("keeps the style and the facets it had", async () => {
    const model = (user: string): string => `@import "a.krs.style"
facet pii {}
system Shop { ${user} service Sales { domain Pay {} } service Mail { facets pii } }`;
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/a.krs.style", "user { background-color: #111111; }");
    await fs.writeFile("/p/before.krs", model("user Buyer { facets pii } Buyer -> Sales"));
    await fs.writeFile("/p/after.krs", model(""));
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/p/before.krs",
      afterEntryPath: "/p/after.krs",
      fs,
      viewPath: ["Shop", "Sales"],
      selectedFacets: ["pii"],
    });
    expect(svg).toMatch(
      /data-node-id="Buyer"[^>]*data-diff-state="removed" data-facet-member="pii"[^]*?fill="#111111"/,
    );
  });
});

describe("a domain with the id of its service (#4345)", () => {
  it("keeps a call to the service lit for a facet of the service", () => {
    const { svg } = compile(
      `facet pii {}
system Shop { service Order { facets pii domain Order {} domain Pay {} } }
system Web { service Front { Front -> Shop.Order } }`,
      { viewPath: ["Shop", "Order"], selectedFacets: ["pii"] },
    );
    expect(svg).toMatch(/opacity="0.28"/);
    expect(svg).not.toMatch(/<g opacity="0.28"><g data-edge-from="Web.Front"/);
  });

  it("does not keep it lit for a facet that only the domain has", () => {
    const svgWith = (domain: string) =>
      compile(
        `facet pii {}
system Shop { user Buyer {} Buyer -> Order
  service Order { domain ${domain} { facets pii } domain Pay {} Order -> Web.Front "asks" } }
system Web { service Front { Front -> Shop.Order "calls" } }`,
        { viewPath: ["Shop", "Order"], selectedFacets: ["pii"] },
      ).svg;
    const dimmed = (svg: string) => svg.match(/<g opacity="0.28"><g data-edge-from=/g)?.length;
    expect(dimmed(svgWith("Item"))).toBe(3);
    expect(dimmed(svgWith("Order"))).toBe(3);
  });

  it("reads the service's facets on a page without its system", () => {
    const { svg } = compile(
      `facet pii {}
service Order { facets pii domain Order {} domain Pay {} }
system Web { service Front { Front -> Order } }
user Buyer {}`,
      { viewPath: ["Order"], selectedFacets: ["pii"] },
    );
    expect(svg).not.toMatch(/<g opacity="0.28"><g data-edge-from=/);
  });

  it("says which end of an edge is on the frame, only where a card has the id", () => {
    const marks = (domain: string) =>
      [
        ...compile(
          `system Shop { user Buyer {} Buyer -> Order
  service Order { domain ${domain} { ${domain} -> Pay } domain Pay {} Order -> Web.Front } }
system Web { service Front { Front -> Shop.Order } }`,
          { viewPath: ["Shop", "Order"] },
        ).svg.matchAll(/data-edge-from="([^"]*)" data-edge-to="([^"]*)"([^>]*)/g),
      ]
        .map(([, from, to, rest]) => {
          const end = /data-edge-frame-end="([^"]*)"/.exec(rest)?.[1] ?? "none";
          return `${from} | ${to} | ${end}`;
        })
        .sort();
    expect(marks("Order")).toEqual([
      "Buyer | Order | to",
      "Order | Pay | none",
      // `Front` is on both sides, and its card on the right has a longer key (#4347).
      "Order | __unassigned__.Web.Front | from",
      "Web.Front | Order | to",
    ]);
    expect(marks("Item").filter((mark) => !mark.endsWith("none"))).toEqual([]);
  });

  const SRC = `
system Shop {
  user Buyer {}
  Buyer -> Order
  service Order {
    domain Order {}
    domain Pay {}
    Order -> Web.Front
  }
}
system Web {
  service Front { Front -> Shop.Order }
}
`;
  const viewPath = ["Shop", "Order"];
  const ownerIndex = new Map([
    ["Shop.Order.Order", "core"],
    ["Shop.Order.Pay", "core"],
  ]);

  it.each<[string, LayoutOptions]>([
    ["drawn as a card", {}],
    ["folded into its team", { groupBy: "team", collapsedGroups: new Set(["core"]) }],
  ])("ends the service's own edges on its frame, with the domain %s", (_, options) => {
    const { edges, frame, nodes } = laidOut(SRC, viewPath, { ownerIndex, ...options });
    expect(nodes.has("Order")).toBe(options.groupBy === undefined);
    const middle = frame.y + frame.height / 2;
    const ends = edges.filter((e) => e.ghost).map((e) => [e.from, e.to, e.fromPoint, e.toPoint]);
    const point = expect.objectContaining({ x: expect.any(Number) });
    // `Front` is on both sides, and its card on the right has a longer key (#4347).
    expect(ends).toHaveLength(3);
    expect(ends).toEqual(
      expect.arrayContaining([
        ["Order", "__unassigned__.Web.Front", { x: frame.x + frame.width, y: middle }, point],
        ["Web.Front", "Order", point, { x: frame.x, y: middle }],
        ["Buyer", "Order", point, expect.objectContaining({ x: frame.x })],
      ]),
    );
  });
});
