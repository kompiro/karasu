import { describe, it, expect } from "vitest";
import { extractEntityView } from "./entity-relations.js";
import { extractView } from "./view-extract.js";
import { withUnassignedSystem } from "./unassigned-system.js";
import { layout } from "../renderer/layout.js";
import { Parser } from "../parser/parser.js";
import { analyze } from "../resolver/warnings.js";
import type { KrsFile, KrsNode, LogicalNodeKind } from "../types/ast.js";
import type { Warning } from "../types/warnings.js";

/**
 * TPL-2075 as a product: every block that can declare an edge × every way to
 * spell a target. Each pair but those in `UNREPORTED` is drawn on some view or
 * reported, never neither and never both. `anchored-edge-render-or-warn.test.ts` picks placements by
 * hand, and the ones nobody picked were the silent ones (#3655, #4038): a
 * whole path from a domain, a dangling path outside `system` scope.
 *
 * Only a canvas a reader can open counts, and the model is also tried with one
 * system alone, whose root is laid out by another path: a whole path from a
 * childless block was drawn only on that block's own drill-down, which nothing
 * opens.
 *
 * The edge is found by its label, so the test does not restate how a view
 * spells the endpoints (a derived edge carries the label of the one it derives
 * from).
 */
const LABEL = "edge under test";

/**
 * Block → the id an edge declared there starts at. Every node kind accepts an
 * edge, so the `satisfies` makes a new kind a type error here until it has a row.
 */
const PLACES = {
  system: "Api",
  service: "Api",
  domain: "Orders",
  usecase: "Place",
  entity: "Order",
  resource: "Slip",
  user: "Buyer",
  client: "App",
  database: "DB",
  queue: "Jobs",
  storage: "Files",
  table: "T",
  "queue-item": "Job",
  bucket: "Pics",
  "domain in a system": "Direct",
  "top-level domain": "Orphan",
  "top-level service": "OrphanSvc",
  "domain in a top-level service": "Inner",
  "top-level client": "Kiosk",
  "top-level database": "OrphanDB",
} as const satisfies Record<LogicalNodeKind, string> & Record<string, string>;

/** A block's id → its place, for a hint that names a block to write the edge in. */
const PLACE_OF: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(PLACES)
      .filter(([place]) => place !== "system")
      .map(([place, id]) => [id, place]),
  ),
  Shop: "system",
};

/** The blocks outside `Shop`; without them the model has a single system. */
type Surroundings = "with others" | "alone";

function model(place: string, edge: string, surroundings: Surroundings): string {
  const at = (p: string) => (p === place ? edge : "");
  return `
system Shop {
  service Api { ${at("service")}
    domain Orders { ${at("domain")}
      usecase Place { ${at("usecase")} resource Slip { ${at("resource")} } }
      usecase Cancel {}
      entity Order { ${at("entity")} }
      entity Line {}
    }
    domain Billing { usecase Charge {} entity Invoice {} }
  }
  service Web { domain Catalog { entity Item {} } domain Twin {} }
  service Stripe [external] {}
  database DB { ${at("database")} table T { ${at("table")} } table U }
  queue Jobs { ${at("queue")} queue Job { ${at("queue-item")} } }
  storage Files { ${at("storage")} bucket Pics { ${at("bucket")} } }
  user Buyer [human] { ${at("user")} }
  client App [web] { ${at("client")} }
  domain Direct { ${at("domain in a system")} }
  ${at("system")}
}
${surroundings === "alone" ? "" : others(at)}`;
}

const others = (at: (place: string) => string) => `
system Erp {
  service Led { domain Post { entity Entry {} } domain Twin {} }
  domain Loose {}
}
domain Orphan { ${at("top-level domain")} }
service OrphanSvc { ${at("top-level service")}
  domain Inner { ${at("domain in a top-level service")} }
}
service OtherSvc { domain Outer {} }
client Kiosk [web] { ${at("top-level client")} }
database OrphanDB { ${at("top-level database")} table V }
`;

