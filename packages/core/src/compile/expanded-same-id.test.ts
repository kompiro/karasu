import { describe, expect, it } from "vitest";
import { diffSystemViewSlices } from "../diff/view-diff.js";
import { Parser } from "../parser/parser.js";
import { nodePathRefId } from "../parser/node-path.js";
import { layout } from "../renderer/layout.js";
import type { LayoutResult } from "../renderer/layout-types.js";
import { extractComparedViews } from "../view/compare-slices.js";
import { extractView } from "../view/view-extract.js";
import { compile, type CompileOptions } from "./compile.js";

/**
 * A service expanded in place brings its domains onto the system view. One of them
 * may have the id of the service, of a user, of a service beside it, or of a domain
 * of another expanded service. The canvas knew cards by id, so an edge to the
 * service ended on the domain, and of two cards with one id only one was drawn
 * (#4383).
 */

/** `domain` is the id under test; `Free` is the id nothing else has. */
const MODEL = (domain: string) => `
system Shop {
  user Buyer {}
  service Pay { domain Bill { Bill -> Shop.Order.${domain} "settles" } }
  service Order {
    domain Other {}
    domain ${domain} { ${domain} -> Other "inside" }
  }
  Buyer -> Order "buys"
  Buyer -> Pay "pays"
}`;

const EXPANDED = new Set(["Order"]);

function placed(source: string, expanded: ReadonlySet<string> = EXPANDED): LayoutResult {
  return layout(extractView(Parser.parse(source).value.systems, [], [], [], expanded), {});
}

/** The cards and the ends of the edges, by path, with the domain under test as `<domain>`. */
function drawing(result: LayoutResult, domain: string) {
  const blind = (path: string) =>
    path === `Shop.Order.${domain}` ? "<domain>" : path.replace(/^Shop\./, "");
  return {
    cards: [...result.nodes.values()]
      .map((n) => [blind(nodePathRefId(n.path!)), n.kind, n.x, n.y])
      .sort(),
    edges: result.edges
      .map((e) => [e.label, e.fromPoint, e.waypoints ?? [], e.toPoint])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  };
}

function svgOf(source: string, options: Partial<CompileOptions> = {}): string {
  const result = compile(source, {
    diagramType: "system",
    expandedContainers: EXPANDED,
    ...options,
  });
  if (result.diagramType !== "system") throw new Error("not a system diagram");
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return result.svg;
}

const groupOf = (svg: string, attribute: string): string =>
  svg.match(new RegExp(`<g [^>]*${attribute}[^>]*>`))?.[0] ?? "";

