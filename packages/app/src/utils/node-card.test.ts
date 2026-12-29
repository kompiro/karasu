// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { compile, nodePathRefId } from "@karasu-tools/core";
import {
  declaredPathOfCard,
  findNodeCards,
  jumpTargetOf,
  modelPathOfDeclaration,
} from "./node-card.js";

const SOURCE = `
system Shop {
  user Buyer {}
  service Api {
    domain Ord {
      usecase U { resource DB.Orders }
      usecase V { resource DB.Orders }
    }
  }
  database DB { table Orders }
  Buyer -> Api
}
system Admin {
  user Buyer {}
  service Api { domain Ops {} }
  Buyer -> Api
}
service Parked { domain Bay {} }
`;

/** Every logical node of `SOURCE`, as the compile's file index keys it. */
const PATHS = [
  ["Shop"],
  ["Shop", "Buyer"],
  ["Shop", "Api"],
  ["Shop", "Api", "Ord"],
  ["Shop", "Api", "Ord", "U"],
  ["Shop", "Api", "Ord", "U", "DB.Orders"],
  ["Shop", "Api", "Ord", "V"],
  ["Shop", "Api", "Ord", "V", "DB.Orders"],
  ["Shop", "DB"],
  ["Shop", "DB", "Orders"],
  ["Admin"],
  ["Admin", "Buyer"],
  ["Admin", "Api"],
  ["Admin", "Api", "Ops"],
  ["Parked"],
  ["Parked", "Bay"],
];
const INDEX = new Map(PATHS.map((path) => [nodePathRefId(path), "/index.krs"]));

/** The canvas the renderer draws for `SOURCE` with `viewPath` open. */
function canvas(viewPath: string[]): Element {
  const root = document.createElement("div");
  root.innerHTML = compile(SOURCE, { diagramType: "system", viewPath }).svg;
  return root;
}

const find = (viewPath: string[], node: string[], root = canvas(viewPath)) =>
  findNodeCards(root, node[node.length - 1], "data-node-id", nodePathRefId(node))[0];

describe("findNodeCards", () => {
  it.each([
    [[], ["Admin", "Api"], "Admin.Api"],
    [[], ["Parked"], "Parked"],
    // The pseudo-system's segment is on neither, also where the open path has it.
    [["__unassigned__", "Parked"], ["Parked", "Bay"], "Parked.Bay"],
    // A resource is drawn next to its usecases: one card for both.
    [["Shop", "Api", "Ord"], ["Shop", "Api", "Ord", "U", "DB.Orders"], 'Shop.Api.Ord."DB.Orders"'],
    [["Shop", "Api", "Ord"], ["Shop", "Api", "Ord", "V", "DB.Orders"], 'Shop.Api.Ord."DB.Orders"'],
  ])("with %j open, finds the card of %j", (viewPath, node, cardPath) => {
    expect(find(viewPath, node)?.getAttribute("data-node-path")).toBe(cardPath);
  });

  it("finds the outer user of the system that is open, and no other system's", () => {
    const outer = find(["Admin", "Api"], ["Admin", "Buyer"]);
    expect(outer?.getAttribute("data-node-id")).toBe("Buyer");
    expect(outer?.hasAttribute("data-node-path")).toBe(false);
    expect(outer?.getAttribute("data-source-node-path")).toBe("Admin.Buyer");
    expect(find(["Admin", "Api"], ["Shop", "Buyer"])).toBeUndefined();
  });

  it("finds nothing for a node off the canvas, though its id is on it", () => {
    expect(find([], ["Other", "Api"])).toBeUndefined();
    // Only a resource leaves segments out.
    const root = document.createElement("div");
    root.innerHTML = `<g data-node-id="X" data-node-path="Shop.X" data-node-kind="service"></g>`;
    expect(find([], ["Shop", "Api", "X"], root)).toBeUndefined();
  });

  it("takes the first card of the id when the sender knew no path", () => {
    const [card] = findNodeCards(canvas([]), "Api", "data-node-id", null);
    expect(card?.getAttribute("data-node-path")).toBe("Shop.Api");
  });
});

// `Order` points at Billing's domain `Payment`, which is drawn as a ghost beside
// it, and shares its id with a service.
const GHOST = `
system Shop {
  service Payment {}
  service Billing { domain Payment {} domain Invoice {} }
  service Api { domain Order { Order -> Payment Order -> Invoice } }
}
`;