/** Every node as a bare id, as its last two segments, and as its whole path. */
const DECLARED = [
  "Shop",
  "Erp",
  "Shop.Api",
  "Shop.Api.Orders",
  "Shop.Api.Orders.Place",
  "Shop.Api.Orders.Cancel",
  "Shop.Api.Orders.Order",
  "Shop.Api.Orders.Line",
  "Shop.Api.Billing",
  "Shop.Api.Billing.Charge",
  "Shop.Api.Billing.Invoice",
  "Shop.Web",
  "Shop.Web.Catalog",
  "Shop.Web.Catalog.Item",
  "Shop.Web.Twin",
  "Shop.Stripe",
  "Shop.DB",
  "Shop.DB.T",
  "Shop.DB.U",
  "Shop.Jobs",
  "Shop.Jobs.Job",
  "Shop.Files",
  "Shop.Buyer",
  "Shop.App",
  "Shop.Direct",
  "Erp.Led",
  "Erp.Led.Post",
  "Erp.Led.Post.Entry",
  "Erp.Led.Twin",
  "Erp.Loose",
  "Orphan",
  "OrphanSvc",
  "OrphanSvc.Inner",
  "OtherSvc.Outer",
  "Kiosk",
  "OrphanDB",
  "OrphanDB.V",
];
const DANGLING = [
  "Nope",
  "Nope.Ghost",
  "Stripe.Charge",
  "Shop.Gone",
  "Shop.Api.Gone",
  "Led.Gone.X",
];
const TARGETS = [
  ...new Set([
    ...DECLARED.flatMap((path) => [1, 2, 9].map((n) => path.split(".").slice(-n).join("."))),
    ...DANGLING,
  ]),
];

/** The kinds that say "no logical view draws this edge". */
const UNDRAWN = new Set<Warning["kind"]>([
  "unresolved-edge-endpoint",
  "cross-system-ref-unresolved",
  "edge-endpoint-not-at-scope",
]);

function viewPaths(systems: KrsNode[]): string[][] {
  const paths: string[][] = [[]];
  const walk = (node: KrsNode, prefix: string[]): void => {
    const path = [...prefix, node.id];
    if (node.children.length > 0) paths.push(path);
    for (const child of node.children) walk(child, path);
  };
  for (const system of systems) walk(system, []);
  return paths;
}

/** The canvases the labelled edge comes out of layout on, as `path: from -> to`. */
function drawnOn(file: KrsFile): string[] {
  const systems = withUnassignedSystem(file);
  return viewPaths(systems).flatMap((path) => {
    const entityView = extractEntityView(systems, path);
    return [
      ...layout(extractView(systems, path)).edges,
      ...entityView.childEdges,
      ...entityView.ghostEntityEdges,
    ]
      .filter((e) => e.label === LABEL)
      .map((e) => `${path.join("/") || "root"}: ${e.from} -> ${e.to}`);
  });
}

function judge(
  place: string,
  from: string,
  to: string,
  surroundings: Surroundings = "with others",
) {
  const parsed = Parser.parse(model(place, `${from} -> ${to} "${LABEL}"`, surroundings));
  const error = parsed.diagnostics.find((d) => d.severity === "error");
  if (error) throw new Error(`the model does not parse: ${error.code}`);
  const reports = analyze(parsed.value, []).filter((w) => UNDRAWN.has(w.kind));
  return { drawn: drawnOn(parsed.value), reports };
}

const SHOP_PEERS = new Set([
  ...DECLARED.filter((path) => /^Shop\.[^.]+$/.test(path)).map((path) => path.slice(5)),
  "Orphan",
]);
const PATHS_IN_A_SYSTEM = new Set(DECLARED.filter((path) => /^(Shop|Erp)\./.test(path)));

/**
 * Neither drawn on a system's views nor reported: the exception in
 * docs/spec/syntax.md "Endpoint scope" (#4051).
 */
const UNREPORTED = (place: string, from: string, to: string) =>
  place === "system" &&
  ((from === "Orphan" && (SHOP_PEERS.has(to) || PATHS_IN_A_SYSTEM.has(to))) ||
    (to === "Orphan" && SHOP_PEERS.has(from)));

/**
 * The edge after its author does what the hint says, once per way it offers.
 * A way that ends in the exception is left out, as nothing draws that edge.
 */
function follow(
  { params }: Warning & { kind: "edge-endpoint-not-at-scope" },
  place: string,
  from: string,
  surroundings?: Surroundings,
) {
  const { candidates, placement } = params;
  const ways = candidates
    ? candidates.map((to) => [place, from, to] as const)
    : placement
      ? [[PLACE_OF[placement.host], placement.source, placement.target] as const]
      : [];
  return ways
    .filter((way) => !UNREPORTED(...way))
    .map(([at, source, to]) => judge(at, source, to, surroundings));
}