describe("a domain of a service expanded in place, with an id that is taken (#4383)", () => {
  it.each([
    ["its own service", "Order"],
    ["a user", "Buyer"],
    ["the service beside it", "Pay"],
  ])("is drawn like any other domain when it has the id of %s", (_, domain) => {
    const free = drawing(placed(MODEL("Free")), "Free");
    expect(free.cards).toHaveLength(4);
    expect(free.edges).toHaveLength(4);
    expect(drawing(placed(MODEL(domain)), domain)).toEqual(free);
  });

  it("ends the service's edges on its frame", () => {
    const result = placed(MODEL("Order"));
    const frame = result.containers.find((c) => c.expanded)!;
    const buys = result.edges.find((e) => e.label === "buys")!;
    expect(buys.toPoint.y).toBe(frame.y);
  });

  it("draws both domains of one id when two services are expanded", () => {
    const source = (second: string) => `
system Shop {
  service A { domain Common { Common -> Shop.B.${second} "across" } domain A1 { A1 -> Common "in A" } }
  service B { domain ${second} {} domain B1 { B1 -> ${second} "in B" } }
}`;
    const both = new Set(["A", "B"]);
    const paths = [...placed(source("Common"), both).nodes.values()].map((n) =>
      nodePathRefId(n.path!),
    );
    expect(paths.sort()).toEqual(["Shop.A.A1", "Shop.A.Common", "Shop.B.B1", "Shop.B.Common"]);
    const ends = (second: string) => drawing(placed(source(second), both), second).edges;
    expect(ends("Common")).toEqual(ends("Free"));
  });

  it("gives each card the annotation of its own service", () => {
    const result = placed(
      `system Shop {
  service Old @deprecated { domain Contract {} }
  service New @migration_target { domain Contract {} }
}`,
      new Set(["Old", "New"]),
    );
    const annotations = Object.fromEntries(
      [...result.nodes.values()].map((n) => [nodePathRefId(n.path!), n.annotations]),
    );
    expect(annotations).toEqual({
      "Shop.Old.Contract": ["deprecated"],
      "Shop.New.Contract": ["migration_target"],
    });
  });

  it("gives the annotation of a service to its own domain only, not to a card of the same id", () => {
    const annotationsOf = (source: string, expanded: string[]) =>
      Object.fromEntries(
        [...placed(source, new Set(expanded)).nodes.values()].map((n) => [
          nodePathRefId(n.path!),
          n.annotations,
        ]),
      );
    const shop = (own: string) =>
      `system Shop { user Contract {} service Old @deprecated { domain Contract ${own} {} } }`;
    const admin = "system Admin { service Contract {} }";
    expect(annotationsOf(`${shop("@new")}\n${admin}`, ["Old"])).toEqual({
      "Shop.Contract": [],
      "Shop.Old.Contract": ["new"],
      "Admin.Contract": [],
    });
    // The user is no part of the service, expanded or not.
    expect(annotationsOf(shop(""), ["Old"])).toEqual({
      "Shop.Contract": [],
      "Shop.Old.Contract": ["deprecated"],
    });
    expect(annotationsOf(shop(""), [])).toEqual({
      "Shop.Contract": [],
      "Shop.Old": ["deprecated"],
    });
  });

  it("keeps the ids of the model in the SVG, and adds the key the card goes by", () => {
    const svg = svgOf(MODEL("Buyer"));
    const domain = groupOf(svg, 'data-node-path="Shop.Order.Buyer"');
    expect(domain).toContain('data-node-id="Buyer"');
    expect(domain).toContain('data-node-key="Order/Buyer"');
    expect(groupOf(svg, 'data-node-path="Shop.Buyer"')).not.toContain("data-node-key");
    const inside = groupOf(svg, 'data-edge-label="inside"');
    expect(inside).toContain('data-edge-from="Buyer"');
    expect(inside).toContain('data-edge-from-key="Order/Buyer"');
    expect(inside).not.toContain("data-edge-to-key");
    expect(groupOf(svg, 'data-edge-label="buys"')).not.toContain("-key=");
  });

  it("adds no key where every id is free", () => {
    expect(svgOf(MODEL("Free"))).not.toMatch(/data-(node|edge-from|edge-to)-key/);
  });

  it("labels the card with the domain's id", () => {
    expect(svgOf(MODEL("Buyer"))).not.toContain(">Order.Buyer<");
  });

  it("styles the domain's edge by the id the model writes, and only that edge", () => {
    const styleSource = `
edge#Buyer->Other { color: #112233; }
edge[from=Buyer][to=Pay] { color: #445566; }
#Buyer { background-color: #778899; }`;
    const svg = svgOf(MODEL("Buyer"), { styleSource });
    const stroke = (label: string) => {
      const start = svg.indexOf(`data-edge-label="${label}"`);
      return svg.slice(start).match(/stroke="(#[0-9A-Fa-f]{6})"/)?.[1];
    };
    expect(stroke("inside")).toBe("#112233");
    expect(stroke("pays")).toBe("#445566");
    expect(stroke("buys")).not.toBe("#112233");
  });

  it("gives the panel the metadata of the domain and of the user, each by its path", () => {
    const result = compile(MODEL("Buyer"), {
      diagramType: "system",
      expandedContainers: EXPANDED,
    });
    if (result.diagramType !== "system") throw new Error("not a system diagram");
    const at = (path: string) => result.nodeMetadataByPath.get(path);
    expect(at("Shop.Buyer")?.kind).toBe("user");
    expect(at("Shop.Order.Buyer")).toMatchObject({
      kind: "domain",
      label: "Buyer",
      viewPath: ["Shop", "Order", "Buyer"],
    });
    expect([...result.nodeMetadataByPath.keys()].filter((p) => p.includes("/"))).toEqual([]);
  });
});

