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
 * spell a target. Each pair is drawn on some view or reported, never neither
 * and never both. `anchored-edge-render-or-warn.test.ts` picks placements by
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

/** A block's id → its place, for a `place` hint, which never names a system. */
const PLACE_OF = Object.fromEntries(
  Object.entries(PLACES)
    .filter(([place]) => place !== "system")
    .map(([place, id]) => [id, place]),
);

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

/** The kinds that say "this edge is on no view". */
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

/**
 * Drawn by the drawio export, which puts a top-level domain beside a system's
 * own children, and by no SVG view; the diagnostic counts it as drawn (ADR-2075).
 */
const DRAWIO_ONLY = (place: string, to: string) => place === "system" && to === "Orphan";

const OUTSIDE_SHOP = /^top-level|in a top-level/;
const CASES = Object.entries(PLACES).flatMap(([place, from]) => [
  { place, from, surroundings: "with others" as const },
  ...(OUTSIDE_SHOP.test(place) ? [] : [{ place, from, surroundings: "alone" as const }]),
]);

describe.each(CASES)("an edge declared in: $place ($surroundings)", (c) => {
  const { place, from, surroundings } = c;
  const judged = (at: string, source: string, to: string) => judge(at, source, to, surroundings);

  it.each(TARGETS.filter((to) => !DRAWIO_ONLY(place, to) || surroundings === "alone"))(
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
        const { fix, candidates, placement, ownerId, endpointId } = w.params;
        const followed =
          fix === "spell"
            ? judged(place, from, candidates![0])
            : fix === "qualify"
              ? judged(place, from, `${ownerId}.${endpointId}`)
              : fix === "place"
                ? judged(PLACE_OF[placement!.hostId], placement!.hostId, placement!.target)
                : undefined;
        if (followed && followed.drawn.length === 0) failed.push(`${to}: ${fix}`);
        // Each edge here starts at its own block, so there is nothing to anchor.
        if (fix === "anchor") failed.push(`${to}: anchor`);
      }
    }
    expect(failed).toEqual([]);
  });
});

describe("an edge written outside its source block", () => {
  it.each([
    ["client", "Api", "Erp.Led"],
    ["database", "Api", "Erp.Led"],
  ])("in a %s, with a whole path, is sent to its source", (place, from, to) => {
    const { drawn, reports } = judge(place, from, to);
    expect(drawn).toEqual([]);
    expect(reports.map((w) => "fix" in w.params && w.params.fix)).toEqual(["anchor"]);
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
    expect(params).toMatchObject({ fix: "qualify", ownerId: "Customers", ownerKind: "domain" });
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