describe("a ghost card (#2935)", () => {
  const open = ["Shop", "Api"];
  const draw = () => {
    const root = document.createElement("div");
    root.innerHTML = compile(GHOST, { diagramType: "system", viewPath: open }).svg;
    return root;
  };

  it("stands for the domain it shows, and not for the service of its id", () => {
    const root = draw();
    const ghost = find(open, ["Shop", "Billing", "Invoice"], root);
    expect(ghost?.getAttribute("data-node-path")).toBeNull();
    expect(ghost?.getAttribute("data-source-node-path")).toBe("Shop.Billing.Invoice");
    expect(find(open, ["Shop", "Billing", "Payment"], root)).toBeDefined();
    expect(find(open, ["Shop", "Payment"], root)).toBeUndefined();
  });

  it("is found where a card of the level holds its id", () => {
    const root = document.createElement("div");
    const source = GHOST.replace("domain Order {", "domain Payment {} domain Order {").replace(
      "Order -> Payment",
      "Order -> Shop.Billing.Payment",
    );
    root.innerHTML = compile(source, { diagramType: "system", viewPath: open }).svg;
    const ghost = find(open, ["Shop", "Billing", "Payment"], root);
    expect(ghost?.getAttribute("data-node-id")).toBe("Billing.Payment");
    const own = find(open, ["Shop", "Api", "Payment"], root);
    expect(own?.getAttribute("data-node-path")).toBe("Shop.Api.Payment");
  });

  it.each([
    ["service Parked { Parked -> Shop.Bill }", ["Parked"]],
    ["system Other { service Parked { Parked -> Shop.Bill } }", ["Other", "Parked"]],
  ])("is found for the caller in %s", (caller, node) => {
    const root = document.createElement("div");
    const source = `system Shop { service Bill { domain B {} } } ${caller}`;
    root.innerHTML = compile(source, { diagramType: "system", viewPath: ["Shop", "Bill"] }).svg;
    expect(find(["Shop", "Bill"], node, root)?.getAttribute("data-node-kind")).toBe("service");
  });

  it("jumps to the domain it shows", () => {
    const ghost = find(open, ["Shop", "Billing", "Payment"], draw())!;
    const target = jumpTargetOf(ghost)!;
    const index = new Map([
      ["Shop.Payment", "/i.krs"],
      ["Shop.Billing.Payment", "/i.krs"],
    ]);
    expect(declaredPathOfCard({ activeView: "system", ...target }, index)?.segments).toEqual([
      "Shop",
      "Billing",
      "Payment",
    ]);
  });
});

describe("declaredPathOfCard", () => {
  const at = (nodePath: string | null) =>
    declaredPathOfCard({ activeView: "system", nodePath }, INDEX)?.segments;

  // The reverse of the search above: every card leads back to a node it stands for.
  it.each([[[]], [["__unassigned__", "Parked"]], [["Shop", "Api", "Ord"]], [["Admin", "Api"]]])(
    "with %j open, names a node of the model that finds the same card",
    (viewPath: string[]) => {
      const root = canvas(viewPath);
      const cards = [...root.querySelectorAll("[data-node-id]")];
      expect(cards.length).toBeGreaterThan(0);
      for (const card of cards) {
        const node = at(jumpTargetOf(card)!.nodePath)!;
        expect(INDEX.has(nodePathRefId(node))).toBe(true);
        expect(find(viewPath, [...node], root)).toBe(card);
      }
    },
  );

  it("takes the first usecase's resource of those that share a card", () => {
    expect(at('Shop.Api.Ord."DB.Orders"')).toEqual(["Shop", "Api", "Ord", "U", "DB.Orders"]);
  });

  it("names no node for a card without a path or one the model lacks", () => {
    expect(at(null)).toBeUndefined();
    // Compare mode draws a removed card, whose node the model lacks.
    expect(at("Shop.Gone")).toBeUndefined();
  });

  it("keeps an org card's path in the org tree", () => {
    const card = { activeView: "org" as const, nodePath: "B.T" };
    expect(declaredPathOfCard(card, INDEX)).toEqual({ tree: "org", segments: ["B", "T"] });
  });
});