describe("a service of a model without a system, expanded in place (#4383)", () => {
  const source = (domain: string) => `
service Pay { Pay -> Order "asks" }
service Order {
  domain Other {}
  domain ${domain} { ${domain} -> Other "inside" }
}`;

  // Only the single canvas draws the frame. The canvas of several systems, which draws
  // the "Unassigned" frame, had no end for the edge and no control to collapse it again.
  it.each(["Free", "Order"])("has its frame, its edges and its control with a domain %s", (id) => {
    const svg = svgOf(source(id), { interactive: true, nodeControls: true });
    expect(svg).toContain('data-edge-label="asks"');
    expect(svg).toContain('data-edge-label="inside"');
    expect(groupOf(svg, 'data-expand-node="Order"')).not.toBe("");
    expect(svg).toContain(`data-node-path="Order.${id}"`);
    expect(svg).not.toContain("Unassigned");
  });

  it("gives the panel the metadata of the domain by the path of its card", () => {
    const result = compile(source("Order"), {
      diagramType: "system",
      expandedContainers: EXPANDED,
    });
    if (result.diagramType !== "system") throw new Error("not a system diagram");
    expect(result.nodeMetadataByPath.get("Order.Order")?.kind).toBe("domain");
  });
});

describe("the key of a domain is no other name on the canvas (#4383)", () => {
  it("does not draw the label of a table with the same path", () => {
    const svg = svgOf(`
system Shop {
  user Buyer {}
  service Order { domain Buyer {} }
}
system Admin {
  database Order { table Buyer { label "Buyers table" } }
}`);
    expect(svg).toContain('data-node-path="Shop.Order.Buyer"');
    expect(svg).not.toContain("Buyers table");
  });

  it("is not the end of an edge from another system", () => {
    const svg = svgOf(
      `
system Shop {
  service Shop { domain Api {} }
  service Api {}
}
system Admin { service X { X -> Shop.Api "calls" } }`.replace("{ X ->", "{\n X ->"),
      {
        expandedContainers: new Set(["Shop"]),
      },
    );
    // The domain has the key `Shop/Api`; `Shop.Api` is the path of the service.
    expect(svg).toContain('data-node-path="Shop.Shop.Api" data-node-key="Shop/Api"');
    const edge = groupOf(svg, 'data-edge-label="calls"');
    expect(edge).toContain('data-edge-to="Shop.Api"');
    expect(edge).toContain('data-edge-to-key="Api"');
  });
});