const OUTSIDE_SHOP = /^top-level|in a top-level/;
const CASES = Object.entries(PLACES).flatMap(([place, from]) => [
  { place, from, surroundings: "with others" as const },
  ...(OUTSIDE_SHOP.test(place) ? [] : [{ place, from, surroundings: "alone" as const }]),
]);

describe.each(CASES)("an edge declared in: $place ($surroundings)", (c) => {
  const { place, from, surroundings } = c;
  const judged = (at: string, source: string, to: string) => judge(at, source, to, surroundings);

  it.each(TARGETS.filter((to) => !UNREPORTED(place, from, to) || surroundings === "alone"))(
    "to %s is drawn or reported, not both",
    (to) => {
      const { drawn, reports } = judged(place, from, to);
      const kinds = reports.map((w) => w.kind);
      expect(kinds, `drawn on: ${drawn.join(", ")}`).toHaveLength(drawn.length > 0 ? 0 : 1);
    },
  );

  it("is drawn after the hint is followed", () => {
    const failed: string[] = [];
    for (const to of TARGETS) {
      for (const w of judged(place, from, to).reports) {
        if (w.kind !== "edge-endpoint-not-at-scope") continue;
        const { fix } = w.params;
        const followed = follow(w, place, from, surroundings);
        if (followed.some((f) => f.drawn.length === 0)) failed.push(`${to}: ${fix}`);
        // Each edge here starts at its own block, so there is nothing to anchor.
        if (fix === "anchor") failed.push(`${to}: anchor`);
      }
    }
    expect(failed).toEqual([]);
  });
});

describe("an edge declared in a system, at a top-level domain", () => {
  const pairs = [
    ...TARGETS.map((to) => ["Orphan", to]),
    ...Object.values(PLACES).map((from) => [from, "Orphan"]),
  ];
  const silent = pairs.filter(([from, to]) => UNREPORTED("system", from, to));

  it.each(silent)("%s -> %s is neither drawn nor reported", (from, to) => {
    expect(judge("system", from, to)).toEqual({ drawn: [], reports: [] });
  });

  it.each(pairs.filter((pair) => !silent.includes(pair)))("%s -> %s is reported", (from, to) => {
    const { drawn, reports } = judge("system", from, to);
    expect(drawn).toEqual([]);
    expect(reports).toHaveLength(1);
  });
});