describe("modelPathOfDeclaration", () => {
  const files = new Map([
    ["Shop.Api", "/shop.krs"],
    ["Admin.Api", "/admin.krs"],
    ["Shop.Shared", "/shared.krs"],
    ["Admin.Shared", "/shared.krs"],
  ]);
  const orgs = new Map([["B.T", "/org.krs"]]);
  const systems = new Set(["Shop", "Admin"]);
  const model = (filePath: string, ...segments: string[]) =>
    modelPathOfDeclaration({ filePath, path: { tree: "model", segments } }, files, orgs, systems);

  it("finds the node an imported top-level service became, by its file", () => {
    expect(model("/admin.krs", "Api")).toBe("Admin.Api");
  });

  it("names none for a service two systems hold, or a file outside the model", () => {
    expect(model("/shared.krs", "Shared")).toBeNull();
    expect(model("/elsewhere.krs", "Api")).toBeNull();
  });

  it("finds a stub an import fills by its own path, not another system's node", () => {
    // `Shop.Api` is filed under the file that fills it.
    const filled = new Map([
      ["Shop.Api", "/api.krs"],
      ["Admin.Api", "/index.krs"],
    ]);
    const stub = { tree: "model" as const, segments: ["Shop", "Api"] };
    expect(
      modelPathOfDeclaration({ filePath: "/index.krs", path: stub }, filled, orgs, systems),
    ).toBe("Shop.Api");
  });

  it("keeps to the cursor's file where another file's top-level node has the same path", () => {
    const both = new Map([
      ["Api", "/other.krs"],
      ["Admin.Api", "/admin.krs"],
    ]);
    const api = { tree: "model" as const, segments: ["Api"] };
    expect(modelPathOfDeclaration({ filePath: "/admin.krs", path: api }, both, orgs, systems)).toBe(
      "Admin.Api",
    );
  });

  it("names none for a top-level node the model took from another file", () => {
    // The cursor's file declares its own `Hidden`, which the entry did not import.
    const entry = new Map([
      ["Hidden", "/index.krs"],
      ["Hidden.Part", "/index.krs"],
      ["Included", "/lib.krs"],
    ]);
    for (const segments of [["Hidden"], ["Hidden", "Part"]]) {
      const declaredAt = { filePath: "/lib.krs", path: { tree: "model" as const, segments } };
      expect(modelPathOfDeclaration(declaredAt, entry, orgs, systems)).toBeNull();
    }
  });

  it("names none for a node left out of the model, though a sibling's child has its id", () => {
    // `import { Api }` took `Api` out of the file's system, and left `Web` there.
    const imported = new Map([
      ["Main.Api", "/lib.krs"],
      ["Main.Api.D", "/lib.krs"],
    ]);
    const at = (...segments: string[]) =>
      modelPathOfDeclaration(
        { filePath: "/lib.krs", path: { tree: "model", segments } },
        imported,
        orgs,
        systems,
      );
    expect(at("Shop", "Web", "D")).toBeNull();
    expect(at("Shop", "Api", "D")).toBe("Main.Api.D");
    expect(at("Shop", "Api")).toBe("Main.Api");
  });

  // #4357: a system in another file has the id of this file's service, which this
  // file cannot see, so the path it sends reads like the system's child.
  it("finds a top-level node's child by its file where a system has the node's id", () => {
    const shared = new Map([
      ["Web.A", "/index.krs"],
      ["__unassigned__.Web.A", "/web.krs"],
    ]);
    const at = (filePath: string, ...segments: string[]) =>
      modelPathOfDeclaration(
        { filePath, path: { tree: "model", segments } },
        shared,
        orgs,
        new Set(["Web"]),
      );
    expect(at("/web.krs", "Web", "A")).toBe("__unassigned__.Web.A");
    expect(at("/index.krs", "Web", "A")).toBe("Web.A");
  });

  it("looks a team up in the org tree only", () => {
    const team = (...segments: string[]) =>
      modelPathOfDeclaration(
        { filePath: "/org.krs", path: { tree: "org", segments } },
        files,
        orgs,
        systems,
      );
    expect(team("B", "T")).toBe("B.T");
    expect(team("Shop", "Api")).toBeNull();
  });
});