describe("the same in a compare (#4383)", () => {
  const compared = (before: string, after: string) => {
    const views = extractComparedViews(
      Parser.parse(before).value,
      Parser.parse(after).value,
      [],
      EXPANDED,
    );
    const { slice, nodesByPath } = diffSystemViewSlices(views.before.slice, views.after.slice);
    return {
      states: Object.fromEntries([...nodesByPath].map(([path, { state }]) => [path, state])),
      paths: [...layout(slice, {}).nodes.values()].map((n) => nodePathRefId(n.path!)).sort(),
      edges: slice.childEdges,
    };
  };
  const withUser = MODEL("Buyer");
  const withoutUser = withUser.replace("user Buyer {}", "").replace(/ {2}Buyer -> .*\n/g, "");

  it.each([
    ["added", withoutUser, withUser],
    ["removed", withUser, withoutUser],
  ])("leaves the domain unchanged when a user with its id is %s", (state, before, after) => {
    const { states, paths, edges } = compared(before, after);
    expect(states["Shop.Buyer"]).toBe(state);
    expect(states["Shop.Order.Buyer"]).toBe("unchanged");
    expect(paths).toEqual(["Shop.Buyer", "Shop.Order.Buyer", "Shop.Order.Other", "Shop.Pay"]);
    expect(edges.filter((e) => e.label === "inside")).toHaveLength(1);
  });

  it("keeps the frame of a removed service, for its domains and the lines to it", () => {
    const before = `
system Shop {
  user U {}
  service Order {
    domain Order {}
    domain X { X -> Order "in" }
  }
  U -> Order "buys"
}`;
    const views = extractComparedViews(
      Parser.parse(before).value,
      Parser.parse("system Shop { user U {} }").value,
      [],
      EXPANDED,
    );
    const { slice } = diffSystemViewSlices(views.before.slice, views.after.slice);
    const result = layout(slice, {});
    const frame = result.containers.find((c) => c.expanded)!;
    expect(frame.nodeId).toBe("Order");
    expect(result.edges.map((e) => e.label).sort()).toEqual(["buys", "in"]);
    for (const card of result.nodes.values()) {
      const inside = card.y > frame.y && card.y + card.height < frame.y + frame.height;
      expect([card.kind, inside]).toEqual([card.kind, card.kind === "domain"]);
    }
  });

  it.each([
    ["lost", "removed"],
    ["gained", "added"],
  ])("draws a service that %s all its domains as its frame alone", (_, state) => {
    const withDomain = `
system Shop {
  user U {}
  service Order { domain Order {} }
  U -> Order "buys"
}`;
    const without = withDomain.replace("domain Order {}", "");
    const sides = state === "removed" ? [withDomain, without] : [without, withDomain];
    const { states, paths, edges } = compared(sides[0], sides[1]);
    expect(states).toEqual({ "Shop.U": "unchanged", "Shop.Order.Order": state });
    expect(paths).toEqual(["Shop.Order.Order", "Shop.U"]);
    expect(edges.map((e) => [e.from, e.to])).toEqual([["U", "Order"]]);
  });

  it("draws an added service as a card, though another system had one of its id to expand", () => {
    const { states } = compared(
      "system Old { service Order { domain D {} } }",
      "system New { service Order {} }",
    );
    expect(states["New.Order"]).toBe("added");
  });

  it("holds a removed domain in the frame of its service", () => {
    const before = "system Shop { service Order { domain Gone {} domain Kept {} } }";
    const views = extractComparedViews(
      Parser.parse(before).value,
      Parser.parse(before.replace("domain Gone {} ", "")).value,
      [],
      EXPANDED,
    );
    const { slice } = diffSystemViewSlices(views.before.slice, views.after.slice);
    expect(slice.expandedFrames).toHaveLength(1);
    expect([...slice.expandedFrames[0].memberIds].sort()).toEqual(["Gone", "Kept"]);
  });

  it("marks the domains removed when the whole model of two systems is", () => {
    const before = `
system Shop { user Buyer {} service Order { domain Buyer {} domain Other {} } }
system Admin { service Api {} }`;
    const { states, paths } = compared(before, "");
    expect(paths.filter((path) => states[path] !== "removed")).toEqual([]);
    expect(paths).toContain("Shop.Order.Buyer");
  });

  it("names a removed domain by its own path", () => {
    const after = MODEL("Buyer")
      .replace(/ {4}domain Buyer .*\n/, "")
      .replace(/domain Bill .*\}/, "}");
    const { states } = compared(MODEL("Buyer"), after);
    expect(states["Shop.Order.Buyer"]).toBe("removed");
    expect(states["Shop.Buyer"]).toBe("unchanged");
  });
});

/**
 * The whole picture, under every option that reads a card by its id. `free` has the
 * letters of `taken` but for one, so a card is as wide with either.
 */
const WHOLE_MODEL = (d: string) => `
facet pii { label "Personal data" }
system Shop {
  user Buyer { label "Buyer" }
  service Pay {
    label "Pay"
    domain Bill { Bill -> Shop.Order.${d} "settles" }
  }
  service Order {
    label "Order"
    domain Other {}
    domain ${d} {
      label "Domain"
      facets pii
      ${d} -> Other "inside"
    }
  }
  Buyer -> Order "buys"
  Buyer -> Pay "pays"
}
organization Org {
  team TeamA {
    label "A"
    owns Shop.Order
  }
  team TeamB {
    label "B"
    owns Shop.Order.${d}
    owns Shop.Pay
  }
}
boundary X {
  contains Shop.Pay
  contains Shop.Order.${d}
}
`;