// Two children of one block are nodes of that block's own view, so it draws an
// edge between them that the block declares (#4050).
describe("an edge between two children of the block that declares it", () => {
  const STORES: Record<string, (edge: string) => string> = {
    database: (edge) => `system S { service A {} database Box { table a table b ${edge} } }`,
    queue: (edge) => `system S { service A {} queue Box { queue a {} queue b {} ${edge} } }`,
    storage: (edge) => `system S { service A {} storage Box { bucket a {} bucket b {} ${edge} } }`,
    usecase: (edge) => `system S { service A { domain D {
      usecase Box { resource a {} resource b {} ${edge} } } } }`,
    "top-level database": (edge) => `database Box { table a table b ${edge} }`,
  };
  const at = (block: string, edge: string) => {
    const { value } = Parser.parse(STORES[block](`${edge} "${LABEL}"`));
    const reports = analyze(value, []).filter((w) => UNDRAWN.has(w.kind));
    return { drawn: drawnOn(value), reports };
  };

  it.each(Object.keys(STORES))("%s: is drawn on its own view and not reported", (block) => {
    const { drawn, reports } = at(block, "a -> b");
    expect(drawn).toEqual([expect.stringMatching(/Box: a -> b$/)]);
    expect(reports).toEqual([]);
  });

  it("takes the whole path of the other child too", () => {
    expect(at("database", "a -> S.Box.b")).toEqual(at("database", "a -> b"));
  });

  it("reports a path that does not start at a system, and offers the id", () => {
    const { drawn, reports } = at("database", "a -> Box.b");
    expect(drawn).toEqual([]);
    expect(reports.map((w) => w.params)).toEqual([
      expect.objectContaining({ endpointId: "Box.b", fix: "spell", candidates: ["b"] }),
    ]);
  });

  it.each([
    ["a -> A", "A"],
    ["A -> a", "a"],
  ])("%s runs out of the block, so it is reported", (edge) => {
    const { drawn, reports } = at("database", edge);
    expect(drawn).toEqual([]);
    expect(reports).toHaveLength(1);
  });

  it.each([
    ["service", "service Box { domain Box {} domain b {} Box -> b", "}"],
    ["domain", "service A { domain Box { usecase Box {} usecase b {} Box -> b", "} }"],
  ])("a %s whose child has its id", (_, open, close) => {
    const { value } = Parser.parse(`system S { ${open} "${LABEL}" ${close} }`);
    expect(drawnOn(value)).toEqual([expect.stringMatching(/Box: Box -> b$/)]);
    expect(analyze(value, []).filter((w) => UNDRAWN.has(w.kind))).toEqual([]);
  });

  it("an entity is not a node of its domain's view, so the edge is reported", () => {
    const { value } = Parser.parse(
      `system S { service A { domain Box { entity Box {} entity b {} Box -> b "${LABEL}" } } }`,
    );
    expect(drawnOn(value)).toEqual([]);
    expect(analyze(value, []).filter((w) => UNDRAWN.has(w.kind))).toHaveLength(1);
  });

  // `Shop.cart` is the service beside the store, not the store's own table.
  it("reports an edge whose path names a node outside a block with the system's id", () => {
    const { value } = Parser.parse(`system Shop { service cart {}
      database Shop { table cart table orders orders -> Shop.cart "${LABEL}" } }`);
    expect(drawnOn(value)).toEqual([]);
    expect(analyze(value, []).filter((w) => UNDRAWN.has(w.kind))).toHaveLength(1);
  });

  it("reports an edge of a top-level client that shares its id with a service", () => {
    const { value } = Parser.parse(
      `client App [web] { App -> Orders "${LABEL}" } service App {} service Orders {}`,
    );
    expect(drawnOn(value)).toEqual([]);
    expect(analyze(value, []).filter((w) => UNDRAWN.has(w.kind))).toHaveLength(1);
  });

  it.each(["Cancel", "Place"])("reports an entity beside a usecase as a source, to %s", (to) => {
    const { value } = Parser.parse(`system S { service A { domain D {
      entity Order {} usecase Cancel {} usecase Place { Order -> ${to} "${LABEL}" } } } }`);
    expect(drawnOn(value)).toEqual([]);
    expect(analyze(value, []).filter((w) => UNDRAWN.has(w.kind))).toHaveLength(1);
  });

  it("leaves a source that a service may not have to the parser's error", () => {
    const { value, diagnostics } = Parser.parse(
      `system S { service Box { domain a {} domain b {} a -> b "${LABEL}" } }`,
    );
    expect(diagnostics.map((d) => d.code)).toEqual(["edge-source-mismatch"]);
    expect(analyze(value, []).filter((w) => UNDRAWN.has(w.kind))).toEqual([]);
  });
});

// The blocks that take an edge with any source. Their hint names the block the
// edge starts at, and following it once has to be enough (#4052).
describe.each(["system", "client", "database", "usecase"])(
  "an edge written in a %s, outside its source block",
  (place) => {
    const SOURCES = Object.values(PLACES).filter(
      (id) => id !== PLACES[place as keyof typeof PLACES],
    );
    const spellings = {
      "its id": SOURCES,
      // No view reads a source as a path (#4062).
      "a path": DECLARED.filter(
        (p) => p.includes(".") && SOURCES.some((id) => p.endsWith(`.${id}`)),
      ),
    };

    it.each(Object.entries(spellings))(
      "with %s as the source",
      (spelling, sources) => {
        const failed: string[] = [];
        for (const source of sources) {
          const from = source.includes(".") ? `"${source}"` : source;
          for (const to of TARGETS) {
            if (UNREPORTED(place, from, to)) continue;
            const { drawn, reports } = judge(place, from, to);
            if (drawn.length > 0 === reports.length > 0)
              failed.push(`${from} -> ${to}: both or none`);
            if (drawn.length > 0 && spelling === "a path") failed.push(`${from} -> ${to}: drawn`);
            for (const w of reports) {
              if (w.kind !== "edge-endpoint-not-at-scope") continue;
              const followed = follow(w, place, from);
              // A target that names nothing stays undrawn wherever the edge goes.
              const dangling = reports.some((r) => r.kind !== w.kind);
              if (!dangling && followed.some((f) => f.drawn.length === 0)) {
                failed.push(`${from} -> ${to}: ${JSON.stringify(w.params)}`);
              }
            }
          }
        }
        expect(failed).toEqual([]);
      },
      30_000,
    );
  },
);

