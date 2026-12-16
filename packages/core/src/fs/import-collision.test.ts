import { describe, it, expect } from "vitest";
import type { KrsNode } from "../types/ast";
import { ImportResolver } from "./import-resolver";
import { InMemoryFileSystemProvider } from "./in-memory-provider";

// Two declarations that cannot be one are reported whichever import form brings
// the second, and siblings have unique ids whatever their kind (#4044, TPL-4048).
// `import-arrival.test.ts` goes through the pairs of forms; these are the shapes
// on their own, with what stays in the model.

/** `kind id { child id, … }`, one line per node that has children or stands alone. */
function outline(nodes: readonly KrsNode[]): string[] {
  return nodes.map((n) => {
    const inner = outline(n.children);
    return `${n.kind} ${n.id}${inner.length > 0 ? ` { ${inner.join(", ")} }` : ""}`;
  });
}

async function project(files: Record<string, string>) {
  const fs = new InMemoryFileSystemProvider();
  for (const [name, source] of Object.entries(files)) await fs.writeFile(`/p/${name}`, source);
  const { krsFile, diagnostics } = await new ImportResolver(fs).resolve("/p/index.krs");
  return {
    systems: outline(krsFile.systems),
    services: outline(krsFile.services),
    reports: diagnostics
      .filter((d) => d.code !== "service-outside-system")
      .map((d) => [d.code, d.params]),
    files: diagnostics.map((d) => d.loc?.file),
  };
}

const inSystem = (nodeId: string, systemId = "S") => [
  "duplicate-node-in-system",
  { nodeId, systemId },
];
const below = (nodeId: string) => ["duplicate-node-id-parent", { nodeId }];

const orders = (a: string, b: string) => [
  ["as listed", `${a}\n${b}\n`, "first"] as const,
  ["reversed", `${b}\n${a}\n`, "second"] as const,
];