const OPTIONS: Record<string, Partial<CompileOptions>> = {
  "no option": {},
  "Group by team": { groupBy: "team" },
  "the team of the service collapsed": { groupBy: "team", collapsedGroups: new Set(["TeamA"]) },
  "the team of the domain collapsed": { groupBy: "team", collapsedGroups: new Set(["TeamB"]) },
  "Group by boundary": { groupBy: "boundary" },
  "the boundary of the domain collapsed": {
    groupBy: "boundary",
    collapsedGroups: new Set(["X"]),
  },
  "the facet of the domain selected": { selectedFacets: ["pii"] },
  "the card buttons": { nodeControls: true },
};

describe("the SVG is the same as with a free id, but for the keys (#4383)", () => {
  describe.each(Object.entries(OPTIONS))("with %s", (_, options) => {
    it.each([
      ["Buyer", "Buyee"],
      ["Order", "Ordez"],
      ["Pay", "Paz"],
    ])("a domain %s", (taken, free) => {
      const blind = (domain: string) =>
        svgOf(WHOLE_MODEL(domain), options)
          .replaceAll(free, taken)
          .replace(/ data-(node|edge-from|edge-to)-key="[^"]*"/g, "");
      expect(blind(taken)).toBe(blind(free));
    });
  });
});

describe("two systems with a node of one id (#4411)", () => {
  const TWO = (second: string) => `
system Shop {
  service Api {}
  service Web { Web -> Api "s" }
}
system Admin {
  service ${second} {}
  service Ops { Ops -> ${second} "a" }
}`;
  const NONE = { expandedContainers: new Set<string>() };

  it("gives the second card a key, and its own lines the same key", () => {
    const svg = svgOf(TWO("Api"), NONE);
    expect(groupOf(svg, 'data-node-path="Shop.Api"')).not.toContain("data-node-key");
    const second = groupOf(svg, 'data-node-path="Admin.Api"');
    expect(second).toContain('data-node-id="Api"');
    expect(second).toContain('data-node-key="Admin/Api"');
    expect(groupOf(svg, 'data-edge-label="s"')).not.toContain("-key=");
    const line = groupOf(svg, 'data-edge-label="a"');
    expect(line).toContain('data-edge-to="Api"');
    expect(line).toContain('data-edge-to-key="Admin/Api"');
    expect(line).not.toContain("data-edge-from-key");
  });

  it("adds no key where the systems share no id", () => {
    expect(svgOf(TWO("Backend"), NONE)).not.toMatch(/data-(node|edge-from|edge-to)-key/);
  });

  it("gives the card its key at the near end of a line to another system", () => {
    const svg = svgOf(
      `system Shop {
  service Api {}
  service Pay {}
}
system Admin {
  service Api { Api -> Shop.Pay "pays" }
}`,
      NONE,
    );
    const line = groupOf(svg, 'data-edge-label="pays"');
    expect(line).toContain('data-edge-from="Api"');
    expect(line).toContain('data-edge-from-key="Admin/Api"');
  });

  it.each([
    ["free", "Shop.Pay", "Pay"],
    ["taken", "Shop.Api", "Shop/Api"],
  ])("names the card at the far end of a line to another system, its id %s", (_, to, key) => {
    const svg = svgOf(
      `system Admin {
  service Api {}
  service Ops { Ops -> ${to} "calls" }
}
system Shop {
  service Api {}
  service Pay {}
}`,
      NONE,
    );
    const line = groupOf(svg, 'data-edge-label="calls"');
    expect(line).toContain(`data-edge-to="${to}"`);
    expect(line).toContain(`data-edge-to-key="${key}"`);
  });

  it("gives each card a key of its own when a service is expanded too", () => {
    const svg = svgOf(
      `system Shop {
  user Api {}
  service Order { domain Api {} }
}
system Admin {
  service Api {}
}`,
    );
    const keys = [...svg.matchAll(/data-node-id="Api"[^>]*/g)].map(
      ([group]) => group.match(/data-node-key="([^"]+)"/)?.[1] ?? "Api",
    );
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(3);
  });
});