describe("the hint for an edge that its source block has to declare", () => {
  const paramsOf = (source: string) =>
    analyze(Parser.parse(source).value, [])
      .filter((w) => UNDRAWN.has(w.kind))
      .map((w) => w.params);

  it("names the final form at once (#4052)", () => {
    const [params] = paramsOf(`
system Shop { service Api {} service Web { domain Catalog {} } client K [web] { Api -> Catalog } }`);
    expect(params).toMatchObject({
      fix: "anchor",
      placement: {
        hostKind: "service",
        host: "Api",
        source: "Api",
        arrow: "->",
        target: "Shop.Web.Catalog",
      },
    });
  });

  it("keeps a source path's edge in its block when the id is enough (#4062)", () => {
    const [params, ...rest] = paramsOf(`
system Shop { service Api {} service Web {} "Shop.Api" -> Web }`);
    expect(rest).toEqual([]);
    expect(params).toMatchObject({
      endpointId: "Shop.Api",
      pathSource: true,
      fix: "place",
      placement: { hostKind: "system", host: "Shop", source: "Api", arrow: "->", target: "Web" },
    });
  });

  // The hint starts from the block that can hold the edge the author wrote, not
  // from a store or a domain that happens to hold a node with the same id.
  it.each([
    [
      "a resource",
      `service Web { domain Cart { usecase Buy { resource Order {} } } }
       service Api { domain Order {} domain Billing {} }`,
    ],
    [
      "a table",
      `database DB { table Order }
       service Api { domain Order {} domain Billing {} }`,
    ],
    [
      "an entity",
      `service Api { domain Cart { entity Order {} } domain Order {} domain Billing {} }`,
    ],
  ])("keeps the source when %s has its id too", (_, blocks) => {
    const reports = paramsOf(`system Shop { ${blocks} Order -> Billing }`);
    expect(reports).toHaveLength(2);
    for (const params of reports) {
      expect(params).toMatchObject({
        fix: "anchor",
        placement: { hostKind: "domain", host: "Shop.Api.Order", source: "Order" },
      });
    }
  });

  // The same id stands in a block nearer to the edge and in one declared before it.
  it.each([
    [
      "the block around it",
      `system Shop {
         service New { domain Orders {} }
         service Old { domain Orders { usecase Buy { Orders -> Refund } } domain Refund {} }
       }`,
      { hostKind: "domain", host: "Shop.Old.Orders", target: "Refund" },
    ],
    [
      "the block beside it",
      `system Erp { service Api {} service Ledger {} }
       system Shop { service Api {} client App [web] { Api -> Ledger } }`,
      { hostKind: "service", host: "Shop.Api", target: "Erp.Ledger" },
    ],
    [
      "the entity beside it",
      `system Shop { service Api {
         domain Old { entity Invoice {} entity Line {} }
         domain New { entity Invoice {} entity Line {} usecase Bill { Invoice -> Line } }
       } }`,
      { hostKind: "entity", host: "Shop.Api.New.Invoice", target: "Line" },
    ],
  ])("takes the source of an edge for %s", (_, source, placement) => {
    const reports = paramsOf(source);
    expect(reports.length).toBeGreaterThan(0);
    for (const params of reports) expect(params).toMatchObject({ placement });
  });

  it("spells a target so that the edge ends on the node the message names", () => {
    const shop = (edge: string, own = "") => `system Shop {
      service A { domain Stock {} } service B { domain Stock {} }
      service C { domain Order { ${own} } }
      client App [web] { ${edge} }
    }`;
    expect(paramsOf(shop("Order -> Stock"))).toContainEqual(
      expect.objectContaining({
        endpointId: "Stock",
        ownerId: "A",
        placement: expect.objectContaining({ target: "Shop.A.Stock" }),
      }),
    );
    const followed = Parser.parse(shop("", `Order -> Shop.A.Stock "${LABEL}"`)).value;
    expect(drawnOn(followed)).toContain("root: C -> A");
  });

  it("takes a top-level store for the source when a system has its id", () => {
    const reports = paramsOf(`system Shop { service Web {} }
      database Shop { table t } database Orders { table u }
      system Other { service X {} Shop -> Orders }`);
    expect(reports).toHaveLength(2);
    for (const params of reports) {
      expect(params).toMatchObject({
        fix: "anchor",
        placement: { hostKind: "database", host: "Shop", source: "Shop", target: "Orders" },
      });
    }
  });

  // A system can share its id with a block inside it, and no edge starts at a system.
  it.each([
    [
      "a service",
      `system Shop { service Shop {} service Web { domain Catalog {} }
        client App [web] { Shop -> Catalog } }`,
      { hostKind: "service", host: "Shop.Shop", target: "Shop.Web.Catalog" },
    ],
    [
      "a domain",
      "system Shop { service Api { domain Shop {} domain Billing {} } Shop -> Billing }",
      { hostKind: "domain", host: "Shop.Api.Shop", target: "Billing" },
    ],
    [
      "a top-level store",
      `system Shop { service Web {} client App [web] { Shop -> Orders } }
       database Shop { table t } database Orders { table u }`,
      { hostKind: "database", host: "Shop", target: "Orders" },
    ],
  ])("takes %s for the source, not the system around the edge with its id", (_, source, at) => {
    const reports = paramsOf(source);
    expect(reports.length).toBeGreaterThan(0);
    for (const params of reports) {
      expect(params).toMatchObject({ fix: "anchor", placement: { ...at, source: "Shop" } });
    }
  });

  it("names the store that holds the source, not a system with the store's id", () => {
    const [params] = paramsOf(`system Shop { service Web {} }
      database Shop { table t } database Orders { table u }
      system Other { service X {} t -> Orders }`);
    expect(params).toMatchObject({ endpointId: "t", ownerId: "Shop", ownerKind: "database" });
  });

  // More blocks than the hint tries in full share an id with the end it needs.
  it.each([
    ["source", "table Order", "Shop.Api.Order"],
    ["target", "table Billing", "Order"],
  ])("keeps the source when the %s is the last of many blocks with its id", (_, table, host) => {
    const stores = Array.from({ length: 100 }, (_store, i) => `database D${i} { ${table} }`).join(
      " ",
    );
    const reports = paramsOf(`system Shop { ${stores}
      service Api { domain Order {} domain Billing {} } Order -> Billing }`);
    expect(reports).toHaveLength(2);
    for (const params of reports) {
      expect(params).toMatchObject({ placement: { hostKind: "domain", host, source: "Order" } });
    }
  });

  it("tells apart two blocks whose paths join to one string", () => {
    const rest = "service W { domain Cat {} } client K [web] { Order -> Cat }";
    const reports = paramsOf(`
system "A.B" { service C { domain Order {} } ${rest} }
system A { service "B.C" { domain Order {} } ${rest} }`);
    for (const host of ['"A.B".C.Order', 'A."B.C".Order']) {
      expect(reports).toContainEqual(
        expect.objectContaining({ placement: expect.objectContaining({ host }) }),
      );
    }
  });

  it("describes the source as the block the hint sends the edge to", () => {
    const [source] = paramsOf(`system Shop {
      service A { domain Order {} domain Aux { entity Cat {} } }
      service B { domain Aux { entity Order {} entity Cat {} } }
      client App [web] { Order -> Cat }
    }`);
    expect(source).toMatchObject({
      endpointId: "Order",
      endpointKind: "entity",
      ownerId: "Aux",
      placement: { hostKind: "entity", host: "Shop.B.Aux.Order" },
    });
  });

  it("gives a child of the block the same hint for every spelling of a block beside it", () => {
    const at = (to: string) =>
      paramsOf(`system Shop { service Api { domain Orders { usecase Cancel {}
        usecase Place { resource Slip {} Slip -> ${to} } } } }`);
    for (const to of ["Cancel", "Orders.Cancel", "Shop.Api.Orders.Cancel"]) {
      expect(at(to)[0]).toMatchObject({
        endpointId: "Slip",
        fix: "place",
        placement: {
          host: "Place",
          source: "Place",
          arrow: "->",
          target: "Cancel",
        },
      });
    }
  });

  it("does not respell an entity for a usecase beside it, which no view shows together", () => {
    const [params] = paramsOf(
      "system Shop { domain Cust { usecase Sell {} entity Line {} Sell -> Line } }",
    );
    expect(params).toMatchObject({ endpointId: "Line", fix: "apart" });
  });

  it("reports a path source once, with the whole edge to write", () => {
    expect(
      paramsOf(`
system Shop { service Api {} service Web { domain Catalog {} } "Shop.Api" -> Catalog }`),
    ).toEqual([
      expect.objectContaining({
        endpointId: "Shop.Api",
        placement: {
          hostKind: "system",
          host: "Shop",
          source: "Api",
          arrow: "->",
          target: "Shop.Web.Catalog",
        },
      }),
    ]);
  });

  it("does not take a store with the system's id for the block around a path source", () => {
    const [params] = paramsOf(`system Shop { service Web {} "Shop.cart" -> Web }
      database Shop { table cart }`);
    expect(params).toMatchObject({ endpointKind: "table", pathSource: true });
    // `cart -> Web` in the system would name nothing there.
    expect(params).not.toMatchObject({ placement: { source: "cart" } });
  });

  it("keeps the arrow of an async edge", () => {
    const [params] = paramsOf(`
system Shop { service Api {} service Web { domain Catalog {} } client K [web] { Api --> Catalog } }`);
    expect(params).toMatchObject({ placement: { arrow: "-->" } });
  });

  it.each(["Apii", '"Shop.Apii"'])("leaves an edge from %s, which names nothing, alone", (from) => {
    const { value } = Parser.parse(`
system Shop { service Api {} service Web { domain Catalog {} } ${from} -> Catalog }`);
    const kinds = analyze(value, [])
      .filter((w) => UNDRAWN.has(w.kind))
      .map((w) => w.kind);
    expect(kinds).toHaveLength(1);
    expect(kinds).not.toContain("edge-endpoint-not-at-scope");
  });

  it.each([
    ["in a system", "domain Sales", ""],
    ["in a service", "service Api { domain Sales", "}"],
  ])("sends an edge of an entity to the entity, from a domain %s", (_, open, close) => {
    const [params] = paramsOf(`system S { ${open} {
      entity Order {} entity Line {} Order -> Sales.Line } ${close} }`);
    expect(params).toMatchObject({ placement: { hostKind: "entity", host: "Order" } });
  });

  it("reads a quoted source with a dot as an id first", () => {
    const at = (services: string) => paramsOf(`system S { ${services} service b {} "x.a" -> b }`);
    expect(at('service "x.a" {}')).toEqual([]);
    expect(at('service "x.a" {} service x { domain a {} }')).toEqual([]);
    const [params] = at('service A { domain "x.a" {} }');
    expect(params).toMatchObject({
      placement: { host: "A", source: "A", arrow: "->", target: "b" },
    });
    expect(params).not.toHaveProperty("pathSource");
  });

  it.each([
    ["A B", '"A B".E'],
    ["a.b", '"a.b".E'],
  ])("quotes the domain %s of an entity, and the respelling is drawn", (domain, respelled) => {
    const source = (to: string) => `system S { service A {
      domain Orders { entity Order { Order -> ${to} "${LABEL}" } }
      domain "${domain}" { entity E {} }
    } }`;
    expect(paramsOf(source("E"))).toMatchObject([{ fix: "qualify", candidates: [respelled] }]);
    expect(drawnOn(Parser.parse(source(respelled)).value)).not.toEqual([]);
  });
});