describe("naming another declaration of a node that is there (#4044)", () => {
  const one = `system S {\n  service Api {\n    domain Order {}\n  }\n}\n`;
  const two = `system S {\n  service Api {\n    domain Pay {}\n  }\n}\n`;

  it.each([
    ...orders(`import "./one.krs"`, `import { S.Api } from "./two.krs"`),
    ...orders(`import { S.Api } from "./one.krs"`, `import { S.Api } from "./two.krs"`),
    ...orders(`import "./one.krs"`, `import { S } from "./two.krs"`),
  ])("is an error, and the first stays, %s", async (_name, index, first) => {
    const { systems, reports } = await project({
      "index.krs": index,
      "one.krs": one,
      "two.krs": two,
    });
    const kept = first === "first" ? "Order" : "Pay";
    expect(systems).toEqual([`system S { service Api { domain ${kept} } }`]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("is an error by its bare id too, and is reported once however often it is named", async () => {
    const { systems, reports } = await project({
      "index.krs": `import { Api } from "./two.krs"\nimport { S.Api, Api } from "./two.krs"\n${one}`,
      "two.krs": two,
    });
    expect(systems).toEqual(["system S { service Api { domain Order } }"]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("is an error on the node itself further down", async () => {
    const { systems, reports, files } = await project({
      "index.krs": `import { S.Api.Order } from "./two.krs"\n${one}`,
      "two.krs": one.replace("Order {}", "Order {\n      usecase Place {}\n    }"),
    });
    expect(systems).toEqual(["system S { service Api { domain Order } }"]);
    expect(reports).toEqual([below("Order")]);
    expect(files).toEqual(["/p/two.krs"]);
  });

  it.each([["DB"], ["S.DB"]])("merges an infra block, with an info, named %s", async (name) => {
    const { systems, reports } = await project({
      "index.krs": `import { ${name} } from "./two.krs"\nsystem S {\n  database DB {\n    table users {}\n  }\n}\n`,
      "two.krs": `system S {\n  database DB {\n    table carts {}\n  }\n}\n`,
    });
    expect(systems).toEqual(["system S { database DB { table users, table carts } }"]);
    expect(reports).toEqual([
      ["infra-redeclared-across-files", { blockId: "DB", blockKind: "database" }],
    ]);
  });

  // `third.krs` says nothing of either definition. Where it was read used to decide.
  it.each([["none"], ["first"], ["between"], ["last"]])(
    "is an error wherever a file that brings neither is read, %s",
    async (where) => {
      const third = (at: string) => (at === where ? `import "./third.krs"\n` : "");
      const { systems, reports } = await project({
        "index.krs": `${third("first")}import "./x.krs"\n${third("between")}import { S.Api } from "./y.krs"\n${third("last")}`,
        "x.krs": `import "./names1.krs"\nimport { Api } from "./order.krs"\n`,
        "y.krs": `import "./names2.krs"\nimport { Api } from "./pay.krs"\n`,
        "third.krs": `import "./names1.krs"\nimport "./names2.krs"\n`,
        "names1.krs": `system S {\n  service Api {}\n}\n`,
        "names2.krs": `system S {\n  service Api {}\n}\n`,
        "order.krs": `service Api {\n  domain Order {}\n}\n`,
        "pay.krs": `service Api {\n  domain Pay {}\n}\n`,
      });
      expect(systems).toEqual(["system S { service Api { domain Order } }"]);
      expect(reports).toEqual([inSystem("Api")]);
    },
  );
});

describe("another kind at the id (#4044)", () => {
  const service = `system S {\n  service Api {\n    domain Order {}\n  }\n}\n`;
  const client = `system S {\n  client Api {}\n}\n`;

  it.each([
    ...orders(`import { S.Api } from "./client.krs"`, `import { S.Api } from "./service.krs"`),
    // The path goes through `Api`, and stops there.
    ...orders(
      `import { S.Api } from "./client.krs"`,
      `import { S.Api.Order } from "./service.krs"`,
    ),
  ])("is an error under a system, %s", async (_name, index, first) => {
    const { systems, reports } = await project({
      "index.krs": index,
      "client.krs": client,
      "service.krs": service,
    });
    const kept = first === "first" ? "client Api" : "service Api { domain Order }";
    expect(systems).toEqual([`system S { ${kept} }`]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it.each(orders(`import "./a.krs"`, `import { S.Api.Order.Item } from "./b.krs"`))(
    "is an error further down, %s",
    async (_name, index, first) => {
      const holding = (item: string) =>
        `system S {\n  service Api {\n    domain Order {\n      ${item} Item {}\n    }\n  }\n}\n`;
      const { systems, reports } = await project({
        "index.krs": index,
        "a.krs": holding("usecase"),
        "b.krs": holding("entity"),
      });
      const kept = first === "first" ? "usecase" : "entity";
      expect(systems).toEqual([`system S { service Api { domain Order { ${kept} Item } } }`]);
      expect(reports).toEqual([below("Item")]);
    },
  );

  it("is an error in the file that puts the two together, whoever imports that file", async () => {
    const { systems, reports } = await project({
      "index.krs": `import "./barrel.krs"\nsystem S {\n  service Own {}\n}\n`,
      "barrel.krs": `import { X } from "./client.krs"\nsystem S {\n  service X {}\n}\n`,
      "client.krs": `system S {\n  client X {}\n}\n`,
    });
    expect(systems).toEqual(["system S { service Own, service X }"]);
    expect(reports).toEqual([inSystem("X")]);
  });

  it("two kinds one file declares itself each meet their own", async () => {
    const { systems, reports } = await project({
      "index.krs": `import "./both.krs"\nimport "./again.krs"\nsystem S {}\n`,
      "both.krs": `system S {\n  client X {}\n  service X {}\n}\n`,
      "again.krs": `import "./both.krs"\nsystem S {}\n`,
    });
    expect(systems).toEqual(["system S { client X, service X }"]);
    expect(reports).toEqual([below("X")]);
  });
});

describe("where a top-level definition goes (#4044, ADR-412, ADR-927)", () => {
  const files = {
    "api.krs": `service Api {\n  domain Order {}\n}\n`,
    "pay.krs": `service Api {\n  domain Pay {}\n}\n`,
  };
  const api = `import { Api } from "./api.krs"\n`;

  it("content a system has is not replaced, and the definition left out is an error", async () => {
    const { systems, services, reports } = await project({
      ...files,
      "index.krs": `${api}system S {\n  service Api {\n    domain Own {}\n  }\n}\n`,
    });
    expect(systems).toEqual(["system S { service Api { domain Own } }"]);
    expect(services).toEqual([]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it.each([
    ["", ""],
    [", which an edge points at", "  client Web {}\n  Web -> Api\n"],
  ])("a migration fills the new system and leaves the old one's service%s", async (_n, edge) => {
    const { systems, reports } = await project({
      ...files,
      "index.krs": `${api}system New {\n  service Api {}\n}\nsystem Legacy {\n  service Api {\n    domain Old {}\n  }\n${edge}}\n`,
    });
    expect(systems[0]).toBe("system New { service Api { domain Order } }");
    expect(systems[1]).toContain("service Api { domain Old }");
    expect(reports.map(([code]) => code)).toEqual(["node-id-multiple-locations"]);
  });

  it("a system that declares the service without content takes one definition, not two", async () => {
    const { systems, reports } = await project({
      ...files,
      "index.krs": `${api}import { Api } from "./pay.krs"\nsystem S {\n  service Api {}\n}\n`,
    });
    expect(systems).toEqual(["system S { service Api { domain Order } }"]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("so do two systems that only point at it, and one report is enough", async () => {
    const { systems, reports } = await project({
      ...files,
      "index.krs": `${api}import { Api } from "./pay.krs"\nsystem S {\n  client W {}\n  W -> Api\n}\nsystem T {\n  client V {}\n  V -> Api\n}\n`,
    });
    expect(systems).toEqual([
      "system S { client W, service Api { domain Order } }",
      "system T { client V, service Api { domain Order } }",
    ]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("a whole path counts as pointing at it", async () => {
    const { systems, reports } = await project({
      ...files,
      "index.krs": `${api}import { Api } from "./pay.krs"\nsystem S {\n  service A {}\n  A -> S.Api\n}\n`,
    });
    expect(systems).toEqual(["system S { service A, service Api { domain Order } }"]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("without content it collides with no system's service, and reaches each", async () => {
    const fs = new InMemoryFileSystemProvider();
    const own = (id: string) => `system ${id} {\n  service Api {\n    domain Own {}\n  }\n}\n`;
    await fs.writeFile("/p/index.krs", `import { Api } from "./tags.krs"\n${own("S")}${own("T")}`);
    await fs.writeFile("/p/tags.krs", `service Api [external] {}\n`);
    const { krsFile, diagnostics } = await new ImportResolver(fs).resolve("/p/index.krs");
    expect(krsFile.systems.map((s) => s.children[0].tags)).toEqual([["external"], ["external"]]);
    expect(krsFile.services).toEqual([]);
    expect(diagnostics.map((d) => d.code)).toEqual(["node-id-multiple-locations"]);
  });

  const other = `system S {\n  database Api {}\n  service A {}\n  A -> Api\n}\n`;

  it("is not put beside another kind an edge points at", async () => {
    const { systems, services, reports } = await project({ ...files, "index.krs": api + other });
    expect(systems).toEqual(["system S { database Api, service A }"]);
    expect(services).toEqual([]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("another kind is no error where the definition has a system to go to", async () => {
    const { systems, reports } = await project({
      ...files,
      "index.krs": `${api}${other}system T {\n  service Api {}\n}\n`,
    });
    expect(systems).toEqual([
      "system S { database Api, service A }",
      "system T { service Api { domain Order } }",
    ]);
    expect(reports.filter(([code]) => code === "duplicate-node-in-system")).toEqual([]);
  });
});