// An id that several nodes hold: the hint names one a view draws from here,
// and the message describes that same node.
describe("the hint for a target that more than one node answers to", () => {
  const hint = (source: string) => {
    const reports = analyze(Parser.parse(source).value, []).filter((w) => UNDRAWN.has(w.kind));
    expect(reports).toHaveLength(1);
    return reports[0].params;
  };

  it("an entity is sent to the one in its own system", () => {
    const params = hint(`
system Erp { service Led { domain Clients { entity Customer {} } } }
system Shop { service Api {
  domain Orders { entity Order { Order -> Customer } }
  domain Customers { entity Customer {} }
} }`);
    expect(params).toMatchObject({
      fix: "qualify",
      ownerId: "Customers",
      candidates: ["Customers.Customer"],
    });
  });

  it("an entity whose domain has a namesake is named by its whole path", () => {
    const source = (to: string) => `system S {
      service A { domain D { entity E {} } }
      service B { domain D { entity E {} } domain Src { entity X { X -> ${to} "${LABEL}" } } }
    }`;
    expect(hint(source("E"))).toMatchObject({ fix: "qualify", candidates: ["S.B.D.E"] });
    const { systems } = Parser.parse(source("S.B.D.E")).value;
    const edge = systems[0].children[1].children[1].children[0].edges[0];
    expect(edge.target).toEqual(["S", "B", "D", "E"]);
  });

  it("every spelling is offered when the author can mean either node", () => {
    const source = (to: string) => `system S { service A { domain Cat {} }
      service B { domain Cat {} } service C { C -> ${to} "${LABEL}" } }`;
    const params = hint(source("Cat"));
    expect(params).toMatchObject({ fix: "spell", candidates: ["S.A.Cat", "S.B.Cat"] });
    expect(drawnOn(Parser.parse(source("S.A.Cat")).value)).toContain("root: C -> A");
    expect(drawnOn(Parser.parse(source("S.B.Cat")).value)).toContain("root: C -> B");
  });

  it("a spelling is offered once when two nodes share it", () => {
    const params = hint(`system S { service A { domain Cat {} } service C { C -> Cat } }
      system S { service A { domain Cat {} } }`);
    expect(params).toMatchObject({ fix: "spell", candidates: ["S.A.Cat"] });
  });

  // A top-level block with a system's id: their contents can share whole paths.
  it.each([
    [
      "a table stands at the path of an entity",
      `system A { database B { table C } service X {} }
       service A { domain B { entity C {} usecase E { E -> C } } }`,
    ],
    [
      "an entity stands at the path of a service",
      `system A { service A { domain A { entity D { D -> A } } } } domain A { entity A {} }`,
    ],
  ])("reports the edge and offers nothing that stays undrawn when %s", (_, source) => {
    expect(hint(source)).toMatchObject({ fix: "apart" });
  });

  it("only the spellings that get drawn are offered", () => {
    const params = hint(`
system Shop {
  service Api { domain Billing { usecase Pay {} } }
  service Web {}
  Web -> Billing.Pay
}
domain Billing { usecase Pay {} }`);
    expect(params).toMatchObject({ fix: "spell", candidates: ["Shop.Api.Billing.Pay"] });
  });
});

describe("the hint keeps an edge in its block when a respelling is enough", () => {
  it.each([
    ["service", "Api", "Catalog", "Shop.Web.Catalog"],
    ["client", "App", "Catalog", "Shop.Web.Catalog"],
    ["system", "Buyer", "Led", "Erp.Led"],
    ["domain in a top-level service", "Inner", "OtherSvc.Outer", "Outer"],
  ])("%s: %s -> %s", (place, from, to, respelled) => {
    const [report] = judge(place, from, to).reports;
    expect(report.params).toMatchObject({ fix: "spell", candidates: [respelled] });
    expect(judge(place, from, respelled).drawn).not.toEqual([]);
  });

  it("but does not offer a path into the block's own content", () => {
    const [report] = judge("service", "Api", "Orders").reports;
    expect(report.params).toMatchObject({ fix: "apart" });
  });
});

describe("a domain edge spelled as a whole path (#4038)", () => {
  it.each([
    ["Billing", "Shop.Api.Billing"],
    ["Catalog", "Shop.Web.Catalog"],
  ])("draws %s the same as its path %s", (bare, path) => {
    expect(judge("domain", "Orders", path)).toEqual(judge("domain", "Orders", bare));
  });

  it("draws both directions of a cross-service edge", () => {
    expect(judge("domain", "Orders", "Shop.Web.Catalog").drawn).toEqual([
      "root: Api -> Web",
      "Shop: Api -> Web",
      "Shop/Api: Orders -> Catalog",
      "Shop/Web: Orders -> Catalog",
    ]);
  });

  // Two services each hold a `Billing`, as they do in the middle of a move.
  const twins = (to: string) =>
    Parser.parse(`
system Shop {
  service Old { domain Orders { Orders -> ${to} "${LABEL}" } domain Billing {} }
  service New { domain Billing { label "New billing" } }
}`).value;

  it("ends on the domain the path names when a sibling has the same id", () => {
    const file = twins("Shop.New.Billing");
    expect(drawnOn(file)).toEqual([
      "root: Old -> New",
      "Shop: Old -> New",
      "Shop/Old: Orders -> New.Billing",
      "Shop/New: Orders -> Billing",
    ]);
    const old = layout(extractView(file.systems, ["Shop", "Old"]));
    expect(old.nodes.get("New.Billing")).toMatchObject({ label: "New billing", ghost: true });
    expect(old.nodes.get("Billing")?.ghost).toBeFalsy();
  });

  it("a bare id names the sibling, not the other service's domain", () => {
    expect(drawnOn(twins("Billing"))).toEqual(["Shop/Old: Orders -> Billing"]);
  });

  it("the ghost of a caller does not take a local domain's place", () => {
    const file = Parser.parse(`
system Shop {
  service A { domain Core {} domain Orders {} }
  service B { domain Orders { -> Shop.A.Core "${LABEL}" } }
}`).value;
    expect(drawnOn(file)).toEqual([
      "root: B -> A",
      "Shop: B -> A",
      "Shop/A: B.Orders -> Core",
      "Shop/B: Orders -> Core",
    ]);
  });
});
